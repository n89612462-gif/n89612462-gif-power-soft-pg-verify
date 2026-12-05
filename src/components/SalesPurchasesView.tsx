import React, { useMemo, useState } from 'react';
import type { Language, PurchaseInvoice, SalesInvoice } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { calculateRemainingReturnQuantities } from '../shared/accounting.ts';
import { formatMoney, pickName, ReceiptModal } from './Formatters.tsx';
import { ReturnInvoiceModal } from './ReturnInvoiceModal.tsx';
import { Plus, Receipt, RotateCcw, X } from 'lucide-react';

interface SalesPurchasesViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  onRefreshWorkspace: () => Promise<void>;
}

export const SalesPurchasesView: React.FC<SalesPurchasesViewProps> = ({
  lang,
  workspace,
  onRefreshWorkspace,
}) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const [subTab, setSubTab] = useState<'sales' | 'purchases'>('sales');
  const [docFilter, setDocFilter] = useState<'ALL' | 'INVOICES' | 'RETURNS'>('ALL');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [receiptInvoice, setReceiptInvoice] = useState<SalesInvoice | null>(null);
  const [returnSaleTarget, setReturnSaleTarget] = useState<SalesInvoice | null>(null);
  const [returnPurchaseTarget, setReturnPurchaseTarget] = useState<PurchaseInvoice | null>(null);

  // New Purchase modal
  const [purOpen, setPurOpen] = useState(false);
  const suppliers = useMemo(() => workspace.parties.filter((p) => p.party_type === 'SUPPLIER'), [workspace.parties]);
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? '');
  const [purWarehouseId, setPurWarehouseId] = useState(workspace.warehouses[0]?.id ?? '');
  const [purCurrency, setPurCurrency] = useState(baseCur);
  const [purPayMethod, setPurPayMethod] = useState<'CASH' | 'BANK' | 'CREDIT'>('CREDIT');
  const [purLines, setPurLines] = useState<Array<{ product_id: string; qty: string; unit_price: string }>>([
    {
      product_id: workspace.products[0]?.id ?? '',
      qty: '10',
      unit_price: workspace.products[0]?.cost_price ?? '1000.00',
    },
  ]);

  const saleRemainingByInvoice = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of workspace.sales) {
      if (inv.doc_type !== 'SALE' || inv.status === 'VOIDED') continue;
      const prior = workspace.sales
        .filter((r) => r.doc_type === 'RETURN' && r.status !== 'VOIDED' && r.original_invoice_id === inv.id)
        .flatMap((r) => (r.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
      const allowance = calculateRemainingReturnQuantities(
        (inv.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })),
        prior
      );
      const rem = Object.values(allowance).reduce((s, a) => s + Number(a.remainingQty), 0);
      map.set(inv.id, rem);
    }
    return map;
  }, [workspace.sales]);

  const purchaseRemainingByInvoice = useMemo(() => {
    const map = new Map<string, number>();
    for (const pur of workspace.purchases) {
      if (pur.doc_type !== 'PURCHASE') continue;
      const prior = workspace.purchases
        .filter((r) => r.doc_type === 'RETURN' && r.original_invoice_id === pur.id)
        .flatMap((r) => (r.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
      const allowance = calculateRemainingReturnQuantities(
        (pur.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })),
        prior
      );
      const rem = Object.values(allowance).reduce((s, a) => s + Number(a.remainingQty), 0);
      map.set(pur.id, rem);
    }
    return map;
  }, [workspace.purchases]);

  const filteredSales = useMemo(() => {
    return workspace.sales.filter((s) => {
      if (docFilter === 'INVOICES') return s.doc_type === 'SALE';
      if (docFilter === 'RETURNS') return s.doc_type === 'RETURN';
      return true;
    });
  }, [workspace.sales, docFilter]);

  const filteredPurchases = useMemo(() => {
    return workspace.purchases.filter((p) => {
      if (docFilter === 'INVOICES') return p.doc_type === 'PURCHASE';
      if (docFilter === 'RETURNS') return p.doc_type === 'RETURN';
      return true;
    });
  }, [workspace.purchases, docFilter]);

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const sup = supplierId || suppliers[0]?.id;
      if (!sup) throw new Error(lang === 'ar' ? 'يرجى إضافة مورد أولاً' : 'Please add a supplier first');
      const res = await api.createPurchase({
        warehouse_id: purWarehouseId,
        supplier_id: sup,
        doc_type: 'PURCHASE',
        currency_code: purCurrency,
        payment_method: purPayMethod,
        idempotency_key: `pur-${crypto.randomUUID()}`,
        lines: purLines.map((l) => ({
          product_id: l.product_id,
          qty: l.qty,
          unit_price: l.unit_price,
        })),
      });
      await onRefreshWorkspace();
      setPurOpen(false);
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم ترحيل فاتورة المشتريات ${res.invoice.invoice_no} وتحديث متوسط التكلفة WAC.`
            : `Posted purchase invoice ${res.invoice.invoice_no} and updated WAC cost.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Purchase failed' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('sales')}
            data-testid="sp-tab-sales"
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'sales' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {copy.salesPurchases.salesTab} ({workspace.sales.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('purchases')}
            data-testid="sp-tab-purchases"
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'purchases' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {copy.salesPurchases.purchasesTab} ({workspace.purchases.length})
          </button>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 ms-1">
            {(
              [
                ['ALL', lang === 'ar' ? 'الكل' : 'All'],
                ['INVOICES', lang === 'ar' ? 'الفواتير' : 'Invoices'],
                ['RETURNS', lang === 'ar' ? 'المرتجعات [RETURN]' : 'Returns [RETURN]'],
              ] as const
            ).map(([f, label]) => (
              <button
                key={f}
                type="button"
                onClick={() => setDocFilter(f)}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                  docFilter === f
                    ? f === 'RETURNS'
                      ? 'bg-rose-700 text-white'
                      : 'bg-white text-slate-900 shadow-xs'
                    : f === 'RETURNS'
                      ? 'text-rose-700 hover:bg-rose-50'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!supplierId && suppliers[0]) setSupplierId(suppliers[0].id);
            if (purLines.length === 1 && !purLines[0].product_id && workspace.products[0]) {
              setPurLines([{ product_id: workspace.products[0].id, qty: '10', unit_price: workspace.products[0].cost_price }]);
            }
            setPurOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{copy.salesPurchases.newPurchase}</span>
        </button>
      </div>

      {banner && (
        <div
          data-testid="sp-banner"
          className={`p-3 rounded-lg border text-xs font-medium ${
            banner.type === 'ok' ? 'bg-teal-50 border-teal-200 text-teal-800' : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {banner.text}
        </div>
      )}

      {subTab === 'sales' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.invoiceNo}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.date}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.party}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.method}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.total}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSales.map((inv) => {
                  const isReturn = inv.doc_type === 'RETURN';
                  const isVoided = inv.status === 'VOIDED';
                  const remQty = saleRemainingByInvoice.get(inv.id) ?? 0;
                  return (
                    <tr
                      key={inv.id}
                      className={
                        isVoided
                          ? 'bg-slate-50/70 opacity-75'
                          : isReturn
                            ? 'bg-rose-50/45 hover:bg-rose-50/80'
                            : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="px-4 py-3 font-mono font-bold whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={
                              isVoided
                                ? 'text-slate-500 line-through'
                                : isReturn
                                  ? 'text-rose-900'
                                  : 'text-slate-900'
                            }
                          >
                            {inv.invoice_no}
                          </span>
                          {isReturn && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-700 text-white font-sans text-[10px] font-bold">
                              {lang === 'ar' ? 'مرتجع / RETURN' : 'RETURN'}
                            </span>
                          )}
                          {isVoided && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-700 text-white font-sans text-[10px] font-bold">
                              {copy.pos.voidedBadge}
                            </span>
                          )}
                          {inv.last_edited_at && !isVoided && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-sans text-[10px] font-bold">
                              {copy.pos.editedBadge}
                            </span>
                          )}
                        </div>
                        {isReturn && inv.original_invoice_no && (
                          <div className="text-[10px] font-normal text-rose-700 mt-0.5">
                            ← {inv.original_invoice_no}
                          </div>
                        )}
                        {isVoided && inv.void_reason && (
                          <div className="text-[10px] font-normal font-sans text-slate-500 mt-0.5">
                            {inv.void_reason}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-500 whitespace-nowrap">{inv.created_at.slice(0, 10)}</td>
                      <td className="px-4 py-3 text-slate-800">{pickName(lang, inv.customer_name_ar, inv.customer_name_en)}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{inv.payment_method}</td>
                      <td
                        dir="ltr"
                        className={`px-4 py-3 text-end font-mono font-bold tabular-nums whitespace-nowrap ${
                          isVoided
                            ? 'text-slate-400 line-through'
                            : isReturn
                              ? 'text-rose-700'
                              : 'text-slate-900'
                        }`}
                      >
                        {isReturn ? '-' : ''}
                        {formatMoney(inv.total_tx, inv.currency_code)}
                      </td>
                      <td className="px-4 py-3 text-end whitespace-nowrap space-x-1.5 rtl:space-x-reverse">
                        <button
                          type="button"
                          onClick={() => setReceiptInvoice(inv)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>{copy.salesPurchases.viewReceipt}</span>
                        </button>
                        {inv.doc_type === 'SALE' && !isVoided &&
                          (remQty > 0 ? (
                            <button
                              type="button"
                              onClick={() => setReturnSaleTarget(inv)}
                              data-testid={`return-sale-btn-${inv.invoice_no}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-300 bg-rose-50 text-rose-800 font-semibold hover:bg-rose-100 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{copy.salesPurchases.returnSale}</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center px-2 py-1 rounded bg-slate-100 text-slate-500 text-[11px] font-semibold">
                              {copy.salesPurchases.fullyReturned}
                            </span>
                          ))}
                      </td>
                    </tr>
                  );
                })}
                {filteredSales.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      {lang === 'ar' ? 'لا توجد فواتير مبيعات مطابقة.' : 'No matching sales invoices.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.invoiceNo}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.date}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.supplier}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.method}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.total}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPurchases.map((pur) => {
                  const isReturn = pur.doc_type === 'RETURN';
                  const remQty = purchaseRemainingByInvoice.get(pur.id) ?? 0;
                  return (
                    <tr
                      key={pur.id}
                      className={isReturn ? 'bg-amber-50/50 hover:bg-amber-50/80' : 'hover:bg-slate-50/70'}
                    >
                      <td className="px-4 py-3 font-mono font-bold whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={isReturn ? 'text-amber-950' : 'text-slate-900'}>{pur.invoice_no}</span>
                          {isReturn && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-700 text-white font-sans text-[10px] font-bold">
                              {lang === 'ar' ? 'مرتجع / RETURN' : 'RETURN'}
                            </span>
                          )}
                        </div>
                        {isReturn && pur.original_invoice_no && (
                          <div className="text-[10px] font-normal text-amber-800 mt-0.5">
                            ← {pur.original_invoice_no}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-500">{pur.created_at.slice(0, 10)}</td>
                      <td className="px-4 py-3 text-slate-800">{pickName(lang, pur.supplier_name_ar, pur.supplier_name_en)}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{pur.payment_method}</td>
                      <td
                        dir="ltr"
                        className={`px-4 py-3 text-end font-mono font-bold tabular-nums whitespace-nowrap ${
                          isReturn ? 'text-amber-800' : 'text-slate-900'
                        }`}
                      >
                        {isReturn ? '-' : ''}
                        {formatMoney(pur.total_tx, pur.currency_code)}
                      </td>
                      <td className="px-4 py-3 text-end whitespace-nowrap">
                        {pur.doc_type === 'PURCHASE' &&
                          (remQty > 0 ? (
                            <button
                              type="button"
                              onClick={() => setReturnPurchaseTarget(pur)}
                              data-testid={`return-purchase-btn-${pur.invoice_no}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{copy.salesPurchases.returnPurchase}</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center px-2 py-1 rounded bg-slate-100 text-slate-500 text-[11px] font-semibold">
                              {copy.salesPurchases.fullyReturned}
                            </span>
                          ))}
                      </td>
                    </tr>
                  );
                })}
                {filteredPurchases.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      {lang === 'ar' ? 'لا توجد فواتير مشتريات مطابقة.' : 'No matching purchase invoices.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Purchase Invoice Modal */}
      {purOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreatePurchase} className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl p-5 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.salesPurchases.newPurchase}</h3>
              <button type="button" onClick={() => setPurOpen(false)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">{copy.salesPurchases.supplier}</label>
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{pickName(lang, s.name_ar, s.name_en)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.pos.currency}</label>
                <select value={purCurrency} onChange={(e) => setPurCurrency(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg font-mono">
                  {workspace.currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.salesPurchases.method}</label>
                <select value={purPayMethod} onChange={(e) => setPurPayMethod(e.target.value as 'CASH' | 'BANK' | 'CREDIT')} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                  <option value="CREDIT">{copy.pos.payCredit}</option>
                  <option value="CASH">{copy.pos.payCash}</option>
                  <option value="BANK">{copy.pos.payBank}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.pos.warehouse}</label>
              <select value={purWarehouseId} onChange={(e) => setPurWarehouseId(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                {workspace.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{pickName(lang, w.name_ar, w.name_en)}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              {purLines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={line.product_id}
                    onChange={(e) => {
                      const prod = workspace.products.find((p) => p.id === e.target.value);
                      setPurLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, product_id: e.target.value, unit_price: prod?.cost_price ?? l.unit_price } : l
                        )
                      );
                    }}
                    className="col-span-6 h-9 px-2 border border-slate-300 rounded-lg"
                  >
                    {workspace.products.map((p) => (
                      <option key={p.id} value={p.id}>{pickName(lang, p.name_ar, p.name_en)} ({p.sku})</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    value={line.qty}
                    onChange={(e) =>
                      setPurLines((prev) => prev.map((l, i) => (i === idx ? { ...l, qty: e.target.value } : l)))
                    }
                    placeholder={copy.pos.qty}
                    className="col-span-2 h-9 px-2 border border-slate-300 rounded-lg font-mono"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={line.unit_price}
                    onChange={(e) =>
                      setPurLines((prev) => prev.map((l, i) => (i === idx ? { ...l, unit_price: e.target.value } : l)))
                    }
                    placeholder={copy.salesPurchases.unitCost}
                    className="col-span-3 h-9 px-2 border border-slate-300 rounded-lg font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setPurLines((prev) => prev.filter((_, i) => i !== idx))}
                    disabled={purLines.length === 1}
                    className="col-span-1 h-9 text-red-600 disabled:opacity-30"
                  >
                    <X className="w-4 h-4 mx-auto" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setPurLines((prev) => [
                    ...prev,
                    { product_id: workspace.products[0]?.id ?? '', qty: '1', unit_price: workspace.products[0]?.cost_price ?? '100' },
                  ])
                }
                className="text-teal-700 font-semibold hover:underline cursor-pointer"
              >
                + {copy.salesPurchases.addLine}
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPurOpen(false)} className="px-3 py-2 border border-slate-300 rounded-lg">
                {copy.pos.close}
              </button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">
                {copy.salesPurchases.postPurchase}
              </button>
            </div>
          </form>
        </div>
      )}

      <ReturnInvoiceModal
        lang={lang}
        workspace={workspace}
        saleInvoice={returnSaleTarget}
        purchaseInvoice={returnPurchaseTarget}
        onClose={() => {
          setReturnSaleTarget(null);
          setReturnPurchaseTarget(null);
        }}
        onSuccess={async (docNo, createdSale) => {
          await onRefreshWorkspace();
          if (createdSale) setReceiptInvoice(createdSale);
          setBanner({
            type: 'ok',
            text:
              lang === 'ar'
                ? `تم ترحيل المرتجع ${docNo} وعكس القيود والمخزون بنجاح.`
                : `Posted return ${docNo} with ledger & inventory reversal.`,
          });
        }}
      />

      <ReceiptModal invoice={receiptInvoice} company={workspace.company} lang={lang} onClose={() => setReceiptInvoice(null)} />
    </div>
  );
};
