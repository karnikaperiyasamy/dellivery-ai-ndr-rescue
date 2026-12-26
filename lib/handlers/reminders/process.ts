import { allowMethods, handleApiError, sendJson, type ApiRequest } from '../../http.js';
import { processDueReminders } from '../../reminders.js';
import { requireCronSecret } from '../../security.js';
import { getStore } from '../../store/index.js';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['POST', 'GET'])) return;
  try {
    requireCronSecret(req);
    const store = getStore();
    const summary = await processDueReminders(store);
    sendJson(res, 200, {
      ok: true,
      processedAt: new Date().toISOString(),
      ...summary,
    });
  } catch (err) {
    handleApiError(res, err, '/api/reminders/process');
  }
}
