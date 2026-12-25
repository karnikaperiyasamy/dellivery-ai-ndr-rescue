import { z } from 'zod';
import { invalidateServerCache } from '../../lib/cache.js';
import { allowMethods, handleApiError, readJsonBody, sendJson, type ApiRequest } from '../../lib/http.js';
import { maskCustomerName, requireRole } from '../../lib/security.js';
import { getStore } from '../../lib/store/index.js';
import { LiveHttpTmsAdapter } from '../../lib/tms/http-adapter.js';
import { acquireTmsRateLimit } from '../../lib/tms/rate-limiter.js';
import type { LanguageCode } from '../../lib/types.js';

const syncSchema = z.object({
  status: z.enum(['open', 'closed']).optional().default('open'),
  maxPages: z.number().int().min(1).max(40).optional().default(2),
  perPage: z.number().int().min(1).max(50).optional().default(50),
});

function mapLang(raw?: string | null): LanguageCode {
  const s = (raw || '').toLowerCase();
  if (s === 'hi' || s === 'hindi') return 'HI';
  if (s === 'hinglish') return 'HINGLISH';
  if (s === 'ta' || s === 'tamil') return 'TA';
  return 'EN';
}

export default async function handler(req: ApiRequest, res: import('node:http').ServerResponse) {
  if (!allowMethods(req, res, ['POST'])) return;
  try {
    const auth = requireRole(req, 'AGENT_OPERATOR');
    const body = syncSchema.parse(await readJsonBody(req));
    const store = getStore();
    const adapter = new LiveHttpTmsAdapter();
    const apiKeyHeader = typeof req.headers['x-tms-api-key'] === 'string' ? req.headers['x-tms-api-key'].trim() : undefined;

    let page: number | null = 1;
    let pagesFetched = 0;
    let fetchedCount = 0;
    let importedCount = 0;
    let hasMore = false;
    const syncStartedAt = Date.now();
    const MAX_SYNC_MS = 20_000;

    while (page !== null && pagesFetched < body.maxPages) {
      if (pagesFetched > 0 && Date.now() - syncStartedAt > MAX_SYNC_MS) {
        hasMore = true;
        break;
      }
      const rate = await acquireTmsRateLimit(store, `tms:${adapter.adapterKind}`);
      if (!rate.allowed) {
        hasMore = true;
        break;
      }
      const resPage = await adapter.listNdrShipments({
        status: body.status,
        page,
        pageSize: body.perPage,
        apiKeyOverride: apiKeyHeader,
      });
      pagesFetched += 1;
      fetchedCount += resPage.items.length;

      for (const item of resPage.items) {
        const brandName = item.brandName || 'Default D2C Brand';
        let brand = await store.getBrandByNameOrSlug(brandName);
        if (!brand) brand = await store.createBrand(brandName);

        const existing = await store.getShipmentByAwb(item.awb);
        if (!existing) {
          const shp = await store.createShipment({
            externalShipmentId: item.externalShipmentId ?? null,
            awb: item.awb,
            brandId: brand.id,
            dataSource: 'LIVE_TMS',
            customerNameMasked: maskCustomerName(item.customerName || 'Customer'),
            orderAmountInr: item.orderAmountInr ?? 0,
            paymentMode: item.paymentMode ?? 'COD',
            attemptCount: item.attemptCount,
            ndrReason: item.ndrReason,
            language: mapLang(item.preferredLanguage),
            originalAddress: item.address ?? null,
          });
          await store.addNdrRecord({
            externalNdrId: item.ndrId ?? null,
            shipmentId: shp.id,
            dataSource: 'LIVE_TMS',
            reason: item.ndrReason,
            rawReasonText: item.rawReasonText ?? null,
            attemptNumber: item.attemptCount,
            failedAt: item.attemptedAt || new Date().toISOString(),
            courierRemark: item.courierRemark ?? 'Synced from live Dellivery TMS',
            rawPayloadSafe: { source: 'LIVE_TMS_SYNC', awb: item.awb, page },
          });
          await store.addTimelineEvent({
            shipmentId: shp.id,
            eventType: 'TMS_SYNCED',
            actor: auth.label,
            status: 'INFO',
            summary: `Synced live NDR (${item.rawReasonText || item.ndrReason}) from Dellivery TMS.`,
            metadataSafe: { ndrId: item.ndrId ?? null, page },
          });
          importedCount += 1;
        }
      }

      page = resPage.nextPage;
      hasMore = resPage.hasMore;
    }

    if (importedCount > 0) {
      invalidateServerCache();
    }

    await store.addAuditLog({
      actorUserId: auth.userId,
      actorLabel: auth.label,
      actorRole: auth.role,
      action: 'TMS_NDR_SYNC',
      resourceType: 'TMS',
      resourceId: body.status,
      metadataSafe: { pagesFetched, fetchedCount, importedCount, hasMore, nextPage: page },
      ipHash: null,
    });

    sendJson(res, 200, {
      ok: true,
      pagesFetched,
      fetchedCount,
      importedCount,
      nextPage: page,
      hasMore,
    });
  } catch (err) {
    handleApiError(res, err, '/api/tms/sync');
  }
}
