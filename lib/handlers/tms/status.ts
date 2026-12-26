import { getEnv, hasLiveTmsConfigured } from '../../env.js';
import { allowMethods, handleApiError, sendJson, type ApiRequest } from '../../http.js';
import { getStore } from '../../store/index.js';
import { TmsService } from '../../tms/service.js';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  try {
    const store = getStore();
    const tmsService = new TmsService(store);
    const ops = await store.listTmsOperations({ limit: 100 });
    const env = getEnv();

    const shouldProbe = (req.method || 'GET').toUpperCase() === 'POST';
    const liveProbe = shouldProbe ? await tmsService.probeLive() : null;

    const counts = {
      total: ops.length,
      succeeded: ops.filter((o) => o.status === 'SUCCEEDED' || o.status === 'RECONCILED_SUCCESS').length,
      failed: ops.filter((o) => o.status === 'FAILED' || o.status === 'RECONCILED_NOT_APPLIED').length,
      reconciledNotApplied: ops.filter((o) => o.status === 'RECONCILED_NOT_APPLIED').length,
      reconcileRequired: ops.filter((o) => o.status === 'RECONCILE_REQUIRED').length,
      skippedDuplicate: ops.filter((o) => o.status === 'SKIPPED_DUPLICATE').length,
      sandboxOps: ops.filter((o) => o.dataSource === 'DEMO_SANDBOX').length,
      liveOps: ops.filter((o) => o.dataSource === 'LIVE_TMS').length,
      evalOps: ops.filter((o) => o.dataSource === 'EVAL_API').length,
    };

    sendJson(res, 200, {
      config: {
        baseUrl: env.TMS_BASE_URL,
        tenantId: env.TMS_TENANT_ID || null,
        mode: env.TMS_MODE,
        liveConfigured: hasLiveTmsConfigured(),
        rateLimitPerMin: env.TMS_RATE_LIMIT_PER_MIN,
        timeoutMs: env.TMS_TIMEOUT_MS,
        maxRetries: env.TMS_MAX_RETRIES,
        docsStatus: hasLiveTmsConfigured()
          ? 'Official Dellivery TMS v1 API configured (Bearer auth + Idempotency-Key).'
          : 'Official Dellivery TMS v1 URL reachable — set TMS_API_KEY in .env to enable live sync & write-backs.',
      },
      probe: liveProbe,
      counts,
      operations: ops,
    });
  } catch (err) {
    handleApiError(res, err, '/api/tms/status');
  }
}
