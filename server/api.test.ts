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
    ).json() as {
      products: Array<{ qty_on_hand: string }>;
      sales: Array<{ id: string }>;
      statements: { balance_sheet: { is_balanced: boolean } };
    };
    assert.equal(afterBoot.products[0].qty_on_hand, '20.0000');
    assert.equal(afterBoot.statements.balance_sheet.is_balanced, true);

    // 6. Partial Sales Return (2 of 5 units) succeeds, and subsequent over-return (4 > 3 remaining) returns 400
    const origSaleId = afterBoot.sales[0].id;
    const retOkRes = await fetch(`${baseUrl}/api/v1/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regData.token}` },
      body: JSON.stringify({
        doc_type: 'RETURN',
        original_invoice_id: origSaleId,
        payment_method: 'CASH',
        idempotency_key: 'api-ret-1',
        lines: [{ product_id: prodJson.product.id, qty: '2', unit_price: '34.50', tax_rate: '15.00' }],
      }),
    });
    assert.equal(retOkRes.status, 201);

    const retOverRes = await fetch(`${baseUrl}/api/v1/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regData.token}` },
      body: JSON.stringify({
        doc_type: 'RETURN',
        original_invoice_id: origSaleId,
        payment_method: 'CASH',
        idempotency_key: 'api-ret-over',
        lines: [{ product_id: prodJson.product.id, qty: '4', unit_price: '34.50', tax_rate: '15.00' }],
      }),
    });
    assert.equal(retOverRes.status, 400);

    // 7. Cashier Directory + Cashier PIN Login + Strict Back-Office 403 Guards + Shift Flow
    const dirRes = await fetch(`${baseUrl}/api/v1/auth/cashiers`);
    assert.equal(dirRes.status, 200);
    const dirJson = (await dirRes.json()) as { cashiers: Array<{ id: string; full_name: string }> };
    const demoCashier = dirJson.cashiers.find((c) => c.full_name.includes('سالم'));
    assert.ok(demoCashier);

    const cLoginRes = await fetch(`${baseUrl}/api/v1/auth/cashier-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cashier_id: demoCashier.id, pin: '1111' }),
    });
    assert.equal(cLoginRes.status, 200);
    const cAuth = (await cLoginRes.json()) as { token: string; user: { role: string } };
    assert.equal(cAuth.user.role, 'CASHIER');

    // Cashier is strictly forbidden from back-office endpoints (403)
    const forbiddenProducts = await fetch(`${baseUrl}/api/v1/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cAuth.token}` },
      body: JSON.stringify({ sku: 'X', name_ar: 'X', cost_price: '1', sale_price: '2' }),
    });
    assert.equal(forbiddenProducts.status, 403);

    const forbiddenJournals = await fetch(`${baseUrl}/api/v1/journals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cAuth.token}` },
      body: JSON.stringify({ description: 'Tamper', lines: [] }),
    });
    assert.equal(forbiddenJournals.status, 403);

    const forbiddenStaff = await fetch(`${baseUrl}/api/v1/staff`, {
      headers: { Authorization: `Bearer ${cAuth.token}` },
    });
    assert.equal(forbiddenStaff.status, 403);

    // Cashier bootstrap contains zero financial ledgers / journals / auditLogs
    const cBootRes = await fetch(`${baseUrl}/api/v1/bootstrap`, {
      headers: { Authorization: `Bearer ${cAuth.token}` },
    });
    assert.equal(cBootRes.status, 200);
    const cBoot = (await cBootRes.json()) as {
      products: Array<{ id: string; sale_price: string; tax_rate: string }>;
      journals: unknown[];
      auditLogs: unknown[];
      purchases: unknown[];
    };
    assert.equal(cBoot.journals.length, 0);
    assert.equal(cBoot.auditLogs.length, 0);
    assert.equal(cBoot.purchases.length, 0);

    // Open cashier shift -> checkout cash sale -> void with Manager PIN override 1234 -> close shift
    const openShiftRes = await fetch(`${baseUrl}/api/v1/pos/sessions/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cAuth.token}` },
      body: JSON.stringify({ opening_cash_base: '5000.00' }),
    });
    assert.equal(openShiftRes.status, 201);
    const { session } = (await openShiftRes.json()) as { session: { id: string } };

    const saleRes = await fetch(`${baseUrl}/api/v1/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cAuth.token}` },
      body: JSON.stringify({
        doc_type: 'SALE',
        payment_method: 'CASH',
        idempotency_key: 'cashier-api-sale-1',
        lines: [{ product_id: cBoot.products[0].id, qty: '1', unit_price: cBoot.products[0].sale_price, tax_rate: cBoot.products[0].tax_rate }],
      }),
    });
    assert.equal(saleRes.status, 201);
    const { invoice } = (await saleRes.json()) as { invoice: { id: string } };

    const voidDeny = await fetch(`${baseUrl}/api/v1/pos/invoices/${invoice.id}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cAuth.token}` },
      body: JSON.stringify({ reason: 'Try without PIN' }),
    });
    assert.equal(voidDeny.status, 403);

    const voidOk = await fetch(`${baseUrl}/api/v1/pos/invoices/${invoice.id}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cAuth.token}` },
      body: JSON.stringify({ reason: 'Wrong item scanned', manager_pin: '1234' }),
    });
    assert.equal(voidOk.status, 200);

    const closeShiftRes = await fetch(`${baseUrl}/api/v1/pos/sessions/${session.id}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cAuth.token}` },
      body: JSON.stringify({ closing_cash_counted_base: '5000.00' }),
    });
    assert.equal(closeShiftRes.status, 200);
    const closedJson = (await closeShiftRes.json()) as {
      session: { status: string; expected_cash_base: string; cash_variance_base: string; blind_mode?: boolean };
    };
    assert.equal(closedJson.session.status, 'CLOSED_PENDING_AUDIT');
    // Blind shift closing redacts expected cash & variance from cashier responses
    assert.equal(closedJson.session.expected_cash_base, '0.00');
    assert.equal(closedJson.session.cash_variance_base, '0.00');
    assert.equal(closedJson.session.blind_mode, true);

    // 8. Manager pre-authorizes POS-03 Shift -> Cashier unlocks by Shift Access Code -> Blind close -> Manager Audit
    const cashierForbiddenCreateShift = await fetch(`${baseUrl}/api/v1/pos/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cAuth.token}` },
      body: JSON.stringify({
        terminal_id: 'POS-03',
        cashier_id: demoCashier.id,
        opening_cash_base: '5000.00',
        shift_access_code: '8899',
      }),
    });
    assert.equal(cashierForbiddenCreateShift.status, 403);

    const createShiftRes = await fetch(`${baseUrl}/api/v1/pos/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${demoData.token}` },
      body: JSON.stringify({
        terminal_id: 'POS-03',
        terminal_name: 'POS 03 Express',
        cashier_id: demoCashier.id,
        opening_cash_base: '5000.00',
        shift_access_code: '8899',
        allow_credit_sales: false,
        allow_invoice_edit_void: false,
        max_discount_pct: '5.00',
      }),
    });
    assert.equal(createShiftRes.status, 201);
    const { session: preShift } = (await createShiftRes.json()) as {
      session: { id: string; status: string; terminal_id: string };
    };
    assert.equal(preShift.status, 'PENDING_HANDOVER');
    assert.equal(preShift.terminal_id, 'POS-03');

    // Invalid Shift Access Code returns 401
    const badCodeRes = await fetch(`${baseUrl}/api/v1/auth/shift-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shift_access_code: '0000' }),
    });
    assert.equal(badCodeRes.status, 401);

    // Valid Shift Access Code unlocks shift and locks token to shift_id + terminal_id
    const shiftLoginRes = await fetch(`${baseUrl}/api/v1/auth/shift-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shift_access_code: '8899' }),
    });
    assert.equal(shiftLoginRes.status, 200);
    const shiftAuth = (await shiftLoginRes.json()) as {
      token: string;
      user: { shift_id: string; terminal_id: string };
      session: { id: string; status: string; expected_cash_base: string; blind_mode?: boolean };
    };
    assert.equal(shiftAuth.user.shift_id, preShift.id);
    assert.equal(shiftAuth.user.terminal_id, 'POS-03');
    assert.equal(shiftAuth.session.status, 'ACTIVE');
    assert.equal(shiftAuth.session.expected_cash_base, '0.00');
    assert.equal(shiftAuth.session.blind_mode, true);

    // Shift-locked checkout: Cash sale succeeds, Credit blocked, cross-shift session_id blocked
    const shiftSaleRes = await fetch(`${baseUrl}/api/v1/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${shiftAuth.token}` },
      body: JSON.stringify({
        doc_type: 'SALE',
        payment_method: 'CASH',
        idempotency_key: 'shift-api-sale-1',
        lines: [{ product_id: cBoot.products[0].id, qty: '1', unit_price: cBoot.products[0].sale_price, tax_rate: cBoot.products[0].tax_rate }],
      }),
    });
    assert.equal(shiftSaleRes.status, 201);
    const { invoice: shiftInv } = (await shiftSaleRes.json()) as { invoice: { session_id: string; terminal_id: string; total_base: string } };
    assert.equal(shiftInv.session_id, preShift.id);
    assert.equal(shiftInv.terminal_id, 'POS-03');

    const creditBlockedRes = await fetch(`${baseUrl}/api/v1/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${shiftAuth.token}` },
      body: JSON.stringify({
        doc_type: 'SALE',
        payment_method: 'CREDIT',
        idempotency_key: 'shift-api-credit-blocked',
        lines: [{ product_id: cBoot.products[0].id, qty: '1', unit_price: cBoot.products[0].sale_price, tax_rate: cBoot.products[0].tax_rate }],
      }),
    });
    assert.equal(creditBlockedRes.status, 400);

    const crossShiftRes = await fetch(`${baseUrl}/api/v1/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${shiftAuth.token}` },
      body: JSON.stringify({
        doc_type: 'SALE',
        session_id: session.id,
        payment_method: 'CASH',
        idempotency_key: 'shift-api-cross',
        lines: [{ product_id: cBoot.products[0].id, qty: '1', unit_price: cBoot.products[0].sale_price, tax_rate: cBoot.products[0].tax_rate }],
      }),
    });
    assert.equal(crossShiftRes.status, 403);

    // Cashier GET /api/v1/pos/sessions hides expected cash and sales totals
    const cashierSessionsRes = await fetch(`${baseUrl}/api/v1/pos/sessions`, {
      headers: { Authorization: `Bearer ${shiftAuth.token}` },
    });
    assert.equal(cashierSessionsRes.status, 200);
    const cashierSessionsJson = (await cashierSessionsRes.json()) as {
      sessions: Array<{ id: string; expected_cash_base: string; total_cash_sales_base: string; blind_mode?: boolean }>;
    };
    assert.equal(cashierSessionsJson.sessions.length, 1);
    assert.equal(cashierSessionsJson.sessions[0].expected_cash_base, '0.00');
    assert.equal(cashierSessionsJson.sessions[0].total_cash_sales_base, '0.00');

    // Blind Close -> CLOSED_PENDING_AUDIT (expected redacted from cashier)
    const blindCloseRes = await fetch(`${baseUrl}/api/v1/pos/sessions/${preShift.id}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${shiftAuth.token}` },
      body: JSON.stringify({ closing_cash_counted_base: '5200.00' }),
    });
    assert.equal(blindCloseRes.status, 200);
    const blindCloseJson = (await blindCloseRes.json()) as {
      session: { status: string; expected_cash_base: string; cash_variance_base: string };
    };
    assert.equal(blindCloseJson.session.status, 'CLOSED_PENDING_AUDIT');
    assert.equal(blindCloseJson.session.expected_cash_base, '0.00');

    // Closed Shift Access Code returns 409
    const closedReloginRes = await fetch(`${baseUrl}/api/v1/auth/shift-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shift_access_code: '8899' }),
    });
    assert.equal(closedReloginRes.status, 409);

    // Manager sees real expected cash & posts audit
    const mgrSessionsRes = await fetch(`${baseUrl}/api/v1/pos/sessions`, {
      headers: { Authorization: `Bearer ${demoData.token}` },
    });
    assert.equal(mgrSessionsRes.status, 200);
    const mgrSessionsJson = (await mgrSessionsRes.json()) as {
      sessions: Array<{ id: string; expected_cash_base: string; total_cash_sales_base: string }>;
    };
    const mgrShift = mgrSessionsJson.sessions.find((s) => s.id === preShift.id)!;
    assert.ok(Number(mgrShift.total_cash_sales_base) > 0);
    assert.ok(Number(mgrShift.expected_cash_base) > 5000);

    const reviewRes = await fetch(`${baseUrl}/api/v1/pos/sessions/${preShift.id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${demoData.token}` },
      body: JSON.stringify({ notes: 'Verified and posted' }),
    });
    assert.equal(reviewRes.status, 200);
    const reviewJson = (await reviewRes.json()) as { session: { status: string } };
    assert.equal(reviewJson.session.status, 'AUDITED_POSTED');
  } finally {
    server.close();
    db.close();
  }
});


