import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateLineTotals,
  calculateRealizedFxDifference,
  calculateWeightedAverageCost,
  d,
  encodeZatcaTlv,
  isValidEan13,
  normalizeBarcodeInput,
  validateJournalBalance,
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
