import { allowMethods, handleApiError, sendJson, type ApiRequest } from '../lib/http.js';
import { getStore } from '../lib/store/index.js';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    const store = getStore();
    const logs = await store.listAuditLogs(100);
    sendJson(res, 200, { items: logs });
  } catch (err) {
    handleApiError(res, err, '/api/audit');
  }
}
