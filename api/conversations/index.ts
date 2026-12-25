import { z } from 'zod';
import { NdrAgentOrchestrator } from '../../lib/ai/orchestrator.js';
import { notFound } from '../../lib/errors.js';
import { allowMethods, getQueryString, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../lib/http.js';
import { requireRole } from '../../lib/security.js';
import { getStore } from '../../lib/store/index.js';
import type { ConversationStatus, DataSource } from '../../lib/types.js';

const startConvSchema = z.object({
  shipmentId: z.string().min(1),
  language: z.enum(['EN', 'HI', 'HINGLISH', 'TA']).optional(),
});

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  try {
    const store = getStore();
    if ((req.method || 'GET').toUpperCase() === 'POST') {
      const auth = requireRole(req, 'AGENT_OPERATOR');
      const body = startConvSchema.parse(await readJsonBody(req));
      const shipment = await store.getShipmentById(body.shipmentId);
      if (!shipment) throw notFound('Shipment not found.');
      const brand = await store.getBrandById(shipment.brandId);
      if (!brand) throw notFound('Brand not found.');

      const orchestrator = new NdrAgentOrchestrator(store);
      const started = await orchestrator.startConversation({
        shipment,
        brand,
        dataSource: shipment.dataSource,
        preferredLanguage: body.language,
      });

      await store.addAuditLog({
        actorUserId: auth.userId,
        actorLabel: auth.label,
        actorRole: auth.role,
        action: 'CONVERSATION_STARTED',
        resourceType: 'CONVERSATION',
        resourceId: started.conversation.id,
        metadataSafe: { awb: shipment.awb, language: started.conversation.language },
        ipHash: null,
      });

      return sendJson(res, 201, started);
    }

    const allItems = await store.listConversations({
      status: (getQueryString(req, 'status') || undefined) as ConversationStatus | undefined,
      dataSource: (getQueryString(req, 'dataSource') || undefined) as DataSource | undefined,
      shipmentId: getQueryString(req, 'shipmentId') || undefined,
    });
    const pageSize = Math.min(100, Math.max(1, Number(getQueryString(req, 'pageSize') || 30)));
    const page = Math.max(1, Number(getQueryString(req, 'page') || 1));
    const total = allItems.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (page - 1) * pageSize;
    sendJson(res, 200, {
      items: allItems.slice(start, start + pageSize),
      total,
      page,
      pageSize,
      totalPages,
    });
  } catch (err) {
    handleApiError(res, err, '/api/conversations');
  }
}
