import React, { useMemo, useState } from 'react';
import type { Language, PurchaseInvoice, SalesInvoice } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { calculateRemainingReturnQuantities, d } from '../shared/accounting.ts';
import { formatMoney, pickName, ReceiptModal } from './Formatters.tsx';
import { ReturnInvoiceModal } from './ReturnInvoiceModal.tsx';
import {
  ArrowUpRight,
  CheckCircle2,
  Receipt,
  RotateCcw,
  Search,
  ShoppingCart,
} from 'lucide-react';

interface ReturnsCenterViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  onRefreshWorkspace: () => Promise<void>;
  onOpenPosReturn?: () => void;
}

export const ReturnsCenterView: React.FC<ReturnsCenterViewProps> = ({
  lang,
  workspace,
  onRefreshWorkspace,
  onOpenPosReturn,
}) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const [subTab, setSubTab] = useState<'all' | 'sales' | 'purchases' | 'create'>('all');
  const [search, setSearch] = useState('');
  const [banner, setBanner] = useState<string | null>(null);
  const [receiptInvoice, setReceiptInvoice] = useState<SalesInvoice | null>(null);
  const [modalSale, setModalSale] = useState<SalesInvoice | null>(null);
  const [modalPurchase, setModalPurchase] = useState<PurchaseInvoice | null>(null);

  const summary = useMemo(() => {
    const grossSales = workspace.sales
      .filter((s) => s.doc_type === 'SALE' && s.status !== 'VOIDED')
      .reduce((acc, s) => acc.add(d(s.total_base)), d(0));
    const salesReturns = workspace.sales
      .filter((s) => s.doc_type === 'RETURN' && s.status !== 'VOIDED')
      .reduce((acc, s) => acc.add(d(s.total_base)), d(0));
    const purchaseReturns = workspace.purchases
      .filter((p) => p.doc_type === 'RETURN')
      .reduce((acc, p) => acc.add(d(p.total_base)), d(0));

    return {
      grossSales: grossSales.toFixed(2),
      salesReturns: salesReturns.toFixed(2),
      netSales: grossSales.sub(salesReturns).toFixed(2),
      purchaseReturns: purchaseReturns.toFixed(2),
    };
  }, [workspace.sales, workspace.purchases]);

  const combinedReturns = useMemo(() => {
    const sRet = workspace.sales
      .filter((s) => s.doc_type === 'RETURN' && s.status !== 'VOIDED')
      .map((s) => ({
        kind: 'SALE_RETURN' as const,
        id: s.id,
        invoice_no: s.invoice_no,
        original_invoice_no: s.original_invoice_no,
        created_at: s.created_at,
        partyName: pickName(lang, s.customer_name_ar, s.customer_name_en),
        payment_method: s.payment_method,
        total_tx: s.total_tx,
        tax_tx: s.tax_tx,
        currency_code: s.currency_code,
        saleObj: s,
      }));
    const pRet = workspace.purchases
      .filter((p) => p.doc_type === 'RETURN')
      .map((p) => ({
        kind: 'PURCHASE_RETURN' as const,
        id: p.id,
        invoice_no: p.invoice_no,
        original_invoice_no: p.original_invoice_no,
        created_at: p.created_at,
        partyName: pickName(lang, p.supplier_name_ar, p.supplier_name_en),
        payment_method: p.payment_method,
        total_tx: p.total_tx,
        tax_tx: p.tax_tx,
        currency_code: p.currency_code,
        saleObj: null,
      }));

    const merged = [...sRet, ...pRet].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const q = search.trim().toLowerCase();
    return merged.filter((item) => {
      if (subTab === 'sales' && item.kind !== 'SALE_RETURN') return false;
      if (subTab === 'purchases' && item.kind !== 'PURCHASE_RETURN') return false;
      if (!q) return true;
      return (
        item.invoice_no.toLowerCase().includes(q) ||
        (item.original_invoice_no ?? '').toLowerCase().includes(q) ||
        item.partyName.toLowerCase().includes(q)
      );
    });
  }, [workspace.sales, workspace.purchases, subTab, search, lang]);

  const eligibleSales = useMemo(() => {
    return workspace.sales
      .filter((s) => s.doc_type === 'SALE' && s.status !== 'VOIDED')
      .map((inv) => {
        const prior = workspace.sales
          .filter((r) => r.doc_type === 'RETURN' && r.status !== 'VOIDED' && r.original_invoice_id === inv.id)
          .flatMap((r) => (r.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
        const allowance = calculateRemainingReturnQuantities(
          (inv.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })),
          prior
        );
        const remainingTotal = Object.values(allowance).reduce((s, a) => s + Number(a.remainingQty), 0);
        return { inv, remainingTotal };
      });
  }, [workspace.sales]);

  const eligiblePurchases = useMemo(() => {
    return workspace.purchases
      .filter((p) => p.doc_type === 'PURCHASE')
      .map((inv) => {
        const prior = workspace.purchases
          .filter((r) => r.doc_type === 'RETURN' && r.original_invoice_id === inv.id)
          .flatMap((r) => (r.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
        const allowance = calculateRemainingReturnQuantities(
          (inv.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })),
          prior
        );
        const remainingTotal = Object.values(allowance).reduce((s, a) => s + Number(a.remainingQty), 0);
        return { inv, remainingTotal };
      });
  }, [workspace.purchases]);

  return (
    <div className="space-y-5" data-testid="returns-center-view">
      {/* Header Banner */}
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <RotateCcw className="w-5 h-5 text-rose-700" />
            <h1 className="text-base font-bold text-rose-950">{copy.returns.title}</h1>
            <span className="px-2 py-0.5 rounded bg-rose-700 text-white text-[10px] font-bold">
              {lang === 'ar' ? 'مرتجع / RETURN' : 'RETURN'}
            </span>
          </div>
          <p className="text-xs text-rose-800">{copy.returns.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenPosReturn && (
            <button
              type="button"
              onClick={onOpenPosReturn}
              data-testid="returns-open-pos-btn"
              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg bg-rose-700 text-white text-xs font-bold hover:bg-rose-800 cursor-pointer whitespace-nowrap"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>{copy.pos.returnMode}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubTab('create')}
            data-testid="returns-create-tab-btn"
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg border border-rose-300 bg-white text-rose-800 text-xs font-bold hover:bg-rose-100 cursor-pointer whitespace-nowrap"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>{copy.returns.createTab}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">{copy.returns.grossSales}</div>
          <div dir="ltr" className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
            {formatMoney(summary.grossSales, baseCur)}
          </div>
        </div>
        <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-rose-800">{copy.returns.totalSalesReturns}</div>
          <div dir="ltr" className="mt-1 text-lg font-bold font-mono tabular-nums text-rose-700" data-testid="returns-sales-total">
            -{formatMoney(summary.salesReturns, baseCur)}
          </div>
        </div>
        <div className="bg-white border border-teal-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-teal-800">{copy.returns.netSales}</div>
          <div dir="ltr" className="mt-1 text-lg font-bold font-mono tabular-nums text-teal-700">
            {formatMoney(summary.netSales, baseCur)}
          </div>
        </div>
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-amber-900">{copy.returns.totalPurchaseReturns}</div>
          <div dir="ltr" className="mt-1 text-lg font-bold font-mono tabular-nums text-amber-800" data-testid="returns-purchase-total">
            -{formatMoney(summary.purchaseReturns, baseCur)}
          </div>
        </div>
      </div>

      {banner && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', copy.returns.allTab],
              ['sales', copy.returns.salesReturnsTab],
              ['purchases', copy.returns.purchaseReturnsTab],
              ['create', copy.returns.createTab],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                subTab === id ? 'bg-rose-800 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab !== 'create' && (
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'ar' ? 'بحث برقم المرتجع أو الفاتورة الأصلية...' : 'Search return or original invoice no...'}
              className="w-full h-9 ps-9 pe-3 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-600 focus:bg-white"
            />
          </div>
        )}
      </div>

      {/* Main Content */}
      {subTab === 'create' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Eligible Sales Invoices */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-xs text-slate-900">
              {copy.salesPurchases.salesTab}
            </div>
            <div className="divide-y divide-slate-100">
              {eligibleSales.map(({ inv, remainingTotal }) => (
                <div key={inv.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-slate-900">{inv.invoice_no}</div>
                    <div className="text-slate-500 truncate">
                      {pickName(lang, inv.customer_name_ar, inv.customer_name_en)} · {formatMoney(inv.total_tx, inv.currency_code)}
                    </div>
                  </div>
                  {remainingTotal > 0 ? (
                    <button
                      type="button"
                      onClick={() => setModalSale(inv)}
                      className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 font-semibold hover:bg-rose-100 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{copy.salesPurchases.returnSale} ({remainingTotal})</span>
                    </button>
                  ) : (
                    <span className="px-2 py-1 rounded bg-slate-100 text-slate-500 font-semibold shrink-0">
                      {copy.salesPurchases.fullyReturned}
                    </span>
                  )}
                </div>
              ))}
              {eligibleSales.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  {lang === 'ar' ? 'لا توجد فواتير مبيعات بعد.' : 'No sales invoices yet.'}
                </div>
              )}
            </div>
          </div>

          {/* Eligible Purchase Invoices */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-bold text-xs text-slate-900">
              {copy.salesPurchases.purchasesTab}
            </div>
            <div className="divide-y divide-slate-100">
              {eligiblePurchases.map(({ inv, remainingTotal }) => (
                <div key={inv.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-slate-900">{inv.invoice_no}</div>
                    <div className="text-slate-500 truncate">
                      {pickName(lang, inv.supplier_name_ar, inv.supplier_name_en)} · {formatMoney(inv.total_tx, inv.currency_code)}
                    </div>
                  </div>
                  {remainingTotal > 0 ? (
                    <button
                      type="button"
                      onClick={() => setModalPurchase(inv)}
                      className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{copy.salesPurchases.returnPurchase} ({remainingTotal})</span>
                    </button>
                  ) : (
                    <span className="px-2 py-1 rounded bg-slate-100 text-slate-500 font-semibold shrink-0">
                      {copy.salesPurchases.fullyReturned}
                    </span>
                  )}
                </div>
              ))}
              {eligiblePurchases.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  {lang === 'ar' ? 'لا توجد فواتير مشتريات بعد.' : 'No purchase invoices yet.'}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-rose-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-rose-50/70 border-b border-rose-200 text-rose-950">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.invoiceNo}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.returns.originalRef}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.date}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.party}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.method}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.total}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {combinedReturns.map((ret) => (
                  <tr key={ret.id} className="bg-rose-50/20 hover:bg-rose-50/60">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-rose-900">{ret.invoice_no}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            ret.kind === 'SALE_RETURN' ? 'bg-rose-700 text-white' : 'bg-amber-700 text-white'
                          }`}
                        >
                          {ret.kind === 'SALE_RETURN'
                            ? copy.returns.salesReturnBadge
                            : copy.returns.purchaseReturnBadge}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                      {ret.original_invoice_no ? `← ${ret.original_invoice_no}` : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-500 whitespace-nowrap">{ret.created_at.slice(0, 10)}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{ret.partyName}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{ret.payment_method}</td>
                    <td dir="ltr" className="px-4 py-3 text-end font-mono font-bold tabular-nums text-rose-700 whitespace-nowrap">
                      -{formatMoney(ret.total_tx, ret.currency_code)}
                    </td>
                    <td className="px-4 py-3 text-end whitespace-nowrap">
                      {ret.saleObj ? (
                        <button
                          type="button"
                          onClick={() => setReceiptInvoice(ret.saleObj)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 bg-white text-rose-800 hover:bg-rose-50 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>{copy.salesPurchases.viewReceipt}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {combinedReturns.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      {lang === 'ar'
                        ? 'لا توجد حركات مرتجع مسجلة حتى الآن. اضغط "إنشاء مرتجع من فاتورة" أو افتح وضع المرتجع في نقطة البيع.'
                        : 'No returns posted yet. Click "Create Return from Invoice" or open POS Return Mode.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ReturnInvoiceModal
        lang={lang}
        workspace={workspace}
        saleInvoice={modalSale}
        purchaseInvoice={modalPurchase}
        onClose={() => {
          setModalSale(null);
          setModalPurchase(null);
        }}
        onSuccess={async (docNo, createdSale) => {
          await onRefreshWorkspace();
          if (createdSale) setReceiptInvoice(createdSale);
          setBanner(
            lang === 'ar'
              ? `تم ترحيل مستند المرتجع ${docNo} وعكس القيود والمخزون بنجاح.`
              : `Posted return ${docNo} and reversed ledger & stock movements.`
          );
          setSubTab('all');
        }}
      />

      <ReceiptModal invoice={receiptInvoice} company={workspace.company} lang={lang} onClose={() => setReceiptInvoice(null)} />
    </div>
  );
};
