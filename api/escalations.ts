import { z } from 'zod';
import { invalidateServerCache } from '../lib/cache.js';
import { allowMethods, getQueryString, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../lib/http.js';
import { requireRole } from '../lib/security.js';
import { getStore } from '../lib/store/index.js';
import type { EscalationStatus } from '../lib/types.js';

const updateEscSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED']),
  resolutionNote: z.string().max(500).optional(),
});

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET', 'PATCH'])) return;
  try {
    const store = getStore();
    if ((req.method || 'GET').toUpperCase() === 'PATCH') {
      const auth = requireRole(req, 'AGENT_OPERATOR');
      const body = updateEscSchema.parse(await readJsonBody(req));
      const updated = await store.updateEscalation(body.id, {
        status: body.status,
        resolutionNote: body.resolutionNote ?? null,
        resolvedAt: body.status === 'RESOLVED' || body.status === 'DISMISSED' ? new Date().toISOString() : null,
      });
      await store.addAuditLog({
        actorUserId: auth.userId,
        actorLabel: auth.label,
        actorRole: auth.role,
        action: `ESCALATION_${body.status}`,
        resourceType: 'ESCALATION',
        resourceId: body.id,
        metadataSafe: { resolutionNote: body.resolutionNote ?? null },
        ipHash: null,
      });
      invalidateServerCache();
      return sendJson(res, 200, updated);
    }

    const status = (getQueryString(req, 'status') || undefined) as EscalationStatus | undefined;
    const items = await store.listEscalations(status);
    sendJson(res, 200, { items });
  } catch (err) {
    handleApiError(res, err, '/api/escalations');
  }
}
