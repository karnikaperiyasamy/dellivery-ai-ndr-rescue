import fs from 'node:fs';
import path from 'node:path';
import { maskCustomerName } from '../lib/security.js';
import { getStore } from '../lib/store/index.js';
import type { LanguageCode, NdrReason } from '../lib/types.js';

/**
 * CLI importer for the official dellivery-v1 dataset (JSON or JSONL).
 * Usage: npm run dataset:import -- ./path/to/ndr-events.json
 */
async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.log('Usage: npm run dataset:import -- <path-to-official-dataset.json>');
    console.log('Expected fields per row: awb, brand_name/brand, customer_name, ndr_reason, cod_amount, language');
    process.exit(1);
  }

  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    console.error(`File not found: ${abs}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(abs, 'utf8').trim();
  const rows: Array<Record<string, unknown>> = raw.startsWith('[')
    ? JSON.parse(raw)
    : raw
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line));

  const store = getStore();
  let imported = 0;

  for (const r of rows) {
    const awb = String(r.awb ?? r.waybill ?? '').trim();
    if (!awb) continue;
    const brandName = String(r.brand_name ?? r.brand ?? 'Imported D2C Brand');
    let brand = await store.getBrandByNameOrSlug(brandName);
    if (!brand) brand = await store.createBrand(brandName);

    const langRaw = String(r.language ?? 'EN').toUpperCase();
    const language: LanguageCode =
      langRaw === 'HI' || langRaw === 'HINDI'
        ? 'HI'
        : langRaw === 'HINGLISH'
        ? 'HINGLISH'
        : langRaw === 'TA' || langRaw === 'TAMIL'
        ? 'TA'
        : 'EN';

    const reasonRaw = String(r.ndr_reason ?? r.reason ?? 'OTHER').toUpperCase();
    const ndrReason: NdrReason =
      reasonRaw.includes('UNAVAILABLE')
        ? 'CUSTOMER_UNAVAILABLE'
        : reasonRaw.includes('ADDRESS')
        ? 'WRONG_ADDRESS'
        : reasonRaw.includes('NOT_PLACED')
        ? 'ORDER_NOT_PLACED'
        : reasonRaw.includes('REFUS')
        ? 'DELIVERY_REFUSED'
        : reasonRaw.includes('SLOT')
        ? 'SLOT_REQUESTED'
        : reasonRaw.includes('UNREACH')
        ? 'CUSTOMER_UNREACHABLE'
        : 'OTHER';

    await store.createShipment({
      awb,
      brandId: brand.id,
      dataSource: 'DEMO_SANDBOX',
      customerNameMasked: maskCustomerName(String(r.customer_name ?? 'Customer')),
      orderAmountInr: Number(r.cod_amount ?? r.order_amount ?? 0) || 0,
      ndrReason,
      language,
      originalAddress: {
        city: r.city ? String(r.city) : undefined,
        state: r.state ? String(r.state) : undefined,
        pincode: r.pincode ? String(r.pincode) : undefined,
      },
    });
    imported += 1;
  }

  console.log(`Imported ${imported} shipments from ${abs} into ${store.backendKind}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
