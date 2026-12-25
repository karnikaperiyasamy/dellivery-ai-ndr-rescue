import { getEnv, hasLiveTmsConfigured } from '../env.js';
import { safeLog } from '../security.js';
import type { AppDataStore } from '../store/types.js';
import type { DataSource, RecoveryActionType, TmsOperationRecord } from '../types.js';
import { LiveHttpTmsAdapter } from './http-adapter.js';
import { acquireTmsRateLimit } from './rate-limiter.js';
import { LocalSandboxTmsAdapter } from './sandbox-adapter.js';
import type { TmsClientAdapter, TmsPincodeResult, TmsProbeResult, TmsShipmentSnapshot, TmsWriteActionType } from './types.js';

function backoffMs(attempt: number, retryAfterMs?: number): number {
  if (retryAfterMs !== undefined && retryAfterMs >= 0) {
    return Math.min(8000, retryAfterMs);
  }
  const base = Math.min(2000, 150 * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 80);
  return base + jitter;
}

export interface ExecuteWriteBackInput {
  shipmentId: string;
  awb: string;
  dataSource: DataSource;
  recoveryActionId: string | null;
  operationKey: string;
  actionType: TmsWriteActionType;
  payload: Record<string, unknown>;
  apiKeyOverride?: string;
}

export interface ExecuteWriteBackOutcome {
  ok: boolean;
  duplicate: boolean;
  operation: TmsOperationRecord;
  reconciled: boolean;
  paymentLink?: string | null;
  errorMessage?: string;
}

/**
 * High-level TMS integration service with:
 * - DB-backed shared rate limiting (~30 req/min)
 * - Persistent operation intent log BEFORE sending
 * - Stable idempotent operation keys (never repeats already-succeeded actions)
 * - Exponential backoff + jitter for HTTP 429 / transient 5xx
 * - Lost-response reconciliation (checks current shipment state before retrying)
 */
export class TmsService {
  private liveAdapter = new LiveHttpTmsAdapter();
  private sandboxAdapter: LocalSandboxTmsAdapter;

  constructor(private store: AppDataStore, customAdapter?: TmsClientAdapter) {
    this.sandboxAdapter = (customAdapter as LocalSandboxTmsAdapter) ?? new LocalSandboxTmsAdapter(store);
    if (customAdapter && customAdapter.adapterKind === 'LIVE_HTTP_TMS') {
      this.liveAdapter = customAdapter as LiveHttpTmsAdapter;
    }
  }

  public getActiveAdapter(dataSource: DataSource, apiKeyOverride?: string): TmsClientAdapter {
    const env = getEnv();
    if (dataSource === 'LIVE_TMS' || apiKeyOverride) {
      return this.liveAdapter;
    }
    if (env.TMS_MODE === 'live' && hasLiveTmsConfigured()) {
      return this.liveAdapter;
    }
    return this.sandboxAdapter;
  }

  async lookupShipment(awb: string, dataSource: DataSource = 'DEMO_SANDBOX', apiKeyOverride?: string): Promise<TmsShipmentSnapshot | null> {
    const adapter = this.getActiveAdapter(dataSource, apiKeyOverride);
    const rate = await acquireTmsRateLimit(this.store, `tms:${adapter.adapterKind}`);
    if (!rate.allowed) {
      throw new Error('TMS_LOCAL_RATE_LIMIT: Shared rate limit budget exhausted. Retry shortly.');
    }
    const shp = await adapter.lookupShipment(awb, apiKeyOverride);
    if (shp && adapter.lookupNdrByAwb && (shp.ndrReason === 'OTHER' || !shp.rawReasonText)) {
      try {
        const ndr = await adapter.lookupNdrByAwb(awb, apiKeyOverride);
        if (ndr) {
          return {
            ...shp,
            ndrId: ndr.ndrId ?? shp.ndrId,
            ndrReason: ndr.ndrReason !== 'OTHER' ? ndr.ndrReason : shp.ndrReason,
            rawReasonText: ndr.rawReasonText ?? shp.rawReasonText,
            courierRemark: ndr.courierRemark ?? shp.courierRemark,
            customerName: ndr.customerName ?? shp.customerName,
            preferredLanguage: ndr.preferredLanguage ?? shp.preferredLanguage,
            attemptCount: ndr.attemptCount || shp.attemptCount,
          };
        }
      } catch {
        // Keep shipment snapshot even if /v1/ndr lookup fails
      }
    }
    return shp;
  }

  async checkPincode(pincode: string, dataSource: DataSource = 'DEMO_SANDBOX', apiKeyOverride?: string): Promise<TmsPincodeResult> {
    const adapter = this.getActiveAdapter(dataSource, apiKeyOverride);
    if (!adapter.checkPincode) {
      return {
        pincode,
        valid: /^[1-9]\d{5}$/.test(pincode.trim()),
        serviceable: false,
        source: 'UNVERIFIED',
        note: 'Serviceability adapter unavailable.',
      };
    }
    const rate = await acquireTmsRateLimit(this.store, `tms:${adapter.adapterKind}`);
    if (!rate.allowed) {
      return {
        pincode,
        valid: /^[1-9]\d{5}$/.test(pincode.trim()),
        serviceable: false,
        source: 'UNVERIFIED',
        note: 'Rate limit reached during pincode check.',
      };
    }
    return adapter.checkPincode(pincode, apiKeyOverride);
  }

  async executeIdempotentWriteBack(input: ExecuteWriteBackInput): Promise<ExecuteWriteBackOutcome> {
    // 1. Check if this stable operationKey already succeeded or reconciled
    const existing = await this.store.getTmsOperationByKey(input.operationKey);
    if (
      existing &&
      (existing.status === 'SUCCEEDED' || existing.status === 'RECONCILED_SUCCESS' || existing.status === 'SKIPPED_DUPLICATE')
    ) {
      await this.store.addTimelineEvent({
        shipmentId: input.shipmentId,
        eventType: 'TMS_DUPLICATE_PREVENTED',
        actor: 'tms_service',
        status: 'INFO',
        summary: `Skipped duplicate TMS write-back (${input.actionType}) for key ${input.operationKey}.`,
        metadataSafe: { operationKey: input.operationKey, priorStatus: existing.status },
      });
      return { ok: true, duplicate: true, operation: existing, reconciled: false };
    }

    const adapter = this.getActiveAdapter(input.dataSource, input.apiKeyOverride);

    // 2. Persist intended operation BEFORE making external write
    let operation: TmsOperationRecord;
    if (existing) {
      operation = existing;
    } else {
      const created = await this.store.createTmsOperation({
        operationKey: input.operationKey,
        externalRef: null,
        shipmentId: input.shipmentId,
        recoveryActionId: input.recoveryActionId,
        dataSource: adapter.adapterKind === 'LIVE_HTTP_TMS' ? input.dataSource : 'DEMO_SANDBOX',
        operationType: input.actionType,
        endpoint: adapter.adapterKind === 'LIVE_HTTP_TMS' ? getEnv().TMS_UPDATE_ACTION_PATH.replace('{awb}', input.awb) : `sandbox://local/${input.awb}/ndr-action`,
        method: 'POST',
        requestPayload: input.payload,
        responseStatus: null,
        responseSafe: null,
        status: 'PENDING',
        attemptCount: 0,
        reconciledAt: null,
        errorMessageSafe: null,
        durationMs: null,
      });
      operation = created.operation;
    }

    const maxRetries = getEnv().TMS_MAX_RETRIES;
    let lastError: string | undefined;

    for (let attempt = 1; attempt <= Math.max(1, maxRetries + 1); attempt++) {
      // 3. Before any retry on an uncertain prior attempt, reconcile state via GET lookup
      if (attempt > 1 || operation.status === 'RECONCILE_REQUIRED' || operation.status === 'IN_PROGRESS') {
        const reconciled = await this.reconcileOperation(operation, adapter, input.apiKeyOverride);
        operation = reconciled.operation;
        if (reconciled.applied) {
          return { ok: true, duplicate: false, operation, reconciled: true };
        }
      }

      // 4. Consume shared DB-backed rate limit
      const rate = await acquireTmsRateLimit(this.store, `tms:${adapter.adapterKind}`);
      if (!rate.allowed) {
        lastError = 'Shared TMS rate limit reached (30 req/min).';
        operation = await this.store.updateTmsOperation(operation.id, {
          status: 'FAILED',
          attemptCount: attempt,
          errorMessageSafe: lastError,
        });
        break;
      }

      operation = await this.store.updateTmsOperation(operation.id, {
        status: 'IN_PROGRESS',
        attemptCount: attempt,
      });

      const res = await adapter.executeAction(
        {
          awb: input.awb,
          operationKey: input.operationKey,
          actionType: input.actionType,
          payload: input.payload,
        },
        input.apiKeyOverride
      );

      if (res.ok) {
        operation = await this.store.updateTmsOperation(operation.id, {
          status: 'SUCCEEDED',
          externalRef: res.externalRef ?? null,
          responseStatus: res.statusCode,
          responseSafe: res.responseSafe,
          durationMs: res.durationMs,
          errorMessageSafe: null,
          endpoint: res.endpoint,
        });
        await this.store.addTimelineEvent({
          shipmentId: input.shipmentId,
          eventType: 'TMS_ACTION_SUCCEEDED',
          actor: adapter.adapterKind === 'LIVE_HTTP_TMS' ? 'tms_live' : 'tms_sandbox',
          status: 'SUCCESS',
          summary: `TMS ${input.actionType} succeeded (${adapter.adapterKind}).`,
          metadataSafe: { operationKey: input.operationKey, statusCode: res.statusCode, simulated: adapter.adapterKind !== 'LIVE_HTTP_TMS' },
        });
        return { ok: true, duplicate: false, operation, reconciled: false, paymentLink: res.paymentLink };
      }

      lastError = res.errorMessage;
      const retryAfter = res.retryAfterMs;

      // 5. Handle uncertain outcome (timeout / lost response / 5xx) via immediate reconciliation
      if (res.uncertainOutcome) {
        operation = await this.store.updateTmsOperation(operation.id, {
          status: 'RECONCILE_REQUIRED',
          responseStatus: res.statusCode || null,
          responseSafe: res.responseSafe,
          durationMs: res.durationMs,
          errorMessageSafe: res.errorMessage ?? 'Uncertain outcome — reconciliation required.',
          endpoint: res.endpoint,
        });

        const rec = await this.reconcileOperation(operation, adapter, input.apiKeyOverride);
        operation = rec.operation;
        if (rec.applied) {
          return { ok: true, duplicate: false, operation, reconciled: true };
        }
        // If not applied and retryable, continue loop with exponential backoff
        if (!res.retryable || attempt > maxRetries) {
          break;
        }
      } else if (!res.retryable || attempt > maxRetries) {
        operation = await this.store.updateTmsOperation(operation.id, {
          status: 'FAILED',
          responseStatus: res.statusCode || null,
          responseSafe: res.responseSafe,
          durationMs: res.durationMs,
          errorMessageSafe: res.errorMessage ?? 'TMS operation failed.',
          endpoint: res.endpoint,
        });
        break;
      }

      await new Promise((r) => setTimeout(r, backoffMs(attempt, retryAfter)));
    }

    await this.store.addTimelineEvent({
      shipmentId: input.shipmentId,
      eventType: 'TMS_ACTION_FAILED',
      actor: adapter.adapterKind === 'LIVE_HTTP_TMS' ? 'tms_live' : 'tms_sandbox',
      status: 'ERROR',
      summary: `TMS ${input.actionType} did not complete: ${lastError ?? 'Unknown error'}.`,
      metadataSafe: { operationKey: input.operationKey, status: operation.status },
    });

    safeLog('warn', 'tms_writeback_failed', {
      awb: input.awb,
      operationKey: input.operationKey,
      status: operation.status,
      error: lastError,
    });

    return { ok: false, duplicate: false, operation, reconciled: false, errorMessage: lastError };
  }

  async reconcileOperation(
    operation: TmsOperationRecord,
    adapter?: TmsClientAdapter,
    apiKeyOverride?: string
  ): Promise<{ applied: boolean; operation: TmsOperationRecord }> {
    const activeAdapter = adapter ?? this.getActiveAdapter(operation.dataSource, apiKeyOverride);
    const shipment = await this.store.getShipmentById(operation.shipmentId);
    if (!shipment) {
      return { applied: false, operation };
    }

    try {
      const remote = await activeAdapter.lookupShipment(shipment.awb, apiKeyOverride);
      const now = new Date().toISOString();
      const opPayload = (operation.requestPayload ?? {}) as Record<string, unknown>;
      const expectedAddr = (opPayload.address as Record<string, unknown> | undefined) ?? opPayload;
      const expectedPin = expectedAddr.pincode ? String(expectedAddr.pincode).trim() : '';
      const expectedLine1 = expectedAddr.line1 ? String(expectedAddr.line1).trim().toLowerCase() : '';
      const remoteLine1 = [remote?.address?.houseNumber, remote?.address?.street].filter(Boolean).join(' ').trim().toLowerCase();
      const addressMatches =
        Boolean(expectedPin) &&
        remote?.address?.pincode === expectedPin &&
        (!expectedLine1 || !remoteLine1 || remoteLine1.includes(expectedLine1.slice(0, 8)));

      const liveStateMatches =
        activeAdapter.adapterKind === 'LIVE_HTTP_TMS' &&
        remote !== null &&
        ((operation.operationType === 'SCHEDULE_REATTEMPT' &&
          remote.nextAttempt?.date === String(opPayload.date ?? opPayload.preferredDate ?? '') &&
          remote.nextAttempt?.slot === String(opPayload.slot ?? opPayload.preferredSlot ?? '')) ||
          (operation.operationType === 'UPDATE_ADDRESS' && addressMatches) ||
          (operation.operationType === 'SWITCH_TO_PREPAID' &&
            (remote.paymentMode === 'PREPAID_PENDING' || remote.paymentMode === 'PREPAID')) ||
          (operation.operationType === 'RECORD_OPT_OUT' && remote.optedOut === true) ||
          (operation.operationType === 'CONFIRM_RTO' && /rto/i.test(remote.status)));

      if (
        (remote?.lastActionApplied?.operationKey && remote.lastActionApplied.operationKey === operation.operationKey) ||
        Boolean(liveStateMatches)
      ) {
        const updated = await this.store.updateTmsOperation(operation.id, {
          status: 'RECONCILED_SUCCESS',
          reconciledAt: now,
          errorMessageSafe: null,
          responseSafe: {
            ...(operation.responseSafe ?? {}),
            reconciledVia: 'GET_SHIPMENT_LOOKUP',
            remoteAction: remote?.lastActionApplied ?? null,
          },
        });
        await this.store.addTimelineEvent({
          shipmentId: operation.shipmentId,
          eventType: 'TMS_RECONCILED',
          actor: 'tms_service',
          status: 'SUCCESS',
          summary: `Reconciled uncertain TMS write (${operation.operationType}) — confirmed applied remotely; duplicate write prevented.`,
          metadataSafe: { operationKey: operation.operationKey },
        });
        return { applied: true, operation: updated };
      }

      const updated = await this.store.updateTmsOperation(operation.id, {
        status: 'RECONCILED_NOT_APPLIED',
        reconciledAt: now,
      });
      return { applied: false, operation: updated };
    } catch (err) {
      safeLog('warn', 'tms_reconcile_failed', {
        operationKey: operation.operationKey,
        error: err instanceof Error ? err.message : String(err),
      });
      return { applied: false, operation };
    }
  }

  async reconcileAllPending(): Promise<{ checked: number; reconciled: number; stillPending: number }> {
    const ops = await this.store.listTmsOperations({ status: 'RECONCILE_REQUIRED', limit: 50 });
    let reconciled = 0;
    for (const op of ops) {
      const res = await this.reconcileOperation(op);
      if (res.applied) reconciled += 1;
    }
    return {
      checked: ops.length,
      reconciled,
      stillPending: ops.length - reconciled,
    };
  }

  async probeLive(): Promise<TmsProbeResult> {
    return this.liveAdapter.probe();
  }
}
