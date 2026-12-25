import type { DataSource, NdrReason, RecoveryActionType, StructuredAddress } from '../types.js';

export type TmsWriteActionType =
  | Extract<RecoveryActionType, 'SCHEDULE_REATTEMPT' | 'UPDATE_ADDRESS' | 'CONFIRM_RTO'>
  | 'SWITCH_TO_PREPAID'
  | 'RECORD_OPT_OUT';

export interface TmsTimelineItem {
  at: string;
  event: string;
  detail: string;
}

export interface TmsShipmentSnapshot {
  awb: string;
  externalShipmentId?: string;
  ndrId?: string;
  brandName?: string;
  customerName?: string;
  customerPhone?: string;
  preferredLanguage?: string | null;
  orderAmountInr?: number;
  paymentMode?: string;
  paymentLink?: string | null;
  status: string;
  ndrReason: NdrReason;
  rawReasonText?: string;
  courierRemark?: string;
  attemptCount: number;
  attemptedAt?: string;
  address?: StructuredAddress;
  nextAttempt?: { date: string; slot: string } | null;
  optedOut?: boolean;
  timeline?: TmsTimelineItem[];
  lastActionApplied?: {
    operationKey?: string;
    actionType?: string;
    appliedAt?: string;
  } | null;
  supportsPrepaid?: boolean;
  dataSource: DataSource;
}

export interface TmsActionRequest {
  awb: string;
  operationKey: string;
  actionType: TmsWriteActionType;
  payload: Record<string, unknown>;
}

export interface TmsActionResult {
  ok: boolean;
  statusCode: number;
  externalRef?: string;
  paymentLink?: string | null;
  responseSafe: Record<string, unknown>;
  uncertainOutcome?: boolean; // true on network timeout / lost response / 5xx after send
  retryable?: boolean;
  retryAfterMs?: number;
  errorMessage?: string;
  endpoint: string;
  method: string;
  durationMs: number;
}

export interface TmsPincodeResult {
  pincode: string;
  valid: boolean;
  serviceable: boolean;
  source: 'LIVE_TMS' | 'LOCAL_SANDBOX' | 'UNVERIFIED';
  note: string;
}

export interface TmsProbeResult {
  reachable: boolean;
  configured: boolean;
  mode: 'live' | 'sandbox' | 'unconfigured';
  baseUrl: string;
  statusCode?: number;
  latencyMs: number;
  documentationFound: boolean;
  notes: string;
}

export interface TmsClientAdapter {
  readonly adapterKind: 'LIVE_HTTP_TMS' | 'LOCAL_SANDBOX_TMS';
  lookupShipment(awb: string, apiKeyOverride?: string): Promise<TmsShipmentSnapshot | null>;
  lookupNdrByAwb?(awb: string, apiKeyOverride?: string): Promise<TmsShipmentSnapshot | null>;
  listNdrShipments(params: {
    status?: 'open' | 'closed';
    page?: number;
    pageSize?: number;
    apiKeyOverride?: string;
  }): Promise<{
    items: TmsShipmentSnapshot[];
    page: number;
    nextPage: number | null;
    hasMore: boolean;
  }>;
  checkPincode?(pincode: string, apiKeyOverride?: string): Promise<TmsPincodeResult>;
  executeAction(req: TmsActionRequest, apiKeyOverride?: string): Promise<TmsActionResult>;
  probe(apiKeyOverride?: string): Promise<TmsProbeResult>;
}
