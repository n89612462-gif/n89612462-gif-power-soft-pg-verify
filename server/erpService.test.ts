import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './db.ts';
import { ErpService } from './erpService.ts';

test('End-to-end ERP accounting flow: company creation -> product -> purchase -> sale -> FX payment -> reversal -> balanced statements', () => {
  const db = openDatabase(':memory:');
  const erp = new ErpService(db);

  // 1. Register isolated company
  const reg = erp.registerCompanyAndUser({
    company_name_ar: 'شركة الاختبار التجارية',
    company_name_en: 'Test Commercial Co.',
    base_currency: 'YER',
    price_tax_mode: 'EXCLUSIVE',
    default_tax_rate: '5.00',
    full_name: 'Tariq Al-Yemeni',
    email: 'tariq@test.ye',
    password: 'Password123',
    opening_cash: '1000000.00',
  });
  const cid = reg.company.id;

  // 2. Add supplier and customer
  const sup = erp.createParty(cid, 'tariq@test.ye', {
    party_type: 'SUPPLIER',
    name_ar: 'مورد الجملة',
    name_en: 'Wholesale Supplier',
  });
  const cust = erp.createParty(cid, 'tariq@test.ye', {
    party_type: 'CUSTOMER',
    name_ar: 'مؤسسة النور للتجارة',
    name_en: 'Al-Noor Trading',
    credit_limit: '500000.00',
  });

  // 3. Add product with 0 opening stock, then purchase 100 @ 5000 & 100 @ 6000 (WAC -> 5500)
  const prod = erp.createProduct(cid, 'tariq@test.ye', {
    sku: 'RICE-01',
    barcode: '6291009990011',
    name_ar: 'أرز بسمتي 5 كجم',
    name_en: 'Basmati Rice 5kg',
    cost_price: '5000.00',
    sale_price: '7500.00',
    tax_rate: '5.00',
    opening_qty: '0',
  });

  erp.createPurchase(cid, 'tariq@test.ye', {
    supplier_id: sup.id,
    doc_type: 'PURCHASE',
    currency_code: 'YER',
    payment_method: 'CREDIT',
    idempotency_key: 'pur-1',
    lines: [{ product_id: prod.id, qty: '100', unit_price: '5000.00', tax_rate: '5.00' }],
  });
  erp.createPurchase(cid, 'tariq@test.ye', {
    supplier_id: sup.id,
    doc_type: 'PURCHASE',
    currency_code: 'YER',
    payment_method: 'CASH',
    idempotency_key: 'pur-2',
    lines: [{ product_id: prod.id, qty: '100', unit_price: '6000.00', tax_rate: '5.00' }],
  });

  let updatedProd = erp.listProducts(cid).find((p) => p.id === prod.id)!;
  assert.equal(updatedProd.qty_on_hand, '200.0000');
  assert.equal(updatedProd.avg_cost_base, '5500.0000');

  // 4. Credit Sale in USD (20 units @ $15.00 + 5% VAT = $315.00 @ 530 = 166,950 YER)
  const sale = erp.createSale(cid, 'tariq@test.ye', {
    customer_id: cust.id,
    doc_type: 'SALE',
    currency_code: 'USD',
    exchange_rate: '530.0000',
    payment_method: 'CREDIT',
    paid_tx: '0.00',
    idempotency_key: 'sale-1',
    lines: [{ product_id: prod.id, qty: '20', unit_price: '15.00', tax_rate: '5.00' }],
  });
  assert.equal(sale.total_base, '166950.00');

  // Idempotent retry returns exact same invoice without double deduction
  const retrySale = erp.createSale(cid, 'tariq@test.ye', {
    customer_id: cust.id,
    doc_type: 'SALE',
    currency_code: 'USD',
    exchange_rate: '530.0000',
    payment_method: 'CREDIT',
    paid_tx: '0.00',
    idempotency_key: 'sale-1',
    lines: [{ product_id: prod.id, qty: '20', unit_price: '15.00', tax_rate: '5.00' }],
  });
  assert.equal(retrySale.id, sale.id);

  updatedProd = erp.listProducts(cid).find((p) => p.id === prod.id)!;
  assert.equal(updatedProd.qty_on_hand, '180.0000');

  // 5. Partial FX Payment ($100 @ 535 vs 530 -> 500.00 YER Realized FX Gain)
  const receipt = erp.recordPartyPayment(cid, 'tariq@test.ye', {
    party_type: 'CUSTOMER',
    party_id: cust.id,
    method: 'CASH',
    currency_code: 'USD',
    historical_rate: '530.0000',
    settlement_rate: '535.0000',
    amount_tx: '100.00',
    idempotency_key: 'pay-1',
  });
  assert.equal(receipt.fx_gain_loss_base, '500.00');

  // 6. Purchase Return with Cost Variance (10 units returned @ 5000 credit while WAC is 5500 -> 5000 variance)
  erp.createPurchase(cid, 'tariq@test.ye', {
    supplier_id: sup.id,
    doc_type: 'RETURN',
    currency_code: 'YER',
    payment_method: 'CREDIT',
    idempotency_key: 'prn-1',
    lines: [{ product_id: prod.id, qty: '10', unit_price: '5000.00', tax_rate: '5.00' }],
  });

  // 6b. Invoice-linked partial Sales Return (5 of 20 units) + block over-returning (> remaining 15)
  const srn1 = erp.createSale(cid, 'tariq@test.ye', {
    customer_id: cust.id,
    doc_type: 'RETURN',
    original_invoice_id: sale.id,
    currency_code: 'USD',
    exchange_rate: '530.0000',
    payment_method: 'CREDIT',
    paid_tx: '0.00',
    idempotency_key: 'srn-1',
    lines: [{ product_id: prod.id, qty: '5', unit_price: '15.00', tax_rate: '5.00' }],
  });
  assert.equal(srn1.original_invoice_id, sale.id);
  assert.equal(srn1.original_invoice_no, sale.invoice_no);

  assert.throws(
    () =>
      erp.createSale(cid, 'tariq@test.ye', {
        customer_id: cust.id,
        doc_type: 'RETURN',
        original_invoice_id: sale.id,
        currency_code: 'USD',
        exchange_rate: '530.0000',
        payment_method: 'CREDIT',
        paid_tx: '0.00',
        idempotency_key: 'srn-over',
        lines: [{ product_id: prod.id, qty: '16', unit_price: '15.00', tax_rate: '5.00' }],
      }),
    /exceeds remaining returnable quantity/
  );

  // 7. Verify SQLite immutability triggers block modifying posted journal entries & stock movements
  assert.throws(() => {
    db.prepare('UPDATE journal_entries SET description = ? WHERE id = ?').run('tamper', sale.journal_entry_id);
  });
  assert.throws(() => {
    db.prepare('DELETE FROM stock_movements WHERE company_id = ?').run(cid);
  });

  // 8. Verify Journal Reversal creates balanced entry & blocks double reversal
  const rev = erp.reverseJournalEntry(cid, 'tariq@test.ye', receipt.journal_entry_id, 'Test reversal');
  assert.equal(rev.total_debit_base, rev.total_credit_base);
  assert.throws(() => erp.reverseJournalEntry(cid, 'tariq@test.ye', receipt.journal_entry_id, 'Double'));

  // 9. Verify Balance Sheet equation Assets === Liabilities + Equity + Net Income
  const stmts = erp.getFinancialStatements(cid);
  assert.equal(stmts.balance_sheet.is_balanced, true);
  assert.equal(stmts.balance_sheet.delta_base, '0.00');
});

test('Cashier shift binding, anonymous credit block, Manager PIN void/edit override, and shift close reconciliation', () => {
  const db = openDatabase(':memory:');
  const erp = new ErpService(db);

  const reg = erp.registerCompanyAndUser({
    company_name_ar: 'متجر السلامة',
    company_name_en: 'Al-Salama Store',
    base_currency: 'YER',
    price_tax_mode: 'EXCLUSIVE',
    default_tax_rate: '5.00',
    full_name: 'Owner Manager',
    email: 'owner@salama.ye',
    password: 'Password123',
    manager_pin: '9988',
    opening_cash: '50000.00',
  });
  const cid = reg.company.id;

  const cust = erp.createParty(cid, 'owner@salama.ye', {
    party_type: 'CUSTOMER',
    name_ar: 'عميل آجل موثق',
    name_en: 'Verified Credit Buyer',
    credit_limit: '100000.00',
  });

  const prod = erp.createProduct(cid, 'owner@salama.ye', {
    sku: 'TEA-01',
    barcode: '6291009990022',
    name_ar: 'شاي فاخر',
    name_en: 'Premium Tea',
    cost_price: '1000.00',
    sale_price: '2000.00',
    tax_rate: '5.00',
    opening_qty: '50',
  });

  const cashier = erp.createCashier(cid, 'owner@salama.ye', {
    full_name: 'Cashier Restricted',
    pin: '4455',
    can_void_invoice: false,
    can_edit_invoice: false,
  });

  const auth = erp.authenticateCashierByPin(cashier.id, '4455');
  assert.equal(auth.user.role, 'CASHIER');
  assert.equal(auth.user.can_void_invoice, false);

  const cashierActor = {
    userId: auth.user.id,
    email: auth.user.email,
    fullName: auth.user.full_name,
    role: auth.user.role,
  };

  // Cashier cannot check out online without an active shift
  assert.throws(
    () =>
      erp.createSale(
        cid,
        auth.user.email,
        {
          doc_type: 'SALE',
          payment_method: 'CASH',
          idempotency_key: 'no-shift-sale',
          lines: [{ product_id: prod.id, qty: '1', unit_price: '2000.00' }],
        },
        cashierActor
      ),
    /active cashier shift session is required/
  );

  // Open shift with 10,000 float
  const shift = erp.openCashSession(
    cid,
    { userId: auth.user.id, email: auth.user.email, fullName: auth.user.full_name },
    { opening_cash_base: '10000.00' }
  );
  assert.equal(shift.status, 'ACTIVE');

  // Anonymous CREDIT checkout is blocked
  assert.throws(
    () =>
      erp.createSale(
        cid,
        auth.user.email,
        {
          doc_type: 'SALE',
          payment_method: 'CREDIT',
          paid_tx: '0',
          idempotency_key: 'anon-credit',
          lines: [{ product_id: prod.id, qty: '1', unit_price: '2000.00' }],
        },
        cashierActor
      ),
    /Customer selection is strictly required/i
  );

  // Cash sale (2 units @ 2000 + 5% VAT = 4200.00)
  const cashSale = erp.createSale(
    cid,
    auth.user.email,
    {
      doc_type: 'SALE',
      payment_method: 'CASH',
      idempotency_key: 'shift-cash-1',
      lines: [{ product_id: prod.id, qty: '2', unit_price: '2000.00', tax_rate: '5.00' }],
    },
    cashierActor
  );
  assert.equal(cashSale.session_id, shift.id);
  assert.equal(cashSale.total_base, '4200.00');

  // Credit sale (3 units @ 2000 + 5% VAT = 6300.00)
  const creditSale = erp.createSale(
    cid,
    auth.user.email,
    {
      doc_type: 'SALE',
      customer_id: cust.id,
      payment_method: 'CREDIT',
      paid_tx: '0',
      idempotency_key: 'shift-credit-1',
      lines: [{ product_id: prod.id, qty: '3', unit_price: '2000.00', tax_rate: '5.00' }],
    },
    cashierActor
  );
  assert.equal(creditSale.total_base, '6300.00');

  // Restricted cashier cannot void without Manager PIN override
  assert.throws(
    () => erp.voidSalesInvoice(cid, cashierActor, creditSale.id, { reason: 'Customer cancelled' }),
    /Manager PIN override/
  );

  // Wrong Manager PIN override fails with explicit error
  assert.throws(
    () => erp.voidSalesInvoice(cid, cashierActor, creditSale.id, { reason: 'Customer cancelled', manager_pin: '0000' }),
    /Invalid Manager PIN override/
  );

  // Correct Manager PIN override voids invoice, restores stock & AR, and logs override
  const voided = erp.voidSalesInvoice(cid, cashierActor, creditSale.id, {
    reason: 'Customer cancelled order at counter',
    manager_pin: '9988',
  });
  assert.equal(voided.status, 'VOIDED');
  const custAfterVoid = erp.listParties(cid).find((p) => p.id === cust.id)!;
  assert.equal(custAfterVoid.balance_base, '0.00');

  // Restricted cashier edits cashSale to 4 units using Manager PIN override
  const edited = erp.editSalesInvoice(cid, cashierActor, cashSale.id, {
    reason: 'Customer added 2 more units',
    manager_pin: '9988',
    payment_method: 'CASH',
    lines: [{ product_id: prod.id, qty: '4', unit_price: '2000.00', tax_rate: '5.00' }],
  });
  assert.equal(edited.total_base, '8400.00');

  // Expected cash = 10000 + 8400 = 18400.00
  const closed = erp.closeCashSession(
    cid,
    { userId: auth.user.id, email: auth.user.email, role: auth.user.role },
    shift.id,
    { closing_cash_counted_base: '18400.00', notes: 'Balanced drawer' }
  );
  assert.equal(closed.status, 'CLOSED_PENDING_AUDIT');
  assert.equal(closed.expected_cash_base, '18400.00');
  assert.equal(closed.cash_variance_base, '0.00');

  const reviewed = erp.reviewCashSession(cid, 'owner@salama.ye', shift.id, 'Approved by manager');
  assert.equal(reviewed.status, 'AUDITED_POSTED');

  const auditLogs = erp.listAuditLogs(cid);
  assert.ok(auditLogs.some((a) => a.action === 'VOID_SALES_INVOICE' && a.manager_override_by?.includes('Owner Manager')));
  assert.ok(auditLogs.some((a) => a.action === 'EDIT_SALES_INVOICE' && a.session_id === shift.id));

  const stmts = erp.getFinancialStatements(cid);
  assert.equal(stmts.balance_sheet.is_balanced, true);
  assert.equal(stmts.balance_sheet.delta_base, '0.00');
});

test('Manager pre-authorized shift creation, Shift Access Code login, terminal policy enforcement, and blind shift privacy', () => {
  const db = openDatabase(':memory:');
  const erp = new ErpService(db);

  const reg = erp.registerCompanyAndUser({
    company_name_ar: 'شركة النخبة للتجزئة',
    company_name_en: 'Elite Retail Co.',
    base_currency: 'SAR',
    price_tax_mode: 'EXCLUSIVE',
    default_tax_rate: '5.00',
    full_name: 'General Manager',
    email: 'gm@elite.sa',
    password: 'Password123',
    manager_pin: '9988',
    opening_cash: '100000.00',
  });
  const cid = reg.company.id;

  const cust = erp.createParty(cid, 'gm@elite.sa', {
    party_type: 'CUSTOMER',
    name_ar: 'شركة التوريد',
    name_en: 'Supply Corp',
    credit_limit: '50000.00',
  });

  const prod = erp.createProduct(cid, 'gm@elite.sa', {
    sku: 'COF-01',
    barcode: '6281009990033',
    name_ar: 'قهوة مختصة',
    name_en: 'Specialty Coffee',
    cost_price: '1000.00',
    sale_price: '2000.00',
    tax_rate: '5.00',
    opening_qty: '50',
  });

  const cashier = erp.createCashier(cid, 'gm@elite.sa', {
    full_name: 'Omar Cashier',
    pin: '3344',
    can_void_invoice: false,
    can_edit_invoice: false,
  });

  // Manager pre-authorizes a shift on POS-03 with Credit disabled and Max Discount = 5%
  const preShift = erp.createPreAuthorizedShift(cid, 'gm@elite.sa', {
    terminal_id: 'POS-03',
    terminal_name: 'Express Counter 3',
    cashier_id: cashier.id,
    opening_cash_base: '5000.00',
    shift_access_code: '8899',
    allow_credit_sales: false,
    allow_invoice_edit_void: false,
    max_discount_pct: '5.00',
  });
  assert.equal(preShift.status, 'PENDING_HANDOVER');
  assert.equal(preShift.terminal_id, 'POS-03');
  assert.equal(preShift.allow_credit_sales, false);
  assert.equal(preShift.allow_invoice_edit_void, false);
  assert.equal(preShift.max_discount_pct, '5.00');

  // Duplicate active/pending Shift Access Code is rejected
  assert.throws(
    () =>
      erp.createPreAuthorizedShift(cid, 'gm@elite.sa', {
        terminal_id: 'POS-04',
        cashier_id: cashier.id,
        opening_cash_base: '1000.00',
        shift_access_code: '8899',
      }),
    /already assigned/
  );

  // Cashier unlocks shift via single Shift Access Code
  const shiftAuth = erp.authenticateByShiftAccessCode('8899', cid);
  assert.equal(shiftAuth.user.shift_id, preShift.id);
  assert.equal(shiftAuth.user.terminal_id, 'POS-03');
  assert.equal(shiftAuth.session.status, 'ACTIVE');
  assert.equal(shiftAuth.session.blind_mode, true);
  assert.equal(shiftAuth.session.expected_cash_base, '0.00');

  const lockedActor = {
    userId: shiftAuth.user.id,
    email: shiftAuth.user.email,
    fullName: shiftAuth.user.full_name,
    role: shiftAuth.user.role,
    shiftId: shiftAuth.user.shift_id,
    terminalId: shiftAuth.user.terminal_id,
  };

  // Shift policy blocks CREDIT checkout even with registered customer
  assert.throws(
    () =>
      erp.createSale(
        cid,
        shiftAuth.user.email,
        {
          doc_type: 'SALE',
          customer_id: cust.id,
          payment_method: 'CREDIT',
          paid_tx: '0',
          idempotency_key: 'shift-credit-blocked',
          lines: [{ product_id: prod.id, qty: '1', unit_price: '2000.00', tax_rate: '5.00' }],
        },
        lockedActor
      ),
    /Credit sales are disabled for this shift/i
  );

  // Shift policy blocks line discount exceeding 5% (200 / 2000 = 10%)
  assert.throws(
    () =>
      erp.createSale(
        cid,
        shiftAuth.user.email,
        {
          doc_type: 'SALE',
          payment_method: 'CASH',
          idempotency_key: 'shift-disc-blocked',
          lines: [{ product_id: prod.id, qty: '1', unit_price: '2000.00', discount_amount: '200.00', tax_rate: '5.00' }],
        },
        lockedActor
      ),
    /exceeds shift max discount limit/i
  );

  // Valid Cash sale within 5% discount limit: 2 * 2000 - 100 = 3900 + 5% VAT (195) = 4095.00
  const okSale = erp.createSale(
    cid,
    shiftAuth.user.email,
    {
      doc_type: 'SALE',
      payment_method: 'CASH',
      idempotency_key: 'shift-ok-sale',
      lines: [{ product_id: prod.id, qty: '2', unit_price: '2000.00', discount_amount: '100.00', tax_rate: '5.00' }],
    },
    lockedActor
  );
  assert.equal(okSale.session_id, preShift.id);
  assert.equal(okSale.terminal_id, 'POS-03');
  assert.equal(okSale.total_base, '4095.00');

  // Cashier bootstrap redacts expected cash and totals (blind privacy)
  const cashierBoot = erp.getWorkspaceBootstrap(cid, {
    userId: shiftAuth.user.id,
    role: 'CASHIER',
    shiftId: preShift.id,
  });
  assert.equal(cashierBoot.sessions.length, 1);
  assert.equal(cashierBoot.sessions[0].expected_cash_base, '0.00');
  assert.equal(cashierBoot.sessions[0].total_cash_sales_base, '0.00');
  assert.equal(cashierBoot.sessions[0].blind_mode, true);

  // Blind close counts 9000 vs expected 9095 -> variance -95.00
  const closed = erp.closeCashSession(
    cid,
    { userId: shiftAuth.user.id, email: shiftAuth.user.email, role: 'CASHIER', shiftId: preShift.id },
    preShift.id,
    { closing_cash_counted_base: '9000.00', notes: 'Short by 95' }
  );
  assert.equal(closed.status, 'CLOSED_PENDING_AUDIT');
  assert.equal(closed.expected_cash_base, '9095.00');
  assert.equal(closed.cash_variance_base, '-95.00');

  // Closed Shift Access Code cannot log back in
  assert.throws(() => erp.authenticateByShiftAccessCode('8899', cid), /already been closed/i);

  // Manager reviews and approves shift
  const audited = erp.reviewCashSession(cid, 'gm@elite.sa', preShift.id, 'Count variance documented');
  assert.equal(audited.status, 'AUDITED_POSTED');
});


