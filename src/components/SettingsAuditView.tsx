import React, { useMemo, useState } from 'react';
import type { Language, ShiftLifecycleStatus } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import type { OfflineOutboxItem } from '../lib/offlineDb.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { formatMoney, pickName } from './Formatters.tsx';
import { d } from '../shared/accounting.ts';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Download,
  KeyRound,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';

interface SettingsAuditViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  outboxItems: OfflineOutboxItem[];
  onRefreshWorkspace: () => Promise<void>;
  onSyncNow: () => Promise<void>;
}

type SettingsTab = 'shifts' | 'staff' | 'general' | 'audit';

export const SettingsAuditView: React.FC<SettingsAuditViewProps> = ({
  lang,
  workspace,
  outboxItems,
  onRefreshWorkspace,
  onSyncNow,
}) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const [subTab, setSubTab] = useState<SettingsTab>('shifts');
  const [rates, setRates] = useState<Record<string, string>>(
    Object.fromEntries(workspace.currencies.map((c) => [c.code, c.rate_to_base]))
  );
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // New currency state
  const [newCode, setNewCode] = useState('');
  const [newNameAr, setNewNameAr] = useState('');
  const [newNameEn, setNewNameEn] = useState('');
  const [newSymbol, setNewSymbol] = useState('');
  const [newRate, setNewRate] = useState('1.0000');

  // Manager override PIN state
  const [managerPin, setManagerPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Add cashier state
  const [newCashierName, setNewCashierName] = useState('');
  const [newCashierPin, setNewCashierPin] = useState('');
  const [newCanVoid, setNewCanVoid] = useState(false);
  const [newCanEdit, setNewCanEdit] = useState(false);
  const [addingCashier, setAddingCashier] = useState(false);

  // Inline PIN reset per cashier
  const [resetPins, setResetPins] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const cashiers = useMemo(
    () => workspace.staff.filter((m) => m.role === 'CASHIER'),
    [workspace.staff]
  );
  const activeCashiers = useMemo(() => cashiers.filter((c) => c.is_active), [cashiers]);

  // Pre-authorized Shift Creation state
  const [shiftTerminalId, setShiftTerminalId] = useState('POS-01');
  const [shiftTerminalName, setShiftTerminalName] = useState('');
  const [shiftWarehouseId, setShiftWarehouseId] = useState(
    workspace.warehouses.find((w) => w.is_default)?.id ?? workspace.warehouses[0]?.id ?? ''
  );
  const [shiftCashierId, setShiftCashierId] = useState(activeCashiers[0]?.id ?? '');
  const [shiftOpeningFloat, setShiftOpeningFloat] = useState('10000');
  const [shiftAccessCode, setShiftAccessCode] = useState('');
  const [shiftAllowCredit, setShiftAllowCredit] = useState(true);
  const [shiftAllowEditVoid, setShiftAllowEditVoid] = useState(false);
  const [shiftMaxDiscountPct, setShiftMaxDiscountPct] = useState('10.00');
  const [shiftNotes, setShiftNotes] = useState('');
  const [creatingShift, setCreatingShift] = useState(false);

  // Shift Audit Filters & Expansion
  const [statusFilter, setStatusFilter] = useState<'ALL' | ShiftLifecycleStatus>('ALL');
  const [terminalFilter, setTerminalFilter] = useState<string>('ALL');
  const [expandedAuditShiftId, setExpandedAuditShiftId] = useState<string | null>(null);

  const uniqueTerminals = useMemo(() => {
    const set = new Set<string>();
    for (const s of workspace.sessions) {
      if (s.terminal_id) set.add(s.terminal_id);
    }
    return Array.from(set).sort();
  }, [workspace.sessions]);

  const filteredSessions = useMemo(() => {
    return workspace.sessions.filter((s) => {
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (terminalFilter !== 'ALL' && s.terminal_id !== terminalFilter) return false;
      return true;
    });
  }, [workspace.sessions, statusFilter, terminalFilter]);

  const sessionStats = useMemo(() => {
    const pendingHandover = workspace.sessions.filter((s) => s.status === 'PENDING_HANDOVER').length;
    const active = workspace.sessions.filter((s) => s.status === 'ACTIVE').length;
    const closedPendingAudit = workspace.sessions.filter((s) => s.status === 'CLOSED_PENDING_AUDIT').length;
    const auditedPosted = workspace.sessions.filter((s) => s.status === 'AUDITED_POSTED').length;
    return { total: workspace.sessions.length, pendingHandover, active, closedPendingAudit, auditedPosted };
  }, [workspace.sessions]);

  const handleCreatePreAuthorizedShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setCreatingShift(true);
    const selectedCashierId = shiftCashierId || activeCashiers[0]?.id || '';
    try {
      const { session } = await api.createShift({
        warehouse_id: shiftWarehouseId || undefined,
        terminal_id: shiftTerminalId.trim(),
        terminal_name: shiftTerminalName.trim() || undefined,
        cashier_id: selectedCashierId,
        opening_cash_base: shiftOpeningFloat || '0',
        shift_access_code: shiftAccessCode.trim(),
        allow_credit_sales: shiftAllowCredit,
        allow_invoice_edit_void: shiftAllowEditVoid,
        max_discount_pct: shiftMaxDiscountPct || '0',
        notes: shiftNotes.trim() || undefined,
      });
      const issuedCode = shiftAccessCode.trim();
      setShiftAccessCode('');
      setShiftTerminalName('');
      setShiftNotes('');
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم إنشاء وتفويض الوردية ${session.session_no} على المحطة ${session.terminal_id} للكاشير ${session.cashier_name} — رمز الوردية: ${issuedCode}`
            : `Pre-authorized shift ${session.session_no} on ${session.terminal_id} for ${session.cashier_name} — Shift Access Code: ${issuedCode}`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create shift' });
    } finally {
      setCreatingShift(false);
    }
  };

  const handleReviewShift = async (sessionId: string, sessionNo: string) => {
    setBanner(null);
    setBusyId(sessionId);
    try {
      await api.reviewSession(sessionId);
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم اعتماد وترحيل الوردية ${sessionNo} بنجاح.`
            : `Approved and posted shift ${sessionNo}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Shift review failed' });
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateManagerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setSavingPin(true);
    try {
      await api.updateManagerPin(managerPin.trim());
      setManagerPin('');
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? 'تم تحديث رمز تفويض المدير (Manager PIN) بنجاح.' : 'Manager override PIN updated.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update Manager PIN' });
    } finally {
      setSavingPin(false);
    }
  };

  const handleCreateCashier = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setAddingCashier(true);
    try {
      const res = await api.createCashier({
        full_name: newCashierName.trim(),
        pin: newCashierPin.trim(),
        can_void_invoice: newCanVoid,
        can_edit_invoice: newCanEdit,
      });
      setNewCashierName('');
      setNewCashierPin('');
      setNewCanVoid(false);
      setNewCanEdit(false);
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم إنشاء حساب الكاشير (${res.member.full_name}) بنجاح.`
            : `Created cashier account (${res.member.full_name}).`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add cashier' });
    } finally {
      setAddingCashier(false);
    }
  };

  const handleToggleCashierFlag = async (
    cashierId: string,
    patch: { can_void_invoice?: boolean; can_edit_invoice?: boolean; is_active?: boolean }
  ) => {
    setBanner(null);
    setBusyId(cashierId);
    try {
      await api.updateCashier(cashierId, patch);
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? 'تم تحديث صلاحيات الكاشير في سجل التدقيق.' : 'Updated cashier permissions.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update cashier' });
    } finally {
      setBusyId(null);
    }
  };

  const handleResetCashierPin = async (cashierId: string) => {
    const nextPin = (resetPins[cashierId] || '').trim();
    if (!nextPin) return;
    setBanner(null);
    setBusyId(cashierId);
    try {
      await api.updateCashier(cashierId, { pin: nextPin });
      setResetPins((prev) => ({ ...prev, [cashierId]: '' }));
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? 'تم تغيير الرقم السري للكاشير بنجاح.' : 'Cashier PIN updated.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update cashier PIN' });
    } finally {
      setBusyId(null);
    }
  };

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

  const statusBadge = (status: ShiftLifecycleStatus) => {
    if (status === 'PENDING_HANDOVER') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700 text-[10px] font-bold">
          <Clock className="w-3 h-3" />
          <span>{copy.settings.statusPendingHandover}</span>
        </span>
      );
    }
    if (status === 'ACTIVE') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
          <Clock className="w-3 h-3" />
          <span>{copy.settings.statusActive}</span>
        </span>
      );
    }
    if (status === 'CLOSED_PENDING_AUDIT') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
          <AlertTriangle className="w-3 h-3" />
          <span>{copy.settings.statusClosedPendingAudit}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-100 text-teal-800 text-[10px] font-bold">
        <CheckCircle2 className="w-3 h-3" />
        <span>{copy.settings.statusAuditedPosted}</span>
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Sub-tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center gap-1.5">
        {(
          [
            ['shifts', `${copy.settings.shiftsTab} (${workspace.sessions.length})`],
            ['staff', `${copy.settings.staffTab} (${cashiers.length})`],
            ['general', copy.settings.generalTab],
            ['audit', `${copy.settings.auditTab} (${workspace.auditLogs.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`settings-tab-${id}`}
            onClick={() => setSubTab(id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              subTab === id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {banner && (
        <div
          data-testid="settings-banner"
          className={`p-3 rounded-lg border text-xs font-medium ${
            banner.type === 'ok' ? 'bg-teal-50 border-teal-200 text-teal-800' : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* TAB 1: MULTI-TERMINAL SHIFTS PRE-AUTHORIZATION & AUDIT RECONCILIATION */}
      {subTab === 'shifts' && (
        <div className="space-y-5">
          {/* 4-State Lifecycle KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-600 font-semibold">{copy.settings.statusPendingHandover}</div>
              <div className="text-xl font-bold font-mono text-slate-900 mt-0.5 tabular-nums">{sessionStats.pendingHandover}</div>
            </div>
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5">
              <div className="text-[11px] text-emerald-800 font-semibold">{copy.settings.statusActive}</div>
              <div className="text-xl font-bold font-mono text-emerald-800 mt-0.5 tabular-nums">{sessionStats.active}</div>
            </div>
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5">
              <div className="text-[11px] text-amber-900 font-semibold">{copy.settings.statusClosedPendingAudit}</div>
              <div className="text-xl font-bold font-mono text-amber-900 mt-0.5 tabular-nums">{sessionStats.closedPendingAudit}</div>
            </div>
            <div className="bg-teal-50/70 border border-teal-200 rounded-xl p-3.5">
              <div className="text-[11px] text-teal-800 font-semibold">{copy.settings.statusAuditedPosted}</div>
              <div className="text-xl font-bold font-mono text-teal-800 mt-0.5 tabular-nums">{sessionStats.auditedPosted}</div>
            </div>
          </div>

          {/* Pre-Authorize New POS Shift Form */}
          <form
            onSubmit={handleCreatePreAuthorizedShift}
            data-testid="create-shift-form"
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <MonitorSmartphone className="w-4 h-4 text-teal-700" />
                <span>{copy.settings.createShiftTitle}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {['POS-01', 'POS-02', 'POS-03'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setShiftTerminalId(preset)}
                    className={`px-2 py-1 rounded font-mono text-[11px] font-bold border cursor-pointer ${
                      shiftTerminalId === preset
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">{copy.settings.terminalIdLabel}</label>
                <input
                  type="text"
                  required
                  value={shiftTerminalId}
                  onChange={(e) => setShiftTerminalId(e.target.value.toUpperCase())}
                  placeholder="POS-03"
                  data-testid="shift-terminal-id-input"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{copy.settings.terminalNameLabel}</label>
                <input
                  type="text"
                  value={shiftTerminalName}
                  onChange={(e) => setShiftTerminalName(e.target.value)}
                  placeholder={lang === 'ar' ? 'نقطة بيع 3 — الصالة' : 'Terminal 3 — Front Counter'}
                  data-testid="shift-terminal-name-input"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{copy.pos.warehouse}</label>
                <select
                  value={shiftWarehouseId}
                  onChange={(e) => setShiftWarehouseId(e.target.value)}
                  data-testid="shift-warehouse-select"
                  className="w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg"
                >
                  {workspace.warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {pickName(lang, w.name_ar, w.name_en)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{copy.settings.assignedCashierLabel}</label>
                <select
                  required
                  value={shiftCashierId || activeCashiers[0]?.id || ''}
                  onChange={(e) => setShiftCashierId(e.target.value)}
                  data-testid="shift-cashier-select"
                  className="w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg"
                >
                  {activeCashiers.length === 0 ? (
                    <option value="">{copy.gateway.noCashiers}</option>
                  ) : (
                    activeCashiers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.full_name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {copy.settings.openingFloatLabel} ({baseCur})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={shiftOpeningFloat}
                  onChange={(e) => setShiftOpeningFloat(e.target.value)}
                  data-testid="shift-opening-float-input"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{copy.settings.shiftAccessCodeLabel}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  minLength={4}
                  maxLength={8}
                  value={shiftAccessCode}
                  onChange={(e) => setShiftAccessCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="8899"
                  data-testid="shift-access-code-create-input"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono font-bold tracking-widest"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{copy.settings.maxDiscountLabel}</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  required
                  value={shiftMaxDiscountPct}
                  onChange={(e) => setShiftMaxDiscountPct(e.target.value)}
                  data-testid="shift-max-discount-input"
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{copy.parties.description}</label>
                <input
                  type="text"
                  value={shiftNotes}
                  onChange={(e) => setShiftNotes(e.target.value)}
                  placeholder={lang === 'ar' ? 'ملاحظات الوردية...' : 'Shift handover notes...'}
                  className="w-full h-9 px-3 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-5">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shiftAllowCredit}
                    onChange={(e) => setShiftAllowCredit(e.target.checked)}
                    data-testid="shift-allow-credit-checkbox"
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>{copy.settings.allowCreditLabel}</span>
                </label>
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shiftAllowEditVoid}
                    onChange={(e) => setShiftAllowEditVoid(e.target.checked)}
                    data-testid="shift-allow-edit-void-checkbox"
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>{copy.settings.allowEditVoidLabel}</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={creatingShift || activeCashiers.length === 0 || shiftAccessCode.length < 4}
                data-testid="create-shift-submit-btn"
                className="h-9 px-4 inline-flex items-center gap-1.5 bg-teal-700 text-white font-bold rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{copy.settings.createShiftBtn}</span>
              </button>
            </div>
          </form>

          {/* Shift Filter & Multi-Terminal Audit Reconciliation Cards */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.settings.shiftsTitle}</h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {(
                  [
                    ['ALL', lang === 'ar' ? 'الكل' : 'All'],
                    ['PENDING_HANDOVER', copy.settings.statusPendingHandover],
                    ['ACTIVE', copy.settings.statusActive],
                    ['CLOSED_PENDING_AUDIT', copy.settings.statusClosedPendingAudit],
                    ['AUDITED_POSTED', copy.settings.statusAuditedPosted],
                  ] as const
                ).map(([st, label]) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    data-testid={`shift-filter-${st}`}
                    className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer whitespace-nowrap ${
                      statusFilter === st ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                {uniqueTerminals.length > 0 && (
                  <select
                    value={terminalFilter}
                    onChange={(e) => setTerminalFilter(e.target.value)}
                    data-testid="shift-terminal-filter"
                    className="h-8 px-2 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                  >
                    <option value="ALL">{lang === 'ar' ? 'كل المحطات' : 'All POS Terminals'}</option>
                    {uniqueTerminals.map((term) => (
                      <option key={term} value={term}>
                        {term}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-200">
              {filteredSessions.map((s) => {
                const variance = d(s.cash_variance_base || '0');
                const isClosedOrAudited = s.status === 'CLOSED_PENDING_AUDIT' || s.status === 'AUDITED_POSTED';
                const varianceBoxClass = !isClosedOrAudited
                  ? 'bg-slate-50 border-slate-200 text-slate-500'
                  : variance.isZero()
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : variance.lt(0)
                      ? 'bg-rose-50 border-rose-300 text-rose-800'
                      : 'bg-amber-50 border-amber-300 text-amber-900';

                const shiftAuditLogs = workspace.auditLogs.filter((l) => l.session_id === s.id);
                const shiftAnomalies = workspace.sales.filter(
                  (inv) => inv.session_id === s.id && (inv.status === 'VOIDED' || Boolean(inv.last_edited_at))
                );
                const isExpanded = expandedAuditShiftId === s.id;

                return (
                  <div key={s.id} data-testid={`shift-card-${s.session_no}`} className="p-4 sm:p-5 space-y-3 text-xs">
                    {/* Card Header */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono font-bold text-[11px]">
                          {s.terminal_id}
                        </span>
                        <span className="font-mono font-bold text-sm text-slate-900">{s.session_no}</span>
                        {statusBadge(s.status)}
                        <span className="text-slate-400">·</span>
                        <span className="font-bold text-slate-800">{s.cashier_name}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600">
                          {pickName(lang, s.warehouse_name_ar || 'المستودع', s.warehouse_name_en || 'Warehouse')}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold border ${
                            s.allow_credit_sales
                              ? 'bg-teal-50 border-teal-200 text-teal-800'
                              : 'bg-rose-50 border-rose-200 text-rose-800'
                          }`}
                        >
                          {lang === 'ar' ? 'الآجل' : 'Credit'}: {s.allow_credit_sales ? '✓' : '✗'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-semibold border ${
                            s.allow_invoice_edit_void
                              ? 'bg-teal-50 border-teal-200 text-teal-800'
                              : 'bg-slate-100 border-slate-200 text-slate-600'
                          }`}
                        >
                          {lang === 'ar' ? 'تعديل/إلغاء' : 'Edit/Void'}: {s.allow_invoice_edit_void ? '✓' : '✗'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-slate-700">
                          {lang === 'ar' ? 'أقصى خصم' : 'Max Disc'}: {s.max_discount_pct}%
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-slate-700">
                          {s.invoice_count} {lang === 'ar' ? 'فاتورة' : 'inv'}
                        </span>
                      </div>
                    </div>

                    {/* Financial Formula Breakdown */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 font-mono tabular-nums">
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] font-sans text-slate-500">{lang === 'ar' ? 'عهدة البداية' : 'Opening Float'}</div>
                        <div className="font-bold text-slate-900 mt-0.5">{formatMoney(s.opening_cash_base, baseCur)}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200">
                        <div className="text-[10px] font-sans text-emerald-800">{lang === 'ar' ? '+ مبيعات نقد' : '+ Cash Sales'}</div>
                        <div className="font-bold text-emerald-800 mt-0.5">+{formatMoney(s.total_cash_sales_base, baseCur)}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-rose-50/70 border border-rose-200">
                        <div className="text-[10px] font-sans text-rose-800">{lang === 'ar' ? '- مرتجع نقدي' : '- Cash Returns'}</div>
                        <div className="font-bold text-rose-800 mt-0.5">-{formatMoney(s.total_returns_base, baseCur)}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-900 text-white">
                        <div className="text-[10px] font-sans text-slate-300">{lang === 'ar' ? '= النقد المتوقع' : '= Expected Cash'}</div>
                        <div className="font-bold mt-0.5" data-testid={`shift-expected-cash-${s.session_no}`}>
                          {formatMoney(s.expected_cash_base, baseCur)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white border border-slate-300">
                        <div className="text-[10px] font-sans text-slate-500">{lang === 'ar' ? 'النقد المعدود' : 'Actual Counted'}</div>
                        <div className="font-bold text-slate-900 mt-0.5" data-testid={`shift-counted-cash-${s.session_no}`}>
                          {s.closing_cash_counted_base !== null ? formatMoney(s.closing_cash_counted_base, baseCur) : '—'}
                        </div>
                      </div>
                      <div className={`p-2.5 rounded-lg border ${varianceBoxClass}`}>
                        <div className="text-[10px] font-sans">{lang === 'ar' ? 'الفرق (العجز/الزيادة)' : 'Cash Variance'}</div>
                        <div className="font-bold mt-0.5" data-testid={`shift-variance-${s.session_no}`}>
                          {isClosedOrAudited ? formatMoney(s.cash_variance_base, baseCur) : '—'}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-amber-50/60 border border-amber-200">
                        <div className="text-[10px] font-sans text-amber-900">{lang === 'ar' ? 'مبيعات آجل' : 'Credit Sales'}</div>
                        <div className="font-bold text-amber-900 mt-0.5">{formatMoney(s.total_credit_sales_base, baseCur)}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] font-sans text-slate-500">{lang === 'ar' ? 'بطاقة / بنك' : 'Card / Bank'}</div>
                        <div className="font-bold text-slate-800 mt-0.5">{formatMoney(s.total_card_bank_sales_base, baseCur)}</div>
                      </div>
                    </div>

                    {/* Action & Audit Trail Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedAuditShiftId(isExpanded ? null : s.id)}
                          data-testid={`toggle-shift-audit-${s.session_no}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                          <span>
                            {lang === 'ar'
                              ? `سجل التدقيق والفواتير المعدلة/الملغاة (${shiftAuditLogs.length})`
                              : `Shift Audit Trail & Overrides (${shiftAuditLogs.length})`}
                          </span>
                          {shiftAnomalies.length > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 font-mono text-[10px]">
                              {shiftAnomalies.length}
                            </span>
                          )}
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                        {s.notes && <span className="text-[11px] text-slate-500 italic">{s.notes}</span>}
                      </div>

                      <div>
                        {s.status === 'CLOSED_PENDING_AUDIT' && (
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => handleReviewShift(s.id, s.session_no)}
                            data-testid={`review-shift-${s.session_no}`}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 text-white font-bold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>{copy.settings.reviewShiftBtn}</span>
                          </button>
                        )}
                        {s.status === 'AUDITED_POSTED' && s.reviewed_by && (
                          <span className="text-[11px] font-mono text-teal-800 font-semibold">
                            ✓ {s.reviewed_by} · {s.reviewed_at?.slice(0, 16).replace('T', ' ')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Expandable Shift Audit Trail */}
                    {isExpanded && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3" data-testid={`shift-audit-panel-${s.session_no}`}>
                        {shiftAnomalies.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-bold text-rose-900">
                              {lang === 'ar' ? 'فواتير ملغاة أو معدلة في هذه الوردية' : 'Voided or Edited Invoices in This Shift'}
                            </div>
                            <div className="space-y-1">
                              {shiftAnomalies.map((inv) => (
                                <div key={inv.id} className="p-2 bg-white border border-rose-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-bold text-slate-900">{inv.invoice_no}</span>
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${inv.status === 'VOIDED' ? 'bg-rose-700 text-white' : 'bg-amber-100 text-amber-900'}`}>
                                      {inv.status === 'VOIDED' ? 'VOIDED' : 'EDITED'}
                                    </span>
                                    <span className="text-slate-600">{inv.void_reason || inv.edit_reason}</span>
                                  </div>
                                  <span dir="ltr" className="font-mono font-bold">{formatMoney(inv.total_tx, inv.currency_code)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-slate-700">
                            {lang === 'ar' ? 'سجل التدقيق الزمني للوردية' : 'Chronological Shift Audit Trail'}
                          </div>
                          {shiftAuditLogs.length === 0 ? (
                            <div className="text-slate-500 text-[11px]">
                              {lang === 'ar' ? 'لا توجد حركات تدقيق مسجلة لهذه الوردية بعد.' : 'No shift audit entries recorded yet.'}
                            </div>
                          ) : (
                            <div className="space-y-1 max-h-48 overflow-y-auto">
                              {shiftAuditLogs.map((log) => (
                                <div key={log.id} className={`p-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${log.manager_override_by ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200'}`}>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-slate-400">{log.created_at.slice(11, 19)}</span>
                                    <span className="font-mono font-bold text-slate-900">{log.action}</span>
                                    {log.manager_override_by && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 font-mono font-bold text-[10px]">
                                        PIN: {log.manager_override_by}
                                      </span>
                                    )}
                                    <span className="text-slate-700">{log.summary}</span>
                                  </div>
                                  <span className="font-mono text-slate-500">{log.actor_email}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredSessions.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-500">
                  {lang === 'ar'
                    ? 'لا توجد ورديات مطابقة للتصفية الحالية — أنشئ وردية مفوضة جديدة أعلاه.'
                    : 'No shifts match the selected filter — pre-authorize a shift above.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CASHIERS & PERMISSIONS */}
      {subTab === 'staff' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Manager Override PIN */}
            <form
              onSubmit={handleUpdateManagerPin}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <KeyRound className="w-4 h-4 text-teal-700" />
                <span>{copy.settings.managerOverridePinTitle}</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                {lang === 'ar'
                  ? 'يُستخدم هذا الرمز لتسجيل دخولك السريع كمدير ولتفويض عمليات الإلغاء أو التعديل لدى الكاشيرين غير المخولين.'
                  : 'Used for quick Manager Portal sign-in and overriding restricted void/edit actions inside POS.'}
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  minLength={4}
                  maxLength={8}
                  value={managerPin}
                  onChange={(e) => setManagerPin(e.target.value.replace(/\D/g, ''))}
                  placeholder={copy.settings.pinLabel}
                  data-testid="manager-override-pin-input"
                  className="flex-1 h-9 px-3 border border-slate-300 rounded-lg font-mono tracking-widest"
                />
                <button
                  type="submit"
                  disabled={savingPin}
                  data-testid="save-manager-pin-btn"
                  className="h-9 px-4 bg-slate-900 text-white font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {lang === 'ar' ? 'حفظ الرمز' : 'Update PIN'}
                </button>
              </div>
            </form>

            {/* Add Cashier */}
            <form
              onSubmit={handleCreateCashier}
              className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <UserPlus className="w-4 h-4 text-teal-700" />
                <span>{copy.settings.addCashierTitle}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={newCashierName}
                  onChange={(e) => setNewCashierName(e.target.value)}
                  placeholder={lang === 'ar' ? 'اسم الكاشير الكامل' : 'Cashier full name'}
                  data-testid="new-cashier-name-input"
                  className="h-9 px-3 border border-slate-300 rounded-lg"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  minLength={4}
                  maxLength={8}
                  value={newCashierPin}
                  onChange={(e) => setNewCashierPin(e.target.value.replace(/\D/g, ''))}
                  placeholder={copy.settings.pinLabel}
                  data-testid="new-cashier-pin-input"
                  className="h-9 px-3 border border-slate-300 rounded-lg font-mono tracking-widest"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newCanVoid}
                      onChange={(e) => setNewCanVoid(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span>{copy.settings.canVoidLabel}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newCanEdit}
                      onChange={(e) => setNewCanEdit(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span>{copy.settings.canEditLabel}</span>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={addingCashier}
                  data-testid="create-cashier-btn"
                  className="h-9 px-4 bg-teal-700 text-white font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {lang === 'ar' ? '+ إضافة الكاشير' : '+ Add Cashier'}
                </button>
              </div>
            </form>
          </div>

          {/* Cashier List */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-bold text-slate-900">{copy.settings.staffTitle}</h3>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {cashiers.map((c) => (
                <div key={c.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 text-sm">{c.full_name}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          c.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {c.is_active ? (lang === 'ar' ? 'نشط' : 'ACTIVE') : lang === 'ar' ? 'معطل' : 'DISABLED'}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5">{c.email}</div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => handleToggleCashierFlag(c.id, { can_void_invoice: !c.can_void_invoice })}
                      className={`px-2.5 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                        c.can_void_invoice
                          ? 'bg-rose-50 border-rose-300 text-rose-800'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      {copy.settings.canVoidLabel}: {c.can_void_invoice ? '✓' : '✗'}
                    </button>

                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => handleToggleCashierFlag(c.id, { can_edit_invoice: !c.can_edit_invoice })}
                      className={`px-2.5 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                        c.can_edit_invoice
                          ? 'bg-teal-50 border-teal-300 text-teal-800'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      {copy.settings.canEditLabel}: {c.can_edit_invoice ? '✓' : '✗'}
                    </button>

                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => handleToggleCashierFlag(c.id, { is_active: !c.is_active })}
                      className="px-2.5 py-1.5 rounded-lg font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {c.is_active ? (lang === 'ar' ? 'تعطيل' : 'Disable') : lang === 'ar' ? 'تفعيل' : 'Activate'}
                    </button>

                    <div className="flex items-center gap-1">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={8}
                        value={resetPins[c.id] ?? ''}
                        onChange={(e) =>
                          setResetPins((prev) => ({ ...prev, [c.id]: e.target.value.replace(/\D/g, '') }))
                        }
                        placeholder="PIN"
                        className="w-20 h-8 px-2 border border-slate-300 rounded-lg font-mono text-center"
                      />
                      <button
                        type="button"
                        disabled={busyId === c.id || (resetPins[c.id] ?? '').length < 4}
                        onClick={() => handleResetCashierPin(c.id)}
                        className="h-8 px-2.5 rounded-lg bg-slate-900 text-white font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        {lang === 'ar' ? 'تغيير PIN' : 'Set PIN'}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              {cashiers.length === 0 && (
                <div className="p-6 text-center text-slate-500">{copy.gateway.noCashiers}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: GENERAL (STORAGE, BACKUP, CURRENCIES) */}
      {subTab === 'general' && (
        <div className="space-y-5">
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
        </div>
      )}

      {/* TAB 4: AUDIT LOG & OUTBOX */}
      {subTab === 'audit' && (
        <div className="space-y-5">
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
                    <th className="px-4 py-2.5 text-start font-semibold">{lang === 'ar' ? 'تفويض / وردية' : 'Override / Shift'}</th>
                    <th className="px-4 py-2.5 text-start font-semibold">{copy.parties.description}</th>
                    <th className="px-4 py-2.5 text-start font-semibold">SHA-256 Chain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {workspace.auditLogs.slice(0, 40).map((log) => (
                    <tr key={log.id} className={log.manager_override_by ? 'bg-amber-50/40' : ''}>
                      <td className="px-4 py-2 font-mono text-slate-500 whitespace-nowrap">{log.created_at.slice(0, 19).replace('T', ' ')}</td>
                      <td className="px-4 py-2 font-mono text-slate-700">{log.actor_email}</td>
                      <td className="px-4 py-2 font-mono font-semibold text-slate-900">{log.action}</td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        <div className="flex flex-wrap gap-1">
                          {log.terminal_id && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-bold">
                              {log.terminal_id}
                            </span>
                          )}
                          {log.manager_override_by && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono text-[10px] font-bold">
                              PIN: {log.manager_override_by}
                            </span>
                          )}
                          {log.session_id && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">
                              {log.session_id.slice(0, 10)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2 text-slate-600">{log.summary}</td>
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-400">{log.hash_chain.slice(0, 14)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
