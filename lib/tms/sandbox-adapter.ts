import type { AppDataStore } from '../store/types.js';
import type {
  TmsActionRequest,
  TmsActionResult,
  TmsClientAdapter,
  TmsPincodeResult,
  TmsProbeResult,
  TmsShipmentSnapshot,
} from './types.js';

export interface SandboxFaultConfig {
  failWith500Count?: number;
  failWith429Count?: number;
  dropResponseAfterApply?: boolean;
}

const KNOWN_UNSERVICEABLE_PINS = new Set(['999999', '111111', '888888', '799999']);

/**
 * Local Sandbox TMS Adapter for DEMO_SANDBOX workflows and fault-injection tests.
 * Clearly marks responses as simulated (`simulated: true`, `dataSource: 'DEMO_SANDBOX'`).
 */
export class LocalSandboxTmsAdapter implements TmsClientAdapter {
  public readonly adapterKind = 'LOCAL_SANDBOX_TMS' as const;
  private appliedOps = new Map<string, { awb: string; actionType: string; appliedAt: string }>();
  private faults: SandboxFaultConfig;

  constructor(private store: AppDataStore, faults: SandboxFaultConfig = {}) {
    this.faults = { ...faults };
  }

  public setFaults(faults: SandboxFaultConfig): void {
    this.faults = { ...faults };
  }

  public getAppliedOpsCount(): number {
    return this.appliedOps.size;
  }

  async lookupShipment(awb: string): Promise<TmsShipmentSnapshot | null> {
    const existing = await this.store.getShipmentByAwb(awb);
    if (!existing) return null;
    const applied = [...this.appliedOps.entries()].reverse().find(([, v]) => v.awb === awb);
    return {
      awb: existing.awb,
      externalShipmentId: existing.externalShipmentId ?? existing.id,
      brandName: existing.brandName,
      customerName: existing.customerNameMasked,
      orderAmountInr: existing.orderAmountInr,
      paymentMode: existing.paymentMode,
      status: existing.status,
      ndrReason: existing.ndrReason,
      attemptCount: existing.attemptCount,
      address: existing.updatedAddress ?? existing.originalAddress ?? undefined,
      optedOut: existing.optedOut,
      lastActionApplied: applied
        ? { operationKey: applied[0], actionType: applied[1].actionType, appliedAt: applied[1].appliedAt }
        : null,
      supportsPrepaid: true,
      dataSource: existing.dataSource,
    };
  }

  async listNdrShipments(params: { status?: 'open' | 'closed'; page?: number; pageSize?: number }): Promise<{
    items: TmsShipmentSnapshot[];
    page: number;
    nextPage: number | null;
    hasMore: boolean;
  }> {
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 20;
    const res = await this.store.listShipments({ page, pageSize, dataSource: 'DEMO_SANDBOX' });
    const hasMore = page < res.totalPages;
    return {
      items: res.items.map((s) => ({
        awb: s.awb,
        externalShipmentId: s.id,
        brandName: s.brandName,
        customerName: s.customerNameMasked,
        orderAmountInr: s.orderAmountInr,
        paymentMode: s.paymentMode,
        status: s.status,
        ndrReason: s.ndrReason,
        attemptCount: s.attemptCount,
        address: s.originalAddress ?? undefined,
        optedOut: s.optedOut,
        supportsPrepaid: true,
        dataSource: s.dataSource,
      })),
      page,
      nextPage: hasMore ? page + 1 : null,
      hasMore,
    };
  }

  async checkPincode(pincode: string): Promise<TmsPincodeResult> {
    const clean = pincode.trim();
    const valid = /^[1-9]\d{5}$/.test(clean);
    if (!valid) {
      return {
        pincode: clean,
        valid: false,
        serviceable: false,
        source: 'LOCAL_SANDBOX',
        note: 'Invalid 6-digit Indian PIN code.',
      };
    }
    const serviceable = !KNOWN_UNSERVICEABLE_PINS.has(clean);
    return {
      pincode: clean,
      valid: true,
      serviceable,
      source: 'LOCAL_SANDBOX',
      note: serviceable
        ? 'Simulated serviceable in LOCAL_SANDBOX (not live TMS).'
        : 'Simulated unserviceable in LOCAL_SANDBOX.',
    };
  }

  async executeAction(req: TmsActionRequest): Promise<TmsActionResult> {
    const started = Date.now();
    const endpoint = `sandbox://local/v1/shipments/${encodeURIComponent(req.awb)}/${req.actionType.toLowerCase()}`;

    if ((this.faults.failWith429Count ?? 0) > 0) {
      this.faults.failWith429Count = (this.faults.failWith429Count ?? 1) - 1;
      return {
        ok: false,
        statusCode: 429,
        responseSafe: { simulated: true, injectedFault: 'HTTP_429' },
        retryable: true,
        retryAfterMs: 120,
        uncertainOutcome: false,
        errorMessage: 'Simulated HTTP 429 Too Many Requests',
        endpoint,
        method: 'POST',
        durationMs: Date.now() - started,
      };
    }

    if ((this.faults.failWith500Count ?? 0) > 0) {
      this.faults.failWith500Count = (this.faults.failWith500Count ?? 1) - 1;
      return {
        ok: false,
        statusCode: 500,
        responseSafe: { simulated: true, injectedFault: 'HTTP_500' },
        retryable: true,
        uncertainOutcome: true,
        errorMessage: 'Simulated HTTP 500 Internal Server Error',
        endpoint,
        method: 'POST',
        durationMs: Date.now() - started,
      };
    }

    if (!this.appliedOps.has(req.operationKey)) {
      this.appliedOps.set(req.operationKey, {
        awb: req.awb,
        actionType: req.actionType,
        appliedAt: new Date().toISOString(),
      });
    }

    if (this.faults.dropResponseAfterApply) {
      this.faults.dropResponseAfterApply = false;
      return {
        ok: false,
        statusCode: 0,
        responseSafe: { simulated: true, injectedFault: 'LOST_RESPONSE_AFTER_APPLY' },
        uncertainOutcome: true,
        retryable: false,
        errorMessage: 'Simulated lost TMS response after write succeeded.',
        endpoint,
        method: 'POST',
        durationMs: Date.now() - started,
      };
    }

    const paymentLink = req.actionType === 'SWITCH_TO_PREPAID' ? `https://pay.dellivery.example/${req.awb}` : null;
    return {
      ok: true,
      statusCode: 200,
      externalRef: `SBX-${req.operationKey.slice(0, 12)}`,
      paymentLink,
      responseSafe: {
        simulated: true,
        note: 'Executed in local DEMO_SANDBOX adapter (not live TMS).',
        operationKey: req.operationKey,
        hasPaymentLink: Boolean(paymentLink),
      },
      endpoint,
      method: 'POST',
      durationMs: Date.now() - started,
    };
  }

  async probe(): Promise<TmsProbeResult> {
    return {
      reachable: true,
      configured: false,
      mode: 'sandbox',
      baseUrl: 'sandbox://local',
      statusCode: 200,
      latencyMs: 1,
      documentationFound: false,
      notes: 'Running on local DEMO_SANDBOX adapter.',
    };
  }
}
