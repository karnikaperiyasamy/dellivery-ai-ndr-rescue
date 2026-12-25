import { allowMethods, handleApiError, sendJson, type ApiRequest } from '../../lib/http.js';
import { requireRole } from '../../lib/security.js';
import { getStore } from '../../lib/store/index.js';
import { TmsService } from '../../lib/tms/service.js';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['POST'])) return;
  try {
    const auth = requireRole(req, 'AGENT_OPERATOR');
    const store = getStore();
    const tmsService = new TmsService(store);
    const result = await tmsService.reconcileAllPending();
    await store.addAuditLog({
      actorUserId: auth.userId,
      actorLabel: auth.label,
      actorRole: auth.role,
      action: 'TMS_RECONCILE_TRIGGERED',
      resourceType: 'TMS',
      resourceId: 'pending-ops',
      metadataSafe: result,
      ipHash: null,
    });
    sendJson(res, 200, result);
  } catch (err) {
    handleApiError(res, err, '/api/tms/reconcile');
  }
}
