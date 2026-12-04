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
