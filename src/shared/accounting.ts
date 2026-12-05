import Decimal from 'decimal.js';
import type { PriceTaxMode } from './types.ts';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export function d(value: Decimal.Value): Decimal {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new TypeError('Invalid non-finite numeric input');
  }
  return new Decimal(value);
}

export function roundMoney(value: Decimal.Value, places = 2): string {
  return d(value).toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toFixed(places);
}

export function roundQty(value: Decimal.Value, places = 4): string {
  return d(value).toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toFixed(places);
}

export interface CalculatedLineResult {
  qty: string;
  unit_price_tx: string;
  discount_tx: string;
  net_tx: string;
  tax_tx: string;
  gross_tx: string;
}

export function calculateLineTotals(params: {
  qty: string;
  unitPrice: string;
  discountAmount?: string;
  taxRatePercent: string;
  taxMode: PriceTaxMode;
  decimalPlaces?: number;
}): CalculatedLineResult {
  const places = params.decimalPlaces ?? 2;
  const qty = d(params.qty);
  const price = d(params.unitPrice);
  const discount = d(params.discountAmount ?? '0');
  const rate = d(params.taxRatePercent).div(100);

  if (qty.lte(0)) throw new Error('Quantity must be greater than zero');
  if (price.lt(0)) throw new Error('Price cannot be negative');
  if (discount.lt(0)) throw new Error('Discount cannot be negative');

  const grossBeforeDiscount = qty.mul(price);
  if (discount.gt(grossBeforeDiscount)) {
    throw new Error('Discount cannot exceed line amount');
  }

  const effectiveAmount = grossBeforeDiscount.sub(discount);

  if (params.taxMode === 'INCLUSIVE' && rate.gt(0)) {
    const net = effectiveAmount.div(d(1).add(rate));
    const netRounded = net.toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
    const grossRounded = effectiveAmount.toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
    const taxRounded = grossRounded.sub(netRounded);
    return {
      qty: roundQty(qty),
      unit_price_tx: roundMoney(price, places),
      discount_tx: roundMoney(discount, places),
      net_tx: netRounded.toFixed(places),
      tax_tx: taxRounded.toFixed(places),
      gross_tx: grossRounded.toFixed(places),
    };
  }

  const netRounded = effectiveAmount.toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
  const taxRounded = netRounded.mul(rate).toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
  const grossRounded = netRounded.add(taxRounded);

  return {
    qty: roundQty(qty),
    unit_price_tx: roundMoney(price, places),
    discount_tx: roundMoney(discount, places),
    net_tx: netRounded.toFixed(places),
    tax_tx: taxRounded.toFixed(places),
    gross_tx: grossRounded.toFixed(places),
  };
}

export function calculateWeightedAverageCost(params: {
  oldQty: string;
  oldAvgCostBase: string;
  addedQty: string;
  addedUnitCostBase: string;
}): { newQty: string; newAvgCostBase: string } {
  const oldQty = d(params.oldQty);
  const oldAvg = d(params.oldAvgCostBase);
  const addedQty = d(params.addedQty);
  const addedCost = d(params.addedUnitCostBase);

  const newQty = oldQty.add(addedQty);
  if (newQty.lte(0)) {
    return {
      newQty: roundQty(newQty),
      newAvgCostBase: addedCost.gt(0) ? roundMoney(addedCost, 4) : roundMoney(oldAvg, 4),
    };
  }

  // If previous physical stock was negative, value the incoming layer without distorting by deficit cost
  const effectiveOldQty = oldQty.gt(0) ? oldQty : d(0);
  const totalValue = effectiveOldQty.mul(oldAvg).add(addedQty.mul(addedCost));
  const denominator = effectiveOldQty.add(addedQty);
  const newAvg = denominator.gt(0) ? totalValue.div(denominator) : addedCost;

  return {
    newQty: roundQty(newQty),
    newAvgCostBase: roundMoney(newAvg, 4),
  };
}

export function calculateRealizedFxDifference(params: {
  amountTx: string;
  historicalRate: string;
  settlementRate: string;
  partyType: 'CUSTOMER' | 'SUPPLIER';
  decimalPlaces?: number;
}): {
  historicalBase: string;
  settlementBase: string;
  gainLossSigned: string; // positive = FX Gain, negative = FX Loss
} {
  const places = params.decimalPlaces ?? 2;
  const amt = d(params.amountTx);
  const histBase = amt.mul(d(params.historicalRate)).toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
  const settBase = amt.mul(d(params.settlementRate)).toDecimalPlaces(places, Decimal.ROUND_HALF_UP);

  // For AR (Customer): receiving MORE base currency than booked is a GAIN.
  // For AP (Supplier): paying LESS base currency than booked is a GAIN.
  const signedDiff =
    params.partyType === 'CUSTOMER' ? settBase.sub(histBase) : histBase.sub(settBase);

  return {
    historicalBase: histBase.toFixed(places),
    settlementBase: settBase.toFixed(places),
    gainLossSigned: signedDiff.toFixed(places),
  };
}

export function validateJournalBalance(
  lines: Array<{ debit_base: string; credit_base: string }>,
  places = 2
): {
  isBalanced: boolean;
  totalDebitBase: string;
  totalCreditBase: string;
  diffBase: string;
} {
  if (lines.length < 2) {
    throw new Error('Double-entry journal must contain at least 2 lines');
  }
  let totalDr = d(0);
  let totalCr = d(0);
  for (const line of lines) {
    const dr = d(line.debit_base);
    const cr = d(line.credit_base);
    if (dr.lt(0) || cr.lt(0)) {
      throw new Error('Journal line debit/credit cannot be negative');
    }
    if (dr.gt(0) && cr.gt(0)) {
      throw new Error('A single journal line cannot carry both debit and credit');
    }
    totalDr = totalDr.add(dr);
    totalCr = totalCr.add(cr);
  }
  const drFixed = totalDr.toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
  const crFixed = totalCr.toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
  const diff = drFixed.sub(crFixed);
  return {
    isBalanced: diff.eq(0) && drFixed.gt(0),
    totalDebitBase: drFixed.toFixed(places),
    totalCreditBase: crFixed.toFixed(places),
    diffBase: diff.toFixed(places),
  };
}

/**
 * Normalizes USB/Bluetooth HID keyboard-wedge barcode input (Arabic-Indic digits + Arabic keyboard mapping).
 */
export function normalizeBarcodeInput(raw: string): string {
  const arabicIndicMap: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
    '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  };
  return raw
    .trim()
    .replace(/[٠-٩۰-۹]/g, (ch) => arabicIndicMap[ch] ?? ch)
    .replace(/[\r\n\t]+/g, '');
}

export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(code[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(code[12]);
}

/**
 * Browser & Node compatible ZATCA Phase 1 TLV Base64 encoder (UTF-8 byte lengths).
 */
export function encodeZatcaTlv(params: {
  sellerName: string;
  vatNumber: string;
  timestampIso: string;
  totalWithVat: string;
  vatAmount: string;
}): string {
  const encoder = new TextEncoder();
  const fields: Array<[number, string]> = [
    [1, params.sellerName],
    [2, params.vatNumber],
    [3, params.timestampIso],
    [4, params.totalWithVat],
    [5, params.vatAmount],
  ];

  const chunks: Uint8Array[] = [];
  let totalLen = 0;
  for (const [tag, value] of fields) {
    const valBytes = encoder.encode(value);
    if (valBytes.length > 255) {
      throw new Error(`TLV field ${tag} exceeds 255 bytes`);
    }
    const block = new Uint8Array(2 + valBytes.length);
    block[0] = tag;
    block[1] = valBytes.length;
    block.set(valBytes, 2);
    chunks.push(block);
    totalLen += block.length;
  }

  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  if (typeof Buffer !== 'undefined') {
    return Buffer.from(merged).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < merged.length; i++) {
    binary += String.fromCharCode(merged[i]);
  }
  return btoa(binary);
}

export interface ReturnLineAllowance {
  originalQty: string;
  returnedQty: string;
  remainingQty: string;
}

/**
 * Computes original, already-returned, and remaining returnable quantities per product_id
 * using exact Decimal arithmetic to prevent duplicate or excess returns.
 */
export function calculateRemainingReturnQuantities(
  originalLines: Array<{ product_id: string; qty: string }>,
  priorReturnLines: Array<{ product_id: string; qty: string }>
): Record<string, ReturnLineAllowance> {
  const origTotals = new Map<string, Decimal>();
  for (const line of originalLines) {
    const prev = origTotals.get(line.product_id) ?? d(0);
    origTotals.set(line.product_id, prev.add(d(line.qty || '0')));
  }

  const retTotals = new Map<string, Decimal>();
  for (const line of priorReturnLines) {
    const prev = retTotals.get(line.product_id) ?? d(0);
    retTotals.set(line.product_id, prev.add(d(line.qty || '0')));
  }

  const result: Record<string, ReturnLineAllowance> = {};
  for (const [productId, origDec] of origTotals.entries()) {
    const retDec = retTotals.get(productId) ?? d(0);
    const remDec = origDec.sub(retDec);
    result[productId] = {
      originalQty: roundQty(origDec),
      returnedQty: roundQty(retDec),
      remainingQty: roundQty(remDec.gt(0) ? remDec : d(0)),
    };
  }
  return result;
}

/**
 * Validates requested return lines against remaining returnable quantities.
 * Aggregates duplicate product_id rows before comparing so split lines cannot bypass limits.
 */
export function validateReturnQuantities(
  requestedLines: Array<{ product_id: string; qty: string }>,
  allowanceByProduct: Record<string, ReturnLineAllowance>
): void {
  if (!requestedLines || requestedLines.length === 0) {
    throw new Error('Return document must contain at least one line');
  }

  const requestedTotals = new Map<string, Decimal>();
  for (const line of requestedLines) {
    const qty = d(line.qty || '0');
    if (qty.lte(0)) {
      throw new Error('Return quantity must be greater than zero');
    }
    const prev = requestedTotals.get(line.product_id) ?? d(0);
    requestedTotals.set(line.product_id, prev.add(qty));
  }

  for (const [productId, reqQty] of requestedTotals.entries()) {
    const allowance = allowanceByProduct[productId];
    if (!allowance) {
      throw new Error(`Product ${productId} has no eligible sold/purchased quantity to return`);
    }
    const remaining = d(allowance.remainingQty);
    if (reqQty.gt(remaining)) {
      throw new Error(
        `Return quantity (${roundQty(reqQty)}) exceeds remaining returnable quantity (${roundQty(remaining)}) for product ${productId}`
      );
    }
  }
}

/**
 * Normalizes a scanned barcode and populates product form barcode/SKU safely
 * without overwriting an existing SKU already entered by the user.
 */
export function resolveScannedProductFields(
  rawCode: string,
  currentSku: string
): { barcode: string; sku: string; autoFilledSku: boolean } {
  const normalized = normalizeBarcodeInput(rawCode);
  const trimmedSku = currentSku.trim();
  if (!normalized) {
    return {
      barcode: '',
      sku: currentSku,
      autoFilledSku: false,
    };
  }
  return {
    barcode: normalized,
    sku: trimmedSku ? currentSku : normalized,
    autoFilledSku: !trimmedSku,
  };
}

export interface ShiftInvoiceMetricInput {
  doc_type: 'SALE' | 'RETURN';
  status: 'POSTED' | 'VOIDED';
  payment_method: 'CASH' | 'CARD' | 'CREDIT' | 'BANK';
  total_base: string;
  paid_tx: string;
  exchange_rate: string;
}

export interface ShiftSummaryResult {
  openingCashBase: string;
  totalCashSalesBase: string;
  totalCreditSalesBase: string;
  totalCardBankSalesBase: string;
  totalReturnsBase: string;
  expectedCashBase: string;
  cashVarianceBase: string;
  invoiceCount: number;
}

/**
 * Pure Decimal.js calculator for POS cash drawer reconciliation and shift closing summaries.
 * Voided invoices are excluded from net shift totals because their ledger & cash impact is reversed.
 */
export function calculateShiftSummary(params: {
  openingCashBase: string;
  closingCashCountedBase?: string | null;
  invoices: ShiftInvoiceMetricInput[];
}): ShiftSummaryResult {
  const opening = d(params.openingCashBase || '0').toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  let cashDrawer = opening;
  let totalCashSales = d(0);
  let totalCreditSales = d(0);
  let totalCardBankSales = d(0);
  let totalReturns = d(0);
  let activeCount = 0;

  for (const inv of params.invoices) {
    if (inv.status === 'VOIDED') continue;
    activeCount += 1;
    const totalBase = d(inv.total_base || '0').toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const paidBaseRaw = d(inv.paid_tx || '0').mul(d(inv.exchange_rate || '1')).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const paidBase = paidBaseRaw.gt(totalBase) ? totalBase : paidBaseRaw;
    const unpaidBase = totalBase.sub(paidBase);

    if (inv.doc_type === 'SALE') {
      if (inv.payment_method === 'CARD' || inv.payment_method === 'BANK') {
        totalCardBankSales = totalCardBankSales.add(paidBase);
      } else {
        // CASH or partial down-payment on CREDIT hits physical cash drawer
        totalCashSales = totalCashSales.add(paidBase);
        cashDrawer = cashDrawer.add(paidBase);
      }
      if (unpaidBase.gt(0)) {
        totalCreditSales = totalCreditSales.add(unpaidBase);
      }
    } else {
      // RETURN
      totalReturns = totalReturns.add(totalBase);
      if ((inv.payment_method === 'CASH' || inv.payment_method === 'CREDIT') && paidBase.gt(0)) {
        cashDrawer = cashDrawer.sub(paidBase);
      }
    }
  }

  const counted =
    params.closingCashCountedBase !== undefined && params.closingCashCountedBase !== null && params.closingCashCountedBase !== ''
      ? d(params.closingCashCountedBase).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : null;
  const variance = counted ? counted.sub(cashDrawer) : d(0);

  return {
    openingCashBase: opening.toFixed(2),
    totalCashSalesBase: totalCashSales.toFixed(2),
    totalCreditSalesBase: totalCreditSales.toFixed(2),
    totalCardBankSalesBase: totalCardBankSales.toFixed(2),
    totalReturnsBase: totalReturns.toFixed(2),
    expectedCashBase: cashDrawer.toFixed(2),
    cashVarianceBase: variance.toFixed(2),
    invoiceCount: activeCount,
  };
}

/**
 * Pure checkout validation enforcing active shift binding, shift credit permission,
 * max line discount % allowance, and blocking anonymous credit invoices.
 */
export function validatePosCheckoutGuards(params: {
  enforceOpenShift: boolean;
  hasOpenShift: boolean;
  docType: 'SALE' | 'RETURN';
  lineCount: number;
  paymentMethod: 'CASH' | 'CARD' | 'CREDIT' | 'BANK';
  totalTx: string;
  paidTx: string;
  customerId: string | null | undefined;
  allowCreditSales?: boolean;
  maxDiscountPct?: string | number;
  lines?: Array<{ qty: string; unit_price: string; discount_amount?: string }>;
}): void {
  if (params.lineCount <= 0) {
    throw new Error('Invoice must contain at least one line');
  }
  if (params.enforceOpenShift && !params.hasOpenShift) {
    throw new Error('An active cashier shift session is required before POS checkout');
  }
  if (params.allowCreditSales === false && params.paymentMethod === 'CREDIT') {
    throw new Error('Credit sales are disabled for this shift');
  }
  if (params.maxDiscountPct !== undefined && params.lines) {
    const maxPct = d(params.maxDiscountPct || '0');
    for (const line of params.lines) {
      const grossLine = d(line.qty || '0').mul(d(line.unit_price || '0'));
      const disc = d(line.discount_amount || '0');
      if (disc.gt(0)) {
        if (grossLine.lte(0)) {
          throw new Error('Discount cannot exceed line amount');
        }
        const pct = disc.div(grossLine).mul(100);
        if (pct.gt(maxPct.add(d('0.0001')))) {
          throw new Error(`Discount (${pct.toFixed(2)}%) exceeds shift max discount limit (${maxPct.toFixed(2)}%)`);
        }
      }
    }
  }
  const hasCustomer = Boolean(params.customerId && params.customerId.trim());
  const isUnpaid = d(params.paidTx || '0').lt(d(params.totalTx || '0'));
  if ((params.paymentMethod === 'CREDIT' || (params.docType === 'SALE' && isUnpaid)) && !hasCustomer) {
    throw new Error('Customer selection is strictly required for credit / unpaid invoices');
  }
}

/**
 * Validates whether a user can execute a post-checkout void or modification.
 */
export function validatePostCheckoutAuthorization(params: {
  actorRole: 'OWNER' | 'ACCOUNTANT' | 'CASHIER' | 'INVENTORY';
  hasExplicitPermission: boolean;
  shiftAllowsEditVoid?: boolean;
  managerOverrideVerified: boolean;
  reason: string;
}): void {
  if (!params.reason || params.reason.trim().length < 3) {
    throw new Error('A clear mandatory reason (at least 3 characters) is required for post-checkout changes');
  }
  if (params.actorRole === 'OWNER' || params.actorRole === 'ACCOUNTANT') {
    return;
  }
  if (params.managerOverrideVerified) {
    return;
  }
  const shiftOk = params.shiftAllowsEditVoid === undefined ? true : params.shiftAllowsEditVoid;
  if (params.hasExplicitPermission && shiftOk) {
    return;
  }
  throw new Error('Permission denied: cashier requires shift permission or Manager PIN override');
}


