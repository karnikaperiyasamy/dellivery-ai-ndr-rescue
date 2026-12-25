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
  NdrReason,
  RecoveryActionRecord,
  RecoveryActionType,
  RecoveryOutcome,
  ReminderJobRecord,
  ReminderStatus,
  ShipmentRecord,
  ShipmentStatus,
  StructuredAddress,
  TimelineEventRecord,
  TmsOperationRecord,
  TmsOperationStatus,
} from '../types.js';

export interface ShipmentListQuery {
  search?: string;
  brandId?: string;
  ndrReason?: NdrReason;
  language?: LanguageCode;
  status?: ShipmentStatus;
  recoveryOutcome?: RecoveryOutcome;
  dataSource?: DataSource;
  sortBy?: 'updatedAt' | 'createdAt' | 'awb' | 'status' | 'orderAmountInr';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CreateShipmentInput {
  externalShipmentId?: string | null;
  awb: string;
  brandId: string;
  dataSource: DataSource;
  customerNameMasked: string;
  customerPhoneHash?: string | null;
  orderAmountInr?: number;
  paymentMode?: string;
  attemptCount?: number;
  ndrReason: NdrReason;
  language?: LanguageCode;
  status?: ShipmentStatus;
  recoveryOutcome?: RecoveryOutcome;
  originalAddress?: StructuredAddress | null;
  serviceability?: string;
}

export interface UpdateShipmentInput {
  ndrReason?: NdrReason;
  language?: LanguageCode;
  status?: ShipmentStatus;
  recoveryOutcome?: RecoveryOutcome;
  updatedAddress?: StructuredAddress | null;
  serviceability?: string;
  optedOut?: boolean;
  optedOutAt?: string | null;
  resolvedAt?: string | null;
  lastTmsSyncAt?: string | null;
  attemptCount?: number;
}

export interface AppDataStore {
  readonly backendKind: 'NEON_POSTGRES_PRISMA' | 'LOCAL_SANDBOX_STORE';

  // Brands
  listBrands(): Promise<BrandRecord[]>;
  getBrandById(id: string): Promise<BrandRecord | null>;
  getBrandByNameOrSlug(nameOrSlug: string): Promise<BrandRecord | null>;
  createBrand(name: string, config?: Partial<BrandConfigRecord>): Promise<BrandRecord>;
  updateBrandConfig(brandId: string, patch: Partial<BrandConfigRecord>, updatedBy: string): Promise<BrandRecord>;

  // Shipments & NDRs
  listShipments(query: ShipmentListQuery): Promise<PaginatedResult<ShipmentRecord>>;
  getShipmentById(id: string): Promise<ShipmentRecord | null>;
  getShipmentByAwb(awb: string): Promise<ShipmentRecord | null>;
  createShipment(input: CreateShipmentInput): Promise<ShipmentRecord>;
  updateShipment(id: string, patch: UpdateShipmentInput): Promise<ShipmentRecord>;
  addNdrRecord(input: Omit<NdrEventRecord, 'id' | 'createdAt'>): Promise<NdrEventRecord>;
  listNdrRecords(shipmentId: string): Promise<NdrEventRecord[]>;

  // Conversations & Messages
  listConversations(filter?: { status?: ConversationStatus; dataSource?: DataSource; shipmentId?: string }): Promise<ConversationRecord[]>;
  getConversationById(id: string): Promise<ConversationRecord | null>;
  getLatestConversationByShipment(shipmentId: string): Promise<ConversationRecord | null>;
  createConversation(input: {
    shipmentId: string;
    dataSource: DataSource;
    language: LanguageCode;
    status?: ConversationStatus;
    evalTmsApiKeyHash?: string | null;
  }): Promise<ConversationRecord>;
  updateConversation(
    id: string,
    patch: Partial<
      Pick<
        ConversationRecord,
        'status' | 'language' | 'humanTakeover' | 'takenOverBy' | 'optedOut' | 'pendingActionJson' | 'extractedStateJson' | 'lastMessageAt' | 'closedAt'
      >
    >
  ): Promise<ConversationRecord>;
  addMessage(input: {
    conversationId: string;
    sender: MessageSender;
    text: string;
    maskedText: string;
    language: LanguageCode;
    idempotencyKey?: string | null;
    metadataSafe?: Record<string, unknown> | null;
  }): Promise<{ message: MessageRecord; duplicate: boolean }>;
  listMessages(conversationId: string): Promise<MessageRecord[]>;

  // Decisions
  addDecision(input: Omit<AgentDecisionRecord, 'id' | 'createdAt'>): Promise<AgentDecisionRecord>;
  listDecisions(conversationId?: string, limit?: number): Promise<AgentDecisionRecord[]>;

  // Recovery Actions & TMS Ops
  createRecoveryAction(input: {
    shipmentId: string;
    conversationId?: string | null;
    actionType: RecoveryActionType;
    payload: Record<string, unknown>;
    customerConfirmed?: boolean;
    confirmedAt?: string | null;
    status?: string;
    operationKey: string;
  }): Promise<{ action: RecoveryActionRecord; duplicate: boolean }>;
  getRecoveryActionByKey(operationKey: string): Promise<RecoveryActionRecord | null>;
  updateRecoveryAction(id: string, patch: Partial<RecoveryActionRecord>): Promise<RecoveryActionRecord>;
  listRecoveryActions(shipmentId?: string): Promise<RecoveryActionRecord[]>;

  createTmsOperation(input: Omit<TmsOperationRecord, 'id' | 'createdAt' | 'updatedAt' | 'awb'>): Promise<{ operation: TmsOperationRecord; duplicate: boolean }>;
  getTmsOperationByKey(operationKey: string): Promise<TmsOperationRecord | null>;
  updateTmsOperation(
    id: string,
    patch: Partial<
      Pick<
        TmsOperationRecord,
        'externalRef' | 'endpoint' | 'responseStatus' | 'responseSafe' | 'status' | 'attemptCount' | 'reconciledAt' | 'errorMessageSafe' | 'durationMs'
      >
    >
  ): Promise<TmsOperationRecord>;
  listTmsOperations(filter?: { status?: TmsOperationStatus; shipmentId?: string; limit?: number }): Promise<TmsOperationRecord[]>;

  // Shared rate limiter
  checkAndConsumeRateLimit(bucketKey: string, limitPerMinute: number, nowMs?: number): Promise<{ allowed: boolean; count: number; retryAfterMs: number }>;

  // Timeline
  addTimelineEvent(input: Omit<TimelineEventRecord, 'id' | 'createdAt'>): Promise<TimelineEventRecord>;
  listTimelineEvents(shipmentId?: string, limit?: number): Promise<TimelineEventRecord[]>;

  // Reminders
  createReminderJob(input: {
    shipmentId: string;
    conversationId: string;
    attemptNumber: number;
    scheduledFor: string;
  }): Promise<{ job: ReminderJobRecord; duplicate: boolean }>;
  listDueReminders(nowIso: string): Promise<ReminderJobRecord[]>;
  listReminders(filter?: { status?: ReminderStatus; conversationId?: string }): Promise<ReminderJobRecord[]>;
  updateReminderJob(
    id: string,
    patch: Partial<Pick<ReminderJobRecord, 'status' | 'sentAt' | 'cancelledAt' | 'cancelReason'>>
  ): Promise<ReminderJobRecord>;
  cancelPendingRemindersForConversation(conversationId: string, status: ReminderStatus, reason: string): Promise<number>;

  // Escalations
  createEscalation(input: {
    shipmentId: string;
    conversationId?: string | null;
    reason: string;
    priority: EscalationPriority;
  }): Promise<EscalationRecord>;
  listEscalations(status?: EscalationStatus): Promise<EscalationRecord[]>;
  updateEscalation(id: string, patch: Partial<Pick<EscalationRecord, 'status' | 'assigneeId' | 'resolutionNote' | 'resolvedAt'>>): Promise<EscalationRecord>;

  // Audit logs
  addAuditLog(input: Omit<AuditLogRecord, 'id' | 'createdAt'>): Promise<AuditLogRecord>;
  listAuditLogs(limit?: number): Promise<AuditLogRecord[]>;

  // Evaluation
  createEvaluationRun(input: Omit<EvaluationRunRecord, 'id'>): Promise<EvaluationRunRecord>;
  updateEvaluationRun(id: string, patch: Partial<EvaluationRunRecord>): Promise<EvaluationRunRecord>;
  listEvaluationRuns(limit?: number): Promise<EvaluationRunRecord[]>;
  addEvaluationResults(results: Array<Omit<EvaluationResultRecord, 'id' | 'createdAt'>>): Promise<void>;
  listEvaluationResults(runId: string, onlyFailed?: boolean): Promise<EvaluationResultRecord[]>;

  // Health
  ping(): Promise<{ ok: boolean; latencyMs: number; details: string }>;
}
