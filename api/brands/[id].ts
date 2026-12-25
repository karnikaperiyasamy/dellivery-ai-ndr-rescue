import { z } from 'zod';
import { notFound } from '../../lib/errors.js';
import { allowMethods, getQueryString, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../lib/http.js';
import { requireRole } from '../../lib/security.js';
import { getStore } from '../../lib/store/index.js';

const updateConfigSchema = z.object({
  allowedLanguages: z.array(z.enum(['EN', 'HI', 'HINGLISH', 'TA'])).min(1).optional(),
  communicationTone: z.string().min(2).max(60).optional(),
  allowedActions: z
    .array(
      z.enum([
        'SCHEDULE_REATTEMPT',
        'UPDATE_ADDRESS',
        'CONFIRM_RTO',
        'OFFER_PREPAID',
        'ESCALATE_HUMAN',
        'SEND_REMINDER',
        'RECORD_OPT_OUT',
      ])
    )
    .optional(),
  maxReminders: z.number().int().min(0).max(1).optional(),
  reminderDelayMinutes: z.number().int().min(30).max(1440).optional(),
  escalationThreshold: z.number().int().min(1).max(5).optional(),
  allowPrepaidOffer: z.boolean().optional(),
  rtoCostEstimateInr: z.number().int().min(50).max(2000).optional(),
  customGreetingNote: z.string().max(300).nullable().optional(),
});

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['PATCH'])) return;
  try {
    const auth = requireRole(req, 'OPS_MANAGER');
    const id = getQueryString(req, 'id');
    if (!id) throw notFound('Brand ID required.');
    const body = updateConfigSchema.parse(await readJsonBody(req));
    const store = getStore();
    const existing = await store.getBrandById(id);
    if (!existing) throw notFound('Brand not found.');

    const updated = await store.updateBrandConfig(id, body, auth.label);
    await store.addAuditLog({
      actorUserId: auth.userId,
      actorLabel: auth.label,
      actorRole: auth.role,
      action: 'BRAND_CONFIG_UPDATED',
      resourceType: 'BRAND',
      resourceId: id,
      metadataSafe: { keys: Object.keys(body) },
      ipHash: null,
    });
    sendJson(res, 200, updated);
  } catch (err) {
    handleApiError(res, err, '/api/brands/[id]');
  }
}
