import { z } from 'zod';
import { invalidateServerCache } from '../../lib/cache.js';
import { allowMethods, getQueryString, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../lib/http.js';
import { maskCustomerName, requireRole } from '../../lib/security.js';
import { getStore } from '../../lib/store/index.js';
import type { DataSource, LanguageCode, NdrReason, RecoveryOutcome, ShipmentStatus } from '../../lib/types.js';

const createShipmentSchema = z.object({
  awb: z.string().trim().min(3).max(80),
  brandName: z.string().trim().min(2).max(100),
  customerName: z.string().trim().min(1).max(100),
  orderAmountInr: z.number().int().min(0).max(500000).default(999),
  ndrReason: z.enum([
    'CUSTOMER_UNAVAILABLE',
    'WRONG_ADDRESS',
    'ORDER_NOT_PLACED',
    'DELIVERY_REFUSED',
    'SLOT_REQUESTED',
    'CUSTOMER_UNREACHABLE',
    'OTHER',
  ]),
  language: z.enum(['EN', 'HI', 'HINGLISH', 'TA']).default('EN'),
  city: z.string().optional(),
  state: z.string().optional(),
  pincode: z.string().optional(),
});

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  try {
    const store = getStore();
    if ((req.method || 'GET').toUpperCase() === 'POST') {
      const auth = requireRole(req, 'AGENT_OPERATOR');
      const body = createShipmentSchema.parse(await readJsonBody(req));
      let brand = await store.getBrandByNameOrSlug(body.brandName);
      if (!brand) brand = await store.createBrand(body.brandName);

      const shipment = await store.createShipment({
        awb: body.awb,
        brandId: brand.id,
        dataSource: 'DEMO_SANDBOX',
        customerNameMasked: maskCustomerName(body.customerName),
        orderAmountInr: body.orderAmountInr,
        ndrReason: body.ndrReason,
        language: body.language,
        originalAddress: body.city || body.state || body.pincode ? { city: body.city, state: body.state, pincode: body.pincode } : null,
      });

      await store.addTimelineEvent({
        shipmentId: shipment.id,
        eventType: 'NDR_RECEIVED',
        actor: auth.label,
        status: 'INFO',
        summary: `New DEMO_SANDBOX shipment registered (${body.ndrReason}).`,
        metadataSafe: { awb: body.awb, dataSource: 'DEMO_SANDBOX' },
      });

      invalidateServerCache();
      return sendJson(res, 201, shipment);
    }

    const sortByRaw = getQueryString(req, 'sortBy');
    const sortBy = (['updatedAt', 'createdAt', 'awb', 'status', 'orderAmountInr'].includes(sortByRaw || '')
      ? sortByRaw
      : 'updatedAt') as 'updatedAt' | 'createdAt' | 'awb' | 'status' | 'orderAmountInr';

    const result = await store.listShipments({
      search: getQueryString(req, 'search') || undefined,
      brandId: getQueryString(req, 'brandId') || undefined,
      ndrReason: (getQueryString(req, 'ndrReason') || undefined) as NdrReason | undefined,
      language: (getQueryString(req, 'language') || undefined) as LanguageCode | undefined,
      status: (getQueryString(req, 'status') || undefined) as ShipmentStatus | undefined,
      recoveryOutcome: (getQueryString(req, 'recoveryOutcome') || undefined) as RecoveryOutcome | undefined,
      dataSource: (getQueryString(req, 'dataSource') || undefined) as DataSource | undefined,
      sortBy,
      sortOrder: getQueryString(req, 'sortOrder') === 'asc' ? 'asc' : 'desc',
      page: Number(getQueryString(req, 'page') || 1),
      pageSize: Number(getQueryString(req, 'pageSize') || 20),
    });

    sendJson(res, 200, result);
  } catch (err) {
    handleApiError(res, err, '/api/shipments');
  }
}
