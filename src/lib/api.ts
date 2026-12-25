export interface ApiFetchOptions extends RequestInit {
  /** Request timeout in milliseconds. Default: 15000ms. */
  timeoutMs?: number;
  /** In-memory GET cache TTL in milliseconds. Set 0 to disable caching. */
  cacheTtlMs?: number;
  /** Force bypass cache for fresh reads. */
  skipCache?: boolean;
}

interface CacheEntry {
  data: unknown;
  expiresAt: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_CACHE_ENTRIES = 120;

const responseCache = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<unknown>>();

function getDefaultTtlMs(path: string): number {
  if (path.startsWith('/api/settings?verify=true')) return 0;
  if (path.startsWith('/api/health')) return 60_000;
  if (path.startsWith('/api/brands')) return 30_000;
  if (path.startsWith('/api/settings')) return 20_000;
  if (path.startsWith('/api/dashboard')) return 15_000;
  if (path.startsWith('/api/analytics')) return 15_000;
  if (path.startsWith('/api/shipments')) return 10_000;
  if (path.startsWith('/api/conversations')) return 6_000;
  if (path.startsWith('/api/agent-monitor')) return 12_000;
  if (path.startsWith('/api/tms/status')) return 10_000;
  if (path.startsWith('/api/escalations')) return 10_000;
  if (path.startsWith('/api/evaluation')) return 20_000;
  return 0;
}

function getInvalidationPrefixes(path: string): string[] {
  const base = path.split('?')[0];
  if (base.startsWith('/api/shipments')) {
    return ['/api/shipments', '/api/dashboard', '/api/analytics'];
  }
  if (base.startsWith('/api/conversations')) {
    return ['/api/conversations', '/api/shipments', '/api/dashboard', '/api/analytics', '/api/agent-monitor', '/api/tms/status', '/api/escalations'];
  }
  if (base.startsWith('/api/brands')) {
    return ['/api/brands', '/api/dashboard', '/api/analytics'];
  }
  if (base.startsWith('/api/escalations')) {
    return ['/api/escalations', '/api/dashboard', '/api/analytics', '/api/conversations', '/api/shipments'];
  }
  if (base.startsWith('/api/tms/')) {
    return ['/api/tms/status', '/api/shipments', '/api/dashboard', '/api/analytics', '/api/settings'];
  }
  if (base.startsWith('/api/evaluation')) {
    return ['/api/evaluation'];
  }
  if (base.startsWith('/api/reminders')) {
    return ['/api/agent-monitor', '/api/dashboard'];
  }
  return [base];
}

export function invalidateApiCache(prefixes?: string[]): void {
  if (!prefixes || prefixes.length === 0) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (prefixes.some((p) => key.startsWith(p))) {
      responseCache.delete(key);
    }
  }
}

function pruneCache(): void {
  const now = Date.now();
  for (const [k, v] of responseCache.entries()) {
    if (v.expiresAt <= now) responseCache.delete(k);
  }
  while (responseCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey === undefined) break;
    responseCache.delete(oldestKey);
  }
}

async function executeRequest<T>(path: string, init: ApiFetchOptions, maxAttempts: number): Promise<T> {
  const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const externalSignal = init.signal;
    let timedOut = false;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        const abortErr = new DOMException('Request aborted', 'AbortError');
        throw abortErr;
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const { timeoutMs: _t, cacheTtlMs: _c, skipCache: _s, ...fetchInit } = init;
      const res = await fetch(path, {
        ...fetchInit,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(fetchInit.headers ?? {}),
        },
      });
      const text = await res.text();
      let json: unknown = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = { message: text };
      }
      if (!res.ok) {
        const errObj = json as { message?: string; error?: string };
        const err = new Error(errObj.message || errObj.error || `Request failed with HTTP ${res.status}`);
        if (attempt < maxAttempts && (res.status === 502 || res.status === 503 || res.status === 504)) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
        throw err;
      }
      return json as T;
    } catch (err) {
      if (timedOut) {
        lastError = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`);
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      } else {
        lastError = err instanceof Error ? err : new Error(String(err));
      }

      if (attempt < maxAttempts && !externalSignal?.aborted) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
  throw lastError ?? new Error('Request failed');
}

export async function apiFetch<T>(path: string, init?: ApiFetchOptions): Promise<T> {
  const method = (init?.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const ttlMs = isGet ? (init?.cacheTtlMs ?? getDefaultTtlMs(path)) : 0;

  if (isGet && !init?.skipCache && ttlMs > 0) {
    const cached = responseCache.get(path);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
    const existingFlight = inFlightGets.get(path);
    if (existingFlight && !init?.signal) {
      return existingFlight as Promise<T>;
    }
  }

  const maxAttempts = isGet ? 2 : 1;
  const promise = executeRequest<T>(path, init ?? {}, maxAttempts)
    .then((data) => {
      if (isGet && ttlMs > 0) {
        pruneCache();
        responseCache.set(path, { data, expiresAt: Date.now() + ttlMs });
      } else if (!isGet) {
        invalidateApiCache(getInvalidationPrefixes(path));
      }
      return data;
    })
    .finally(() => {
      if (isGet && !init?.signal) {
        inFlightGets.delete(path);
      }
    });

  if (isGet && !init?.skipCache && ttlMs > 0 && !init?.signal) {
    inFlightGets.set(path, promise);
  }

  return promise;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCurrencyInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function humanizeEnum(value: string): string {
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
