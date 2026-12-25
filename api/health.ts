import { getEnv, hasDatabaseConfigured, hasGroqConfigured, hasLiveTmsConfigured } from '../lib/env.js';
import { allowMethods, handleApiError, sendJson, type ApiRequest } from '../lib/http.js';
import { getStore } from '../lib/store/index.js';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    const store = getStore();
    const dbPing = await store.ping();
    const env = getEnv();
    sendJson(res, dbPing.ok ? 200 : 503, {
      status: dbPing.ok ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      service: 'dellivery-ai-ndr-rescue',
      database: {
        backend: store.backendKind,
        configured: hasDatabaseConfigured(),
        ok: dbPing.ok,
        latencyMs: dbPing.latencyMs,
        details: dbPing.details,
      },
      ai: {
        provider: hasGroqConfigured() ? 'groq' : 'deterministic-fallback',
        configured: hasGroqConfigured(),
        model: env.GROQ_MODEL,
      },
      tms: {
        baseUrl: env.TMS_BASE_URL,
        liveConfigured: hasLiveTmsConfigured(),
        mode: env.TMS_MODE,
        integrationStatus: hasLiveTmsConfigured() ? 'CONFIGURED_UNVERIFIED' : 'PENDING_EXTERNAL_CREDENTIALS',
      },
      evalEndpointsEnabled: env.ENABLE_EVAL_ENDPOINTS,
    });
  } catch (err) {
    handleApiError(res, err, '/api/health');
  }
}
