import React, { useMemo, useState } from 'react';
import type { AccountType, JournalEntry, Language } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { d } from '../shared/accounting.ts';
import { formatMoney, pickName } from './Formatters.tsx';
import { ChevronDown, ChevronUp, Plus, RotateCcw, Scale, X } from 'lucide-react';

interface AccountingReportsViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  onRefreshWorkspace: () => Promise<void>;
}

export const AccountingReportsView: React.FC<AccountingReportsViewProps> = ({
  lang,
  workspace,
  onRefreshWorkspace,
}) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const [subTab, setSubTab] = useState<'journals' | 'coa' | 'trial' | 'pnl' | 'bs'>('journals');
  const [expandedId, setExpandedId] = useState<string | null>(workspace.journals[0]?.id ?? null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Reversal modal
  const [reverseTarget, setReverseTarget] = useState<JournalEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Manual Journal modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualDesc, setManualDesc] = useState('');
  const [manualLines, setManualLines] = useState<Array<{ account_id: string; debit_base: string; credit_base: string; memo: string }>>([
    { account_id: workspace.accounts[0]?.id ?? '', debit_base: '1000.00', credit_base: '0.00', memo: '' },
    { account_id: workspace.accounts[7]?.id ?? workspace.accounts[1]?.id ?? '', debit_base: '0.00', credit_base: '1000.00', memo: '' },
  ]);

  // Add Account modal
  const [accOpen, setAccOpen] = useState(false);
  const [accCode, setAccCode] = useState('');
  const [accNameAr, setAccNameAr] = useState('');
  const [accNameEn, setAccNameEn] = useState('');
  const [accType, setAccType] = useState<AccountType>('EXPENSE');

  const manualTotals = useMemo(() => {
    const dr = manualLines.reduce((acc, l) => acc.add(d(l.debit_base || '0')), d(0));
    const cr = manualLines.reduce((acc, l) => acc.add(d(l.credit_base || '0')), d(0));
    return {
      dr: dr.toFixed(2),
      cr: cr.toFixed(2),
      balanced: dr.eq(cr) && dr.gt(0),
    };
  }, [manualLines]);

  const trialTotals = useMemo(() => {
    const dr = workspace.statements.trial_balance.reduce((acc, r) => acc.add(d(r.debit_base)), d(0));
    const cr = workspace.statements.trial_balance.reduce((acc, r) => acc.add(d(r.credit_base)), d(0));
    return { dr: dr.toFixed(2), cr: cr.toFixed(2), balanced: dr.eq(cr) };
  }, [workspace.statements.trial_balance]);

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setBanner(null);
    try {
      const res = await api.reverseJournal(reverseTarget.id, reverseReason);
      await onRefreshWorkspace();
      setReverseTarget(null);
      setReverseReason('');
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم عكس القيد ${reverseTarget.entry_no} بالقيد ${res.journal.entry_no}.`
            : `Reversed ${reverseTarget.entry_no} via ${res.journal.entry_no}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Reversal failed' });
    }
  };

  const handleCreateManualJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const { journal } = await api.createManualJournal({
        description: manualDesc,
        lines: manualLines,
      });
      await onRefreshWorkspace();
      setManualOpen(false);
      setManualDesc('');
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? `تم ترحيل القيد ${journal.entry_no}.` : `Posted manual journal ${journal.entry_no}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Manual journal failed' });
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const { account } = await api.createAccount({
        code: accCode,
        name_ar: accNameAr,
        name_en: accNameEn || accNameAr,
        account_type: accType,
      });
      await onRefreshWorkspace();
      setAccOpen(false);
      setAccCode('');
      setAccNameAr('');
      setAccNameEn('');
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? `تمت إضافة الحساب ${account.code}.` : `Created GL account ${account.code}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Account creation failed' });
    }
  };

  const { income_statement: is, balance_sheet: bs } = workspace.statements;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['journals', copy.accounting.journalsTab],
              ['coa', copy.accounting.coaTab],
              ['trial', copy.accounting.trialBalanceTab],
              ['pnl', copy.accounting.incomeStatementTab],
              ['bs', copy.accounting.balanceSheetTab],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              data-testid={`acc-tab-${id}`}
              className={`px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                subTab === id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{copy.accounting.newManualJournal}</span>
          </button>
          <button
            type="button"
            onClick={() => setAccOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{copy.accounting.addAccount}</span>
          </button>
        </div>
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

      {subTab === 'journals' && (
        <div className="space-y-3">
          {workspace.journals.map((je) => {
            const open = expandedId === je.id;
            const isReturnJe = je.source_type === 'SALES_RETURN' || je.source_type === 'PURCHASE_RETURN';
            return (
              <div
                key={je.id}
                className={`bg-white border rounded-xl overflow-hidden ${
                  isReturnJe ? 'border-rose-300' : 'border-slate-200'
                }`}
              >
                <div
                  className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    isReturnJe ? 'bg-rose-50/70' : 'bg-slate-50/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : je.id)}
                    className="flex items-center gap-3 text-start cursor-pointer min-w-0"
                  >
                    {open ? <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`font-mono font-bold ${isReturnJe ? 'text-rose-950' : 'text-slate-900'}`}>
                          {je.entry_no}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-500">{je.entry_date}</span>
                        <span className="text-slate-400">·</span>
                        <span className={`font-mono font-semibold ${isReturnJe ? 'text-rose-700' : 'text-teal-700'}`}>
                          {je.source_type}
                        </span>
                        {isReturnJe && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-700 text-white text-[10px] font-bold">
                            {lang === 'ar' ? 'مرتجع / RETURN' : 'RETURN'}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-medium text-slate-700 truncate">{je.description}</div>
                    </div>
                  </button>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-xs font-bold tabular-nums text-slate-900">
                      {formatMoney(je.total_debit_base, baseCur)}
                    </span>
                    {je.reversed_by_entry_id ? (
                      <span className="text-[11px] font-semibold text-amber-700">
                        {copy.accounting.reversedBadge}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReverseTarget(je)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-200 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{copy.accounting.reverseEntry}</span>
                      </button>
                    )}
                  </div>
                </div>

                {open && (
                  <div className="overflow-x-auto border-t border-slate-200">
                    <table className="w-full text-xs">
                      <thead className="bg-white border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="px-4 py-2 text-start">{copy.accounting.account}</th>
                          <th className="px-4 py-2 text-start">{copy.parties.description}</th>
                          <th className="px-4 py-2 text-end">{copy.accounting.debit} ({baseCur})</th>
                          <th className="px-4 py-2 text-end">{copy.accounting.credit} ({baseCur})</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {je.lines.map((line) => (
                          <tr key={line.id}>
                            <td className="px-4 py-2">
                              <span className="font-mono font-semibold text-slate-700 me-2">{line.account_code}</span>
                              <span>{pickName(lang, line.account_name_ar, line.account_name_en)}</span>
                            </td>
                            <td className="px-4 py-2 text-slate-500">{line.memo || '—'}</td>
                            <td className="px-4 py-2 text-end font-mono tabular-nums text-slate-900">
                              {Number(line.debit_base) > 0 ? formatMoney(line.debit_base) : '—'}
                            </td>
                            <td className="px-4 py-2 text-end font-mono tabular-nums text-slate-900">
                              {Number(line.credit_base) > 0 ? formatMoney(line.credit_base) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'coa' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{copy.parties.code}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.accounting.account}</th>
                  <th className="px-4 py-3 text-start font-semibold">Type</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.parties.balanceBase}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{a.code}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{pickName(lang, a.name_ar, a.name_en)}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{a.account_type} · {a.normal_balance}</td>
                    <td className="px-4 py-2.5 text-end font-mono font-bold tabular-nums">{formatMoney(a.balance_base, baseCur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'trial' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{copy.parties.code}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.accounting.account}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.accounting.debit}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.accounting.credit}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.statements.trial_balance.map((row) => (
                  <tr key={row.account_id}>
                    <td className="px-4 py-2.5 font-mono font-semibold">{row.code}</td>
                    <td className="px-4 py-2.5">{pickName(lang, row.name_ar, row.name_en)}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(row.debit_base)}</td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(row.credit_base)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                <tr>
                  <td colSpan={2} className="px-4 py-3">
                    {trialTotals.balanced ? copy.accounting.balanced : copy.accounting.unbalanced}
                  </td>
                  <td className="px-4 py-3 text-end font-mono tabular-nums">{formatMoney(trialTotals.dr, baseCur)}</td>
                  <td className="px-4 py-3 text-end font-mono tabular-nums">{formatMoney(trialTotals.cr, baseCur)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {subTab === 'pnl' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-3 text-sm">
            <h3 className="font-bold text-slate-900 border-b border-slate-200 pb-3">{copy.accounting.incomeStatementTab}</h3>
            {(() => {
              const grossSalesAcc = workspace.accounts.find((a) => a.code === '4000');
              const returnsAcc = workspace.accounts.find((a) => a.code === '4100');
              const returnsAbs = returnsAcc ? d(returnsAcc.balance_base).abs() : d(0);
              return (
                <>
                  {returnsAbs.gt(0) && grossSalesAcc && (
                    <>
                      <div className="flex justify-between py-1 text-xs">
                        <span className="text-slate-500">{copy.returns.grossSales} (4000)</span>
                        <span dir="ltr" className="font-mono font-semibold tabular-nums text-slate-700">
                          {formatMoney(grossSalesAcc.balance_base, baseCur)}
                        </span>
                      </div>
                      <div className="flex justify-between py-1 text-xs">
                        <span className="text-rose-700 font-semibold">
                          {copy.returns.totalSalesReturns} (4100) [RETURN]
                        </span>
                        <span dir="ltr" className="font-mono font-semibold tabular-nums text-rose-700">
                          ({formatMoney(returnsAbs.toFixed(2), baseCur)})
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between py-1.5">
                    <span className="text-slate-700 font-semibold">{copy.accounting.revenue}</span>
                    <span dir="ltr" className="font-mono font-semibold tabular-nums">{formatMoney(is.revenue_base, baseCur)}</span>
                  </div>
                </>
              );
            })()}
            <div className="flex justify-between py-1.5">
              <span className="text-slate-600">{copy.accounting.cogs}</span>
              <span dir="ltr" className="font-mono font-semibold tabular-nums text-red-700">({formatMoney(is.cogs_base, baseCur)})</span>
            </div>
            <div className="flex justify-between py-2 border-y border-slate-200 font-bold">
              <span>{copy.accounting.grossProfit}</span>
              <span dir="ltr" className="font-mono tabular-nums">{formatMoney(is.gross_profit_base, baseCur)}</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-slate-600">{copy.accounting.opExpenses}</span>
              <span dir="ltr" className="font-mono font-semibold tabular-nums text-red-700">({formatMoney(is.expenses_base, baseCur)})</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-slate-600">{copy.accounting.fxNet}</span>
              <span dir="ltr" className="font-mono font-semibold tabular-nums">{formatMoney(is.fx_net_base, baseCur)}</span>
            </div>
            <div className="flex justify-between py-3 border-t-2 border-slate-900 text-base font-bold">
              <span>{copy.accounting.netIncome}</span>
              <span dir="ltr" className={`font-mono tabular-nums ${d(is.net_income_base).gte(0) ? 'text-teal-700' : 'text-red-700'}`}>
                {formatMoney(is.net_income_base, baseCur)}
              </span>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-3">
              {lang === 'ar' ? 'تفصيل حسابات الإيرادات والمصروفات' : 'Revenue & Expense Account Schedule'}
            </h3>
            <div className="divide-y divide-slate-100">
              {workspace.accounts
                .filter((a) => a.account_type === 'REVENUE' || a.account_type === 'EXPENSE')
                .map((a) => (
                  <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-slate-500 me-2">{a.code}</span>
                      <span className="text-slate-800 font-medium">{pickName(lang, a.name_ar, a.name_en)}</span>
                    </div>
                    <span dir="ltr" className={`font-mono font-semibold tabular-nums ${a.account_type === 'REVENUE' ? 'text-teal-700' : 'text-slate-800'}`}>
                      {formatMoney(a.balance_base, baseCur)}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'bs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-sm">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-slate-900">{copy.accounting.balanceSheetTab}</h3>
              <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${bs.is_balanced ? 'text-teal-700' : 'text-red-700'}`}>
                <Scale className="w-4 h-4" />
                <span>{bs.is_balanced ? copy.accounting.balanced : copy.accounting.unbalanced} (Δ {bs.delta_base})</span>
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100 font-bold">
              <span>{copy.accounting.totalAssets}</span>
              <span dir="ltr" className="font-mono tabular-nums text-teal-700" data-testid="bs-assets-value">{formatMoney(bs.assets_base, baseCur)}</span>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-600">{copy.accounting.liabilities}</span>
                <span dir="ltr" className="font-mono tabular-nums">{formatMoney(bs.liabilities_base, baseCur)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{copy.accounting.equity}</span>
                <span dir="ltr" className="font-mono tabular-nums">{formatMoney(bs.equity_base, baseCur)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{copy.accounting.netIncome}</span>
                <span dir="ltr" className="font-mono tabular-nums">{formatMoney(bs.net_income_base, baseCur)}</span>
              </div>
            </div>
            <div className="flex justify-between py-3 border-t-2 border-slate-900 font-bold">
              <span>{copy.accounting.totalLiabEquity}</span>
              <span dir="ltr" className="font-mono tabular-nums" data-testid="bs-liab-equity-value">{formatMoney(bs.liabilities_plus_equity_base, baseCur)}</span>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-3">
              {lang === 'ar' ? 'تفصيل الأصول والالتزامات وحقوق الملكية' : 'Assets, Liabilities & Equity Breakdown'}
            </h3>
            <div className="divide-y divide-slate-100">
              {workspace.accounts
                .filter((a) => a.account_type === 'ASSET' || a.account_type === 'LIABILITY' || a.account_type === 'EQUITY')
                .map((a) => (
                  <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-slate-500 me-2">{a.code}</span>
                      <span className="text-slate-800 font-medium">{pickName(lang, a.name_ar, a.name_en)}</span>
                    </div>
                    <span dir="ltr" className="font-mono font-semibold tabular-nums text-slate-900">
                      {formatMoney(a.balance_base, baseCur)}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Reverse Entry Modal */}
      {reverseTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleReverse} className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.accounting.reverseEntry} · {reverseTarget.entry_no}</h3>
              <button type="button" onClick={() => setReverseTarget(null)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.accounting.reversalReason}</label>
              <input required value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReverseTarget(null)} className="px-3 py-2 border border-slate-300 rounded-lg">{copy.pos.close}</button>
              <button type="submit" className="px-4 py-2 bg-red-700 text-white font-semibold rounded-lg">{copy.accounting.confirmReversal}</button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Journal Entry Modal */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateManualJournal} className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl p-5 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.accounting.newManualJournal}</h3>
              <button type="button" onClick={() => setManualOpen(false)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.parties.description}</label>
              <input required value={manualDesc} onChange={(e) => setManualDesc(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div className="space-y-2">
              {manualLines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={line.account_id}
                    onChange={(e) => setManualLines((prev) => prev.map((l, i) => (i === idx ? { ...l, account_id: e.target.value } : l)))}
                    className="col-span-5 h-9 px-2 border border-slate-300 rounded-lg"
                  >
                    {workspace.accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.code} — {pickName(lang, a.name_ar, a.name_en)}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    value={line.debit_base}
                    onChange={(e) => setManualLines((prev) => prev.map((l, i) => (i === idx ? { ...l, debit_base: e.target.value } : l)))}
                    placeholder={copy.accounting.debit}
                    className="col-span-3 h-9 px-2 border border-slate-300 rounded-lg font-mono"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={line.credit_base}
                    onChange={(e) => setManualLines((prev) => prev.map((l, i) => (i === idx ? { ...l, credit_base: e.target.value } : l)))}
                    placeholder={copy.accounting.credit}
                    className="col-span-3 h-9 px-2 border border-slate-300 rounded-lg font-mono"
                  />
                  <button
                    type="button"
                    disabled={manualLines.length <= 2}
                    onClick={() => setManualLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 h-9 text-red-600 disabled:opacity-30"
                  >
                    <X className="w-4 h-4 mx-auto" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setManualLines((prev) => [...prev, { account_id: workspace.accounts[0]?.id ?? '', debit_base: '0.00', credit_base: '0.00', memo: '' }])}
                className="text-teal-700 font-semibold hover:underline cursor-pointer"
              >
                + {copy.salesPurchases.addLine}
              </button>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between font-mono">
              <span>Dr {manualTotals.dr} / Cr {manualTotals.cr}</span>
              <span className={manualTotals.balanced ? 'text-teal-700 font-bold' : 'text-red-700 font-bold'}>
                {manualTotals.balanced ? copy.accounting.balanced : copy.accounting.unbalanced}
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setManualOpen(false)} className="px-3 py-2 border border-slate-300 rounded-lg">{copy.pos.close}</button>
              <button type="submit" disabled={!manualTotals.balanced} className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg disabled:opacity-50">
                {copy.accounting.newManualJournal}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New GL Account Modal */}
      {accOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateAccount} className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.accounting.addAccount}</h3>
              <button type="button" onClick={() => setAccOpen(false)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.parties.code}</label>
                <input required value={accCode} onChange={(e) => setAccCode(e.target.value)} placeholder="6600" className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Type</label>
                <select value={accType} onChange={(e) => setAccType(e.target.value as AccountType)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                  <option value="ASSET">ASSET</option>
                  <option value="LIABILITY">LIABILITY</option>
                  <option value="EQUITY">EQUITY</option>
                  <option value="REVENUE">REVENUE</option>
                  <option value="EXPENSE">EXPENSE</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.nameAr}</label>
              <input required value={accNameAr} onChange={(e) => setAccNameAr(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.nameEn}</label>
              <input value={accNameEn} onChange={(e) => setAccNameEn(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAccOpen(false)} className="px-3 py-2 border border-slate-300 rounded-lg">{copy.pos.close}</button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">{copy.accounting.addAccount}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
