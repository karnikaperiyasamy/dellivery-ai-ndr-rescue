import { z } from 'zod';
import { invalidateServerCache } from '../../lib/cache.js';
import { allowMethods, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../lib/http.js';
import { maskCustomerName } from '../../lib/security.js';
import { getStore } from '../../lib/store/index.js';
import { mapRawNdrReason } from '../../lib/tms/http-adapter.js';

const webhookSchema = z.object({
  event: z.string().optional(),
  awb: z.string().min(2),
  brand: z.string().optional(),
  reason_code: z.string().optional(),
  courier_remark: z.string().optional(),
  cod_amount: z.number().optional(),
  attempt_no: z.number().optional(),
  customer: z.object({ name: z.string().optional(), preferred_language: z.string().nullable().optional() }).optional(),
  address: z.object({ line1: z.string().optional(), city: z.string().optional(), pincode: z.string().optional() }).optional(),
});

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['POST'])) return;
  try {
    const payload = webhookSchema.parse(await readJsonBody(req));
    const store = getStore();
    const brandName = payload.brand || 'Default D2C Brand';
    let brand = await store.getBrandByNameOrSlug(brandName);
    if (!brand) brand = await store.createBrand(brandName);

    let shipment = await store.getShipmentByAwb(payload.awb);
    if (!shipment) {
      shipment = await store.createShipment({
        awb: payload.awb,
        brandId: brand.id,
        dataSource: 'LIVE_TMS',
        customerNameMasked: maskCustomerName(payload.customer?.name || 'Customer'),
        orderAmountInr: payload.cod_amount ?? 0,
        attemptCount: payload.attempt_no ?? 1,
        ndrReason: mapRawNdrReason(payload.reason_code, payload.courier_remark),
        originalAddress: payload.address
          ? { houseNumber: payload.address.line1, city: payload.address.city, pincode: payload.address.pincode }
          : null,
      });
    }

    await store.addNdrRecord({
      externalNdrId: null,
      shipmentId: shipment.id,
      dataSource: 'LIVE_TMS',
      reason: mapRawNdrReason(payload.reason_code, payload.courier_remark),
      rawReasonText: payload.reason_code ?? null,
      attemptNumber: payload.attempt_no ?? 1,
      failedAt: new Date().toISOString(),
      courierRemark: payload.courier_remark ?? 'Webhook NDR event',
      rawPayloadSafe: { source: 'TMS_WEBHOOK', event: payload.event ?? 'ndr.created', awb: payload.awb },
    });

    await store.addTimelineEvent({
      shipmentId: shipment.id,
      eventType: 'TMS_WEBHOOK_RECEIVED',
      actor: 'tms_webhook',
      status: 'INFO',
      summary: `Webhook ${payload.event || 'ndr.created'} received for ${payload.awb}.`,
      metadataSafe: { reason_code: payload.reason_code ?? null },
    });

    invalidateServerCache();

    sendJson(res, 200, { received: true, awb: shipment.awb, shipmentId: shipment.id });
  } catch (err) {
    handleApiError(res, err, '/api/webhooks/tms');
  }
}
