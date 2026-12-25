import { z } from 'zod';
import { invalidateServerCache } from '../../../lib/cache.js';
import { notFound } from '../../../lib/errors.js';
import { allowMethods, getQueryString, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../../lib/http.js';
import { requireRole } from '../../../lib/security.js';
import { getStore } from '../../../lib/store/index.js';
import { TmsService } from '../../../lib/tms/service.js';
import { sha256Hex } from '../../../lib/security.js';

const patchSchema = z.object({
  action: z.enum(['TAKEOVER', 'RESUME_AI', 'ESCALATE', 'APPROVE_PENDING', 'REJECT_PENDING', 'CLOSE']),
  note: z.string().max(400).optional(),
});

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET', 'PATCH'])) return;
  try {
    const id = getQueryString(req, 'id');
    if (!id) throw notFound('Conversation ID required.');
    const store = getStore();
    const conv = await store.getConversationById(id);
    if (!conv) throw notFound('Conversation not found.');
    const shipment = await store.getShipmentById(conv.shipmentId);
    if (!shipment) throw notFound('Shipment not found.');

    if ((req.method || 'GET').toUpperCase() === 'PATCH') {
      const auth = requireRole(req, 'AGENT_OPERATOR');
      const body = patchSchema.parse(await readJsonBody(req));
      const now = new Date().toISOString();

      if (body.action === 'TAKEOVER') {
        await store.updateConversation(id, { humanTakeover: true, takenOverBy: auth.label, status: 'HUMAN_TAKEOVER' });
        await store.addTimelineEvent({
          shipmentId: shipment.id,
          eventType: 'HUMAN_TAKEOVER',
          actor: auth.label,
          status: 'ATTENTION',
          summary: `Human operator took over conversation${body.note ? `: ${body.note}` : '.'}`,
          metadataSafe: { conversationId: id },
        });
      } else if (body.action === 'RESUME_AI') {
        await store.updateConversation(id, { humanTakeover: false, takenOverBy: null, status: 'AWAITING_CUSTOMER' });
        await store.addTimelineEvent({
          shipmentId: shipment.id,
          eventType: 'AI_RESUMED',
          actor: auth.label,
          status: 'INFO',
          summary: 'Human operator resumed AI assistance.',
          metadataSafe: { conversationId: id },
        });
      } else if (body.action === 'ESCALATE') {
        await store.updateConversation(id, { status: 'ESCALATED' });
        await store.updateShipment(shipment.id, { status: 'ESCALATED', recoveryOutcome: 'ESCALATED' });
        await store.createEscalation({
          shipmentId: shipment.id,
          conversationId: id,
          reason: body.note || 'Escalated manually by operator',
          priority: 'HIGH',
        });
        await store.addTimelineEvent({
          shipmentId: shipment.id,
          eventType: 'ESCALATED_MANUAL',
          actor: auth.label,
          status: 'ATTENTION',
          summary: `Escalated by operator: ${body.note || 'Manual review required'}`,
          metadataSafe: { conversationId: id },
        });
      } else if (body.action === 'REJECT_PENDING') {
        await store.updateConversation(id, { pendingActionJson: null, status: 'AWAITING_CUSTOMER' });
        await store.addTimelineEvent({
          shipmentId: shipment.id,
          eventType: 'ACTION_REJECTED',
          actor: auth.label,
          status: 'ATTENTION',
          summary: `Operator rejected pending AI action${body.note ? `: ${body.note}` : '.'}`,
          metadataSafe: { conversationId: id },
        });
      } else if (body.action === 'APPROVE_PENDING' && conv.pendingActionJson) {
        const pending = conv.pendingActionJson;
        if (pending.actionType === 'SCHEDULE_REATTEMPT' || pending.actionType === 'UPDATE_ADDRESS' || pending.actionType === 'CONFIRM_RTO') {
          const opKey = `ops-${shipment.awb}-${id.slice(-8)}-${pending.actionType}-${sha256Hex(JSON.stringify(pending.payload)).slice(0, 8)}`;
          const { action } = await store.createRecoveryAction({
            shipmentId: shipment.id,
            conversationId: id,
            actionType: pending.actionType,
            payload: pending.payload,
            customerConfirmed: false,
            status: 'OPERATOR_APPROVED',
            operationKey: opKey,
          });
          await store.updateRecoveryAction(action.id, { operatorApproved: true, approvedBy: auth.label });
          const tmsService = new TmsService(store);
          const wb = await tmsService.executeIdempotentWriteBack({
            shipmentId: shipment.id,
            awb: shipment.awb,
            dataSource: conv.dataSource,
            recoveryActionId: action.id,
            operationKey: opKey,
            actionType: pending.actionType,
            payload: pending.payload,
          });
          if (wb.ok) {
            const targetStatus =
              pending.actionType === 'UPDATE_ADDRESS'
                ? 'ADDRESS_UPDATED'
                : pending.actionType === 'CONFIRM_RTO'
                ? 'RTO_CONFIRMED'
                : 'REATTEMPT_SCHEDULED';
            await store.updateShipment(shipment.id, { status: targetStatus, recoveryOutcome: targetStatus, resolvedAt: now, lastTmsSyncAt: now });
            await store.updateConversation(id, { status: 'RESOLVED', pendingActionJson: null, closedAt: now });
          }
        }
      } else if (body.action === 'CLOSE') {
        await store.updateConversation(id, { status: 'CLOSED', closedAt: now, pendingActionJson: null });
        await store.cancelPendingRemindersForConversation(id, 'CANCELLED_RESOLVED', 'Closed by operator');
      }

      await store.addAuditLog({
        actorUserId: auth.userId,
        actorLabel: auth.label,
        actorRole: auth.role,
        action: `CONVERSATION_${body.action}`,
        resourceType: 'CONVERSATION',
        resourceId: id,
        metadataSafe: { note: body.note ?? null },
        ipHash: null,
      });
      invalidateServerCache();
    }

    const [updatedConv, updatedShipment, messages, decisions, tmsOperations] = await Promise.all([
      store.getConversationById(id),
      store.getShipmentById(conv.shipmentId),
      store.listMessages(id),
      store.listDecisions(id, 30),
      store.listTmsOperations({ shipmentId: conv.shipmentId, limit: 20 }),
    ]);

    sendJson(res, 200, {
      conversation: updatedConv,
      shipment: updatedShipment,
      messages,
      decisions,
      tmsOperations,
    });
  } catch (err) {
    handleApiError(res, err, '/api/conversations/[id]');
  }
}
