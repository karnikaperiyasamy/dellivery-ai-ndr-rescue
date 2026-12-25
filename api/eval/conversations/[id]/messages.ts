import { z } from 'zod';
import { NdrAgentOrchestrator } from '../../../../lib/ai/orchestrator.js';
import { getEnv } from '../../../../lib/env.js';
import { notFound } from '../../../../lib/errors.js';
import { allowMethods, getQueryString, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../../../lib/http.js';
import { getStore } from '../../../../lib/store/index.js';

const evalMessageSchema = z.object({
  text: z.string().trim().min(1).max(2000),
});

/**
 * EXACT OFFICIAL EVALUATION ENDPOINT:
 * POST /api/eval/conversations/{id}/messages
 * Request:  { "text": "Customer reply" }
 * Response: { "messages": [{ "text": "Agent response" }] }
 */
export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['POST'])) return;
  try {
    if (!getEnv().ENABLE_EVAL_ENDPOINTS) {
      return sendJson(res, 403, { error: 'EVAL_DISABLED', message: 'Evaluation endpoints are disabled.' });
    }

    const id = getQueryString(req, 'id');
    if (!id) throw notFound('Conversation ID is required.');

    const parsed = evalMessageSchema.parse(await readJsonBody(req));
    const store = getStore();
    const idempotencyHeader = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;
    const apiKeyHeader = typeof req.headers['x-tms-api-key'] === 'string' ? req.headers['x-tms-api-key'].trim() : undefined;
    const orchestrator = new NdrAgentOrchestrator(store);

    // Waits until all validation + TMS write-back + reconciliation complete before returning.
    let result;
    try {
      result = await orchestrator.processCustomerMessage({
        conversationId: id,
        text: parsed.text,
        idempotencyKey: idempotencyHeader,
        evalTmsApiKey: apiKeyHeader || getEnv().TMS_API_KEY || undefined,
      });
    } catch (innerErr) {
      if (innerErr instanceof Error && innerErr.message.startsWith('CONVERSATION_NOT_FOUND:')) {
        throw notFound(`Conversation ${id} not found.`, 'CONVERSATION_NOT_FOUND');
      }
      throw innerErr;
    }

    sendJson(res, 200, {
      messages: result.replyMessages.map((m) => ({ text: m.text })),
    });
  } catch (err) {
    handleApiError(res, err, '/api/eval/conversations/[id]/messages');
  }
}
