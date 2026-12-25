import { getEnv } from '../env.js';
import type { AppDataStore } from '../store/types.js';

/**
 * Shared DB-backed rate limiter safe across concurrent Vercel serverless invocations.
 * Default limit matches the Dellivery TMS sandbox guideline (~30 req/min).
 */
export async function acquireTmsRateLimit(
  store: AppDataStore,
  bucketKey = 'tms:global',
  maxWaitMs = 2500
): Promise<{ allowed: boolean; waitedMs: number; count: number }> {
  const limit = getEnv().TMS_RATE_LIMIT_PER_MIN;
  const start = Date.now();
  let check = await store.checkAndConsumeRateLimit(bucketKey, limit, start);
  if (check.allowed) {
    return { allowed: true, waitedMs: 0, count: check.count };
  }

  // If retry window fits within safe serverless wait budget, wait once and retry.
  if (check.retryAfterMs <= maxWaitMs) {
    await new Promise((r) => setTimeout(r, check.retryAfterMs));
    check = await store.checkAndConsumeRateLimit(bucketKey, limit, Date.now());
    return { allowed: check.allowed, waitedMs: Date.now() - start, count: check.count };
  }

  return { allowed: false, waitedMs: 0, count: check.count };
}
