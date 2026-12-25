import { notFound } from '../../lib/errors.js';
import { allowMethods, getQueryString, handleApiError, sendJson, type ApiRequest } from '../../lib/http.js';
import { getStore } from '../../lib/store/index.js';

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    const id = getQueryString(req, 'id');
    if (!id) throw notFound('Shipment ID required.');
    const store = getStore();
    const shipment = (await store.getShipmentById(id)) ?? (await store.getShipmentByAwb(id));
    if (!shipment) throw notFound('Shipment not found.');

    const [ndrRecords, conversations, timeline, tmsOperations, recoveryActions, escalations] = await Promise.all([
      store.listNdrRecords(shipment.id),
      store.listConversations({ shipmentId: shipment.id }),
      store.listTimelineEvents(shipment.id, 100),
      store.listTmsOperations({ shipmentId: shipment.id, limit: 50 }),
      store.listRecoveryActions(shipment.id),
      store.listEscalations(),
    ]);

    const latestConv = conversations[0] ?? null;
    const [messages, decisions] = latestConv
      ? await Promise.all([store.listMessages(latestConv.id), store.listDecisions(latestConv.id, 30)])
      : [[], []];

    sendJson(res, 200, {
      shipment,
      ndrRecords,
      conversations,
      latestConversation: latestConv,
      messages,
      decisions,
      timeline,
      tmsOperations,
      recoveryActions,
      escalations: escalations.filter((e) => e.shipmentId === shipment.id),
    });
  } catch (err) {
    handleApiError(res, err, '/api/shipments/[id]');
  }
}
