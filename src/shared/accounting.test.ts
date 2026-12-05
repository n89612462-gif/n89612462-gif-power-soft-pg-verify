import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateLineTotals,
  calculateRealizedFxDifference,
  calculateRemainingReturnQuantities,
  calculateShiftSummary,
  calculateWeightedAverageCost,
  d,
  encodeZatcaTlv,
  isValidEan13,
  normalizeBarcodeInput,
  resolveScannedProductFields,
  validateJournalBalance,
  validatePosCheckoutGuards,
  validatePostCheckoutAuthorization,
  validateReturnQuantities,
} from './accounting.ts';

test('decimal arithmetic eliminates binary float drift (0.1 + 0.2 === 0.30)', () => {
  assert.equal(d('0.1').add(d('0.2')).toFixed(2), '0.30');
  assert.throws(() => d(Number.NaN), TypeError);
});

test('tax calculator handles exclusive and inclusive repeating-decimal taxes accurately', () => {
  const excl = calculateLineTotals({
    qty: '2',
    unitPrice: '100',
    discountAmount: '0',
    taxRatePercent: '15',
    taxMode: 'EXCLUSIVE',
  });
  assert.equal(excl.net_tx, '200.00');
  assert.equal(excl.tax_tx, '30.00');
  assert.equal(excl.gross_tx, '230.00');

  const incl = calculateLineTotals({
    qty: '1',
    unitPrice: '15.75',
    discountAmount: '0',
    taxRatePercent: '5',
    taxMode: 'INCLUSIVE',
  });
  assert.equal(incl.net_tx, '15.00');
  assert.equal(incl.tax_tx, '0.75');
  assert.equal(incl.gross_tx, '15.75');
});

test('WAC inventory valuation updates unit cost cleanly across multiple receipts', () => {
  const r1 = calculateWeightedAverageCost({
    oldQty: '100',
    oldAvgCostBase: '5000',
    addedQty: '100',
    addedUnitCostBase: '6000',
  });
  assert.equal(r1.newQty, '200.0000');
  assert.equal(r1.newAvgCostBase, '5500.0000');
});

test('realized FX calculates gains and losses for AR and AP settlements', () => {
  const arGain = calculateRealizedFxDifference({
    amountTx: '100',
    historicalRate: '530',
    settlementRate: '535',
    partyType: 'CUSTOMER',
  });
  assert.equal(arGain.historicalBase, '53000.00');
  assert.equal(arGain.settlementBase, '53500.00');
  assert.equal(arGain.gainLossSigned, '500.00');

  const apLoss = calculateRealizedFxDifference({
    amountTx: '100',
    historicalRate: '530',
    settlementRate: '535',
    partyType: 'SUPPLIER',
  });
  assert.equal(apLoss.gainLossSigned, '-500.00');
});

test('double-entry validator enforces balanced entries and rejects unbalanced lines', () => {
  const ok = validateJournalBalance([
    { debit_base: '105.00', credit_base: '0.00' },
    { debit_base: '0.00', credit_base: '100.00' },
    { debit_base: '0.00', credit_base: '5.00' },
  ]);
  assert.equal(ok.isBalanced, true);
  assert.equal(ok.totalDebitBase, '105.00');

  const bad = validateJournalBalance([
    { debit_base: '105.00', credit_base: '0.00' },
    { debit_base: '0.00', credit_base: '104.99' },
  ]);
  assert.equal(bad.isBalanced, false);
  assert.equal(bad.diffBase, '0.01');
});

test('ZATCA TLV Base64 encodes Arabic UTF-8 byte lengths & normalizes Arabic-Indic barcodes', () => {
  const b64 = encodeZatcaTlv({
    sellerName: 'متجر النخبة',
    vatNumber: '310123456700003',
    timestampIso: '2026-12-02T12:00:00Z',
    totalWithVat: '115.00',
    vatAmount: '15.00',
  });
  const bytes = Buffer.from(b64, 'base64');
  assert.equal(bytes[0], 1);
  assert.equal(bytes[1], Buffer.byteLength('متجر النخبة', 'utf8'));

  assert.equal(normalizeBarcodeInput('٦٢٩١٠٠٤١٥٠١٢٥\r\n'), '6291004150125');
  assert.equal(isValidEan13('6291004150125'), false);
  assert.equal(isValidEan13('4006381333931'), true);
});

test('return allowance tracks partial returns and blocks excess or duplicate returns', () => {
  const allowance = calculateRemainingReturnQuantities(
    [
      { product_id: 'p1', qty: '5' },
      { product_id: 'p2', qty: '3' },
    ],
    [{ product_id: 'p1', qty: '2' }]
  );
  assert.equal(allowance.p1.originalQty, '5.0000');
  assert.equal(allowance.p1.returnedQty, '2.0000');
  assert.equal(allowance.p1.remainingQty, '3.0000');
  assert.equal(allowance.p2.remainingQty, '3.0000');

  // Valid partial return
  validateReturnQuantities([{ product_id: 'p1', qty: '3' }], allowance);

  // Split duplicate lines exceeding remaining (2 + 2 = 4 > 3) must fail
  assert.throws(
    () =>
      validateReturnQuantities(
        [
          { product_id: 'p1', qty: '2' },
          { product_id: 'p1', qty: '2' },
        ],
        allowance
      ),
    /exceeds remaining returnable quantity/
  );

  // Product not in original invoice must fail
  assert.throws(
    () => validateReturnQuantities([{ product_id: 'p99', qty: '1' }], allowance),
    /no eligible sold\/purchased quantity/
  );
});

test('resolveScannedProductFields normalizes Arabic-Indic digits and fills SKU only when empty', () => {
  const withEmptySku = resolveScannedProductFields(' ٦٢٩١٠٠٩٩٩٨٨٨١\n', '');
  assert.equal(withEmptySku.barcode, '6291009998881');
  assert.equal(withEmptySku.sku, '6291009998881');
  assert.equal(withEmptySku.autoFilledSku, true);

  const withExistingSku = resolveScannedProductFields('CODE-128-XYZ', 'PR-777');
  assert.equal(withExistingSku.barcode, 'CODE-128-XYZ');
  assert.equal(withExistingSku.sku, 'PR-777');
  assert.equal(withExistingSku.autoFilledSku, false);
});

test('calculateShiftSummary reconciles opening float, cash/credit/card sales, returns, voided exclusion, and variance', () => {
  const summary = calculateShiftSummary({
    openingCashBase: '10000.00',
    closingCashCountedBase: '13450.00',
    invoices: [
      { doc_type: 'SALE', status: 'POSTED', payment_method: 'CASH', total_base: '5000.00', paid_tx: '5000.00', exchange_rate: '1' },
      { doc_type: 'SALE', status: 'POSTED', payment_method: 'CREDIT', total_base: '4000.00', paid_tx: '0.00', exchange_rate: '1' },
      { doc_type: 'SALE', status: 'POSTED', payment_method: 'CARD', total_base: '2500.00', paid_tx: '2500.00', exchange_rate: '1' },
      { doc_type: 'RETURN', status: 'POSTED', payment_method: 'CASH', total_base: '1500.00', paid_tx: '1500.00', exchange_rate: '1' },
      // Voided cash invoice must be ignored in net totals
      { doc_type: 'SALE', status: 'VOIDED', payment_method: 'CASH', total_base: '9999.00', paid_tx: '9999.00', exchange_rate: '1' },
    ],
  });

  assert.equal(summary.totalCashSalesBase, '5000.00');
  assert.equal(summary.totalCreditSalesBase, '4000.00');
  assert.equal(summary.totalCardBankSalesBase, '2500.00');
  assert.equal(summary.totalReturnsBase, '1500.00');
  assert.equal(summary.expectedCashBase, '13500.00');
  assert.equal(summary.cashVarianceBase, '-50.00');
  assert.equal(summary.invoiceCount, 4);
});

test('POS checkout guards enforce active shift, credit permission, max discount %, & block anonymous credit', () => {
  assert.throws(
    () =>
      validatePosCheckoutGuards({
        enforceOpenShift: true,
        hasOpenShift: false,
        lineCount: 1,
        docType: 'SALE',
        paymentMethod: 'CASH',
        totalTx: '100',
        paidTx: '100',
        customerId: null,
      }),
    /active cashier shift session/i
  );

  assert.throws(
    () =>
      validatePosCheckoutGuards({
        enforceOpenShift: true,
        hasOpenShift: true,
        lineCount: 1,
        docType: 'SALE',
        paymentMethod: 'CREDIT',
        totalTx: '100',
        paidTx: '0',
        customerId: 'cust-1',
        allowCreditSales: false,
      }),
    /Credit sales are disabled/i
  );

  assert.throws(
    () =>
      validatePosCheckoutGuards({
        enforceOpenShift: true,
        hasOpenShift: true,
        lineCount: 1,
        docType: 'SALE',
        paymentMethod: 'CASH',
        totalTx: '90',
        paidTx: '90',
        customerId: null,
        maxDiscountPct: '5.00',
        lines: [{ qty: '1', unit_price: '100', discount_amount: '10' }],
      }),
    /exceeds shift max discount limit/i
  );

  assert.throws(
    () =>
      validatePosCheckoutGuards({
        enforceOpenShift: true,
        hasOpenShift: true,
        lineCount: 1,
        docType: 'SALE',
        paymentMethod: 'CREDIT',
        totalTx: '100',
        paidTx: '0',
        customerId: null,
      }),
    /Customer selection is strictly required/i
  );

  validatePosCheckoutGuards({
    enforceOpenShift: true,
    hasOpenShift: true,
    lineCount: 1,
    docType: 'SALE',
    paymentMethod: 'CREDIT',
    totalTx: '95',
    paidTx: '0',
    customerId: 'cust-1',
    allowCreditSales: true,
    maxDiscountPct: '10.00',
    lines: [{ qty: '1', unit_price: '100', discount_amount: '5' }],
  });
});

test('post-checkout authorization requires mandatory reason and shift permission or Manager PIN override', () => {
  assert.throws(
    () =>
      validatePostCheckoutAuthorization({
        actorRole: 'CASHIER',
        hasExplicitPermission: true,
        shiftAllowsEditVoid: true,
        managerOverrideVerified: false,
        reason: ' ',
      }),
    /mandatory reason/i
  );

  assert.throws(
    () =>
      validatePostCheckoutAuthorization({
        actorRole: 'CASHIER',
        hasExplicitPermission: true,
        shiftAllowsEditVoid: false,
        managerOverrideVerified: false,
        reason: 'Wrong item scanned',
      }),
    /Manager PIN override/i
  );

  // Permitted with Manager PIN override even if shift disallows direct edit/void
  validatePostCheckoutAuthorization({
    actorRole: 'CASHIER',
    hasExplicitPermission: false,
    shiftAllowsEditVoid: false,
    managerOverrideVerified: true,
    reason: 'Customer changed payment method',
  });
});

