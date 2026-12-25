interface ServerCacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_SERVER_CACHE_ENTRIES = 64;
const serverCache = new Map<string, ServerCacheEntry<unknown>>();

export async function getOrComputeCached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = serverCache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.value as T;
  }
  const value = await loader();
  if (ttlMs > 0) {
    while (serverCache.size >= MAX_SERVER_CACHE_ENTRIES) {
      const oldest = serverCache.keys().next().value;
      if (oldest === undefined) break;
      serverCache.delete(oldest);
    }
    serverCache.set(key, { value, expiresAt: now + ttlMs });
  }
  return value;
}

export function invalidateServerCache(prefix?: string): void {
  if (!prefix) {
    serverCache.clear();
    return;
  }
  for (const key of serverCache.keys()) {
    if (key.startsWith(prefix)) {
      serverCache.delete(key);
    }
  }
}
