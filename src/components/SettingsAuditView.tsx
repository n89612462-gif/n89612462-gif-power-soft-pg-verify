import React, { useState } from 'react';
import type { Language } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import type { OfflineOutboxItem } from '../lib/offlineDb.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { pickName } from './Formatters.tsx';
import { Database, Download, RefreshCw, ShieldCheck } from 'lucide-react';

interface SettingsAuditViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  outboxItems: OfflineOutboxItem[];
  onRefreshWorkspace: () => Promise<void>;
  onSyncNow: () => Promise<void>;
}

export const SettingsAuditView: React.FC<SettingsAuditViewProps> = ({
  lang,
  workspace,
  outboxItems,
  onRefreshWorkspace,
  onSyncNow,
}) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const [rates, setRates] = useState<Record<string, string>>(
    Object.fromEntries(workspace.currencies.map((c) => [c.code, c.rate_to_base]))
  );
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newCode, setNewCode] = useState('');
  const [newNameAr, setNewNameAr] = useState('');
  const [newNameEn, setNewNameEn] = useState('');
  const [newSymbol, setNewSymbol] = useState('');
  const [newRate, setNewRate] = useState('1.0000');

  const handleSaveRate = async (code: string) => {
    setBanner(null);
    try {
      await api.updateCurrencyRate(code, rates[code] || '1');
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? `تم تحديث سعر الصرف للعملة ${code}.` : `Updated FX rate for ${code}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'FX update failed' });
    }
  };

  const handleAddCurrency = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await api.upsertCurrency({
        code: newCode,
        name_ar: newNameAr,
        name_en: newNameEn || newNameAr,
        symbol: newSymbol || newCode,
        rate_to_base: newRate,
      });
      await onRefreshWorkspace();
      setNewCode('');
      setNewNameAr('');
      setNewNameEn('');
      setNewSymbol('');
      setBanner({ type: 'ok', text: lang === 'ar' ? 'تم حفظ العملة بنجاح.' : 'Currency configured.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Currency save failed' });
    }
  };

  const handleDownloadBackup = async () => {
    setBanner(null);
    try {
      const backup = await api.exportBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `powersoft-backup-${workspace.company.id}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? 'تم تنزيل النسخة الاحتياطية الكاملة بنجاح.' : 'Full JSON backup exported.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Backup export failed' });
    }
  };

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={`p-3 rounded-lg border text-xs font-medium ${
            banner.type === 'ok' ? 'bg-teal-50 border-teal-200 text-teal-800' : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Documented Local Storage Adapter & Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Database className="w-4 h-4 text-teal-700" />
            <span>{copy.settings.adapterNoticeTitle}</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">{copy.settings.adapterNoticeBody}</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-1">
            <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
              <div className="text-[11px] text-slate-500">Engine</div>
              <div className="font-mono font-semibold text-slate-800 truncate">{workspace.storageAdapter.engine}</div>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
              <div className="text-[11px] text-slate-500">DB Triggers</div>
              <div className="font-mono font-semibold text-teal-700">
                {workspace.storageAdapter.immutabilityTriggersActive ? 'ACTIVE' : 'INACTIVE'}
              </div>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
              <div className="text-[11px] text-slate-500">Valuation / Tax</div>
              <div className="font-mono font-semibold text-slate-800">
                {workspace.company.valuation_method} · {workspace.company.price_tax_mode}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900">{copy.settings.backupTitle}</h3>
            <p className="text-xs text-slate-600">
              {lang === 'ar'
                ? 'تصدير كافة المنتجات والحسابات والقيود والفواتير بصيغة JSON.'
                : 'Export all products, CoA, invoices, and immutable journal entries as JSON.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{copy.settings.downloadBackup}</span>
          </button>
        </div>
      </div>

      {/* Currencies & Exchange Rates */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-slate-900">{copy.settings.currenciesTitle}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {workspace.currencies.map((c) => (
            <div key={c.code} className="border border-slate-200 rounded-lg p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-slate-900">{c.code} ({c.symbol})</span>
                <span className="text-slate-500">{pickName(lang, c.name_ar, c.name_en)}</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.0001"
                  disabled={c.code === baseCur}
                  value={rates[c.code] ?? c.rate_to_base}
                  onChange={(e) => setRates((prev) => ({ ...prev, [c.code]: e.target.value }))}
                  className="flex-1 h-8 px-2 font-mono border border-slate-300 rounded disabled:bg-slate-100"
                />
                {c.code !== baseCur && (
                  <button
                    type="button"
                    onClick={() => handleSaveRate(c.code)}
                    className="px-2.5 h-8 bg-teal-700 text-white font-semibold rounded hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                  >
                    {copy.settings.updateRate}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddCurrency} className="pt-3 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
          <input required maxLength={6} value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="AED" className="h-9 px-2.5 border border-slate-300 rounded-lg font-mono uppercase" />
          <input required value={newNameAr} onChange={(e) => setNewNameAr(e.target.value)} placeholder="درهم إماراتي" className="h-9 px-2.5 border border-slate-300 rounded-lg" />
          <input value={newNameEn} onChange={(e) => setNewNameEn(e.target.value)} placeholder="UAE Dirham" className="h-9 px-2.5 border border-slate-300 rounded-lg" />
          <input required value={newSymbol} onChange={(e) => setNewSymbol(e.target.value)} placeholder="د.إ" className="h-9 px-2.5 border border-slate-300 rounded-lg" />
          <input required type="number" step="0.0001" value={newRate} onChange={(e) => setNewRate(e.target.value)} placeholder="144.0000" className="h-9 px-2.5 border border-slate-300 rounded-lg font-mono" />
          <button type="submit" className="h-9 px-3 bg-slate-900 text-white font-semibold rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap">
            {copy.settings.addCurrency}
          </button>
        </form>
      </div>

      {/* Offline Outbox Inspector */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">{copy.settings.outboxTitle} ({outboxItems.length})</h3>
          <button
            type="button"
            onClick={onSyncNow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{copy.syncNow}</span>
          </button>
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          {outboxItems.map((item) => (
            <div key={item.idempotencyKey} className="px-5 py-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-mono font-bold text-slate-900">{item.payload.offline_ref} · {item.status}</div>
                <div className="text-slate-500">{item.summary} · {item.error || item.createdAt.slice(0, 19)}</div>
              </div>
              <div className="font-mono font-bold">{item.totalTx} {item.currencyCode}</div>
            </div>
          ))}
          {outboxItems.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-500">
              {lang === 'ar' ? 'طابور المزامنة فارغ — جميع العمليات مرحّلة.' : 'Sync outbox is empty — all operations are synchronized.'}
            </div>
          )}
        </div>
      </div>

      {/* Hash-Chained Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">{copy.settings.auditTitle}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 text-start font-semibold">{copy.salesPurchases.date}</th>
                <th className="px-4 py-2.5 text-start font-semibold">Actor</th>
                <th className="px-4 py-2.5 text-start font-semibold">Action</th>
                <th className="px-4 py-2.5 text-start font-semibold">{copy.parties.description}</th>
                <th className="px-4 py-2.5 text-start font-semibold">SHA-256 Chain</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {workspace.auditLogs.slice(0, 30).map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2 font-mono text-slate-500 whitespace-nowrap">{log.created_at.slice(0, 19).replace('T', ' ')}</td>
                  <td className="px-4 py-2 font-mono text-slate-700">{log.actor_email}</td>
                  <td className="px-4 py-2 font-mono font-semibold text-slate-900">{log.action}</td>
                  <td className="px-4 py-2 text-slate-600">{log.summary}</td>
                  <td className="px-4 py-2 font-mono text-[11px] text-slate-400">{log.hash_chain.slice(0, 14)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
