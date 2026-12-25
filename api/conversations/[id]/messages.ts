import { z } from 'zod';
import { NdrAgentOrchestrator } from '../../../lib/ai/orchestrator.js';
import { notFound } from '../../../lib/errors.js';
import { allowMethods, getQueryString, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../../lib/http.js';
import { maskPiiForLlm, requireRole } from '../../../lib/security.js';
import { getStore } from '../../../lib/store/index.js';

const msgSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  sender: z.enum(['CUSTOMER', 'HUMAN_OPERATOR']).default('CUSTOMER'),
  idempotencyKey: z.string().optional(),
});

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['POST'])) return;
  try {
    const id = getQueryString(req, 'id');
    if (!id) throw notFound('Conversation ID required.');
    const body = msgSchema.parse(await readJsonBody(req));
    const store = getStore();
    const conv = await store.getConversationById(id);
    if (!conv) throw notFound('Conversation not found.');

    if (body.sender === 'HUMAN_OPERATOR') {
      const auth = requireRole(req, 'AGENT_OPERATOR');
      const saved = await store.addMessage({
        conversationId: id,
        sender: 'HUMAN_OPERATOR',
        text: body.text,
        maskedText: maskPiiForLlm(body.text),
        language: conv.language,
        idempotencyKey: body.idempotencyKey ?? null,
        metadataSafe: { operator: auth.label },
      });
      await store.addTimelineEvent({
        shipmentId: conv.shipmentId,
        eventType: 'OPERATOR_MESSAGE_SENT',
        actor: auth.label,
        status: 'INFO',
        summary: 'Human operator sent manual message.',
        metadataSafe: { conversationId: id },
      });
      await store.addAuditLog({
        actorUserId: auth.userId,
        actorLabel: auth.label,
        actorRole: auth.role,
        action: 'MANUAL_MESSAGE_SENT',
        resourceType: 'CONVERSATION',
        resourceId: id,
        metadataSafe: { messageId: saved.message.id },
        ipHash: null,
      });
      return sendJson(res, 200, {
        message: saved.message,
        messages: await store.listMessages(id),
      });
    }

    const orchestrator = new NdrAgentOrchestrator(store);
    const result = await orchestrator.processCustomerMessage({
      conversationId: id,
      text: body.text,
      idempotencyKey: body.idempotencyKey,
    });

    const [messages, decisions, tmsOperations] = await Promise.all([
      store.listMessages(id),
      store.listDecisions(id, 30),
      store.listTmsOperations({ shipmentId: conv.shipmentId, limit: 20 }),
    ]);

    sendJson(res, 200, {
      ...result,
      messages,
      decisions,
      tmsOperations,
    });
  } catch (err) {
    handleApiError(res, err, '/api/conversations/[id]/messages');
  }
}
