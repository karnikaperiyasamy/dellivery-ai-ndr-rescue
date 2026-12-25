import { z } from 'zod';
import { allowMethods, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../lib/http.js';
import { requireRole } from '../../lib/security.js';
import { getStore } from '../../lib/store/index.js';

const createBrandSchema = z.object({
  name: z.string().trim().min(2).max(100),
  allowedLanguages: z.array(z.enum(['EN', 'HI', 'HINGLISH', 'TA'])).min(1).optional(),
  communicationTone: z.string().max(60).optional(),
  rtoCostEstimateInr: z.number().int().min(50).max(2000).optional(),
});

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  try {
    const store = getStore();
    if ((req.method || 'GET').toUpperCase() === 'POST') {
      const auth = requireRole(req, 'OPS_MANAGER');
      const body = createBrandSchema.parse(await readJsonBody(req));
      const brand = await store.createBrand(body.name, {
        allowedLanguages: body.allowedLanguages,
        communicationTone: body.communicationTone,
        rtoCostEstimateInr: body.rtoCostEstimateInr,
        updatedBy: auth.label,
      });
      await store.addAuditLog({
        actorUserId: auth.userId,
        actorLabel: auth.label,
        actorRole: auth.role,
        action: 'BRAND_CREATED',
        resourceType: 'BRAND',
        resourceId: brand.id,
        metadataSafe: { name: brand.name },
        ipHash: null,
      });
      return sendJson(res, 201, brand);
    }

    const items = await store.listBrands();
    sendJson(res, 200, { items });
  } catch (err) {
    handleApiError(res, err, '/api/brands');
  }
}
