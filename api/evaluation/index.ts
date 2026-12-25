import { allowMethods, getQueryString, handleApiError, sendJson, type ApiRequest } from '../../lib/http.js';
import { getStore } from '../../lib/store/index.js';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    const store = getStore();
    const runs = await store.listEvaluationRuns(20);
    const runId = getQueryString(req, 'runId') || runs[0]?.id;
    const onlyFailed = getQueryString(req, 'onlyFailed') === 'true';
    const results = runId ? await store.listEvaluationResults(runId, onlyFailed) : [];
    sendJson(res, 200, {
      datasetNotice:
        'Using 300-case SYNTHETIC_BENCHMARK_PENDING_OFFICIAL_V1 suite because official release github.com/neeraj0786/aiopen-r2-datasets/releases/tag/dellivery-v1 returned HTTP 404. Use scripts/import-dataset.ts to load the official CSV/JSON once available.',
      runs,
      selectedRunId: runId ?? null,
      results,
    });
  } catch (err) {
    handleApiError(res, err, '/api/evaluation');
  }
}
