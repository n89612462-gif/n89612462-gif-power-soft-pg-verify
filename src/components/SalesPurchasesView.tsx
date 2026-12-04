import React, { useMemo, useState } from 'react';
import type { Language, SalesInvoice } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { formatMoney, pickName, ReceiptModal } from './Formatters.tsx';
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
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [receiptInvoice, setReceiptInvoice] = useState<SalesInvoice | null>(null);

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

  const handleReturnSale = async (inv: SalesInvoice) => {
    if (!inv.lines || inv.lines.length === 0) return;
    setBanner(null);
    try {
      const res = await api.createSale({
        branch_id: inv.branch_id,
        warehouse_id: inv.warehouse_id,
        customer_id: inv.customer_id,
        doc_type: 'RETURN',
        original_invoice_id: inv.id,
        currency_code: inv.currency_code,
        exchange_rate: inv.exchange_rate,
        payment_method: inv.payment_method,
        paid_tx: inv.payment_method === 'CREDIT' ? '0.00' : inv.total_tx,
        idempotency_key: `ret-${inv.id}-${Date.now()}`,
        lines: inv.lines.map((l) => ({
          product_id: l.product_id,
          qty: l.qty,
          unit_price: l.unit_price_tx,
          tax_rate: l.tax_rate,
        })),
      });
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? `تم ترحيل مرتجع المبيعات ${res.invoice.invoice_no}.` : `Posted sales return ${res.invoice.invoice_no}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Return failed' });
    }
  };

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
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('sales')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'sales' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {copy.salesPurchases.salesTab} ({workspace.sales.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('purchases')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'purchases' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {copy.salesPurchases.purchasesTab} ({workspace.purchases.length})
          </button>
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
                {workspace.sales.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {inv.invoice_no}
                      {inv.doc_type === 'RETURN' && (
                        <span className="ms-2 text-[10px] font-semibold text-red-700">RETURN</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-500 whitespace-nowrap">{inv.created_at.slice(0, 10)}</td>
                    <td className="px-4 py-3 text-slate-800">{pickName(lang, inv.customer_name_ar, inv.customer_name_en)}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{inv.payment_method}</td>
                    <td className={`px-4 py-3 text-end font-mono font-bold tabular-nums whitespace-nowrap ${inv.doc_type === 'RETURN' ? 'text-red-700' : 'text-slate-900'}`}>
                      {inv.doc_type === 'RETURN' ? '-' : ''}
                      {formatMoney(inv.total_tx, inv.currency_code)}
                    </td>
                    <td className="px-4 py-3 text-end whitespace-nowrap space-x-1.5 rtl:space-x-reverse">
                      <button
                        type="button"
                        onClick={() => setReceiptInvoice(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>{copy.salesPurchases.viewReceipt}</span>
                      </button>
                      {inv.doc_type === 'SALE' && (
                        <button
                          type="button"
                          onClick={() => handleReturnSale(inv)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{copy.salesPurchases.returnSale}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {workspace.sales.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      {lang === 'ar' ? 'لا توجد فواتير مبيعات بعد.' : 'No sales invoices yet.'}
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
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.purchases.map((pur) => (
                  <tr key={pur.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">{pur.invoice_no}</td>
                    <td className="px-4 py-3 font-mono text-slate-500">{pur.created_at.slice(0, 10)}</td>
                    <td className="px-4 py-3 text-slate-800">{pickName(lang, pur.supplier_name_ar, pur.supplier_name_en)}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{pur.payment_method}</td>
                    <td className="px-4 py-3 text-end font-mono font-bold tabular-nums">
                      {formatMoney(pur.total_tx, pur.currency_code)}
                    </td>
                  </tr>
                ))}
                {workspace.purchases.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      {lang === 'ar' ? 'لا توجد فواتير مشتريات بعد.' : 'No purchase invoices yet.'}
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

      <ReceiptModal invoice={receiptInvoice} company={workspace.company} lang={lang} onClose={() => setReceiptInvoice(null)} />
    </div>
  );
};
