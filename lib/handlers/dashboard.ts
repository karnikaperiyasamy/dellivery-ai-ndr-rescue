import { computeDashboardMetrics } from '../analytics.js';
import { getOrComputeCached } from '../cache.js';
import { allowMethods, getQueryString, handleApiError, sendJson, type ApiRequest } from '../http.js';
import { getStore } from '../store/index.js';
import type { DataSource } from '../types.js';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    const raw = getQueryString(req, 'dataSource');
    const ds: DataSource | 'ALL' = raw === 'LIVE_TMS' || raw === 'DEMO_SANDBOX' || raw === 'EVAL_API' ? raw : 'ALL';
    const store = getStore();
    const metrics = await getOrComputeCached(`dashboard:${store.backendKind}:${ds}`, 10_000, () =>
      computeDashboardMetrics(store, ds)
    );
    sendJson(res, 200, {
      ...metrics,
      storeBackend: store.backendKind,
    });
  } catch (err) {
    handleApiError(res, err, '/api/dashboard');
  }
}
