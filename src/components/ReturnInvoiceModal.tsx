import React, { useEffect, useMemo, useState } from 'react';
import type { Language, PurchaseInvoice, SalesInvoice } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import {
  calculateLineTotals,
  calculateRemainingReturnQuantities,
  d,
  validateReturnQuantities,
} from '../shared/accounting.ts';
import { formatMoney, pickName } from './Formatters.tsx';
import { AlertTriangle, ArrowLeftRight, PackageCheck, RotateCcw, X } from 'lucide-react';

export interface ReturnInvoiceModalProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  saleInvoice: SalesInvoice | null;
  purchaseInvoice: PurchaseInvoice | null;
  onClose: () => void;
  onSuccess: (createdDocNo: string, createdSale?: SalesInvoice) => Promise<void> | void;
}

interface EditableReturnLine {
  product_id: string;
  name_ar: string;
  name_en: string;
  unit_price_tx: string;
  tax_rate: string;
  originalQty: string;
  returnedQty: string;
  remainingQty: string;
  returnQty: string;
}

export const ReturnInvoiceModal: React.FC<ReturnInvoiceModalProps> = ({
  lang,
  workspace,
  saleInvoice,
  purchaseInvoice,
  onClose,
  onSuccess,
}) => {
  const copy = t(lang);
  const isSale = Boolean(saleInvoice);
  const invoice = saleInvoice ?? purchaseInvoice;

  const [lines, setLines] = useState<EditableReturnLine[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'CARD' | 'BANK' | 'CREDIT'>('CASH');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allowanceByProduct = useMemo(() => {
    if (!invoice) return {};
    if (saleInvoice) {
      const priorLines = workspace.sales
        .filter((s) => s.doc_type === 'RETURN' && s.original_invoice_id === saleInvoice.id)
        .flatMap((s) => (s.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
      return calculateRemainingReturnQuantities(
        (saleInvoice.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })),
        priorLines
      );
    }
    if (purchaseInvoice) {
      const priorLines = workspace.purchases
        .filter((p) => p.doc_type === 'RETURN' && p.original_invoice_id === purchaseInvoice.id)
        .flatMap((p) => (p.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
      return calculateRemainingReturnQuantities(
        (purchaseInvoice.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })),
        priorLines
      );
    }
    return {};
  }, [invoice, saleInvoice, purchaseInvoice, workspace.sales, workspace.purchases]);

  useEffect(() => {
    if (!invoice) return;
    setError(null);
    setPaymentMethod(invoice.payment_method);

    // Aggregate per product_id in case original invoice had repeated product rows
    const merged = new Map<string, EditableReturnLine>();
    for (const l of invoice.lines ?? []) {
      if (merged.has(l.product_id)) continue;
      const allowance = allowanceByProduct[l.product_id] ?? {
        originalQty: l.qty,
        returnedQty: '0.0000',
        remainingQty: l.qty,
      };
      const remNum = Number(allowance.remainingQty);
      const unitPriceTx = 'unit_price_tx' in l ? l.unit_price_tx : l.unit_cost_tx;
      merged.set(l.product_id, {
        product_id: l.product_id,
        name_ar: l.product_name_ar,
        name_en: l.product_name_en,
        unit_price_tx: unitPriceTx,
        tax_rate: l.tax_rate,
        originalQty: allowance.originalQty,
        returnedQty: allowance.returnedQty,
        remainingQty: allowance.remainingQty,
        returnQty: remNum > 0 ? String(Number(allowance.remainingQty)) : '0',
      });
    }
    setLines(Array.from(merged.values()));
  }, [invoice, allowanceByProduct]);

  const activeReturnLines = useMemo(
    () => lines.filter((l) => Number(l.returnQty) > 0),
    [lines]
  );

  const impact = useMemo(() => {
    if (!invoice) {
      return { netTx: '0.00', taxTx: '0.00', grossTx: '0.00', totalQty: 0, netBase: '0.00', taxBase: '0.00', grossBase: '0.00' };
    }
    let net = d(0);
    let tax = d(0);
    let gross = d(0);
    let totalQty = 0;

    for (const l of activeReturnLines) {
      const qtyNum = Number(l.returnQty);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) continue;
      totalQty += qtyNum;
      const calc = calculateLineTotals({
        qty: String(l.returnQty),
        unitPrice: l.unit_price_tx,
        discountAmount: '0',
        taxRatePercent: l.tax_rate || workspace.company.default_tax_rate,
        taxMode: isSale ? workspace.company.price_tax_mode : 'EXCLUSIVE',
      });
      net = net.add(d(calc.net_tx));
      tax = tax.add(d(calc.tax_tx));
      gross = gross.add(d(calc.gross_tx));
    }

    const rate = d(invoice.exchange_rate || '1');
    return {
      netTx: net.toFixed(2),
      taxTx: tax.toFixed(2),
      grossTx: gross.toFixed(2),
      totalQty,
      netBase: net.mul(rate).toFixed(2),
      taxBase: tax.mul(rate).toFixed(2),
      grossBase: gross.mul(rate).toFixed(2),
    };
  }, [activeReturnLines, invoice, isSale, workspace.company.default_tax_rate, workspace.company.price_tax_mode]);

  if (!invoice) return null;

  const hasRemaining = lines.some((l) => Number(l.remainingQty) > 0);

  const handleQtyChange = (productId: string, rawVal: string) => {
    setError(null);
    setLines((prev) =>
      prev.map((l) => {
        if (l.product_id !== productId) return l;
        if (rawVal === '') return { ...l, returnQty: '' };
        const num = Number(rawVal);
        const maxNum = Number(l.remainingQty);
        if (!Number.isFinite(num) || num < 0) return { ...l, returnQty: '0' };
        if (num > maxNum) {
          setError(
            lang === 'ar'
              ? `الكمية المطلوب إرجاعها (${num}) تتجاوز المتبقي (${maxNum}) للصنف ${pickName(lang, l.name_ar, l.name_en)}.`
              : `Return qty (${num}) exceeds remaining (${maxNum}) for ${pickName(lang, l.name_ar, l.name_en)}.`
          );
          return { ...l, returnQty: String(maxNum) };
        }
        return { ...l, returnQty: rawVal };
      })
    );
  };

  const handleFillAllRemaining = () => {
    setError(null);
    setLines((prev) =>
      prev.map((l) => ({
        ...l,
        returnQty: Number(l.remainingQty) > 0 ? String(Number(l.remainingQty)) : '0',
      }))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const selected = lines.filter((l) => Number(l.returnQty) > 0);
    if (selected.length === 0) {
      setError(
        lang === 'ar'
          ? 'حدد كمية أكبر من الصفر لصنف واحد على الأقل لإتمام المرتجع.'
          : 'Enter a return quantity greater than zero for at least one line.'
      );
      return;
    }

    try {
      validateReturnQuantities(
        selected.map((l) => ({ product_id: l.product_id, qty: l.returnQty })),
        allowanceByProduct
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid return quantities');
      return;
    }

    setSubmitting(true);
    try {
      if (saleInvoice) {
        const res = await api.createSale({
          branch_id: saleInvoice.branch_id,
          warehouse_id: saleInvoice.warehouse_id,
          customer_id: saleInvoice.customer_id,
          doc_type: 'RETURN',
          original_invoice_id: saleInvoice.id,
          currency_code: saleInvoice.currency_code,
          exchange_rate: saleInvoice.exchange_rate,
          payment_method: paymentMethod,
          paid_tx: paymentMethod === 'CREDIT' ? '0.00' : impact.grossTx,
          idempotency_key: `ret-sale-${saleInvoice.id}-${crypto.randomUUID()}`,
          lines: selected.map((l) => ({
            product_id: l.product_id,
            qty: l.returnQty,
            unit_price: l.unit_price_tx,
            tax_rate: l.tax_rate,
          })),
        });
        await onSuccess(res.invoice.invoice_no, res.invoice);
        onClose();
      } else if (purchaseInvoice) {
        const methodForPurchase = paymentMethod === 'CARD' ? 'CASH' : paymentMethod;
        const res = await api.createPurchase({
          branch_id: purchaseInvoice.branch_id,
          warehouse_id: purchaseInvoice.warehouse_id,
          supplier_id: purchaseInvoice.supplier_id,
          doc_type: 'RETURN',
          original_invoice_id: purchaseInvoice.id,
          currency_code: purchaseInvoice.currency_code,
          exchange_rate: purchaseInvoice.exchange_rate,
          payment_method: methodForPurchase,
          paid_tx: methodForPurchase === 'CREDIT' ? '0.00' : impact.grossTx,
          idempotency_key: `ret-pur-${purchaseInvoice.id}-${crypto.randomUUID()}`,
          lines: selected.map((l) => ({
            product_id: l.product_id,
            qty: l.returnQty,
            unit_price: l.unit_price_tx,
            tax_rate: l.tax_rate,
          })),
        });
        await onSuccess(res.invoice.invoice_no);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post return');
    } finally {
      setSubmitting(false);
    }
  };

  const partyName = saleInvoice
    ? pickName(lang, saleInvoice.customer_name_ar, saleInvoice.customer_name_en)
    : purchaseInvoice
      ? pickName(lang, purchaseInvoice.supplier_name_ar, purchaseInvoice.supplier_name_en)
      : '';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isSale ? copy.salesPurchases.returnSale : copy.salesPurchases.returnPurchase}
      data-testid="return-invoice-modal"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-rose-200 rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] text-xs"
      >
        {/* Distinctive Return Modal Header */}
        <div className="bg-rose-50 border-b border-rose-200 px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <RotateCcw className="w-4 h-4 text-rose-700 shrink-0" />
            <h3 className="text-sm font-bold text-rose-950">
              {isSale ? copy.salesPurchases.returnSale : copy.salesPurchases.returnPurchase}
            </h3>
            <span className="px-2 py-0.5 rounded bg-rose-700 text-white text-[10px] font-bold tracking-wide">
              {lang === 'ar' ? 'مرتجع / RETURN' : 'RETURN'}
            </span>
            <span className="font-mono text-xs font-semibold text-rose-800">
              ← {invoice.invoice_no}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.pos.close}
            className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Original Invoice Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div>
              <div className="text-[11px] text-slate-500">{copy.returns.originalRef}</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5">{invoice.invoice_no}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">{copy.salesPurchases.party}</div>
              <div className="font-semibold text-slate-900 truncate mt-0.5">{partyName}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">{copy.salesPurchases.date}</div>
              <div className="font-mono text-slate-700 mt-0.5">{invoice.created_at.slice(0, 10)}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">{copy.salesPurchases.total}</div>
              <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                {formatMoney(invoice.total_tx, invoice.currency_code)}
              </div>
            </div>
          </div>

          {error && (
            <div
              data-testid="return-modal-error"
              className="p-3 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 font-semibold flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
              <span>{error}</span>
            </div>
          )}

          {!hasRemaining ? (
            <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-xl text-slate-600 font-semibold">
              {lang === 'ar'
                ? 'تم إرجاع كامل كميات هذه الفاتورة مسبقاً ولا توجد كميات متبقية للإرجاع.'
                : 'All line quantities on this invoice have already been returned.'}
            </div>
          ) : (
            <>
              {/* Return Lines Table */}
              <div className="flex items-center justify-between">
                <div className="font-bold text-slate-800">
                  {lang === 'ar' ? 'تحديد الأصناف والكميات المرتجعة' : 'Select Return Lines & Quantities'}
                </div>
                <button
                  type="button"
                  onClick={handleFillAllRemaining}
                  className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  {copy.returns.returnAllRemaining}
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5 text-start font-semibold">{copy.salesPurchases.product}</th>
                        <th className="px-3 py-2.5 text-center font-semibold">{copy.returns.origQty}</th>
                        <th className="px-3 py-2.5 text-center font-semibold">{copy.returns.prevReturned}</th>
                        <th className="px-3 py-2.5 text-center font-semibold">{copy.returns.remainingQty}</th>
                        <th className="px-3 py-2.5 text-center font-semibold">{copy.returns.returnQty}</th>
                        <th className="px-3 py-2.5 text-end font-semibold">{copy.pos.price}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lines.map((line) => {
                        const rem = Number(line.remainingQty);
                        return (
                          <tr key={line.product_id} className={rem <= 0 ? 'bg-slate-50/70 opacity-60' : ''}>
                            <td className="px-3 py-2.5 font-semibold text-slate-900">
                              {pickName(lang, line.name_ar, line.name_en)}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono tabular-nums text-slate-600">
                              {Number(line.originalQty)}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono tabular-nums text-rose-700 font-semibold">
                              {Number(line.returnedQty)}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono tabular-nums font-bold text-teal-700">
                              {rem}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                max={rem}
                                step="any"
                                disabled={rem <= 0}
                                value={line.returnQty}
                                onChange={(e) => handleQtyChange(line.product_id, e.target.value)}
                                data-testid={`return-qty-input-${line.product_id}`}
                                aria-label={`${copy.returns.returnQty} ${pickName(lang, line.name_ar, line.name_en)}`}
                                className="w-20 h-8 px-2 text-center font-mono font-bold border border-rose-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-rose-600 disabled:bg-slate-100"
                              />
                            </td>
                            <td className="px-3 py-2.5 text-end font-mono tabular-nums text-slate-800">
                              {formatMoney(line.unit_price_tx, invoice.currency_code)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Refund / Settlement Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {lang === 'ar' ? 'طريقة تسوية المرتجع / الاسترداد' : 'Return Settlement Method'}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(isSale
                      ? ([
                          ['CASH', copy.pos.payCash],
                          ['CARD', copy.pos.payCard],
                          ['BANK', copy.pos.payBank],
                          ['CREDIT', copy.pos.payCredit],
                        ] as const)
                      : ([
                          ['CASH', copy.pos.payCash],
                          ['BANK', copy.pos.payBank],
                          ['CREDIT', copy.pos.payCredit],
                        ] as const)
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaymentMethod(m)}
                        className={`h-9 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                          paymentMethod === m
                            ? 'bg-rose-800 text-white border-rose-800'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-center justify-between">
                  <span className="font-semibold text-rose-900">{copy.pos.returnTotal}</span>
                  <span dir="ltr" className="font-mono text-base font-bold text-rose-800 tabular-nums" data-testid="return-modal-total">
                    -{formatMoney(impact.grossTx, invoice.currency_code)}
                  </span>
                </div>
              </div>

              {/* Direct Accounting & Stock Impact Preview */}
              <div
                data-testid="return-accounting-impact"
                className="bg-slate-900 text-slate-100 rounded-xl p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between border-b border-slate-700 pb-2">
                  <div className="flex items-center gap-2 font-bold text-rose-300">
                    <ArrowLeftRight className="w-4 h-4" />
                    <span>{copy.returns.accountingImpact}</span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-amber-300">
                    <PackageCheck className="w-3.5 h-3.5" />
                    <span>
                      {isSale ? '+' : '-'}
                      {impact.totalQty} {lang === 'ar' ? 'وحدة مخزون' : 'Stock Units'}
                    </span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] font-mono">
                  <div className="space-y-1">
                    <div className="text-slate-400 uppercase">{copy.accounting.debit} (Dr)</div>
                    {isSale ? (
                      <>
                        <div className="flex justify-between text-emerald-300">
                          <span>4100 {lang === 'ar' ? 'مرتجع المبيعات' : 'Sales Returns'}</span>
                          <span className="tabular-nums">{formatMoney(impact.netBase, workspace.company.base_currency)}</span>
                        </div>
                        {d(impact.taxBase).gt(0) && (
                          <div className="flex justify-between text-emerald-300">
                            <span>2200 {lang === 'ar' ? 'عكس ضريبة المخرجات' : 'Output VAT Reversal'}</span>
                            <span className="tabular-nums">{formatMoney(impact.taxBase, workspace.company.base_currency)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-sky-300">
                          <span>1200 {lang === 'ar' ? 'استعادة المخزون (بالتكلفة)' : 'Inventory Restored (COGS)'}</span>
                          <span>WAC × {impact.totalQty}</span>
                        </div>
                      </>
                    ) : (
                      <div className="flex justify-between text-emerald-300">
                        <span>
                          {paymentMethod === 'CREDIT'
                            ? `2100 ${lang === 'ar' ? 'تخفيض ذمم المورد' : 'AP Reduction'}`
                            : `1000 ${lang === 'ar' ? 'استرداد نقدي/بنكي' : 'Cash/Bank Refund'}`}
                        </span>
                        <span className="tabular-nums">{formatMoney(impact.grossBase, workspace.company.base_currency)}</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="text-slate-400 uppercase">{copy.accounting.credit} (Cr)</div>
                    {isSale ? (
                      <>
                        <div className="flex justify-between text-rose-300">
                          <span>
                            {paymentMethod === 'CREDIT'
                              ? `1100 ${lang === 'ar' ? 'تخفيض ذمم العميل' : 'AR Reduction'}`
                              : `1000 ${lang === 'ar' ? 'استرداد النقدية/البنك' : 'Cash/Bank Refund'}`}
                          </span>
                          <span className="tabular-nums">{formatMoney(impact.grossBase, workspace.company.base_currency)}</span>
                        </div>
                        <div className="flex justify-between text-rose-300">
                          <span>5000 {lang === 'ar' ? 'عكس تكلفة البضاعة' : 'COGS Reversal'}</span>
                          <span>WAC × {impact.totalQty}</span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex justify-between text-rose-300">
                          <span>1200 {lang === 'ar' ? 'تخفيض المخزون' : 'Inventory Out'}</span>
                          <span className="tabular-nums">{formatMoney(impact.netBase, workspace.company.base_currency)}</span>
                        </div>
                        {d(impact.taxBase).gt(0) && (
                          <div className="flex justify-between text-rose-300">
                            <span>1300 {lang === 'ar' ? 'عكس ضريبة المدخلات' : 'Input VAT Reversal'}</span>
                            <span className="tabular-nums">{formatMoney(impact.taxBase, workspace.company.base_currency)}</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 h-9 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100 cursor-pointer"
          >
            {copy.pos.close}
          </button>
          {hasRemaining && (
            <button
              type="submit"
              disabled={submitting || activeReturnLines.length === 0}
              data-testid="submit-return-modal-btn"
              className="inline-flex items-center gap-1.5 px-4 h-9 rounded-lg bg-rose-700 text-white font-bold hover:bg-rose-800 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{copy.returns.postReturnBtn}</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
