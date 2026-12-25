export type DataSource = 'LIVE_TMS' | 'DEMO_SANDBOX' | 'EVAL_API';
export type RoleName = 'ADMIN' | 'OPS_MANAGER' | 'AGENT_OPERATOR' | 'VIEWER';
export type LanguageCode = 'EN' | 'HI' | 'HINGLISH' | 'TA';

export type NdrReason =
  | 'CUSTOMER_UNAVAILABLE'
  | 'WRONG_ADDRESS'
  | 'ORDER_NOT_PLACED'
  | 'DELIVERY_REFUSED'
  | 'SLOT_REQUESTED'
  | 'CUSTOMER_UNREACHABLE'
  | 'OTHER';

export type ShipmentStatus =
  | 'NDR_OPEN'
  | 'CONTACTING'
  | 'PENDING_CONFIRMATION'
  | 'REATTEMPT_SCHEDULED'
  | 'ADDRESS_UPDATED'
  | 'RTO_CONFIRMED'
  | 'ESCALATED'
  | 'CLOSED_NO_RESPONSE'
  | 'OPTED_OUT';

export type ConversationStatus =
  | 'OPEN'
  | 'AWAITING_CUSTOMER'
  | 'AWAITING_CONFIRMATION'
  | 'HUMAN_TAKEOVER'
  | 'ESCALATED'
  | 'RESOLVED'
  | 'CLOSED'
  | 'OPTED_OUT';

export type MessageSender = 'CUSTOMER' | 'AI_AGENT' | 'HUMAN_OPERATOR' | 'SYSTEM';

export type RecoveryOutcome =
  | 'PENDING'
  | 'REATTEMPT_SCHEDULED'
  | 'ADDRESS_UPDATED'
  | 'RTO_CONFIRMED'
  | 'ESCALATED'
  | 'NO_RESPONSE'
  | 'OPTED_OUT'
  | 'FAILED';

export type RecoveryActionType =
  | 'SCHEDULE_REATTEMPT'
  | 'UPDATE_ADDRESS'
  | 'CONFIRM_RTO'
  | 'OFFER_PREPAID'
  | 'ESCALATE_HUMAN'
  | 'SEND_REMINDER'
  | 'RECORD_OPT_OUT';

export type TmsOperationStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'RECONCILE_REQUIRED'
  | 'RECONCILED_SUCCESS'
  | 'RECONCILED_NOT_APPLIED'
  | 'SKIPPED_DUPLICATE';

export type ReminderStatus =
  | 'SCHEDULED'
  | 'SENT'
  | 'CANCELLED_OPT_OUT'
  | 'CANCELLED_RESOLVED'
  | 'CANCELLED_POLICY'
  | 'FAILED';

export type EscalationStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'DISMISSED';
export type EscalationPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface StructuredAddress {
  houseNumber?: string;
  street?: string;
  area?: string;
  city?: string;
  state?: string;
  pincode?: string;
  landmark?: string;
}

export interface PendingActionState {
  actionType: RecoveryActionType;
  summary: string;
  payload: Record<string, unknown>;
  proposedAt: string;
  serviceability?: 'VERIFIED_SERVICEABLE' | 'UNSERVICEABLE' | 'UNVERIFIED';
}

export interface ExtractedConversationState {
  ndrReason?: NdrReason;
  preferredDate?: string; // YYYY-MM-DD
  preferredSlot?: string; // e.g., "10:00-13:00", "afternoon", "evening"
  address?: StructuredAddress;
  orderRecognized?: 'YES' | 'HOUSEHOLD_MEMBER' | 'NO' | 'UNSURE';
  wantsPrepaid?: boolean;
  refusalConfirmed?: boolean;
  optOutRequested?: boolean;
  abuseCount?: number;
  unansweredCount?: number;
}

export interface BrandRecord {
  id: string;
  externalId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  configuration: BrandConfigRecord;
}

export interface BrandConfigRecord {
  id: string;
  brandId: string;
  allowedLanguages: LanguageCode[];
  communicationTone: string;
  allowedActions: RecoveryActionType[];
  maxReminders: number;
  reminderDelayMinutes: number;
  escalationThreshold: number;
  allowPrepaidOffer: boolean;
  tmsSupportsPrepaid: boolean;
  rtoCostEstimateInr: number;
  customGreetingNote: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface ShipmentRecord {
  id: string;
  externalShipmentId: string | null;
  awb: string;
  brandId: string;
  brandName?: string;
  dataSource: DataSource;
  customerNameMasked: string;
  customerPhoneHash: string | null;
  orderAmountInr: number;
  paymentMode: string;
  attemptCount: number;
  ndrReason: NdrReason;
  language: LanguageCode;
  status: ShipmentStatus;
  recoveryOutcome: RecoveryOutcome;
  originalAddress: StructuredAddress | null;
  updatedAddress: StructuredAddress | null;
  serviceability: string;
  optedOut: boolean;
  optedOutAt: string | null;
  resolvedAt: string | null;
  lastTmsSyncAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NdrEventRecord {
  id: string;
  externalNdrId: string | null;
  shipmentId: string;
  dataSource: DataSource;
  reason: NdrReason;
  rawReasonText: string | null;
  attemptNumber: number;
  failedAt: string;
  courierRemark: string | null;
  rawPayloadSafe: Record<string, unknown> | null;
  createdAt: string;
}

export interface ConversationRecord {
  id: string;
  shipmentId: string;
  awb?: string;
  brandName?: string;
  dataSource: DataSource;
  status: ConversationStatus;
  language: LanguageCode;
  humanTakeover: boolean;
  takenOverBy: string | null;
  optedOut: boolean;
  pendingActionJson: PendingActionState | null;
  extractedStateJson: ExtractedConversationState | null;
  lastMessageAt: string;
  closedAt: string | null;
  evalTmsApiKeyHash: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  sender: MessageSender;
  text: string;
  maskedText: string;
  language: LanguageCode;
  idempotencyKey: string | null;
  metadataSafe: Record<string, unknown> | null;
  createdAt: string;
}

export interface AgentDecisionRecord {
  id: string;
  conversationId: string;
  provider: string;
  model: string | null;
  usedFallback: boolean;
  detectedLanguage: LanguageCode;
  detectedIntent: string;
  classifiedReason: NdrReason;
  confidence: number;
  extractedData: Record<string, unknown>;
  missingFields: string[];
  proposedAction: string | null;
  validationPassed: boolean;
  validationNotes: string[];
  requiresConfirm: boolean;
  customerConfirmed: boolean;
  escalate: boolean;
  escalationReason: string | null;
  reasoningSummary: string;
  latencyMs: number;
  createdAt: string;
}

export interface RecoveryActionRecord {
  id: string;
  shipmentId: string;
  conversationId: string | null;
  actionType: RecoveryActionType;
  payload: Record<string, unknown>;
  customerConfirmed: boolean;
  confirmedAt: string | null;
  operatorApproved: boolean | null;
  approvedBy: string | null;
  status: string;
  operationKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface TmsOperationRecord {
  id: string;
  operationKey: string;
  externalRef: string | null;
  shipmentId: string;
  awb?: string;
  recoveryActionId: string | null;
  dataSource: DataSource;
  operationType: string;
  endpoint: string;
  method: string;
  requestPayload: Record<string, unknown> | null;
  responseStatus: number | null;
  responseSafe: Record<string, unknown> | null;
  status: TmsOperationStatus;
  attemptCount: number;
  reconciledAt: string | null;
  errorMessageSafe: string | null;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineEventRecord {
  id: string;
  shipmentId: string;
  eventType: string;
  actor: string;
  status: string;
  summary: string;
  metadataSafe: Record<string, unknown> | null;
  createdAt: string;
}

export interface ReminderJobRecord {
  id: string;
  shipmentId: string;
  conversationId: string;
  attemptNumber: number;
  scheduledFor: string;
  status: ReminderStatus;
  sentAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EscalationRecord {
  id: string;
  shipmentId: string;
  awb?: string;
  brandName?: string;
  conversationId: string | null;
  assigneeId: string | null;
  assigneeName?: string | null;
  reason: string;
  priority: EscalationPriority;
  status: EscalationStatus;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorUserId: string | null;
  actorLabel: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadataSafe: Record<string, unknown> | null;
  ipHash: string | null;
  createdAt: string;
}

export interface EvaluationRunRecord {
  id: string;
  datasetLabel: string;
  provider: string;
  model: string | null;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  metricsByMetric: Record<string, { passed: number; total: number; accuracy: number }>;
  startedAt: string;
  completedAt: string | null;
}

export interface EvaluationResultRecord {
  id: string;
  runId: string;
  caseId: string;
  language: LanguageCode;
  ndrReasonExpected: NdrReason;
  ndrReasonPredicted: NdrReason;
  intentExpected: string;
  intentPredicted: string;
  passed: boolean;
  checks: Record<string, boolean>;
  failureReasons: string[];
  sampleInputSafe: string;
  sampleOutputSafe: string;
  latencyMs: number;
  createdAt: string;
}
