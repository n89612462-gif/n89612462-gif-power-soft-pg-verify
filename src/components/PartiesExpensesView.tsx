import React, { useMemo, useState } from 'react';
import type { Language } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { calculateRealizedFxDifference, d } from '../shared/accounting.ts';
import { formatMoney, pickName } from './Formatters.tsx';
import { Banknote, Plus, Receipt, X } from 'lucide-react';

interface PartiesExpensesViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  onRefreshWorkspace: () => Promise<void>;
}

export const PartiesExpensesView: React.FC<PartiesExpensesViewProps> = ({
  lang,
  workspace,
  onRefreshWorkspace,
}) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const [subTab, setSubTab] = useState<'customers' | 'suppliers' | 'payments' | 'expenses'>('customers');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add Party modal
  const [partyModal, setPartyModal] = useState<'CUSTOMER' | 'SUPPLIER' | null>(null);
  const [pNameAr, setPNameAr] = useState('');
  const [pNameEn, setPNameEn] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pCreditLimit, setPCreditLimit] = useState('250000');

  // Record Payment modal
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payPartyType, setPayPartyType] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER');
  const [payPartyId, setPayPartyId] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'BANK'>('CASH');
  const [payCurrency, setPayCurrency] = useState(baseCur);
  const [payAmountTx, setPayAmountTx] = useState('100');
  const [histRate, setHistRate] = useState('1.0000');
  const [settRate, setSettRate] = useState('1.0000');
  const [payRef, setPayRef] = useState('');

  // Expense modal
  const [expModalOpen, setExpModalOpen] = useState(false);
  const expenseAccounts = useMemo(
    () => workspace.accounts.filter((a) => a.account_type === 'EXPENSE' && !['COGS', 'COST_VARIANCE', 'INV_ADJUST', 'FX_LOSS', 'ROUNDING'].includes(a.system_role ?? '')),
    [workspace.accounts]
  );
  const [expAccId, setExpAccId] = useState(expenseAccounts[0]?.id ?? '');
  const [expMethod, setExpMethod] = useState<'CASH' | 'BANK'>('CASH');
  const [expCurrency, setExpCurrency] = useState(baseCur);
  const [expAmount, setExpAmount] = useState('5000');
  const [expTaxRate, setExpTaxRate] = useState('0');
  const [expDesc, setExpDesc] = useState('');

  const customers = useMemo(() => workspace.parties.filter((p) => p.party_type === 'CUSTOMER'), [workspace.parties]);
  const suppliers = useMemo(() => workspace.parties.filter((p) => p.party_type === 'SUPPLIER'), [workspace.parties]);

  const fxPreview = useMemo(() => {
    try {
      return calculateRealizedFxDifference({
        amountTx: payAmountTx || '0',
        historicalRate: histRate || '1',
        settlementRate: settRate || '1',
        partyType: payPartyType,
      });
    } catch {
      return { historicalBase: '0.00', settlementBase: '0.00', gainLossSigned: '0.00' };
    }
  }, [payAmountTx, histRate, settRate, payPartyType]);

  const handleCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partyModal) return;
    setBanner(null);
    try {
      await api.createParty({
        party_type: partyModal,
        name_ar: pNameAr,
        name_en: pNameEn || pNameAr,
        phone: pPhone,
        credit_limit: pCreditLimit,
      });
      await onRefreshWorkspace();
      setPartyModal(null);
      setPNameAr('');
      setPNameEn('');
      setPPhone('');
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? 'تمت إضافة الطرف بنجاح.' : 'Party saved successfully.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Party creation failed' });
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const pid = payPartyId || (payPartyType === 'CUSTOMER' ? customers[0]?.id : suppliers[0]?.id);
      if (!pid) throw new Error('Select a party');
      const { payment } = await api.recordPayment({
        party_type: payPartyType,
        party_id: pid,
        method: payMethod,
        currency_code: payCurrency,
        historical_rate: histRate,
        settlement_rate: settRate,
        amount_tx: payAmountTx,
        reference_no: payRef,
        idempotency_key: `pay-${crypto.randomUUID()}`,
      });
      await onRefreshWorkspace();
      setPayModalOpen(false);
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم ترحيل السند ${payment.payment_no} (فارق الصرف المحقق: ${payment.fx_gain_loss_base} ${baseCur}).`
            : `Posted ${payment.payment_no} (Realized FX: ${payment.fx_gain_loss_base} ${baseCur}).`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Payment failed' });
    }
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const accId = expAccId || expenseAccounts[0]?.id;
      if (!accId) throw new Error('Select an expense account');
      const { expense } = await api.recordExpense({
        expense_account_id: accId,
        payment_method: expMethod,
        currency_code: expCurrency,
        amount_tx: expAmount,
        tax_rate: expTaxRate,
        description: expDesc,
        idempotency_key: `exp-${crypto.randomUUID()}`,
      });
      await onRefreshWorkspace();
      setExpModalOpen(false);
      setExpDesc('');
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? `تم ترحيل المصروف ${expense.expense_no}.` : `Posted expense ${expense.expense_no}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Expense failed' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['customers', `${copy.parties.customersTab} (${customers.length})`],
              ['suppliers', `${copy.parties.suppliersTab} (${suppliers.length})`],
              ['payments', `${copy.parties.paymentsTab} (${workspace.payments.length})`],
              ['expenses', `${copy.parties.expensesTab} (${workspace.expenses.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                subTab === id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPartyModal('CUSTOMER')}
            data-testid="open-add-customer-btn"
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{copy.parties.addCustomer}</span>
          </button>
          <button
            type="button"
            onClick={() => setPartyModal('SUPPLIER')}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{copy.parties.addSupplier}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const rate = workspace.currencies.find((c) => c.code === payCurrency)?.rate_to_base ?? '1.0000';
              setHistRate(rate);
              setSettRate(rate);
              if (!payPartyId && customers[0]) setPayPartyId(customers[0].id);
              setPayModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Banknote className="w-3.5 h-3.5 text-teal-700" />
            <span>{copy.parties.recordPayment}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!expAccId && expenseAccounts[0]) setExpAccId(expenseAccounts[0].id);
              setExpModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Receipt className="w-3.5 h-3.5 text-amber-700" />
            <span>{copy.parties.recordExpense}</span>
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

      {(subTab === 'customers' || subTab === 'suppliers') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{copy.parties.code}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.parties.name}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.parties.phone}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.parties.creditLimit}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.parties.balanceBase}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(subTab === 'customers' ? customers : suppliers).map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-800">{p.code}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{pickName(lang, p.name_ar, p.name_en)}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{p.phone || '—'}</td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums text-slate-600">
                      {formatMoney(p.credit_limit, baseCur)}
                    </td>
                    <td className={`px-4 py-3 text-end font-mono font-bold tabular-nums ${d(p.balance_base).gt(0) ? 'text-amber-700' : 'text-slate-900'}`}>
                      {formatMoney(p.balance_base, baseCur)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'payments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">No.</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.party}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.method}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.parties.amountTx}</th>
                  <th className="px-4 py-3 text-end font-semibold">FX Gain/Loss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.payments.map((pay) => (
                  <tr key={pay.id}>
                    <td className="px-4 py-3 font-mono font-bold">{pay.payment_no} · {pay.direction}</td>
                    <td className="px-4 py-3 font-semibold">{pickName(lang, pay.party_name_ar, pay.party_name_en)}</td>
                    <td className="px-4 py-3 font-mono">{pay.method}</td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums">{formatMoney(pay.amount_tx, pay.currency_code)}</td>
                    <td className={`px-4 py-3 text-end font-mono font-bold tabular-nums ${d(pay.fx_gain_loss_base).gte(0) ? 'text-teal-700' : 'text-red-700'}`}>
                      {formatMoney(pay.fx_gain_loss_base, baseCur)}
                    </td>
                  </tr>
                ))}
                {workspace.payments.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">{lang === 'ar' ? 'لا توجد سندات بعد.' : 'No payments posted yet.'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'expenses' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">No.</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.parties.expenseAccount}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.parties.description}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.total}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-4 py-3 font-mono font-bold">{ex.expense_no}</td>
                    <td className="px-4 py-3 font-semibold">{pickName(lang, ex.expense_account_name_ar, ex.expense_account_name_en)}</td>
                    <td className="px-4 py-3 text-slate-600">{ex.description}</td>
                    <td className="px-4 py-3 text-end font-mono font-bold tabular-nums">{formatMoney(ex.total_tx, ex.currency_code)}</td>
                  </tr>
                ))}
                {workspace.expenses.length === 0 && (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-500">{lang === 'ar' ? 'لا توجد مصروفات مسجلة بعد.' : 'No operating expenses recorded yet.'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Customer / Supplier Modal */}
      {partyModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateParty} className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                {partyModal === 'CUSTOMER' ? copy.parties.addCustomer : copy.parties.addSupplier}
              </h3>
              <button type="button" onClick={() => setPartyModal(null)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.nameAr}</label>
              <input required value={pNameAr} onChange={(e) => setPNameAr(e.target.value)} data-testid="party-name-ar-input" className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.nameEn}</label>
              <input value={pNameEn} onChange={(e) => setPNameEn(e.target.value)} data-testid="party-name-en-input" className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.parties.phone}</label>
                <input value={pPhone} onChange={(e) => setPPhone(e.target.value)} data-testid="party-phone-input" className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.parties.creditLimit}</label>
                <input type="number" value={pCreditLimit} onChange={(e) => setPCreditLimit(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPartyModal(null)} className="px-3 py-2 border border-slate-300 rounded-lg">{copy.pos.close}</button>
              <button type="submit" data-testid="save-party-btn" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">
                {partyModal === 'CUSTOMER' ? copy.parties.addCustomer : copy.parties.addSupplier}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Receipt / Payment with Realized FX Modal */}
      {payModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleRecordPayment} className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.parties.recordPayment}</h3>
              <button type="button" onClick={() => setPayModalOpen(false)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPayPartyType('CUSTOMER');
                  setPayPartyId(customers[0]?.id ?? '');
                }}
                className={`h-9 rounded-lg font-semibold border ${payPartyType === 'CUSTOMER' ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300'}`}
              >
                {copy.parties.customersTab}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayPartyType('SUPPLIER');
                  setPayPartyId(suppliers[0]?.id ?? '');
                }}
                className={`h-9 rounded-lg font-semibold border ${payPartyType === 'SUPPLIER' ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300'}`}
              >
                {copy.parties.suppliersTab}
              </button>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.salesPurchases.party}</label>
              <select value={payPartyId} onChange={(e) => setPayPartyId(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                {(payPartyType === 'CUSTOMER' ? customers : suppliers).map((p) => (
                  <option key={p.id} value={p.id}>{pickName(lang, p.name_ar, p.name_en)} ({formatMoney(p.balance_base, baseCur)})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.parties.settlementCurrency}</label>
                <select
                  value={payCurrency}
                  onChange={(e) => {
                    setPayCurrency(e.target.value);
                    const r = workspace.currencies.find((c) => c.code === e.target.value)?.rate_to_base ?? '1.0000';
                    setHistRate(r);
                    setSettRate(r);
                  }}
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-lg font-mono"
                >
                  {workspace.currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.salesPurchases.method}</label>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'CASH' | 'BANK')} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                  <option value="CASH">{copy.pos.payCash}</option>
                  <option value="BANK">{copy.pos.payBank}</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.parties.amountTx}</label>
                <input required type="number" step="0.01" value={payAmountTx} onChange={(e) => setPayAmountTx(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.parties.historicalRate}</label>
                <input required type="number" step="0.0001" value={histRate} onChange={(e) => setHistRate(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.parties.settlementRate}</label>
                <input required type="number" step="0.0001" value={settRate} onChange={(e) => setSettRate(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg font-mono" />
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
              <span className="text-slate-600">{copy.parties.fxPreview}</span>
              <span className={`font-mono font-bold ${d(fxPreview.gainLossSigned).gte(0) ? 'text-teal-700' : 'text-red-700'}`}>
                {formatMoney(fxPreview.gainLossSigned, baseCur)}
              </span>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.parties.reference}</label>
              <input value={payRef} onChange={(e) => setPayRef(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPayModalOpen(false)} className="px-3 py-2 border border-slate-300 rounded-lg">{copy.pos.close}</button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">{copy.parties.recordPayment}</button>
            </div>
          </form>
        </div>
      )}

      {/* Record Expense Modal */}
      {expModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleRecordExpense} className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.parties.recordExpense}</h3>
              <button type="button" onClick={() => setExpModalOpen(false)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.parties.expenseAccount}</label>
              <select value={expAccId} onChange={(e) => setExpAccId(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                {expenseAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.code} — {pickName(lang, a.name_ar, a.name_en)}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.salesPurchases.method}</label>
                <select value={expMethod} onChange={(e) => setExpMethod(e.target.value as 'CASH' | 'BANK')} className="w-full h-9 px-2 border border-slate-300 rounded-lg">
                  <option value="CASH">{copy.pos.payCash}</option>
                  <option value="BANK">{copy.pos.payBank}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.pos.currency}</label>
                <select value={expCurrency} onChange={(e) => setExpCurrency(e.target.value)} className="w-full h-9 px-2 border border-slate-300 rounded-lg font-mono">
                  {workspace.currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.parties.amountTx}</label>
                <input required type="number" step="0.01" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="w-full h-9 px-2 border border-slate-300 rounded-lg font-mono" />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.pos.tax} (%)</label>
              <input type="number" step="0.01" value={expTaxRate} onChange={(e) => setExpTaxRate(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.parties.description}</label>
              <input required value={expDesc} onChange={(e) => setExpDesc(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setExpModalOpen(false)} className="px-3 py-2 border border-slate-300 rounded-lg">{copy.pos.close}</button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">{copy.parties.recordExpense}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
