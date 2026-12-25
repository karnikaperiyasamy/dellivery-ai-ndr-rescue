import crypto from 'node:crypto';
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
  LanguageCode,
  MessageRecord,
  MessageSender,
  NdrEventRecord,
  ReminderJobRecord,
  ReminderStatus,
  ShipmentRecord,
  TimelineEventRecord,
  TmsOperationRecord,
  TmsOperationStatus,
  RecoveryActionRecord,
  RecoveryActionType,
} from '../types.js';
import type {
  AppDataStore,
  CreateShipmentInput,
  PaginatedResult,
  ShipmentListQuery,
  UpdateShipmentInput,
} from './types.js';
import { DEFAULT_ALLOWED_ACTIONS, SEED_BRANDS, SEED_SHIPMENTS } from './seed-data.js';

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * In-memory sandbox store used ONLY when DATABASE_URL is not configured
 * (local development, unit tests, and offline preview).
 * Production deployments with DATABASE_URL ALWAYS use Neon PostgreSQL via Prisma.
 */
export class MemorySandboxStore implements AppDataStore {
  public readonly backendKind = 'LOCAL_SANDBOX_STORE' as const;

  private brands = new Map<string, BrandRecord>();
  private shipments = new Map<string, ShipmentRecord>();
  private ndrRecords: NdrEventRecord[] = [];
  private conversations = new Map<string, ConversationRecord>();
  private messages: MessageRecord[] = [];
  private idempotencyMessages = new Map<string, MessageRecord>();
  private decisions: AgentDecisionRecord[] = [];
  private recoveryActions = new Map<string, RecoveryActionRecord>();
  private tmsOperations = new Map<string, TmsOperationRecord>();
  private rateLimits = new Map<string, number>();
  private timelineEvents: TimelineEventRecord[] = [];
  private reminderJobs = new Map<string, ReminderJobRecord>();
  private escalations = new Map<string, EscalationRecord>();
  private auditLogs: AuditLogRecord[] = [];
  private evaluationRuns = new Map<string, EvaluationRunRecord>();
  private evaluationResults: EvaluationResultRecord[] = [];

  constructor(seedDemoData = true) {
    if (seedDemoData) {
      this.seed();
    }
  }

  private seed(): void {
    const now = Date.now();
    const brandBySlug = new Map<string, BrandRecord>();

    for (const b of SEED_BRANDS) {
      const id = genId('brd');
      const iso = new Date(now - 7 * 86400_000).toISOString();
      const record: BrandRecord = {
        id,
        externalId: null,
        name: b.name,
        slug: b.slug,
        isActive: true,
        createdAt: iso,
        updatedAt: iso,
        configuration: {
          id: genId('bcfg'),
          brandId: id,
          allowedLanguages: b.config.allowedLanguages ?? ['EN', 'HI', 'HINGLISH', 'TA'],
          communicationTone: b.config.communicationTone ?? 'EMPATHETIC_PROFESSIONAL',
          allowedActions: b.config.allowedActions ?? DEFAULT_ALLOWED_ACTIONS,
          maxReminders: b.config.maxReminders ?? 1,
          reminderDelayMinutes: b.config.reminderDelayMinutes ?? 180,
          escalationThreshold: b.config.escalationThreshold ?? 2,
          allowPrepaidOffer: b.config.allowPrepaidOffer ?? false,
          tmsSupportsPrepaid: b.config.tmsSupportsPrepaid ?? false,
          rtoCostEstimateInr: b.config.rtoCostEstimateInr ?? 175,
          customGreetingNote: b.config.customGreetingNote ?? null,
          updatedBy: 'seed',
          updatedAt: iso,
        },
      };
      this.brands.set(id, record);
      brandBySlug.set(b.slug, record);
    }

    for (const s of SEED_SHIPMENTS) {
      const brand = brandBySlug.get(s.brandSlug) || [...this.brands.values()][0];
      const baseTime = now - s.daysAgo * 86400_000 - 3 * 3600_000;
      const shipmentId = genId('shp');
      const resolved =
        s.recoveryOutcome === 'REATTEMPT_SCHEDULED' ||
        s.recoveryOutcome === 'ADDRESS_UPDATED' ||
        s.recoveryOutcome === 'RTO_CONFIRMED';

      const shipment: ShipmentRecord = {
        id: shipmentId,
        externalShipmentId: null,
        awb: s.awb,
        brandId: brand.id,
        brandName: brand.name,
        dataSource: s.dataSource,
        customerNameMasked: s.customerNameMasked,
        customerPhoneHash: null,
        orderAmountInr: s.orderAmountInr,
        paymentMode: 'COD',
        attemptCount: s.attemptCount,
        ndrReason: s.ndrReason,
        language: s.language,
        status: s.status,
        recoveryOutcome: s.recoveryOutcome,
        originalAddress: {
          city: s.city,
          state: s.state,
          pincode: s.pincode,
        },
        updatedAddress: s.status === 'ADDRESS_UPDATED' ? { houseNumber: '42', street: 'Main Road', city: s.city, state: s.state, pincode: s.pincode } : null,
        serviceability: 'UNVERIFIED',
        optedOut: s.status === 'OPTED_OUT',
        optedOutAt: s.status === 'OPTED_OUT' ? new Date(baseTime + 5 * 60_000).toISOString() : null,
        resolvedAt: resolved ? new Date(baseTime + 20 * 60_000).toISOString() : null,
        lastTmsSyncAt: null,
        createdAt: new Date(baseTime).toISOString(),
        updatedAt: new Date(baseTime + 26 * 60_000).toISOString(),
      };
      this.shipments.set(shipmentId, shipment);

      this.ndrRecords.push({
        id: genId('ndr'),
        externalNdrId: `EXT-${s.awb}-A${s.attemptCount}`,
        shipmentId,
        dataSource: s.dataSource,
        reason: s.ndrReason,
        rawReasonText: s.ndrReason.replace(/_/g, ' '),
        attemptNumber: s.attemptCount,
        failedAt: new Date(baseTime - 3600_000).toISOString(),
        courierRemark: 'Seeded demo NDR record (NOT live TMS data)',
        rawPayloadSafe: { source: 'DEMO_SANDBOX' },
        createdAt: new Date(baseTime).toISOString(),
      });

      const convId = genId('cnv');
      const convStatus: ConversationStatus =
        s.status === 'ESCALATED'
          ? 'ESCALATED'
          : s.status === 'OPTED_OUT'
          ? 'OPTED_OUT'
          : s.status === 'PENDING_CONFIRMATION'
          ? 'AWAITING_CONFIRMATION'
          : s.status === 'CONTACTING'
          ? 'AWAITING_CUSTOMER'
          : 'RESOLVED';

      const lastMsgTime = baseTime + (s.conversation[s.conversation.length - 1]?.minsOffset ?? 0) * 60_000;
      const conversation: ConversationRecord = {
        id: convId,
        shipmentId,
        awb: s.awb,
        brandName: brand.name,
        dataSource: s.dataSource,
        status: convStatus,
        language: s.language,
        humanTakeover: false,
        takenOverBy: null,
        optedOut: s.status === 'OPTED_OUT',
        pendingActionJson:
          s.status === 'PENDING_CONFIRMATION'
            ? {
                actionType: 'SCHEDULE_REATTEMPT',
                summary: 'Schedule re-attempt for 2026-12-24 (10 AM–1 PM)',
                payload: { preferredDate: '2026-12-24', preferredSlot: '10:00-13:00' },
                proposedAt: new Date(lastMsgTime).toISOString(),
              }
            : null,
        extractedStateJson: { ndrReason: s.ndrReason },
        lastMessageAt: new Date(lastMsgTime).toISOString(),
        closedAt: resolved ? new Date(lastMsgTime).toISOString() : null,
        evalTmsApiKeyHash: null,
        createdAt: new Date(baseTime).toISOString(),
        updatedAt: new Date(lastMsgTime).toISOString(),
      };
      this.conversations.set(convId, conversation);

      for (const m of s.conversation) {
        this.messages.push({
          id: genId('msg'),
          conversationId: convId,
          sender: m.sender,
          text: m.text,
          maskedText: m.text,
          language: s.language,
          idempotencyKey: null,
          metadataSafe: { demo: true },
          createdAt: new Date(baseTime + m.minsOffset * 60_000).toISOString(),
        });
      }

      this.timelineEvents.push(
        {
          id: genId('evt'),
          shipmentId,
          eventType: 'NDR_RECEIVED',
          actor: 'demo_seed',
          status: 'INFO',
          summary: `NDR received (${s.ndrReason}) [DEMO_SANDBOX]`,
          metadataSafe: { dataSource: 'DEMO_SANDBOX', attemptCount: s.attemptCount },
          createdAt: new Date(baseTime).toISOString(),
        },
        {
          id: genId('evt'),
          shipmentId,
          eventType: resolved ? 'OUTCOME_RECORDED' : 'CONTACT_INITIATED',
          actor: 'ai_agent',
          status: resolved ? 'SUCCESS' : s.status === 'ESCALATED' ? 'ATTENTION' : 'INFO',
          summary: s.timelineSummary,
          metadataSafe: { language: s.language, outcome: s.recoveryOutcome },
          createdAt: new Date(lastMsgTime).toISOString(),
        }
      );

      this.decisions.push({
        id: genId('dec'),
        conversationId: convId,
        provider: 'deterministic-fallback',
        model: null,
        usedFallback: true,
        detectedLanguage: s.language,
        detectedIntent: s.status === 'ESCALATED' ? 'ORDER_DISPUTE' : s.status === 'OPTED_OUT' ? 'OPT_OUT' : s.ndrReason,
        classifiedReason: s.ndrReason,
        confidence: 0.88,
        extractedData: { ndrReason: s.ndrReason },
        missingFields: s.status === 'CONTACTING' ? ['preferredDate', 'preferredSlot'] : [],
        proposedAction:
          s.recoveryOutcome === 'REATTEMPT_SCHEDULED'
            ? 'SCHEDULE_REATTEMPT'
            : s.recoveryOutcome === 'ADDRESS_UPDATED'
            ? 'UPDATE_ADDRESS'
            : s.recoveryOutcome === 'RTO_CONFIRMED'
            ? 'CONFIRM_RTO'
            : s.status === 'ESCALATED'
            ? 'ESCALATE_HUMAN'
            : null,
        validationPassed: true,
        validationNotes: ['Demo seed decision'],
        requiresConfirm: s.status === 'PENDING_CONFIRMATION',
        customerConfirmed: resolved,
        escalate: s.status === 'ESCALATED',
        escalationReason: s.status === 'ESCALATED' ? 'Customer does not recognize the order' : null,
        reasoningSummary: s.timelineSummary,
        latencyMs: 14,
        createdAt: new Date(lastMsgTime).toISOString(),
      });

      if (s.status === 'ESCALATED') {
        const escId = genId('esc');
        this.escalations.set(escId, {
          id: escId,
          shipmentId,
          awb: s.awb,
          brandName: brand.name,
          conversationId: convId,
          assigneeId: null,
          assigneeName: null,
          reason: 'Customer reports order was not placed by them or household members.',
          priority: 'HIGH',
          status: 'OPEN',
          resolutionNote: null,
          resolvedAt: null,
          createdAt: new Date(lastMsgTime).toISOString(),
          updatedAt: new Date(lastMsgTime).toISOString(),
        });
      }

      if (s.status === 'CONTACTING') {
        const rId = genId('rem');
        this.reminderJobs.set(rId, {
          id: rId,
          shipmentId,
          conversationId: convId,
          attemptNumber: 1,
          scheduledFor: new Date(now + 2 * 3600_000).toISOString(),
          status: 'SCHEDULED',
          sentAt: null,
          cancelledAt: null,
          cancelReason: null,
          createdAt: new Date(baseTime).toISOString(),
          updatedAt: new Date(baseTime).toISOString(),
        });
      }

      if (resolved) {
        const opKey = `demo-${s.awb}-${s.recoveryOutcome}`;
        const opId = genId('tmsop');
        this.tmsOperations.set(opId, {
          id: opId,
          operationKey: opKey,
          externalRef: null,
          shipmentId,
          awb: s.awb,
          recoveryActionId: null,
          dataSource: 'DEMO_SANDBOX',
          operationType: s.recoveryOutcome,
          endpoint: 'sandbox://local/ndr-action',
          method: 'POST',
          requestPayload: { awb: s.awb, action: s.recoveryOutcome },
          responseStatus: 200,
          responseSafe: { simulated: true, note: 'Demo sandbox operation — not a live TMS write-back' },
          status: 'SUCCEEDED',
          attemptCount: 1,
          reconciledAt: null,
          errorMessageSafe: null,
          durationMs: 42,
          createdAt: new Date(lastMsgTime).toISOString(),
          updatedAt: new Date(lastMsgTime).toISOString(),
        });
      }
    }

    this.auditLogs.push({
      id: genId('aud'),
      actorUserId: null,
      actorLabel: 'system-seed',
      actorRole: 'ADMIN',
      action: 'SANDBOX_SEEDED',
      resourceType: 'SYSTEM',
      resourceId: 'local-sandbox',
      metadataSafe: { brands: SEED_BRANDS.length, shipments: SEED_SHIPMENTS.length, dataSource: 'DEMO_SANDBOX' },
      ipHash: null,
      createdAt: new Date(now).toISOString(),
    });
  }

  async listBrands(): Promise<BrandRecord[]> {
    return [...this.brands.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async getBrandById(id: string): Promise<BrandRecord | null> {
    return this.brands.get(id) ?? null;
  }

  async getBrandByNameOrSlug(nameOrSlug: string): Promise<BrandRecord | null> {
    const key = nameOrSlug.toLowerCase();
    for (const b of this.brands.values()) {
      if (b.slug.toLowerCase() === key || b.name.toLowerCase() === key) return b;
    }
    return null;
  }

  async createBrand(name: string, config?: Partial<BrandConfigRecord>): Promise<BrandRecord> {
    const existing = await this.getBrandByNameOrSlug(name);
    if (existing) return existing;
    const id = genId('brd');
    const now = new Date().toISOString();
    const record: BrandRecord = {
      id,
      externalId: null,
      name: name.trim(),
      slug: slugify(name),
      isActive: true,
      createdAt: now,
      updatedAt: now,
      configuration: {
        id: genId('bcfg'),
        brandId: id,
        allowedLanguages: config?.allowedLanguages ?? ['EN', 'HI', 'HINGLISH', 'TA'],
        communicationTone: config?.communicationTone ?? 'EMPATHETIC_PROFESSIONAL',
        allowedActions: config?.allowedActions ?? DEFAULT_ALLOWED_ACTIONS,
        maxReminders: Math.min(1, Math.max(0, config?.maxReminders ?? 1)),
        reminderDelayMinutes: config?.reminderDelayMinutes ?? 180,
        escalationThreshold: config?.escalationThreshold ?? 2,
        allowPrepaidOffer: config?.allowPrepaidOffer ?? false,
        tmsSupportsPrepaid: config?.tmsSupportsPrepaid ?? false,
        rtoCostEstimateInr: config?.rtoCostEstimateInr ?? 175,
        customGreetingNote: config?.customGreetingNote ?? null,
        updatedBy: config?.updatedBy ?? 'ops',
        updatedAt: now,
      },
    };
    this.brands.set(id, record);
    return record;
  }

  async updateBrandConfig(brandId: string, patch: Partial<BrandConfigRecord>, updatedBy: string): Promise<BrandRecord> {
    const brand = this.brands.get(brandId);
    if (!brand) throw new Error(`Brand not found: ${brandId}`);
    const now = new Date().toISOString();
    brand.configuration = {
      ...brand.configuration,
      ...patch,
      maxReminders: patch.maxReminders !== undefined ? Math.min(1, Math.max(0, patch.maxReminders)) : brand.configuration.maxReminders,
      updatedBy,
      updatedAt: now,
    };
    brand.updatedAt = now;
    return brand;
  }

  async listShipments(query: ShipmentListQuery): Promise<PaginatedResult<ShipmentRecord>> {
    let items = [...this.shipments.values()];
    if (query.search) {
      const q = query.search.toLowerCase();
      items = items.filter(
        (s) =>
          s.awb.toLowerCase().includes(q) ||
          s.customerNameMasked.toLowerCase().includes(q) ||
          (s.brandName || '').toLowerCase().includes(q)
      );
    }
    if (query.brandId) items = items.filter((s) => s.brandId === query.brandId);
    if (query.ndrReason) items = items.filter((s) => s.ndrReason === query.ndrReason);
    if (query.language) items = items.filter((s) => s.language === query.language);
    if (query.status) items = items.filter((s) => s.status === query.status);
    if (query.recoveryOutcome) items = items.filter((s) => s.recoveryOutcome === query.recoveryOutcome);
    if (query.dataSource) items = items.filter((s) => s.dataSource === query.dataSource);

    const sortBy = query.sortBy ?? 'updatedAt';
    const dir = query.sortOrder === 'asc' ? 1 : -1;
    items.sort((a, b) => {
      if (sortBy === 'orderAmountInr') return (a.orderAmountInr - b.orderAmountInr) * dir;
      return String(a[sortBy] ?? '').localeCompare(String(b[sortBy] ?? '')) * dir;
    });

    const total = items.length;
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
    const page = Math.max(1, query.page ?? 1);
    const offset = (page - 1) * pageSize;
    return {
      items: items.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getShipmentById(id: string): Promise<ShipmentRecord | null> {
    return this.shipments.get(id) ?? null;
  }

  async getShipmentByAwb(awb: string): Promise<ShipmentRecord | null> {
    const clean = awb.trim();
    for (const s of this.shipments.values()) {
      if (s.awb === clean) return s;
    }
    return null;
  }

  async createShipment(input: CreateShipmentInput): Promise<ShipmentRecord> {
    const existing = await this.getShipmentByAwb(input.awb);
    if (existing) return existing;
    const brand = this.brands.get(input.brandId);
    const id = genId('shp');
    const now = new Date().toISOString();
    const record: ShipmentRecord = {
      id,
      externalShipmentId: input.externalShipmentId ?? null,
      awb: input.awb.trim(),
      brandId: input.brandId,
      brandName: brand?.name ?? 'Unknown Brand',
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
      originalAddress: input.originalAddress ?? null,
      updatedAddress: null,
      serviceability: input.serviceability ?? 'UNVERIFIED',
      optedOut: false,
      optedOutAt: null,
      resolvedAt: null,
      lastTmsSyncAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.shipments.set(id, record);
    return record;
  }

  async updateShipment(id: string, patch: UpdateShipmentInput): Promise<ShipmentRecord> {
    const s = this.shipments.get(id);
    if (!s) throw new Error(`Shipment not found: ${id}`);
    Object.assign(s, patch, { updatedAt: new Date().toISOString() });
    return s;
  }

  async addNdrRecord(input: Omit<NdrEventRecord, 'id' | 'createdAt'>): Promise<NdrEventRecord> {
    const record: NdrEventRecord = {
      ...input,
      id: genId('ndr'),
      createdAt: new Date().toISOString(),
    };
    this.ndrRecords.push(record);
    return record;
  }

  async listNdrRecords(shipmentId: string): Promise<NdrEventRecord[]> {
    return this.ndrRecords.filter((n) => n.shipmentId === shipmentId);
  }

  async listConversations(filter?: { status?: ConversationStatus; dataSource?: DataSource; shipmentId?: string }): Promise<ConversationRecord[]> {
    let items = [...this.conversations.values()];
    if (filter?.status) items = items.filter((c) => c.status === filter.status);
    if (filter?.dataSource) items = items.filter((c) => c.dataSource === filter.dataSource);
    if (filter?.shipmentId) items = items.filter((c) => c.shipmentId === filter.shipmentId);
    return items.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  }

  async getConversationById(id: string): Promise<ConversationRecord | null> {
    return this.conversations.get(id) ?? null;
  }

  async getLatestConversationByShipment(shipmentId: string): Promise<ConversationRecord | null> {
    const items = await this.listConversations({ shipmentId });
    return items[0] ?? null;
  }

  async createConversation(input: {
    shipmentId: string;
    dataSource: DataSource;
    language: LanguageCode;
    status?: ConversationStatus;
    evalTmsApiKeyHash?: string | null;
  }): Promise<ConversationRecord> {
    const shipment = this.shipments.get(input.shipmentId);
    const id = genId('cnv');
    const now = new Date().toISOString();
    const record: ConversationRecord = {
      id,
      shipmentId: input.shipmentId,
      awb: shipment?.awb,
      brandName: shipment?.brandName,
      dataSource: input.dataSource,
      status: input.status ?? 'OPEN',
      language: input.language,
      humanTakeover: false,
      takenOverBy: null,
      optedOut: false,
      pendingActionJson: null,
      extractedStateJson: {},
      lastMessageAt: now,
      closedAt: null,
      evalTmsApiKeyHash: input.evalTmsApiKeyHash ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.conversations.set(id, record);
    return record;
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
    const c = this.conversations.get(id);
    if (!c) throw new Error(`Conversation not found: ${id}`);
    Object.assign(c, patch, { updatedAt: new Date().toISOString() });
    return c;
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
    if (input.idempotencyKey && this.idempotencyMessages.has(input.idempotencyKey)) {
      return { message: this.idempotencyMessages.get(input.idempotencyKey)!, duplicate: true };
    }
    const now = new Date().toISOString();
    const message: MessageRecord = {
      id: genId('msg'),
      conversationId: input.conversationId,
      sender: input.sender,
      text: input.text,
      maskedText: input.maskedText,
      language: input.language,
      idempotencyKey: input.idempotencyKey ?? null,
      metadataSafe: input.metadataSafe ?? null,
      createdAt: now,
    };
    this.messages.push(message);
    if (input.idempotencyKey) {
      this.idempotencyMessages.set(input.idempotencyKey, message);
    }
    const conv = this.conversations.get(input.conversationId);
    if (conv) conv.lastMessageAt = now;
    return { message, duplicate: false };
  }

  async listMessages(conversationId: string): Promise<MessageRecord[]> {
    return this.messages.filter((m) => m.conversationId === conversationId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async addDecision(input: Omit<AgentDecisionRecord, 'id' | 'createdAt'>): Promise<AgentDecisionRecord> {
    const record: AgentDecisionRecord = { ...input, id: genId('dec'), createdAt: new Date().toISOString() };
    this.decisions.push(record);
    return record;
  }

  async listDecisions(conversationId?: string, limit = 100): Promise<AgentDecisionRecord[]> {
    const items = conversationId ? this.decisions.filter((d) => d.conversationId === conversationId) : [...this.decisions];
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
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
    for (const a of this.recoveryActions.values()) {
      if (a.operationKey === input.operationKey) return { action: a, duplicate: true };
    }
    const now = new Date().toISOString();
    const action: RecoveryActionRecord = {
      id: genId('act'),
      shipmentId: input.shipmentId,
      conversationId: input.conversationId ?? null,
      actionType: input.actionType,
      payload: input.payload,
      customerConfirmed: input.customerConfirmed ?? false,
      confirmedAt: input.confirmedAt ?? null,
      operatorApproved: null,
      approvedBy: null,
      status: input.status ?? 'PROPOSED',
      operationKey: input.operationKey,
      createdAt: now,
      updatedAt: now,
    };
    this.recoveryActions.set(action.id, action);
    return { action, duplicate: false };
  }

  async getRecoveryActionByKey(operationKey: string): Promise<RecoveryActionRecord | null> {
    for (const a of this.recoveryActions.values()) {
      if (a.operationKey === operationKey) return a;
    }
    return null;
  }

  async updateRecoveryAction(id: string, patch: Partial<RecoveryActionRecord>): Promise<RecoveryActionRecord> {
    const a = this.recoveryActions.get(id);
    if (!a) throw new Error(`RecoveryAction not found: ${id}`);
    Object.assign(a, patch, { updatedAt: new Date().toISOString() });
    return a;
  }

  async listRecoveryActions(shipmentId?: string): Promise<RecoveryActionRecord[]> {
    const items = shipmentId ? [...this.recoveryActions.values()].filter((a) => a.shipmentId === shipmentId) : [...this.recoveryActions.values()];
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createTmsOperation(
    input: Omit<TmsOperationRecord, 'id' | 'createdAt' | 'updatedAt' | 'awb'>
  ): Promise<{ operation: TmsOperationRecord; duplicate: boolean }> {
    for (const op of this.tmsOperations.values()) {
      if (op.operationKey === input.operationKey) return { operation: op, duplicate: true };
    }
    const now = new Date().toISOString();
    const shipment = this.shipments.get(input.shipmentId);
    const op: TmsOperationRecord = {
      ...input,
      id: genId('tmsop'),
      awb: shipment?.awb,
      createdAt: now,
      updatedAt: now,
    };
    this.tmsOperations.set(op.id, op);
    return { operation: op, duplicate: false };
  }

  async getTmsOperationByKey(operationKey: string): Promise<TmsOperationRecord | null> {
    for (const op of this.tmsOperations.values()) {
      if (op.operationKey === operationKey) return op;
    }
    return null;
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
    const op = this.tmsOperations.get(id);
    if (!op) throw new Error(`TMSOperation not found: ${id}`);
    Object.assign(op, patch, { updatedAt: new Date().toISOString() });
    return op;
  }

  async listTmsOperations(filter?: { status?: TmsOperationStatus; shipmentId?: string; limit?: number }): Promise<TmsOperationRecord[]> {
    let items = [...this.tmsOperations.values()];
    if (filter?.status) items = items.filter((op) => op.status === filter.status);
    if (filter?.shipmentId) items = items.filter((op) => op.shipmentId === filter.shipmentId);
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, filter?.limit ?? 100);
  }

  async checkAndConsumeRateLimit(
    bucketKey: string,
    limitPerMinute: number,
    nowMs = Date.now()
  ): Promise<{ allowed: boolean; count: number; retryAfterMs: number }> {
    const windowMs = 60_000;
    const windowStart = Math.floor(nowMs / windowMs) * windowMs;
    const key = `${bucketKey}:${windowStart}`;
    const current = this.rateLimits.get(key) ?? 0;
    if (current >= limitPerMinute) {
      return { allowed: false, count: current, retryAfterMs: Math.max(250, windowStart + windowMs - nowMs) };
    }
    const next = current + 1;
    this.rateLimits.set(key, next);
    return { allowed: true, count: next, retryAfterMs: 0 };
  }

  async addTimelineEvent(input: Omit<TimelineEventRecord, 'id' | 'createdAt'>): Promise<TimelineEventRecord> {
    const evt: TimelineEventRecord = { ...input, id: genId('evt'), createdAt: new Date().toISOString() };
    this.timelineEvents.push(evt);
    return evt;
  }

  async listTimelineEvents(shipmentId?: string, limit = 100): Promise<TimelineEventRecord[]> {
    const items = shipmentId ? this.timelineEvents.filter((e) => e.shipmentId === shipmentId) : [...this.timelineEvents];
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  async createReminderJob(input: {
    shipmentId: string;
    conversationId: string;
    attemptNumber: number;
    scheduledFor: string;
  }): Promise<{ job: ReminderJobRecord; duplicate: boolean }> {
    for (const r of this.reminderJobs.values()) {
      if (r.conversationId === input.conversationId && r.attemptNumber === input.attemptNumber) {
        return { job: r, duplicate: true };
      }
    }
    const now = new Date().toISOString();
    const job: ReminderJobRecord = {
      id: genId('rem'),
      shipmentId: input.shipmentId,
      conversationId: input.conversationId,
      attemptNumber: input.attemptNumber,
      scheduledFor: input.scheduledFor,
      status: 'SCHEDULED',
      sentAt: null,
      cancelledAt: null,
      cancelReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.reminderJobs.set(job.id, job);
    return { job, duplicate: false };
  }

  async listDueReminders(nowIso: string): Promise<ReminderJobRecord[]> {
    return [...this.reminderJobs.values()].filter((r) => r.status === 'SCHEDULED' && r.scheduledFor <= nowIso);
  }

  async listReminders(filter?: { status?: ReminderStatus; conversationId?: string }): Promise<ReminderJobRecord[]> {
    let items = [...this.reminderJobs.values()];
    if (filter?.status) items = items.filter((r) => r.status === filter.status);
    if (filter?.conversationId) items = items.filter((r) => r.conversationId === filter.conversationId);
    return items.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
  }

  async updateReminderJob(
    id: string,
    patch: Partial<Pick<ReminderJobRecord, 'status' | 'sentAt' | 'cancelledAt' | 'cancelReason'>>
  ): Promise<ReminderJobRecord> {
    const r = this.reminderJobs.get(id);
    if (!r) throw new Error(`ReminderJob not found: ${id}`);
    Object.assign(r, patch, { updatedAt: new Date().toISOString() });
    return r;
  }

  async cancelPendingRemindersForConversation(conversationId: string, status: ReminderStatus, reason: string): Promise<number> {
    let count = 0;
    const now = new Date().toISOString();
    for (const r of this.reminderJobs.values()) {
      if (r.conversationId === conversationId && r.status === 'SCHEDULED') {
        r.status = status;
        r.cancelledAt = now;
        r.cancelReason = reason;
        r.updatedAt = now;
        count += 1;
      }
    }
    return count;
  }

  async createEscalation(input: {
    shipmentId: string;
    conversationId?: string | null;
    reason: string;
    priority: EscalationPriority;
  }): Promise<EscalationRecord> {
    const shipment = this.shipments.get(input.shipmentId);
    const id = genId('esc');
    const now = new Date().toISOString();
    const record: EscalationRecord = {
      id,
      shipmentId: input.shipmentId,
      awb: shipment?.awb,
      brandName: shipment?.brandName,
      conversationId: input.conversationId ?? null,
      assigneeId: null,
      assigneeName: null,
      reason: input.reason,
      priority: input.priority,
      status: 'OPEN',
      resolutionNote: null,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.escalations.set(id, record);
    return record;
  }

  async listEscalations(status?: EscalationStatus): Promise<EscalationRecord[]> {
    let items = [...this.escalations.values()];
    if (status) items = items.filter((e) => e.status === status);
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async updateEscalation(
    id: string,
    patch: Partial<Pick<EscalationRecord, 'status' | 'assigneeId' | 'resolutionNote' | 'resolvedAt'>>
  ): Promise<EscalationRecord> {
    const e = this.escalations.get(id);
    if (!e) throw new Error(`Escalation not found: ${id}`);
    Object.assign(e, patch, { updatedAt: new Date().toISOString() });
    return e;
  }

  async addAuditLog(input: Omit<AuditLogRecord, 'id' | 'createdAt'>): Promise<AuditLogRecord> {
    const log: AuditLogRecord = { ...input, id: genId('aud'), createdAt: new Date().toISOString() };
    this.auditLogs.push(log);
    return log;
  }

  async listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
    return [...this.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  async createEvaluationRun(input: Omit<EvaluationRunRecord, 'id'>): Promise<EvaluationRunRecord> {
    const run: EvaluationRunRecord = { ...input, id: genId('evalrun') };
    this.evaluationRuns.set(run.id, run);
    return run;
  }

  async updateEvaluationRun(id: string, patch: Partial<EvaluationRunRecord>): Promise<EvaluationRunRecord> {
    const run = this.evaluationRuns.get(id);
    if (!run) throw new Error(`EvaluationRun not found: ${id}`);
    Object.assign(run, patch);
    return run;
  }

  async listEvaluationRuns(limit = 20): Promise<EvaluationRunRecord[]> {
    return [...this.evaluationRuns.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
  }

  async addEvaluationResults(results: Array<Omit<EvaluationResultRecord, 'id' | 'createdAt'>>): Promise<void> {
    const now = new Date().toISOString();
    for (const r of results) {
      this.evaluationResults.push({ ...r, id: genId('evalres'), createdAt: now });
    }
  }

  async listEvaluationResults(runId: string, onlyFailed = false): Promise<EvaluationResultRecord[]> {
    return this.evaluationResults
      .filter((r) => r.runId === runId && (!onlyFailed || !r.passed))
      .slice(0, 300);
  }

  async ping(): Promise<{ ok: boolean; latencyMs: number; details: string }> {
    return {
      ok: true,
      latencyMs: 1,
      details: 'Running on local in-memory sandbox store because DATABASE_URL is not configured.',
    };
  }
}
