import { PrismaClient, type Prisma } from '@prisma/client';
import { getEnv } from '../env.js';
import type {
  AgentDecisionRecord,
  AuditLogRecord,
  BrandConfigRecord,
  BrandRecord,
  ConversationRecord,
  ConversationStatus,
  DataSource,
  EscalationPriority,
  EscalationRecord,
  EscalationStatus,
  EvaluationResultRecord,
  EvaluationRunRecord,
  ExtractedConversationState,
  LanguageCode,
  MessageRecord,
  MessageSender,
  NdrEventRecord,
  PendingActionState,
  RecoveryActionRecord,
  RecoveryActionType,
  ReminderJobRecord,
  ReminderStatus,
  ShipmentRecord,
  StructuredAddress,
  TimelineEventRecord,
  TmsOperationRecord,
  TmsOperationStatus,
} from '../types.js';
import type {
  AppDataStore,
  CreateShipmentInput,
  PaginatedResult,
  ShipmentListQuery,
  UpdateShipmentInput,
} from './types.js';
import { DEFAULT_ALLOWED_ACTIONS } from './seed-data.js';

declare global {
  // eslint-disable-next-line no-var
  var __delliveryPrisma: PrismaClient | undefined;
}

function buildNormalizedDatabaseUrl(): string | undefined {
  const raw = getEnv().DATABASE_URL;
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    if (!u.searchParams.has('sslmode')) u.searchParams.set('sslmode', 'require');
    if (u.host.includes('-pooler') && !u.searchParams.has('pgbouncer')) {
      u.searchParams.set('pgbouncer', 'true');
    }
    if (!u.searchParams.has('connect_timeout')) u.searchParams.set('connect_timeout', '30');
    if (!u.searchParams.has('pool_timeout')) u.searchParams.set('pool_timeout', '30');
    if (!u.searchParams.has('connection_limit')) {
      u.searchParams.set('connection_limit', process.env.VERCEL === '1' ? '3' : '5');
    }
    return u.toString();
  } catch {
    return raw;
  }
}

function getPrismaClient(): PrismaClient {
  if (!globalThis.__delliveryPrisma) {
    const url = buildNormalizedDatabaseUrl();
    globalThis.__delliveryPrisma = new PrismaClient({
      ...(url ? { datasources: { db: { url } } } : {}),
      log: ['error', 'warn'],
    });
  }
  return globalThis.__delliveryPrisma;
}

function isSocketClosedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string } | null)?.code;
  return (
    code === 'P1017' ||
    /10054|econnreset|etimedout|epipe|connection closed|server has closed the connection|forcibly closed|socket hang up|broken pipe|connection reset/i.test(msg)
  );
}

function isPreExecutionDbError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string } | null)?.code;
  return (
    code === 'P1001' ||
    code === 'P1002' ||
    code === 'P2024' ||
    /timed out fetching a new connection|can't reach database server|connection pool/i.test(msg)
  );
}

function isTransientDbError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return isSocketClosedError(err) || isPreExecutionDbError(err) || code === 'P1008' || code === 'P2028';
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === 'P2002';
}

interface RetryOptions {
  retries?: number;
  allowAfterSendRetry?: boolean;
}

// Track active Prisma queries globally so reconnects only fire when idle (avoids aborting sibling Promise.all queries).
let globalActiveQueries = 0;

async function withDbRetry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxRetries = options.retries ?? 2;
  const allowAfterSendRetry = options.allowAfterSendRetry ?? true;

  for (let attempt = 0; ; attempt++) {
    globalActiveQueries++;
    let decremented = false;
    try {
      const result = await fn();
      globalActiveQueries = Math.max(0, globalActiveQueries - 1);
      decremented = true;
      return result;
    } catch (err) {
      if (!decremented) {
        globalActiveQueries = Math.max(0, globalActiveQueries - 1);
      }
      const canRetry =
        attempt < maxRetries &&
        isTransientDbError(err) &&
        (allowAfterSendRetry || isPreExecutionDbError(err));

      if (!canRetry) {
        throw err;
      }

      if (isSocketClosedError(err) && globalActiveQueries === 0 && globalThis.__delliveryPrisma) {
        try {
          await globalThis.__delliveryPrisma.$disconnect();
          await globalThis.__delliveryPrisma.$connect();
        } catch {
          // Best-effort reset; next attempt will still re-try against Prisma engine.
        }
      }

      const baseDelay = attempt === 0 ? 250 : 650;
      const jitter = Math.floor(Math.random() * 100);
      await new Promise((r) => setTimeout(r, baseDelay + jitter));
    }
  }
}

function slugify(name: string): string {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function toJson(val: unknown): Prisma.InputJsonValue {
  return (val ?? {}) as Prisma.InputJsonValue;
}

function mapBrand(row: Prisma.BrandGetPayload<{ include: { configuration: true } }>): BrandRecord {
  const c = row.configuration;
  return {
    id: row.id,
    externalId: row.externalId,
    name: row.name,
    slug: row.slug,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    configuration: c
      ? {
          id: c.id,
          brandId: c.brandId,
          allowedLanguages: c.allowedLanguages as LanguageCode[],
          communicationTone: c.communicationTone,
          allowedActions: (Array.isArray(c.allowedActions) ? c.allowedActions : DEFAULT_ALLOWED_ACTIONS) as RecoveryActionType[],
          maxReminders: c.maxReminders,
          reminderDelayMinutes: c.reminderDelayMinutes,
          escalationThreshold: c.escalationThreshold,
          allowPrepaidOffer: c.allowPrepaidOffer,
          tmsSupportsPrepaid: c.tmsSupportsPrepaid,
          rtoCostEstimateInr: c.rtoCostEstimateInr,
          customGreetingNote: c.customGreetingNote,
          updatedBy: c.updatedBy,
          updatedAt: c.updatedAt.toISOString(),
        }
      : {
          id: '',
          brandId: row.id,
          allowedLanguages: ['EN', 'HI', 'HINGLISH', 'TA'],
          communicationTone: 'EMPATHETIC_PROFESSIONAL',
          allowedActions: DEFAULT_ALLOWED_ACTIONS,
          maxReminders: 1,
          reminderDelayMinutes: 180,
          escalationThreshold: 2,
          allowPrepaidOffer: false,
          tmsSupportsPrepaid: false,
          rtoCostEstimateInr: 175,
          customGreetingNote: null,
          updatedBy: null,
          updatedAt: row.updatedAt.toISOString(),
        },
  };
}

function mapShipment(row: Prisma.ShipmentGetPayload<{ include: { brand: true } }>): ShipmentRecord {
  return {
    id: row.id,
    externalShipmentId: row.externalShipmentId,
    awb: row.awb,
    brandId: row.brandId,
    brandName: row.brand?.name,
    dataSource: row.dataSource as DataSource,
    customerNameMasked: row.customerNameMasked,
    customerPhoneHash: row.customerPhoneHash,
    orderAmountInr: row.orderAmountInr,
    paymentMode: row.paymentMode,
    attemptCount: row.attemptCount,
    ndrReason: row.ndrReason,
    language: row.language as LanguageCode,
    status: row.status,
    recoveryOutcome: row.recoveryOutcome,
    originalAddress: (row.originalAddress as StructuredAddress | null) ?? null,
    updatedAddress: (row.updatedAddress as StructuredAddress | null) ?? null,
    serviceability: row.serviceability,
    optedOut: row.optedOut,
    optedOutAt: row.optedOutAt?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    lastTmsSyncAt: row.lastTmsSyncAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapConversation(
  row: Prisma.ConversationGetPayload<{ include: { shipment: { include: { brand: true } } } }>
): ConversationRecord {
  return {
    id: row.id,
    shipmentId: row.shipmentId,
    awb: row.shipment?.awb,
    brandName: row.shipment?.brand?.name,
    dataSource: row.dataSource as DataSource,
    status: row.status as ConversationStatus,
    language: row.language as LanguageCode,
    humanTakeover: row.humanTakeover,
    takenOverBy: row.takenOverBy,
    optedOut: row.optedOut,
    pendingActionJson: (row.pendingActionJson as PendingActionState | null) ?? null,
    extractedStateJson: (row.extractedStateJson as ExtractedConversationState | null) ?? null,
    lastMessageAt: row.lastMessageAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    evalTmsApiKeyHash: row.evalTmsApiKeyHash,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Production Neon PostgreSQL repository via Prisma ORM with serverless singleton client.
 */
export class PrismaDataStore implements AppDataStore {
  public readonly backendKind = 'NEON_POSTGRES_PRISMA' as const;
  private prisma: PrismaClient;

  constructor() {
    this.prisma = getPrismaClient();
  }

  async listBrands(): Promise<BrandRecord[]> {
    const rows = await withDbRetry(() => this.prisma.brand.findMany({ include: { configuration: true }, orderBy: { name: 'asc' } }));
    return rows.map(mapBrand);
  }

  async getBrandById(id: string): Promise<BrandRecord | null> {
    const row = await withDbRetry(() => this.prisma.brand.findUnique({ where: { id }, include: { configuration: true } }));
    return row ? mapBrand(row) : null;
  }

  async getBrandByNameOrSlug(nameOrSlug: string): Promise<BrandRecord | null> {
    const slug = slugify(nameOrSlug);
    const row = await withDbRetry(() =>
      this.prisma.brand.findFirst({
        where: { OR: [{ slug }, { name: { equals: nameOrSlug, mode: 'insensitive' } }] },
        include: { configuration: true },
      })
    );
    return row ? mapBrand(row) : null;
  }

  async createBrand(name: string, config?: Partial<BrandConfigRecord>): Promise<BrandRecord> {
    const slug = slugify(name);
    const existing = await this.getBrandByNameOrSlug(name);
    if (existing) return existing;
    try {
      const row = await withDbRetry(() =>
        this.prisma.brand.create({
          data: {
            name: name.trim(),
            slug,
            configuration: {
              create: {
                allowedLanguages: config?.allowedLanguages ?? ['EN', 'HI', 'HINGLISH', 'TA'],
                communicationTone: config?.communicationTone ?? 'EMPATHETIC_PROFESSIONAL',
                allowedActions: toJson(config?.allowedActions ?? DEFAULT_ALLOWED_ACTIONS),
                maxReminders: Math.min(1, Math.max(0, config?.maxReminders ?? 1)),
                reminderDelayMinutes: config?.reminderDelayMinutes ?? 180,
                escalationThreshold: config?.escalationThreshold ?? 2,
                allowPrepaidOffer: config?.allowPrepaidOffer ?? false,
                tmsSupportsPrepaid: config?.tmsSupportsPrepaid ?? false,
                rtoCostEstimateInr: config?.rtoCostEstimateInr ?? 175,
                customGreetingNote: config?.customGreetingNote ?? null,
                updatedBy: config?.updatedBy ?? 'system',
              },
            },
          },
          include: { configuration: true },
        })
      );
      return mapBrand(row);
    } catch (err) {
      if (isUniqueViolation(err)) {
        const found = await this.getBrandByNameOrSlug(name);
        if (found) return found;
      }
      throw err;
    }
  }

  async updateBrandConfig(brandId: string, patch: Partial<BrandConfigRecord>, updatedBy: string): Promise<BrandRecord> {
    await this.prisma.brandConfiguration.upsert({
      where: { brandId },
      create: {
        brandId,
        allowedLanguages: patch.allowedLanguages ?? ['EN', 'HI', 'HINGLISH', 'TA'],
        communicationTone: patch.communicationTone ?? 'EMPATHETIC_PROFESSIONAL',
        allowedActions: toJson(patch.allowedActions ?? DEFAULT_ALLOWED_ACTIONS),
        maxReminders: Math.min(1, Math.max(0, patch.maxReminders ?? 1)),
        reminderDelayMinutes: patch.reminderDelayMinutes ?? 180,
        escalationThreshold: patch.escalationThreshold ?? 2,
        allowPrepaidOffer: patch.allowPrepaidOffer ?? false,
        tmsSupportsPrepaid: patch.tmsSupportsPrepaid ?? false,
        rtoCostEstimateInr: patch.rtoCostEstimateInr ?? 175,
        customGreetingNote: patch.customGreetingNote ?? null,
        updatedBy,
      },
      update: {
        ...(patch.allowedLanguages ? { allowedLanguages: patch.allowedLanguages } : {}),
        ...(patch.communicationTone ? { communicationTone: patch.communicationTone } : {}),
        ...(patch.allowedActions ? { allowedActions: toJson(patch.allowedActions) } : {}),
        ...(patch.maxReminders !== undefined ? { maxReminders: Math.min(1, Math.max(0, patch.maxReminders)) } : {}),
        ...(patch.reminderDelayMinutes !== undefined ? { reminderDelayMinutes: patch.reminderDelayMinutes } : {}),
        ...(patch.escalationThreshold !== undefined ? { escalationThreshold: patch.escalationThreshold } : {}),
        ...(patch.allowPrepaidOffer !== undefined ? { allowPrepaidOffer: patch.allowPrepaidOffer } : {}),
        ...(patch.tmsSupportsPrepaid !== undefined ? { tmsSupportsPrepaid: patch.tmsSupportsPrepaid } : {}),
        ...(patch.rtoCostEstimateInr !== undefined ? { rtoCostEstimateInr: patch.rtoCostEstimateInr } : {}),
        ...(patch.customGreetingNote !== undefined ? { customGreetingNote: patch.customGreetingNote } : {}),
        updatedBy,
      },
    });
    const updated = await this.getBrandById(brandId);
    if (!updated) throw new Error(`Brand not found: ${brandId}`);
    return updated;
  }

  async listShipments(query: ShipmentListQuery): Promise<PaginatedResult<ShipmentRecord>> {
    const where: Prisma.ShipmentWhereInput = {};
    if (query.search) {
      where.OR = [
        { awb: { contains: query.search, mode: 'insensitive' } },
        { customerNameMasked: { contains: query.search, mode: 'insensitive' } },
        { brand: { name: { contains: query.search, mode: 'insensitive' } } },
      ];
    }
    if (query.brandId) where.brandId = query.brandId;
    if (query.ndrReason) where.ndrReason = query.ndrReason;
    if (query.language) where.language = query.language;
    if (query.status) where.status = query.status;
    if (query.recoveryOutcome) where.recoveryOutcome = query.recoveryOutcome;
    if (query.dataSource) where.dataSource = query.dataSource;

    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
    const page = Math.max(1, query.page ?? 1);
    const sortBy = query.sortBy ?? 'updatedAt';
    const sortOrder = query.sortOrder ?? 'desc';

    const [total, rows] = await withDbRetry(() =>
      Promise.all([
        this.prisma.shipment.count({ where }),
        this.prisma.shipment.findMany({
          where,
          include: { brand: true },
          orderBy: { [sortBy]: sortOrder },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ])
    );

    return {
      items: rows.map(mapShipment),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getShipmentById(id: string): Promise<ShipmentRecord | null> {
    const row = await withDbRetry(() => this.prisma.shipment.findUnique({ where: { id }, include: { brand: true } }));
    return row ? mapShipment(row) : null;
  }

  async getShipmentByAwb(awb: string): Promise<ShipmentRecord | null> {
    const row = await withDbRetry(() => this.prisma.shipment.findUnique({ where: { awb: awb.trim() }, include: { brand: true } }));
    return row ? mapShipment(row) : null;
  }

  async createShipment(input: CreateShipmentInput): Promise<ShipmentRecord> {
    const existing = await this.getShipmentByAwb(input.awb);
    if (existing) return existing;
    try {
      const row = await withDbRetry(() =>
        this.prisma.shipment.create({
          data: {
            externalShipmentId: input.externalShipmentId ?? null,
            awb: input.awb.trim(),
            brandId: input.brandId,
            dataSource: input.dataSource,
            customerNameMasked: input.customerNameMasked,
            customerPhoneHash: input.customerPhoneHash ?? null,
            orderAmountInr: input.orderAmountInr ?? 0,
            paymentMode: input.paymentMode ?? 'COD',
            attemptCount: input.attemptCount ?? 1,
            ndrReason: input.ndrReason,
            language: input.language ?? 'EN',
            status: input.status ?? 'NDR_OPEN',
            recoveryOutcome: input.recoveryOutcome ?? 'PENDING',
            originalAddress: input.originalAddress ? toJson(input.originalAddress) : undefined,
            serviceability: input.serviceability ?? 'UNVERIFIED',
          },
          include: { brand: true },
        })
      );
      return mapShipment(row);
    } catch (err) {
      if (isUniqueViolation(err)) {
        const found = await this.getShipmentByAwb(input.awb);
        if (found) return found;
      }
      throw err;
    }
  }

  async updateShipment(id: string, patch: UpdateShipmentInput): Promise<ShipmentRecord> {
    const row = await withDbRetry(() =>
      this.prisma.shipment.update({
        where: { id },
        data: {
          ...(patch.ndrReason !== undefined ? { ndrReason: patch.ndrReason } : {}),
          ...(patch.language !== undefined ? { language: patch.language } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.recoveryOutcome !== undefined ? { recoveryOutcome: patch.recoveryOutcome } : {}),
          ...(patch.updatedAddress !== undefined ? { updatedAddress: patch.updatedAddress ? toJson(patch.updatedAddress) : undefined } : {}),
          ...(patch.serviceability !== undefined ? { serviceability: patch.serviceability } : {}),
          ...(patch.optedOut !== undefined ? { optedOut: patch.optedOut } : {}),
          ...(patch.optedOutAt !== undefined ? { optedOutAt: patch.optedOutAt ? new Date(patch.optedOutAt) : null } : {}),
          ...(patch.resolvedAt !== undefined ? { resolvedAt: patch.resolvedAt ? new Date(patch.resolvedAt) : null } : {}),
          ...(patch.lastTmsSyncAt !== undefined ? { lastTmsSyncAt: patch.lastTmsSyncAt ? new Date(patch.lastTmsSyncAt) : null } : {}),
          ...(patch.attemptCount !== undefined ? { attemptCount: patch.attemptCount } : {}),
        },
        include: { brand: true },
      })
    );
    return mapShipment(row);
  }

  async addNdrRecord(input: Omit<NdrEventRecord, 'id' | 'createdAt'>): Promise<NdrEventRecord> {
    const row = await withDbRetry(
      () =>
        this.prisma.nDRRecord.create({
          data: {
            externalNdrId: input.externalNdrId ?? undefined,
            shipmentId: input.shipmentId,
            dataSource: input.dataSource,
            reason: input.reason,
            rawReasonText: input.rawReasonText,
            attemptNumber: input.attemptNumber,
            failedAt: new Date(input.failedAt),
            courierRemark: input.courierRemark,
            rawPayloadSafe: input.rawPayloadSafe ? toJson(input.rawPayloadSafe) : undefined,
          },
        }),
      { allowAfterSendRetry: false }
    );
    return {
      id: row.id,
      externalNdrId: row.externalNdrId,
      shipmentId: row.shipmentId,
      dataSource: row.dataSource as DataSource,
      reason: row.reason,
      rawReasonText: row.rawReasonText,
      attemptNumber: row.attemptNumber,
      failedAt: row.failedAt.toISOString(),
      courierRemark: row.courierRemark,
      rawPayloadSafe: (row.rawPayloadSafe as Record<string, unknown> | null) ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listNdrRecords(shipmentId: string): Promise<NdrEventRecord[]> {
    const rows = await withDbRetry(() => this.prisma.nDRRecord.findMany({ where: { shipmentId }, orderBy: { failedAt: 'desc' } }));
    return rows.map((row) => ({
      id: row.id,
      externalNdrId: row.externalNdrId,
      shipmentId: row.shipmentId,
      dataSource: row.dataSource as DataSource,
      reason: row.reason,
      rawReasonText: row.rawReasonText,
      attemptNumber: row.attemptNumber,
      failedAt: row.failedAt.toISOString(),
      courierRemark: row.courierRemark,
      rawPayloadSafe: (row.rawPayloadSafe as Record<string, unknown> | null) ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listConversations(filter?: { status?: ConversationStatus; dataSource?: DataSource; shipmentId?: string }): Promise<ConversationRecord[]> {
    const rows = await withDbRetry(() =>
      this.prisma.conversation.findMany({
        where: {
          ...(filter?.status ? { status: filter.status } : {}),
          ...(filter?.dataSource ? { dataSource: filter.dataSource } : {}),
          ...(filter?.shipmentId ? { shipmentId: filter.shipmentId } : {}),
        },
        include: { shipment: { include: { brand: true } } },
        orderBy: { lastMessageAt: 'desc' },
        take: 100,
      })
    );
    return rows.map(mapConversation);
  }

  async getConversationById(id: string): Promise<ConversationRecord | null> {
    const row = await withDbRetry(() =>
      this.prisma.conversation.findUnique({
        where: { id },
        include: { shipment: { include: { brand: true } } },
      })
    );
    return row ? mapConversation(row) : null;
  }

  async getLatestConversationByShipment(shipmentId: string): Promise<ConversationRecord | null> {
    const row = await withDbRetry(() =>
      this.prisma.conversation.findFirst({
        where: { shipmentId },
        include: { shipment: { include: { brand: true } } },
        orderBy: { createdAt: 'desc' },
      })
    );
    return row ? mapConversation(row) : null;
  }

  async createConversation(input: {
    shipmentId: string;
    dataSource: DataSource;
    language: LanguageCode;
    status?: ConversationStatus;
    evalTmsApiKeyHash?: string | null;
  }): Promise<ConversationRecord> {
    const row = await withDbRetry(
      () =>
        this.prisma.conversation.create({
          data: {
            shipmentId: input.shipmentId,
            dataSource: input.dataSource,
            language: input.language,
            status: input.status ?? 'OPEN',
            evalTmsApiKeyHash: input.evalTmsApiKeyHash ?? null,
            extractedStateJson: toJson({}),
          },
          include: { shipment: { include: { brand: true } } },
        }),
      { allowAfterSendRetry: false }
    );
    return mapConversation(row);
  }

  async updateConversation(
    id: string,
    patch: Partial<
      Pick<
        ConversationRecord,
        'status' | 'language' | 'humanTakeover' | 'takenOverBy' | 'optedOut' | 'pendingActionJson' | 'extractedStateJson' | 'lastMessageAt' | 'closedAt'
      >
    >
  ): Promise<ConversationRecord> {
    const row = await withDbRetry(() =>
      this.prisma.conversation.update({
        where: { id },
        data: {
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.language !== undefined ? { language: patch.language } : {}),
          ...(patch.humanTakeover !== undefined ? { humanTakeover: patch.humanTakeover } : {}),
          ...(patch.takenOverBy !== undefined ? { takenOverBy: patch.takenOverBy } : {}),
          ...(patch.optedOut !== undefined ? { optedOut: patch.optedOut } : {}),
          ...(patch.pendingActionJson !== undefined ? { pendingActionJson: patch.pendingActionJson ? toJson(patch.pendingActionJson) : undefined } : {}),
          ...(patch.extractedStateJson !== undefined ? { extractedStateJson: patch.extractedStateJson ? toJson(patch.extractedStateJson) : undefined } : {}),
          ...(patch.lastMessageAt !== undefined ? { lastMessageAt: new Date(patch.lastMessageAt) } : {}),
          ...(patch.closedAt !== undefined ? { closedAt: patch.closedAt ? new Date(patch.closedAt) : null } : {}),
        },
        include: { shipment: { include: { brand: true } } },
      })
    );
    return mapConversation(row);
  }

  async addMessage(input: {
    conversationId: string;
    sender: MessageSender;
    text: string;
    maskedText: string;
    language: LanguageCode;
    idempotencyKey?: string | null;
    metadataSafe?: Record<string, unknown> | null;
  }): Promise<{ message: MessageRecord; duplicate: boolean }> {
    const mapMsg = (row: {
      id: string;
      conversationId: string;
      sender: string;
      text: string;
      maskedText: string;
      language: string;
      idempotencyKey: string | null;
      metadataSafe: Prisma.JsonValue | null;
      createdAt: Date;
    }): MessageRecord => ({
      id: row.id,
      conversationId: row.conversationId,
      sender: row.sender as MessageSender,
      text: row.text,
      maskedText: row.maskedText,
      language: row.language as LanguageCode,
      idempotencyKey: row.idempotencyKey,
      metadataSafe: (row.metadataSafe as Record<string, unknown> | null) ?? null,
      createdAt: row.createdAt.toISOString(),
    });

    if (input.idempotencyKey) {
      const existing = await withDbRetry(() =>
        this.prisma.conversationMessage.findUnique({ where: { idempotencyKey: input.idempotencyKey! } })
      );
      if (existing) {
        return { message: mapMsg(existing), duplicate: true };
      }
    }

    let row;
    try {
      row = await withDbRetry(
        () =>
          this.prisma.conversationMessage.create({
            data: {
              conversationId: input.conversationId,
              sender: input.sender,
              text: input.text,
              maskedText: input.maskedText,
              language: input.language,
              idempotencyKey: input.idempotencyKey ?? undefined,
              metadataSafe: input.metadataSafe ? toJson(input.metadataSafe) : undefined,
            },
          }),
        { allowAfterSendRetry: Boolean(input.idempotencyKey) }
      );
    } catch (err) {
      if (input.idempotencyKey && isUniqueViolation(err)) {
        const existing = await withDbRetry(() =>
          this.prisma.conversationMessage.findUnique({ where: { idempotencyKey: input.idempotencyKey! } })
        );
        if (existing) {
          return { message: mapMsg(existing), duplicate: true };
        }
      }
      throw err;
    }

    // Separate idempotent update so a transient drop here never re-inserts the message row.
    await withDbRetry(() =>
      this.prisma.conversation.update({
        where: { id: input.conversationId },
        data: { lastMessageAt: row.createdAt },
      })
    );

    return { message: mapMsg(row), duplicate: false };
  }

  async listMessages(conversationId: string): Promise<MessageRecord[]> {
    const rows = await withDbRetry(() =>
      this.prisma.conversationMessage.findMany({
        where: { conversationId },
        orderBy: { createdAt: 'asc' },
      })
    );
    return rows.map((row) => ({
      id: row.id,
      conversationId: row.conversationId,
      sender: row.sender as MessageSender,
      text: row.text,
      maskedText: row.maskedText,
      language: row.language as LanguageCode,
      idempotencyKey: row.idempotencyKey,
      metadataSafe: (row.metadataSafe as Record<string, unknown> | null) ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async addDecision(input: Omit<AgentDecisionRecord, 'id' | 'createdAt'>): Promise<AgentDecisionRecord> {
    const row = await withDbRetry(
      () =>
        this.prisma.agentDecision.create({
          data: {
            conversationId: input.conversationId,
            provider: input.provider,
            model: input.model,
            usedFallback: input.usedFallback,
            detectedLanguage: input.detectedLanguage,
            detectedIntent: input.detectedIntent,
            classifiedReason: input.classifiedReason,
            confidence: input.confidence,
            extractedData: toJson(input.extractedData),
            missingFields: input.missingFields,
            proposedAction: input.proposedAction,
            validationPassed: input.validationPassed,
            validationNotes: input.validationNotes,
            requiresConfirm: input.requiresConfirm,
            customerConfirmed: input.customerConfirmed,
            escalate: input.escalate,
            escalationReason: input.escalationReason,
            reasoningSummary: input.reasoningSummary,
            latencyMs: input.latencyMs,
          },
        }),
      { allowAfterSendRetry: false }
    );
    return {
      ...input,
      id: row.id,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listDecisions(conversationId?: string, limit = 100): Promise<AgentDecisionRecord[]> {
    const rows = await this.prisma.agentDecision.findMany({
      where: conversationId ? { conversationId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((row) => ({
      id: row.id,
      conversationId: row.conversationId,
      provider: row.provider,
      model: row.model,
      usedFallback: row.usedFallback,
      detectedLanguage: row.detectedLanguage as LanguageCode,
      detectedIntent: row.detectedIntent,
      classifiedReason: row.classifiedReason,
      confidence: row.confidence,
      extractedData: (row.extractedData as Record<string, unknown>) ?? {},
      missingFields: row.missingFields,
      proposedAction: row.proposedAction,
      validationPassed: row.validationPassed,
      validationNotes: row.validationNotes,
      requiresConfirm: row.requiresConfirm,
      customerConfirmed: row.customerConfirmed,
      escalate: row.escalate,
      escalationReason: row.escalationReason,
      reasoningSummary: row.reasoningSummary,
      latencyMs: row.latencyMs,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createRecoveryAction(input: {
    shipmentId: string;
    conversationId?: string | null;
    actionType: RecoveryActionType;
    payload: Record<string, unknown>;
    customerConfirmed?: boolean;
    confirmedAt?: string | null;
    status?: string;
    operationKey: string;
  }): Promise<{ action: RecoveryActionRecord; duplicate: boolean }> {
    const existing = await this.getRecoveryActionByKey(input.operationKey);
    if (existing) return { action: existing, duplicate: true };
    try {
      const row = await withDbRetry(() =>
        this.prisma.recoveryAction.create({
          data: {
            shipmentId: input.shipmentId,
            conversationId: input.conversationId ?? null,
            actionType: input.actionType,
            payload: toJson(input.payload),
            customerConfirmed: input.customerConfirmed ?? false,
            confirmedAt: input.confirmedAt ? new Date(input.confirmedAt) : null,
            status: input.status ?? 'PROPOSED',
            operationKey: input.operationKey,
          },
        })
      );
      return {
        action: {
          id: row.id,
          shipmentId: row.shipmentId,
          conversationId: row.conversationId,
          actionType: row.actionType as RecoveryActionType,
          payload: (row.payload as Record<string, unknown>) ?? {},
          customerConfirmed: row.customerConfirmed,
          confirmedAt: row.confirmedAt?.toISOString() ?? null,
          operatorApproved: row.operatorApproved,
          approvedBy: row.approvedBy,
          status: row.status,
          operationKey: row.operationKey,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
        duplicate: false,
      };
    } catch (err) {
      if (isUniqueViolation(err)) {
        const found = await this.getRecoveryActionByKey(input.operationKey);
        if (found) return { action: found, duplicate: true };
      }
      throw err;
    }
  }

  async getRecoveryActionByKey(operationKey: string): Promise<RecoveryActionRecord | null> {
    const row = await withDbRetry(() => this.prisma.recoveryAction.findUnique({ where: { operationKey } }));
    if (!row) return null;
    return {
      id: row.id,
      shipmentId: row.shipmentId,
      conversationId: row.conversationId,
      actionType: row.actionType as RecoveryActionType,
      payload: (row.payload as Record<string, unknown>) ?? {},
      customerConfirmed: row.customerConfirmed,
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
      operatorApproved: row.operatorApproved,
      approvedBy: row.approvedBy,
      status: row.status,
      operationKey: row.operationKey,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async updateRecoveryAction(id: string, patch: Partial<RecoveryActionRecord>): Promise<RecoveryActionRecord> {
    const row = await withDbRetry(() =>
      this.prisma.recoveryAction.update({
        where: { id },
        data: {
          ...(patch.customerConfirmed !== undefined ? { customerConfirmed: patch.customerConfirmed } : {}),
          ...(patch.confirmedAt !== undefined ? { confirmedAt: patch.confirmedAt ? new Date(patch.confirmedAt) : null } : {}),
          ...(patch.operatorApproved !== undefined ? { operatorApproved: patch.operatorApproved } : {}),
          ...(patch.approvedBy !== undefined ? { approvedBy: patch.approvedBy } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
        },
      })
    );
    return {
      id: row.id,
      shipmentId: row.shipmentId,
      conversationId: row.conversationId,
      actionType: row.actionType as RecoveryActionType,
      payload: (row.payload as Record<string, unknown>) ?? {},
      customerConfirmed: row.customerConfirmed,
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
      operatorApproved: row.operatorApproved,
      approvedBy: row.approvedBy,
      status: row.status,
      operationKey: row.operationKey,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listRecoveryActions(shipmentId?: string): Promise<RecoveryActionRecord[]> {
    const rows = await this.prisma.recoveryAction.findMany({
      where: shipmentId ? { shipmentId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((row) => ({
      id: row.id,
      shipmentId: row.shipmentId,
      conversationId: row.conversationId,
      actionType: row.actionType as RecoveryActionType,
      payload: (row.payload as Record<string, unknown>) ?? {},
      customerConfirmed: row.customerConfirmed,
      confirmedAt: row.confirmedAt?.toISOString() ?? null,
      operatorApproved: row.operatorApproved,
      approvedBy: row.approvedBy,
      status: row.status,
      operationKey: row.operationKey,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async createTmsOperation(
    input: Omit<TmsOperationRecord, 'id' | 'createdAt' | 'updatedAt' | 'awb'>
  ): Promise<{ operation: TmsOperationRecord; duplicate: boolean }> {
    const existing = await this.getTmsOperationByKey(input.operationKey);
    if (existing) return { operation: existing, duplicate: true };
    try {
      const row = await withDbRetry(() =>
        this.prisma.tMSOperation.create({
          data: {
            operationKey: input.operationKey,
            externalRef: input.externalRef,
            shipmentId: input.shipmentId,
            recoveryActionId: input.recoveryActionId,
            dataSource: input.dataSource,
            operationType: input.operationType,
            endpoint: input.endpoint,
            method: input.method,
            requestPayload: input.requestPayload ? toJson(input.requestPayload) : undefined,
            responseStatus: input.responseStatus,
            responseSafe: input.responseSafe ? toJson(input.responseSafe) : undefined,
            status: input.status,
            attemptCount: input.attemptCount,
            reconciledAt: input.reconciledAt ? new Date(input.reconciledAt) : null,
            errorMessageSafe: input.errorMessageSafe,
            durationMs: input.durationMs,
          },
          include: { shipment: true },
        })
      );
      return {
        operation: {
          id: row.id,
          operationKey: row.operationKey,
          externalRef: row.externalRef,
          shipmentId: row.shipmentId,
          awb: row.shipment?.awb,
          recoveryActionId: row.recoveryActionId,
          dataSource: row.dataSource as DataSource,
          operationType: row.operationType,
          endpoint: row.endpoint,
          method: row.method,
          requestPayload: (row.requestPayload as Record<string, unknown> | null) ?? null,
          responseStatus: row.responseStatus,
          responseSafe: (row.responseSafe as Record<string, unknown> | null) ?? null,
          status: row.status as TmsOperationStatus,
          attemptCount: row.attemptCount,
          reconciledAt: row.reconciledAt?.toISOString() ?? null,
          errorMessageSafe: row.errorMessageSafe,
          durationMs: row.durationMs,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
        duplicate: false,
      };
    } catch (err) {
      if (isUniqueViolation(err)) {
        const found = await this.getTmsOperationByKey(input.operationKey);
        if (found) return { operation: found, duplicate: true };
      }
      throw err;
    }
  }

  async getTmsOperationByKey(operationKey: string): Promise<TmsOperationRecord | null> {
    const row = await withDbRetry(() => this.prisma.tMSOperation.findUnique({ where: { operationKey }, include: { shipment: true } }));
    if (!row) return null;
    return {
      id: row.id,
      operationKey: row.operationKey,
      externalRef: row.externalRef,
      shipmentId: row.shipmentId,
      awb: row.shipment?.awb,
      recoveryActionId: row.recoveryActionId,
      dataSource: row.dataSource as DataSource,
      operationType: row.operationType,
      endpoint: row.endpoint,
      method: row.method,
      requestPayload: (row.requestPayload as Record<string, unknown> | null) ?? null,
      responseStatus: row.responseStatus,
      responseSafe: (row.responseSafe as Record<string, unknown> | null) ?? null,
      status: row.status as TmsOperationStatus,
      attemptCount: row.attemptCount,
      reconciledAt: row.reconciledAt?.toISOString() ?? null,
      errorMessageSafe: row.errorMessageSafe,
      durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async updateTmsOperation(
    id: string,
    patch: Partial<
      Pick<
        TmsOperationRecord,
        'externalRef' | 'endpoint' | 'responseStatus' | 'responseSafe' | 'status' | 'attemptCount' | 'reconciledAt' | 'errorMessageSafe' | 'durationMs'
      >
    >
  ): Promise<TmsOperationRecord> {
    const row = await withDbRetry(() =>
      this.prisma.tMSOperation.update({
        where: { id },
        data: {
          ...(patch.externalRef !== undefined ? { externalRef: patch.externalRef } : {}),
          ...(patch.endpoint !== undefined ? { endpoint: patch.endpoint } : {}),
          ...(patch.responseStatus !== undefined ? { responseStatus: patch.responseStatus } : {}),
          ...(patch.responseSafe !== undefined ? { responseSafe: patch.responseSafe ? toJson(patch.responseSafe) : undefined } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.attemptCount !== undefined ? { attemptCount: patch.attemptCount } : {}),
          ...(patch.reconciledAt !== undefined ? { reconciledAt: patch.reconciledAt ? new Date(patch.reconciledAt) : null } : {}),
          ...(patch.errorMessageSafe !== undefined ? { errorMessageSafe: patch.errorMessageSafe } : {}),
          ...(patch.durationMs !== undefined ? { durationMs: patch.durationMs } : {}),
        },
        include: { shipment: true },
      })
    );
    return {
      id: row.id,
      operationKey: row.operationKey,
      externalRef: row.externalRef,
      shipmentId: row.shipmentId,
      awb: row.shipment?.awb,
      recoveryActionId: row.recoveryActionId,
      dataSource: row.dataSource as DataSource,
      operationType: row.operationType,
      endpoint: row.endpoint,
      method: row.method,
      requestPayload: (row.requestPayload as Record<string, unknown> | null) ?? null,
      responseStatus: row.responseStatus,
      responseSafe: (row.responseSafe as Record<string, unknown> | null) ?? null,
      status: row.status as TmsOperationStatus,
      attemptCount: row.attemptCount,
      reconciledAt: row.reconciledAt?.toISOString() ?? null,
      errorMessageSafe: row.errorMessageSafe,
      durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listTmsOperations(filter?: { status?: TmsOperationStatus; shipmentId?: string; limit?: number }): Promise<TmsOperationRecord[]> {
    const rows = await this.prisma.tMSOperation.findMany({
      where: {
        ...(filter?.status ? { status: filter.status } : {}),
        ...(filter?.shipmentId ? { shipmentId: filter.shipmentId } : {}),
      },
      include: { shipment: true },
      orderBy: { createdAt: 'desc' },
      take: filter?.limit ?? 100,
    });
    return rows.map((row) => ({
      id: row.id,
      operationKey: row.operationKey,
      externalRef: row.externalRef,
      shipmentId: row.shipmentId,
      awb: row.shipment?.awb,
      recoveryActionId: row.recoveryActionId,
      dataSource: row.dataSource as DataSource,
      operationType: row.operationType,
      endpoint: row.endpoint,
      method: row.method,
      requestPayload: (row.requestPayload as Record<string, unknown> | null) ?? null,
      responseStatus: row.responseStatus,
      responseSafe: (row.responseSafe as Record<string, unknown> | null) ?? null,
      status: row.status as TmsOperationStatus,
      attemptCount: row.attemptCount,
      reconciledAt: row.reconciledAt?.toISOString() ?? null,
      errorMessageSafe: row.errorMessageSafe,
      durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async checkAndConsumeRateLimit(
    bucketKey: string,
    limitPerMinute: number,
    nowMs = Date.now()
  ): Promise<{ allowed: boolean; count: number; retryAfterMs: number }> {
    const windowMs = 60_000;
    const windowStart = new Date(Math.floor(nowMs / windowMs) * windowMs);
    const bucket = await withDbRetry(() =>
      this.prisma.tmsRateLimitBucket.upsert({
        where: { bucketKey_windowStart: { bucketKey, windowStart } },
        create: { bucketKey, windowStart, requestCount: 1 },
        update: { requestCount: { increment: 1 } },
      })
    );
    if (bucket.requestCount > limitPerMinute) {
      return {
        allowed: false,
        count: bucket.requestCount,
        retryAfterMs: Math.max(250, windowStart.getTime() + windowMs - nowMs),
      };
    }
    return { allowed: true, count: bucket.requestCount, retryAfterMs: 0 };
  }

  async addTimelineEvent(input: Omit<TimelineEventRecord, 'id' | 'createdAt'>): Promise<TimelineEventRecord> {
    const row = await withDbRetry(
      () =>
        this.prisma.shipmentTimelineEvent.create({
          data: {
            shipmentId: input.shipmentId,
            eventType: input.eventType,
            actor: input.actor,
            status: input.status,
            summary: input.summary,
            metadataSafe: input.metadataSafe ? toJson(input.metadataSafe) : undefined,
          },
        }),
      { allowAfterSendRetry: false }
    );
    return {
      ...input,
      id: row.id,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listTimelineEvents(shipmentId?: string, limit = 100): Promise<TimelineEventRecord[]> {
    const rows = await withDbRetry(() =>
      this.prisma.shipmentTimelineEvent.findMany({
        where: shipmentId ? { shipmentId } : undefined,
        orderBy: { createdAt: 'desc' },
        take: limit,
      })
    );
    return rows.map((row) => ({
      id: row.id,
      shipmentId: row.shipmentId,
      eventType: row.eventType,
      actor: row.actor,
      status: row.status,
      summary: row.summary,
      metadataSafe: (row.metadataSafe as Record<string, unknown> | null) ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createReminderJob(input: {
    shipmentId: string;
    conversationId: string;
    attemptNumber: number;
    scheduledFor: string;
  }): Promise<{ job: ReminderJobRecord; duplicate: boolean }> {
    const existing = await withDbRetry(() =>
      this.prisma.reminderJob.findUnique({
        where: { conversationId_attemptNumber: { conversationId: input.conversationId, attemptNumber: input.attemptNumber } },
      })
    );
    if (existing) {
      return {
        job: {
          id: existing.id,
          shipmentId: existing.shipmentId,
          conversationId: existing.conversationId,
          attemptNumber: existing.attemptNumber,
          scheduledFor: existing.scheduledFor.toISOString(),
          status: existing.status as ReminderStatus,
          sentAt: existing.sentAt?.toISOString() ?? null,
          cancelledAt: existing.cancelledAt?.toISOString() ?? null,
          cancelReason: existing.cancelReason,
          createdAt: existing.createdAt.toISOString(),
          updatedAt: existing.updatedAt.toISOString(),
        },
        duplicate: true,
      };
    }
    try {
      const row = await withDbRetry(() =>
        this.prisma.reminderJob.create({
          data: {
            shipmentId: input.shipmentId,
            conversationId: input.conversationId,
            attemptNumber: input.attemptNumber,
            scheduledFor: new Date(input.scheduledFor),
            status: 'SCHEDULED',
          },
        })
      );
      return {
        job: {
          id: row.id,
          shipmentId: row.shipmentId,
          conversationId: row.conversationId,
          attemptNumber: row.attemptNumber,
          scheduledFor: row.scheduledFor.toISOString(),
          status: row.status as ReminderStatus,
          sentAt: null,
          cancelledAt: null,
          cancelReason: null,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
        duplicate: false,
      };
    } catch (err) {
      if (isUniqueViolation(err)) {
        const found = await withDbRetry(() =>
          this.prisma.reminderJob.findUnique({
            where: { conversationId_attemptNumber: { conversationId: input.conversationId, attemptNumber: input.attemptNumber } },
          })
        );
        if (found) {
          return {
            job: {
              id: found.id,
              shipmentId: found.shipmentId,
              conversationId: found.conversationId,
              attemptNumber: found.attemptNumber,
              scheduledFor: found.scheduledFor.toISOString(),
              status: found.status as ReminderStatus,
              sentAt: found.sentAt?.toISOString() ?? null,
              cancelledAt: found.cancelledAt?.toISOString() ?? null,
              cancelReason: found.cancelReason,
              createdAt: found.createdAt.toISOString(),
              updatedAt: found.updatedAt.toISOString(),
            },
            duplicate: true,
          };
        }
      }
      throw err;
    }
  }

  async listDueReminders(nowIso: string): Promise<ReminderJobRecord[]> {
    const rows = await this.prisma.reminderJob.findMany({
      where: { status: 'SCHEDULED', scheduledFor: { lte: new Date(nowIso) } },
      orderBy: { scheduledFor: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      shipmentId: row.shipmentId,
      conversationId: row.conversationId,
      attemptNumber: row.attemptNumber,
      scheduledFor: row.scheduledFor.toISOString(),
      status: row.status as ReminderStatus,
      sentAt: row.sentAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelReason: row.cancelReason,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async listReminders(filter?: { status?: ReminderStatus; conversationId?: string }): Promise<ReminderJobRecord[]> {
    const rows = await this.prisma.reminderJob.findMany({
      where: {
        ...(filter?.status ? { status: filter.status } : {}),
        ...(filter?.conversationId ? { conversationId: filter.conversationId } : {}),
      },
      orderBy: { scheduledFor: 'asc' },
      take: 100,
    });
    return rows.map((row) => ({
      id: row.id,
      shipmentId: row.shipmentId,
      conversationId: row.conversationId,
      attemptNumber: row.attemptNumber,
      scheduledFor: row.scheduledFor.toISOString(),
      status: row.status as ReminderStatus,
      sentAt: row.sentAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelReason: row.cancelReason,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async updateReminderJob(
    id: string,
    patch: Partial<Pick<ReminderJobRecord, 'status' | 'sentAt' | 'cancelledAt' | 'cancelReason'>>
  ): Promise<ReminderJobRecord> {
    const row = await this.prisma.reminderJob.update({
      where: { id },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.sentAt !== undefined ? { sentAt: patch.sentAt ? new Date(patch.sentAt) : null } : {}),
        ...(patch.cancelledAt !== undefined ? { cancelledAt: patch.cancelledAt ? new Date(patch.cancelledAt) : null } : {}),
        ...(patch.cancelReason !== undefined ? { cancelReason: patch.cancelReason } : {}),
      },
    });
    return {
      id: row.id,
      shipmentId: row.shipmentId,
      conversationId: row.conversationId,
      attemptNumber: row.attemptNumber,
      scheduledFor: row.scheduledFor.toISOString(),
      status: row.status as ReminderStatus,
      sentAt: row.sentAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelReason: row.cancelReason,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async cancelPendingRemindersForConversation(conversationId: string, status: ReminderStatus, reason: string): Promise<number> {
    const res = await withDbRetry(() =>
      this.prisma.reminderJob.updateMany({
        where: { conversationId, status: 'SCHEDULED' },
        data: { status, cancelledAt: new Date(), cancelReason: reason },
      })
    );
    return res.count;
  }

  async createEscalation(input: {
    shipmentId: string;
    conversationId?: string | null;
    reason: string;
    priority: EscalationPriority;
  }): Promise<EscalationRecord> {
    const row = await withDbRetry(
      () =>
        this.prisma.humanAssignment.create({
          data: {
            shipmentId: input.shipmentId,
            conversationId: input.conversationId ?? null,
            reason: input.reason,
            priority: input.priority,
            status: 'OPEN',
          },
          include: { shipment: { include: { brand: true } }, assignee: true },
        }),
      { allowAfterSendRetry: false }
    );
    return {
      id: row.id,
      shipmentId: row.shipmentId,
      awb: row.shipment?.awb,
      brandName: row.shipment?.brand?.name,
      conversationId: row.conversationId,
      assigneeId: row.assigneeId,
      assigneeName: row.assignee?.name ?? null,
      reason: row.reason,
      priority: row.priority as EscalationPriority,
      status: row.status as EscalationStatus,
      resolutionNote: row.resolutionNote,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listEscalations(status?: EscalationStatus): Promise<EscalationRecord[]> {
    const rows = await this.prisma.humanAssignment.findMany({
      where: status ? { status } : undefined,
      include: { shipment: { include: { brand: true } }, assignee: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((row) => ({
      id: row.id,
      shipmentId: row.shipmentId,
      awb: row.shipment?.awb,
      brandName: row.shipment?.brand?.name,
      conversationId: row.conversationId,
      assigneeId: row.assigneeId,
      assigneeName: row.assignee?.name ?? null,
      reason: row.reason,
      priority: row.priority as EscalationPriority,
      status: row.status as EscalationStatus,
      resolutionNote: row.resolutionNote,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async updateEscalation(
    id: string,
    patch: Partial<Pick<EscalationRecord, 'status' | 'assigneeId' | 'resolutionNote' | 'resolvedAt'>>
  ): Promise<EscalationRecord> {
    const row = await this.prisma.humanAssignment.update({
      where: { id },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.assigneeId !== undefined ? { assigneeId: patch.assigneeId } : {}),
        ...(patch.resolutionNote !== undefined ? { resolutionNote: patch.resolutionNote } : {}),
        ...(patch.resolvedAt !== undefined ? { resolvedAt: patch.resolvedAt ? new Date(patch.resolvedAt) : null } : {}),
      },
      include: { shipment: { include: { brand: true } }, assignee: true },
    });
    return {
      id: row.id,
      shipmentId: row.shipmentId,
      awb: row.shipment?.awb,
      brandName: row.shipment?.brand?.name,
      conversationId: row.conversationId,
      assigneeId: row.assigneeId,
      assigneeName: row.assignee?.name ?? null,
      reason: row.reason,
      priority: row.priority as EscalationPriority,
      status: row.status as EscalationStatus,
      resolutionNote: row.resolutionNote,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async addAuditLog(input: Omit<AuditLogRecord, 'id' | 'createdAt'>): Promise<AuditLogRecord> {
    const row = await withDbRetry(
      () =>
        this.prisma.auditLog.create({
          data: {
            actorUserId: input.actorUserId,
            actorLabel: input.actorLabel,
            actorRole: input.actorRole,
            action: input.action,
            resourceType: input.resourceType,
            resourceId: input.resourceId,
            metadataSafe: input.metadataSafe ? toJson(input.metadataSafe) : undefined,
            ipHash: input.ipHash,
          },
        }),
      { allowAfterSendRetry: false }
    );
    return {
      ...input,
      id: row.id,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
    const rows = await this.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
    return rows.map((row) => ({
      id: row.id,
      actorUserId: row.actorUserId,
      actorLabel: row.actorLabel,
      actorRole: row.actorRole,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      metadataSafe: (row.metadataSafe as Record<string, unknown> | null) ?? null,
      ipHash: row.ipHash,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createEvaluationRun(input: Omit<EvaluationRunRecord, 'id'>): Promise<EvaluationRunRecord> {
    const row = await this.prisma.evaluationRun.create({
      data: {
        datasetLabel: input.datasetLabel,
        provider: input.provider,
        model: input.model,
        totalCases: input.totalCases,
        passedCases: input.passedCases,
        failedCases: input.failedCases,
        metricsByMetric: toJson(input.metricsByMetric),
        startedAt: new Date(input.startedAt),
        completedAt: input.completedAt ? new Date(input.completedAt) : null,
      },
    });
    return {
      ...input,
      id: row.id,
    };
  }

  async updateEvaluationRun(id: string, patch: Partial<EvaluationRunRecord>): Promise<EvaluationRunRecord> {
    const row = await this.prisma.evaluationRun.update({
      where: { id },
      data: {
        ...(patch.totalCases !== undefined ? { totalCases: patch.totalCases } : {}),
        ...(patch.passedCases !== undefined ? { passedCases: patch.passedCases } : {}),
        ...(patch.failedCases !== undefined ? { failedCases: patch.failedCases } : {}),
        ...(patch.metricsByMetric ? { metricsByMetric: toJson(patch.metricsByMetric) } : {}),
        ...(patch.completedAt !== undefined ? { completedAt: patch.completedAt ? new Date(patch.completedAt) : null } : {}),
      },
    });
    return {
      id: row.id,
      datasetLabel: row.datasetLabel,
      provider: row.provider,
      model: row.model,
      totalCases: row.totalCases,
      passedCases: row.passedCases,
      failedCases: row.failedCases,
      metricsByMetric: (row.metricsByMetric as Record<string, { passed: number; total: number; accuracy: number }>) ?? {},
      startedAt: row.startedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    };
  }

  async listEvaluationRuns(limit = 20): Promise<EvaluationRunRecord[]> {
    const rows = await this.prisma.evaluationRun.findMany({ orderBy: { startedAt: 'desc' }, take: limit });
    return rows.map((row) => ({
      id: row.id,
      datasetLabel: row.datasetLabel,
      provider: row.provider,
      model: row.model,
      totalCases: row.totalCases,
      passedCases: row.passedCases,
      failedCases: row.failedCases,
      metricsByMetric: (row.metricsByMetric as Record<string, { passed: number; total: number; accuracy: number }>) ?? {},
      startedAt: row.startedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    }));
  }

  async addEvaluationResults(results: Array<Omit<EvaluationResultRecord, 'id' | 'createdAt'>>): Promise<void> {
    if (results.length === 0) return;
    await this.prisma.evaluationResult.createMany({
      data: results.map((r) => ({
        runId: r.runId,
        caseId: r.caseId,
        language: r.language,
        ndrReasonExpected: r.ndrReasonExpected,
        ndrReasonPredicted: r.ndrReasonPredicted,
        intentExpected: r.intentExpected,
        intentPredicted: r.intentPredicted,
        passed: r.passed,
        checks: toJson(r.checks),
        failureReasons: r.failureReasons,
        sampleInputSafe: r.sampleInputSafe,
        sampleOutputSafe: r.sampleOutputSafe,
        latencyMs: r.latencyMs,
      })),
    });
  }

  async listEvaluationResults(runId: string, onlyFailed = false): Promise<EvaluationResultRecord[]> {
    const rows = await this.prisma.evaluationResult.findMany({
      where: { runId, ...(onlyFailed ? { passed: false } : {}) },
      take: 300,
    });
    return rows.map((row) => ({
      id: row.id,
      runId: row.runId,
      caseId: row.caseId,
      language: row.language as LanguageCode,
      ndrReasonExpected: row.ndrReasonExpected,
      ndrReasonPredicted: row.ndrReasonPredicted,
      intentExpected: row.intentExpected,
      intentPredicted: row.intentPredicted,
      passed: row.passed,
      checks: (row.checks as Record<string, boolean>) ?? {},
      failureReasons: row.failureReasons,
      sampleInputSafe: row.sampleInputSafe,
      sampleOutputSafe: row.sampleOutputSafe,
      latencyMs: row.latencyMs,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async ping(): Promise<{ ok: boolean; latencyMs: number; details: string }> {
    const start = Date.now();
    try {
      await withDbRetry(() => this.prisma.$queryRaw`SELECT 1`, { retries: 1 });
      return { ok: true, latencyMs: Date.now() - start, details: 'Neon PostgreSQL connection healthy.' };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        details: err instanceof Error ? err.message : 'Database ping failed',
      };
    }
  }
}
