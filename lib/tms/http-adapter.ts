import { getEnv } from '../env.js';
import { safeLog } from '../security.js';
import type { NdrReason, StructuredAddress } from '../types.js';
import type {
  TmsActionRequest,
  TmsActionResult,
  TmsClientAdapter,
  TmsPincodeResult,
  TmsProbeResult,
  TmsShipmentSnapshot,
  TmsTimelineItem,
} from './types.js';

export function mapRawNdrReason(raw?: string, courierRemark?: string): NdrReason {
  const s = `${raw || ''} ${courierRemark || ''}`.toLowerCase();
  if (/not\s*ordered|never\s*ordered|did\s*not\s*order|not\s*placed|fake/.test(s)) return 'ORDER_NOT_PLACED';
  if (/refus|reject|cancel|denied|not\s*want/.test(s)) return 'DELIVERY_REFUSED';
  if (/address|wrong|incomplete|incorrect|house\s*no|pincode|not\s*found/.test(s)) return 'WRONG_ADDRESS';
  if (/future|slot|reschedule|come\s*later|different\s*time|later\s*date/.test(s)) return 'SLOT_REQUESTED';
  if (/not\s*reachable|unreachable|switch|no\s*answer|missed/.test(s)) return 'CUSTOMER_UNREACHABLE';
  if (/unavailable|not\s*home|absent|locked|out\s*of\s*station/.test(s)) return 'CUSTOMER_UNAVAILABLE';
  if (/cod_not_ready|cash/.test(s)) return 'OTHER';
  return 'OTHER';
}

function normalizeAddress(addrRaw: unknown): StructuredAddress | undefined {
  if (!addrRaw || typeof addrRaw !== 'object') return undefined;
  const a = addrRaw as Record<string, unknown>;
  return {
    houseNumber: a.line1 ? String(a.line1) : a.houseNumber ? String(a.houseNumber) : a.house_no ? String(a.house_no) : undefined,
    street: a.line2 ? String(a.line2) : a.street ? String(a.street) : undefined,
    area: a.area ? String(a.area) : a.locality ? String(a.locality) : undefined,
    city: a.city ? String(a.city) : undefined,
    state: a.state ? String(a.state) : undefined,
    pincode: a.pincode ? String(a.pincode) : a.pin ? String(a.pin) : undefined,
    landmark: a.landmark ? String(a.landmark) : undefined,
  };
}

function normalizeSnapshot(raw: Record<string, unknown>, fallbackAwb: string): TmsShipmentSnapshot {
  const customer = (raw.customer ?? null) as Record<string, unknown> | null;
  const timelineRaw = Array.isArray(raw.timeline) ? (raw.timeline as Array<Record<string, unknown>>) : [];
  const timeline: TmsTimelineItem[] = timelineRaw.map((t) => ({
    at: String(t.at ?? t.timestamp ?? ''),
    event: String(t.event ?? t.type ?? ''),
    detail: String(t.detail ?? ''),
  }));

  const failedEvent = timeline.find((t) => t.event === 'DELIVERY_FAILED');
  const rawReason = String(raw.reason_code ?? raw.ndr_reason ?? raw.ndrReason ?? raw.reason ?? failedEvent?.detail ?? '');
  const courierRemark = raw.courier_remark ? String(raw.courier_remark) : undefined;
  const nextAttemptRaw = (raw.next_attempt ?? null) as Record<string, unknown> | null;

  return {
    awb: String(raw.awb ?? raw.waybill ?? fallbackAwb),
    externalShipmentId: raw.ndr_id ? String(raw.ndr_id) : raw.id ? String(raw.id) : undefined,
    ndrId: raw.ndr_id ? String(raw.ndr_id) : undefined,
    brandName: raw.brand ? String(raw.brand) : raw.brand_name ? String(raw.brand_name) : undefined,
    customerName: customer?.name ? String(customer.name) : raw.customer_name ? String(raw.customer_name) : undefined,
    customerPhone: customer?.phone ? String(customer.phone) : raw.customer_phone ? String(raw.customer_phone) : undefined,
    preferredLanguage: customer?.preferred_language ? String(customer.preferred_language) : null,
    orderAmountInr: Number(raw.cod_amount ?? raw.order_amount ?? raw.amount ?? 0) || 0,
    paymentMode: String(raw.payment_mode ?? raw.paymentMode ?? 'COD'),
    paymentLink: raw.payment_link ? String(raw.payment_link) : null,
    status: String(raw.status ?? 'NDR'),
    ndrReason: mapRawNdrReason(rawReason, courierRemark),
    rawReasonText: rawReason || undefined,
    courierRemark,
    attemptCount: Number(raw.attempt_no ?? raw.attempt_count ?? raw.attemptCount ?? 1) || 1,
    attemptedAt: raw.attempted_at ? String(raw.attempted_at) : undefined,
    address: normalizeAddress(raw.address ?? raw.shipping_address),
    nextAttempt: nextAttemptRaw?.date ? { date: String(nextAttemptRaw.date), slot: String(nextAttemptRaw.slot ?? '') } : null,
    optedOut: Boolean(raw.opted_out ?? false),
    timeline,
    lastActionApplied: null,
    // Official Dellivery TMS supports POST /v1/shipments/{awb}/payment-mode!
    supportsPrepaid: true,
    dataSource: 'LIVE_TMS',
  };
}

function parseRetryAfterMs(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const secs = Number(headerVal);
  if (!Number.isNaN(secs) && secs >= 0) return Math.min(30_000, Math.round(secs * 1000));
  const dt = Date.parse(headerVal);
  if (!Number.isNaN(dt)) return Math.min(30_000, Math.max(0, dt - Date.now()));
  return undefined;
}

/**
 * Official Dellivery TMS API v1 client (https://d2fx6o52qv8n2b.cloudfront.net).
 * - Auth: `Authorization: Bearer <key>`
 * - Writes send `Idempotency-Key` header
 * - Honors `Retry-After` on HTTP 429
 * - Maps all 5 documented write endpoints:
 *   /reattempt, /address, /payment-mode, /rto, /opt-out
 */
export class LiveHttpTmsAdapter implements TmsClientAdapter {
  public readonly adapterKind = 'LIVE_HTTP_TMS' as const;

  private baseUrl(): string {
    return getEnv().TMS_BASE_URL.replace(/\/+$/, '');
  }

  private buildHeaders(apiKey?: string, idempotencyKey?: string): Record<string, string> {
    const env = getEnv();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    const key = apiKey || env.TMS_API_KEY;
    if (key) {
      headers['Authorization'] = key.startsWith('Bearer ') ? key : `Bearer ${key}`;
    }
    if (idempotencyKey) {
      headers['Idempotency-Key'] = idempotencyKey;
    }
    return headers;
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), getEnv().TMS_TIMEOUT_MS);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async lookupShipment(awb: string, apiKeyOverride?: string): Promise<TmsShipmentSnapshot | null> {
    const path = `/v1/shipments/${encodeURIComponent(awb.trim())}`;
    const res = await this.fetchWithTimeout(`${this.baseUrl()}${path}`, {
      method: 'GET',
      headers: this.buildHeaders(apiKeyOverride),
    });

    if (res.status === 404) return null;
    if (res.status === 401 || res.status === 403) {
      throw new Error(`TMS_AUTH_ERROR: HTTP ${res.status}`);
    }
    if (res.status === 429) {
      const waitMs = parseRetryAfterMs(res.headers.get('retry-after')) ?? 2000;
      throw new Error(`TMS_RATE_LIMITED: HTTP 429 (retry after ${waitMs}ms)`);
    }
    if (!res.ok) {
      throw new Error(`TMS_LOOKUP_FAILED: HTTP ${res.status}`);
    }
    const body = (await res.json()) as Record<string, unknown>;
    return normalizeSnapshot(body, awb);
  }

  async lookupNdrByAwb(awb: string, apiKeyOverride?: string): Promise<TmsShipmentSnapshot | null> {
    const url = new URL(`${this.baseUrl()}/v1/ndr`);
    url.searchParams.set('awb', awb.trim());
    const res = await this.fetchWithTimeout(url.toString(), {
      method: 'GET',
      headers: this.buildHeaders(apiKeyOverride),
    });
    if (res.status === 404) return null;
    if (res.status === 401 || res.status === 403) {
      throw new Error(`TMS_AUTH_ERROR: HTTP ${res.status}`);
    }
    if (res.status === 429) {
      throw new Error('TMS_RATE_LIMITED: HTTP 429');
    }
    if (!res.ok) {
      throw new Error(`TMS_NDR_LOOKUP_FAILED: HTTP ${res.status}`);
    }
    const body = (await res.json()) as Record<string, unknown>;
    const rows = (Array.isArray(body) ? body : body.data ?? body.items ?? []) as Array<Record<string, unknown>>;
    if (rows.length === 0) return null;
    return normalizeSnapshot(rows[0], awb);
  }

  async listNdrShipments(params: {
    status?: 'open' | 'closed';
    page?: number;
    pageSize?: number;
    apiKeyOverride?: string;
  }): Promise<{
    items: TmsShipmentSnapshot[];
    page: number;
    nextPage: number | null;
    hasMore: boolean;
  }> {
    const page = params.page ?? 1;
    const perPage = Math.min(50, Math.max(1, params.pageSize ?? 50));
    const url = new URL(`${this.baseUrl()}/v1/ndr`);
    if (params.status) url.searchParams.set('status', params.status);
    url.searchParams.set('page', String(page));
    url.searchParams.set('per_page', String(perPage));

    const res = await this.fetchWithTimeout(url.toString(), {
      method: 'GET',
      headers: this.buildHeaders(params.apiKeyOverride),
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`TMS_AUTH_ERROR: HTTP ${res.status}`);
    }
    if (res.status === 429) {
      const waitMs = parseRetryAfterMs(res.headers.get('retry-after')) ?? 2000;
      throw new Error(`TMS_RATE_LIMITED: HTTP 429 (retry after ${waitMs}ms)`);
    }
    if (!res.ok) {
      throw new Error(`TMS_LIST_FAILED: HTTP ${res.status}`);
    }
    const body = (await res.json()) as Record<string, unknown>;
    const rows = (Array.isArray(body) ? body : body.data ?? body.items ?? []) as Array<Record<string, unknown>>;
    const nextPageRaw = body.next_page;
    const nextPage = typeof nextPageRaw === 'number' ? nextPageRaw : nextPageRaw ? Number(nextPageRaw) || null : null;

    return {
      items: rows.map((r) => normalizeSnapshot(r, String(r.awb ?? 'UNKNOWN'))),
      page,
      nextPage,
      hasMore: nextPage !== null,
    };
  }

  async checkPincode(pincode: string, apiKeyOverride?: string): Promise<TmsPincodeResult> {
    const clean = pincode.trim();
    if (!/^[1-9]\d{5}$/.test(clean)) {
      return {
        pincode: clean,
        valid: false,
        serviceable: false,
        source: 'LIVE_TMS',
        note: 'Invalid Indian PIN code format (must be 6 digits and cannot start with 0).',
      };
    }
    const res = await this.fetchWithTimeout(`${this.baseUrl()}/v1/pincodes/${encodeURIComponent(clean)}`, {
      method: 'GET',
      headers: this.buildHeaders(apiKeyOverride),
    });
    if (!res.ok) {
      return {
        pincode: clean,
        valid: /^[1-9]\d{5}$/.test(clean),
        serviceable: false,
        source: 'UNVERIFIED',
        note: `TMS pincode check returned HTTP ${res.status}; treated as UNVERIFIED.`,
      };
    }
    const json = (await res.json()) as { pincode?: string; valid?: boolean; serviceable?: boolean };
    const valid = Boolean(json.valid);
    const serviceable = Boolean(json.serviceable);
    return {
      pincode: clean,
      valid,
      serviceable,
      source: 'LIVE_TMS',
      note: !valid
        ? 'TMS reports invalid PIN code.'
        : serviceable
        ? 'Verified serviceable by Dellivery TMS.'
        : 'PIN code is valid but NOT serviceable by Dellivery TMS.',
    };
  }

  private resolveWriteSpec(req: TmsActionRequest): { path: string; body: Record<string, unknown> } {
    const awb = encodeURIComponent(req.awb.trim());
    switch (req.actionType) {
      case 'SCHEDULE_REATTEMPT': {
        const rawSlot = String(req.payload.slot ?? req.payload.preferredSlot ?? 'morning').toLowerCase();
        const slot = rawSlot.includes('afternoon') ? 'afternoon' : rawSlot.includes('evening') ? 'evening' : 'morning';
        return {
          path: `/v1/shipments/${awb}/reattempt`,
          body: {
            date: String(req.payload.date ?? req.payload.preferredDate ?? ''),
            slot,
            note: String(req.payload.note ?? 'Confirmed by customer via Dellivery AI'),
          },
        };
      }
      case 'UPDATE_ADDRESS': {
        const addr = (req.payload.address ?? req.payload) as Record<string, unknown>;
        const line1Parts = [addr.line1, addr.houseNumber, addr.street, addr.area].filter(Boolean).map(String);
        const line1 = String(addr.line1 ?? (line1Parts.join(', ') || 'Updated address'));
        return {
          path: `/v1/shipments/${awb}/address`,
          body: {
            line1,
            landmark: String(addr.landmark ?? ''),
            city: String(addr.city ?? ''),
            pincode: String(addr.pincode ?? ''),
          },
        };
      }
      case 'SWITCH_TO_PREPAID':
        return {
          path: `/v1/shipments/${awb}/payment-mode`,
          body: { mode: 'prepaid' },
        };
      case 'CONFIRM_RTO':
        return {
          path: `/v1/shipments/${awb}/rto`,
          body: { reason: String(req.payload.reason ?? 'Customer refused delivery') },
        };
      case 'RECORD_OPT_OUT':
        return {
          path: `/v1/shipments/${awb}/opt-out`,
          body: {},
        };
    }
  }

  async executeAction(req: TmsActionRequest, apiKeyOverride?: string): Promise<TmsActionResult> {
    const spec = this.resolveWriteSpec(req);
    const url = `${this.baseUrl()}${spec.path}`;
    const started = Date.now();

    try {
      const res = await this.fetchWithTimeout(url, {
        method: 'POST',
        headers: this.buildHeaders(apiKeyOverride, req.operationKey),
        body: JSON.stringify(spec.body),
      });
      const durationMs = Date.now() - started;

      if (res.status === 429) {
        const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after')) ?? 2000;
        return {
          ok: false,
          statusCode: 429,
          responseSafe: { status: 429, retryAfterMs },
          retryable: true,
          retryAfterMs,
          uncertainOutcome: false,
          errorMessage: `TMS rate limit reached (HTTP 429). Retry after ${retryAfterMs}ms.`,
          endpoint: spec.path,
          method: 'POST',
          durationMs,
        };
      }

      if (res.status >= 500) {
        return {
          ok: false,
          statusCode: res.status,
          responseSafe: { status: res.status },
          retryable: true,
          uncertainOutcome: true,
          errorMessage: `TMS server error (HTTP ${res.status}). Reconciling before retry.`,
          endpoint: spec.path,
          method: 'POST',
          durationMs,
        };
      }

      let json: Record<string, unknown> = {};
      try {
        json = (await res.json()) as Record<string, unknown>;
      } catch {
        // Non-JSON response
      }

      if (!res.ok) {
        return {
          ok: false,
          statusCode: res.status,
          responseSafe: { status: res.status, error: json.error ?? json.message ?? 'Rejected' },
          retryable: false,
          uncertainOutcome: false,
          errorMessage: String(json.message ?? json.error ?? `TMS rejected request (HTTP ${res.status})`),
          endpoint: spec.path,
          method: 'POST',
          durationMs,
        };
      }

      return {
        ok: true,
        statusCode: res.status,
        externalRef: json.awb ? String(json.awb) : req.awb,
        paymentLink: json.payment_link ? String(json.payment_link) : null,
        responseSafe: {
          status: res.status,
          shipmentStatus: json.status ?? null,
          paymentMode: json.payment_mode ?? null,
          optedOut: json.opted_out ?? null,
          hasPaymentLink: Boolean(json.payment_link),
        },
        endpoint: spec.path,
        method: 'POST',
        durationMs,
      };
    } catch (err) {
      const durationMs = Date.now() - started;
      const msg = err instanceof Error ? err.message : String(err);
      const isTimeout = msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout');
      const isUncertainNetwork =
        isTimeout || /econnreset|socket hang up|fetch failed|epipe|terminated|connection reset/i.test(msg);
      safeLog('warn', 'tms_execute_network_error', {
        awb: req.awb,
        operationKey: req.operationKey,
        isTimeout,
        uncertainOutcome: isUncertainNetwork,
      });
      return {
        ok: false,
        statusCode: 0,
        responseSafe: { error: isTimeout ? 'TIMEOUT' : isUncertainNetwork ? 'LOST_RESPONSE' : 'NETWORK_ERROR' },
        uncertainOutcome: isUncertainNetwork,
        retryable: !isTimeout,
        errorMessage: isUncertainNetwork
          ? 'Connection dropped or timed out — reconciling shipment state before retrying.'
          : `TMS network unreachable: ${msg}`,
        endpoint: spec.path,
        method: 'POST',
        durationMs,
      };
    }
  }

  async registerWebhook(webhookUrl: string, apiKeyOverride?: string): Promise<{ ok: boolean; statusCode: number; body: unknown }> {
    const res = await this.fetchWithTimeout(`${this.baseUrl()}/v1/webhooks`, {
      method: 'POST',
      headers: this.buildHeaders(apiKeyOverride),
      body: JSON.stringify({ url: webhookUrl }),
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, statusCode: res.status, body };
  }

  async createSandboxNdr(
    params: { reason_code: string; language: string; customer_name: string },
    apiKeyOverride?: string
  ): Promise<TmsShipmentSnapshot> {
    const res = await this.fetchWithTimeout(`${this.baseUrl()}/v1/sandbox/ndr`, {
      method: 'POST',
      headers: this.buildHeaders(apiKeyOverride),
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      throw new Error(`TMS_SANDBOX_NDR_FAILED: HTTP ${res.status}`);
    }
    const json = (await res.json()) as Record<string, unknown>;
    return normalizeSnapshot(json, String(json.awb ?? 'UNKNOWN'));
  }

  async probe(apiKeyOverride?: string): Promise<TmsProbeResult> {
    const env = getEnv();
    const started = Date.now();
    const configured = Boolean(env.TMS_BASE_URL && (apiKeyOverride || env.TMS_API_KEY));
    if (!env.TMS_BASE_URL) {
      return {
        reachable: false,
        configured: false,
        mode: 'unconfigured',
        baseUrl: '',
        latencyMs: 0,
        documentationFound: false,
        notes: 'TMS_BASE_URL is not configured.',
      };
    }

    try {
      const res = await this.fetchWithTimeout(env.TMS_BASE_URL, {
        method: 'GET',
        headers: this.buildHeaders(apiKeyOverride),
      });
      const text = await res.text();
      const docHint = /dellivery tms api|\/v1\/ndr|idempotency-key/i.test(text);
      return {
        reachable: res.status < 500,
        configured,
        mode: 'live',
        baseUrl: env.TMS_BASE_URL,
        statusCode: res.status,
        latencyMs: Date.now() - started,
        documentationFound: docHint,
        notes: res.ok
          ? docHint
            ? 'Official Dellivery TMS v1 sandbox reachable and API docs verified.'
            : 'TMS root reachable.'
          : `TMS root returned HTTP ${res.status}.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        reachable: false,
        configured,
        mode: 'live',
        baseUrl: env.TMS_BASE_URL,
        latencyMs: Date.now() - started,
        documentationFound: false,
        notes: `Unable to reach TMS (${msg}).`,
      };
    }
  }
}
