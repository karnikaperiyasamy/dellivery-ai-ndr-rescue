import { z } from 'zod';
import { NdrAgentOrchestrator } from '../../../lib/ai/orchestrator.js';
import { getEnv } from '../../../lib/env.js';
import { badRequest, notFound } from '../../../lib/errors.js';
import { allowMethods, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../../lib/http.js';
import { maskCustomerName } from '../../../lib/security.js';
import { getStore } from '../../../lib/store/index.js';
import { TmsService } from '../../../lib/tms/service.js';

const evalStartSchema = z.object({
  awb: z.string().trim().min(2).max(100),
  tms_api_key: z.string().trim().min(1).max(300),
});

/**
 * EXACT OFFICIAL EVALUATION ENDPOINT:
 * POST /api/eval/conversations
 * Request:  { "awb": "SHIPMENT_AWB", "tms_api_key": "TMS_SANDBOX_API_KEY" }
 * Response: { "conversation_id": "conversation-id", "messages": [{ "text": "..." }] }
 */
export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['POST'])) return;
  try {
    if (!getEnv().ENABLE_EVAL_ENDPOINTS) {
      return sendJson(res, 403, { error: 'EVAL_DISABLED', message: 'Evaluation endpoints are disabled.' });
    }

    const parsed = evalStartSchema.parse(await readJsonBody(req));
    const store = getStore();
    const tmsService = new TmsService(store);
    const orchestrator = new NdrAgentOrchestrator(store, tmsService);

    // 1. Lookup actual shipment from TMS using supplied evaluation API key
    let snapshot;
    try {
      snapshot = await tmsService.lookupShipment(parsed.awb, 'LIVE_TMS', parsed.tms_api_key);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('TMS_AUTH_ERROR')) {
        return sendJson(res, 401, { error: 'INVALID_TMS_API_KEY', message: 'TMS rejected the provided API key.' });
      }
      if (msg.includes('TMS_RATE_LIMITED')) {
        return sendJson(res, 429, { error: 'TMS_RATE_LIMITED', message: 'TMS rate limit reached. Retry shortly.' });
      }
      // Never fabricate live TMS lookup success!
      return sendJson(res, 502, {
        error: 'TMS_UNREACHABLE',
        message: `Could not reach configured TMS (${getEnv().TMS_BASE_URL}) to retrieve AWB ${parsed.awb}. ${msg}`,
      });
    }

    if (!snapshot) {
      throw notFound(`Shipment with AWB ${parsed.awb} was not found in TMS.`, 'AWB_NOT_FOUND');
    }

    // 2. Ensure brand & shipment exist in local DB
    const brandName = snapshot.brandName || 'Default D2C Brand';
    let brand = await store.getBrandByNameOrSlug(brandName);
    if (!brand) {
      brand = await store.createBrand(brandName);
    }

    let shipment = await store.getShipmentByAwb(snapshot.awb);
    if (!shipment) {
      shipment = await store.createShipment({
        externalShipmentId: snapshot.externalShipmentId ?? null,
        awb: snapshot.awb,
        brandId: brand.id,
        dataSource: 'EVAL_API',
        customerNameMasked: maskCustomerName(snapshot.customerName || 'Customer'),
        orderAmountInr: snapshot.orderAmountInr ?? 0,
        paymentMode: snapshot.paymentMode ?? 'COD',
        attemptCount: snapshot.attemptCount ?? 1,
        ndrReason: snapshot.ndrReason,
        originalAddress: snapshot.address ?? null,
      });
    } else if (!shipment.awb) {
      throw badRequest('Invalid shipment record.');
    }

    await store.addNdrRecord({
      externalNdrId: null,
      shipmentId: shipment.id,
      dataSource: 'EVAL_API',
      reason: snapshot.ndrReason,
      rawReasonText: snapshot.rawReasonText ?? null,
      attemptNumber: snapshot.attemptCount,
      failedAt: new Date().toISOString(),
      courierRemark: 'Retrieved via official eval endpoint',
      rawPayloadSafe: { source: 'EVAL_API', awb: snapshot.awb },
    });

    await store.addTimelineEvent({
      shipmentId: shipment.id,
      eventType: 'TMS_LOOKUP',
      actor: 'eval_api',
      status: 'SUCCESS',
      summary: `Retrieved AWB ${snapshot.awb} from TMS for evaluation.`,
      metadataSafe: { ndrReason: snapshot.ndrReason },
    });

    // 3. Start AI conversation
    const started = await orchestrator.startConversation({
      shipment,
      brand,
      dataSource: 'EVAL_API',
      evalTmsApiKey: parsed.tms_api_key,
    });

    // Exact official response format
    sendJson(res, 200, {
      conversation_id: started.conversation.id,
      messages: [{ text: started.initialMessage }],
    });
  } catch (err) {
    handleApiError(res, err, '/api/eval/conversations');
  }
}
