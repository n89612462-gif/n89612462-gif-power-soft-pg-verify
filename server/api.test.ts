import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from './db.ts';
import { ErpService } from './erpService.ts';
import { createErpApp } from '../server.ts';

test('HTTP API enforces auth, isolates tenants, and supports batch offline sync idempotently', async () => {
  const db = openDatabase(':memory:');
  const erp = new ErpService(db);
  erp.ensureDemoWorkspace();
  const { app } = createErpApp(erp);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Protected route rejects unauthenticated access
    const unauthRes = await fetch(`${baseUrl}/api/v1/bootstrap`);
    assert.equal(unauthRes.status, 401);

    // 2. Demo login succeeds and returns isolated demo workspace
    const demoRes = await fetch(`${baseUrl}/api/v1/auth/demo-login`, { method: 'POST' });
    assert.equal(demoRes.status, 200);
    const demoData = (await demoRes.json()) as { token: string; company: { id: string; is_demo: boolean } };
    assert.ok(demoData.token);
    assert.equal(demoData.company.is_demo, true);

    // 3. Register a separate real tenant company
    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        company_name_ar: 'شركة الرواد',
        company_name_en: 'Al-Ruwad Trading',
        base_currency: 'SAR',
        price_tax_mode: 'INCLUSIVE',
        default_tax_rate: '15.00',
        full_name: 'Tariq Saleh',
        email: 'tariq@ruwad.com',
        password: 'StrongPassword#1',
        opening_cash: '50000',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = (await regRes.json()) as { token: string; company: { id: string; is_demo: boolean } };
    assert.equal(regData.company.is_demo, false);
    assert.notEqual(regData.company.id, demoData.company.id);

    // 4. Tenant bootstrap contains zero demo products
    const bootRes = await fetch(`${baseUrl}/api/v1/bootstrap`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    assert.equal(bootRes.status, 200);
    const bootData = (await bootRes.json()) as { products: unknown[]; statements: { balance_sheet: { is_balanced: boolean } } };
    assert.equal(bootData.products.length, 0);
    assert.equal(bootData.statements.balance_sheet.is_balanced, true);

    // 5. Create product & push offline batch sale twice (idempotent)
    const prodRes = await fetch(`${baseUrl}/api/v1/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regData.token}`,
      },
      body: JSON.stringify({
        sku: 'RW-001',
        barcode: '6281000000014',
        name_ar: 'تمر سكري فاخر',
        name_en: 'Sukkari Dates',
        cost_price: '20.00',
        sale_price: '34.50',
        tax_rate: '15.00',
        opening_qty: '25',
      }),
    });
    assert.equal(prodRes.status, 201);
    const prodJson = (await prodRes.json()) as { product: { id: string } };

    const syncPayload = {
      operations: [
        {
          idempotency_key: 'offline-sale-1001',
          type: 'SALE',
          payload: {
            doc_type: 'SALE',
            payment_method: 'CASH',
            offline_ref: 'OFF-1001',
            lines: [{ product_id: prodJson.product.id, qty: '5', unit_price: '34.50', tax_rate: '15.00' }],
          },
        },
      ],
    };

    const sync1 = await fetch(`${baseUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regData.token}` },
      body: JSON.stringify(syncPayload),
    });
    assert.equal(sync1.status, 200);
    const sync1Data = (await sync1.json()) as { results: Array<{ status: string; invoice_no: string }> };
    assert.equal(sync1Data.results[0].status, 'SYNCED');

    // Duplicate retry must return same invoice without double deducting inventory
    const sync2 = await fetch(`${baseUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regData.token}` },
      body: JSON.stringify(syncPayload),
    });
    const sync2Data = (await sync2.json()) as { results: Array<{ status: string; invoice_no: string }> };
    assert.equal(sync2Data.results[0].invoice_no, sync1Data.results[0].invoice_no);

    const afterBoot = await (
      await fetch(`${baseUrl}/api/v1/bootstrap`, { headers: { Authorization: `Bearer ${regData.token}` } })
    ).json() as { products: Array<{ qty_on_hand: string }>; statements: { balance_sheet: { is_balanced: boolean } } };
    assert.equal(afterBoot.products[0].qty_on_hand, '20.0000');
    assert.equal(afterBoot.statements.balance_sheet.is_balanced, true);
  } finally {
    server.close();
    db.close();
  }
});
