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
    const [metrics, ops] = await Promise.all([
      getOrComputeCached(`dashboard:${store.backendKind}:${ds}`, 10_000, () => computeDashboardMetrics(store, ds)),
      getOrComputeCached(`tms-ops:${store.backendKind}:200`, 10_000, () => store.listTmsOperations({ limit: 200 })),
    ]);
    const tmsFailed = ops.filter((o) => o.status === 'FAILED' || o.status === 'RECONCILED_NOT_APPLIED').length;
    const tmsFailureRate = ops.length > 0 ? Number(((tmsFailed / ops.length) * 100).toFixed(1)) : 0;
    const responseRate =
      metrics.customersContacted > 0
        ? Number(
            (((metrics.conversationsCompleted + metrics.humanEscalations) / metrics.customersContacted) * 100).toFixed(1)
          )
        : 0;

    sendJson(res, 200, {
      ...metrics,
      responseRate,
      tmsOperationsTotal: ops.length,
      tmsOperationsFailed: tmsFailed,
      tmsFailureRate,
      costPerRescuedShipmentInr:
        metrics.successfulRecoveries > 0
          ? Number(((metrics.customersContacted * 2.5) / metrics.successfulRecoveries).toFixed(2))
          : 0,
      costPerRescuedNote: 'Illustrative estimate assuming ₹2.50 messaging/inference cost per contacted shipment.',
      storeBackend: store.backendKind,
    });
  } catch (err) {
    handleApiError(res, err, '/api/analytics');
  }
}
