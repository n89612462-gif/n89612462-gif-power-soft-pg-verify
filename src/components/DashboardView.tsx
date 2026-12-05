import React from 'react';
import type { Language } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import type { NavTab } from './LayoutShell.tsx';
import { t } from '../lib/i18n.ts';
import { formatMoney, pickName } from './Formatters.tsx';
import { d } from '../shared/accounting.ts';
import {
  TrendingUp,
  Wallet,
  PackageCheck,
  AlertTriangle,
  Scale,
  ShoppingCart,
  Plus,
  BookOpen,
  ArrowUpRight,
  RotateCcw,
} from 'lucide-react';

interface DashboardViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  onNavigate: (tab: NavTab) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ lang, workspace, onNavigate }) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const { income_statement: is, balance_sheet: bs } = workspace.statements;

  const cashAndBank = workspace.accounts
    .filter((a) => a.system_role === 'CASH' || a.system_role === 'BANK')
    .reduce((acc, a) => acc.add(d(a.balance_base)), d(0));

  const invValue = workspace.accounts
    .filter((a) => a.system_role === 'INVENTORY')
    .reduce((acc, a) => acc.add(d(a.balance_base)), d(0));

  const receivables = workspace.accounts
    .filter((a) => a.system_role === 'AR')
    .reduce((acc, a) => acc.add(d(a.balance_base)), d(0));

  const payables = workspace.accounts
    .filter((a) => a.system_role === 'AP')
    .reduce((acc, a) => acc.add(d(a.balance_base)), d(0));

  const lowStockProducts = workspace.products.filter(
    (p) => d(p.qty_on_hand).lte(d(p.min_stock))
  );

  const cards = [
    {
      label: copy.kpi.salesRevenue,
      value: formatMoney(is.revenue_base, baseCur),
      icon: TrendingUp,
      tone: 'text-teal-700',
    },
    {
      label: copy.kpi.netIncome,
      value: formatMoney(is.net_income_base, baseCur),
      icon: Scale,
      tone: d(is.net_income_base).gte(0) ? 'text-teal-700' : 'text-red-700',
    },
    {
      label: copy.kpi.cashBank,
      value: formatMoney(cashAndBank.toFixed(2), baseCur),
      icon: Wallet,
      tone: 'text-blue-700',
    },
    {
      label: copy.kpi.inventoryValue,
      value: formatMoney(invValue.toFixed(2), baseCur),
      icon: PackageCheck,
      tone: 'text-slate-800',
    },
    {
      label: copy.kpi.receivables,
      value: formatMoney(receivables.toFixed(2), baseCur),
      icon: ArrowUpRight,
      tone: 'text-amber-700',
    },
    {
      label: copy.kpi.payables,
      value: formatMoney(payables.toFixed(2), baseCur),
      icon: ArrowUpRight,
      tone: 'text-slate-700',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Action & Equation Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {pickName(lang, workspace.company.name_ar, workspace.company.name_en)}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="balance-equation-status"
              className={`text-sm font-bold ${bs.is_balanced ? 'text-teal-700' : 'text-red-700'}`}
            >
              {bs.is_balanced ? copy.kpi.equationBalanced : copy.kpi.equationUnbalanced}
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="font-mono text-xs text-slate-600 tabular-nums">
              {copy.accounting.assets}: {formatMoney(bs.assets_base, baseCur)} = {copy.accounting.totalLiabEquity}:{' '}
              {formatMoney(bs.liabilities_plus_equity_base, baseCur)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap"
          >
            <ShoppingCart className="w-4 h-4" />
            <span>{copy.nav.pos}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('returns')}
            data-testid="dash-returns-btn"
            className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold hover:bg-rose-100 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4 text-rose-700" />
            <span>{copy.nav.returns}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{copy.inventory.addProduct}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('accounting')}
            className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4" />
            <span>{copy.nav.accounting}</span>
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500">{c.label}</div>
                <div dir="ltr" className={`mt-1.5 text-xl font-bold font-mono tabular-nums truncate ${c.tone}`}>
                  {c.value}
                </div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                <Icon className={`w-4 h-4 ${c.tone}`} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Exchange Rates & Low Stock Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">{copy.settings.currenciesTitle}</h2>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              {copy.settings.updateRate}
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {workspace.currencies.map((cur) => (
              <div key={cur.code} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono font-bold text-slate-900">{cur.code}</span>
                  <span className="mx-2 text-slate-400">·</span>
                  <span className="text-slate-600">{pickName(lang, cur.name_ar, cur.name_en)}</span>
                </div>
                <div dir="ltr" className="font-mono tabular-nums font-semibold text-slate-800">
                  1 {cur.code} = {Number(cur.rate_to_base).toFixed(4)} {baseCur}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>{copy.inventory.lowStock} ({lowStockProducts.length})</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              {copy.nav.inventory}
            </button>
          </div>
          {lowStockProducts.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              {lang === 'ar' ? 'جميع الأصناف فوق الحد الأدنى للمخزون.' : 'All active products are above minimum stock levels.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {lowStockProducts.slice(0, 5).map((p) => (
                <div key={p.id} className="py-2 flex items-center justify-between text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 truncate">{pickName(lang, p.name_ar, p.name_en)}</div>
                    <div className="font-mono text-[11px] text-slate-400">{p.sku}</div>
                  </div>
                  <div className="font-mono tabular-nums text-amber-700 font-semibold shrink-0">
                    {Number(p.qty_on_hand)} / min {Number(p.min_stock)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Sales & Recent Journals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">{copy.salesPurchases.salesTab}</h2>
            <button
              type="button"
              onClick={() => onNavigate('sales_purchases')}
              className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              {lang === 'ar' ? 'عرض الكل' : 'View All'}
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {workspace.sales.slice(0, 5).map((s) => {
              const isVoided = s.status === 'VOIDED';
              return (
                <div
                  key={s.id}
                  className={`px-5 py-3 flex items-center justify-between text-xs gap-2 ${
                    isVoided ? 'bg-slate-50/70 opacity-75' : s.doc_type === 'RETURN' ? 'bg-rose-50/50' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`font-mono font-bold ${
                          isVoided
                            ? 'text-slate-500 line-through'
                            : s.doc_type === 'RETURN'
                              ? 'text-rose-900'
                              : 'text-slate-900'
                        }`}
                      >
                        {s.invoice_no}
                      </span>
                      {s.doc_type === 'RETURN' && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-700 text-white text-[10px] font-bold">
                          {lang === 'ar' ? 'مرتجع / RETURN' : 'RETURN'}
                        </span>
                      )}
                      {isVoided && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-700 text-white text-[10px] font-bold">
                          {copy.pos.voidedBadge}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-500 truncate">
                      {pickName(lang, s.customer_name_ar, s.customer_name_en)} · {s.payment_method}
                      {s.original_invoice_no ? ` · ← ${s.original_invoice_no}` : ''}
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <div
                      dir="ltr"
                      className={`font-mono font-bold tabular-nums ${
                        isVoided
                          ? 'text-slate-400 line-through'
                          : s.doc_type === 'RETURN'
                            ? 'text-rose-700'
                            : 'text-slate-900'
                      }`}
                    >
                      {s.doc_type === 'RETURN' ? '-' : ''}
                      {formatMoney(s.total_tx, s.currency_code)}
                    </div>
                    <div className="text-[11px] text-slate-400">{s.created_at.slice(0, 10)}</div>
                  </div>
                </div>
              );
            })}
            {workspace.sales.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500">
                {lang === 'ar' ? 'لا توجد فواتير مبيعات بعد.' : 'No sales invoices posted yet.'}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">{copy.accounting.journalsTab}</h2>
            <button
              type="button"
              onClick={() => onNavigate('accounting')}
              className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              {lang === 'ar' ? 'عرض الكل' : 'View All'}
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {workspace.journals.slice(0, 5).map((j) => (
              <div key={j.id} className="px-5 py-3 flex items-center justify-between text-xs gap-2">
                <div className="min-w-0">
                  <div className="font-mono font-bold text-slate-900">{j.entry_no}</div>
                  <div className="text-slate-500 truncate">{j.description}</div>
                </div>
                <div className="text-end shrink-0">
                  <div className="font-mono font-bold tabular-nums text-slate-900">
                    {formatMoney(j.total_debit_base, baseCur)}
                  </div>
                  <div className="text-[11px] text-teal-700">{j.source_type}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
