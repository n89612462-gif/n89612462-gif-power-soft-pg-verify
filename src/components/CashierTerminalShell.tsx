import React from 'react';
import type { Language } from '../shared/types.ts';
import type { AuthUser, WorkspaceBootstrap } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { pickName } from './Formatters.tsx';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { Clock, Download, Globe, LogOut, RefreshCw, Store, Wifi, WifiOff } from 'lucide-react';

interface CashierTerminalShellProps {
  lang: Language;
  onToggleLang: () => void;
  workspace: WorkspaceBootstrap;
  user: AuthUser;
  isOfflineSimulated: boolean;
  onToggleOffline: () => void;
  pendingOutboxCount: number;
  syncing: boolean;
  onSyncNow: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const CashierTerminalShell: React.FC<CashierTerminalShellProps> = ({
  lang,
  onToggleLang,
  workspace,
  user,
  isOfflineSimulated,
  onToggleOffline,
  pendingOutboxCount,
  syncing,
  onSyncNow,
  onLogout,
  children,
}) => {
  const copy = t(lang);
  const { canInstall, install } = usePWAInstall();
  const activeShift =
    (user.shift_id ? workspace.sessions.find((s) => s.id === user.shift_id && s.status === 'ACTIVE') : undefined) ??
    workspace.sessions.find((s) => s.status === 'ACTIVE' && s.cashier_id === user.id);
  const terminalBadge = activeShift?.terminal_id || user.terminal_id || 'POS';

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      data-testid="cashier-terminal-shell"
      className="min-h-screen bg-slate-50 text-slate-900 flex flex-col overflow-x-hidden"
    >
      {/* Focused POS Terminal Header — zero back-office navigation & strict Blind Shift privacy */}
      <header className="no-print sticky top-0 z-30 min-h-14 bg-slate-900 text-white border-b border-slate-800 px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="px-2 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center font-mono font-bold text-xs shrink-0">
            {terminalBadge}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold tracking-tight truncate">{user.full_name}</span>
              <span className="px-2 py-0.5 rounded bg-teal-700/80 text-teal-100 text-[10px] font-bold">
                {lang === 'ar' ? 'محطة البائع' : 'CASHIER POS'}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {pickName(lang, workspace.company.name_ar, workspace.company.name_en)} ·{' '}
              <span className="font-mono">{workspace.company.base_currency}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          {activeShift ? (
            <div
              data-testid="cashier-active-shift-badge"
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-teal-950/80 border border-teal-700 text-teal-200 text-xs font-semibold whitespace-nowrap"
            >
              <Clock className="w-3.5 h-3.5 text-teal-400" />
              <span className="font-mono">{activeShift.terminal_id}</span>
              <span className="text-slate-400">·</span>
              <span className="font-mono">{activeShift.session_no}</span>
              <span className="hidden md:inline px-1.5 py-0.5 rounded bg-teal-900 text-[10px] text-teal-100">
                {lang === 'ar' ? 'نشطة' : 'ACTIVE'}
              </span>
            </div>
          ) : (
            <div
              data-testid="cashier-no-shift-badge"
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-amber-950/70 border border-amber-600 text-amber-200 text-xs font-semibold whitespace-nowrap"
            >
              <Store className="w-3.5 h-3.5 text-amber-400" />
              <span>{lang === 'ar' ? 'وردية مغلقة' : 'Shift Closed'}</span>
            </div>
          )}

          {pendingOutboxCount > 0 && (
            <button
              type="button"
              disabled={syncing || isOfflineSimulated}
              onClick={onSyncNow}
              data-testid="sync-now-btn"
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="tabular-nums">
                {copy.syncNow} ({pendingOutboxCount})
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleOffline}
            data-testid="offline-toggle-btn"
            className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap ${
              isOfflineSimulated
                ? 'bg-amber-950 border-amber-600 text-amber-200'
                : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
            }`}
          >
            {isOfflineSimulated ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 text-teal-400" />}
            <span className="hidden sm:inline">{isOfflineSimulated ? copy.offline : copy.online}</span>
          </button>

          <button
            type="button"
            onClick={onToggleLang}
            data-testid="lang-toggle-btn"
            className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5 text-teal-400" />
            <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
          </button>

          {canInstall && (
            <button
              type="button"
              onClick={install}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-600 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{copy.installApp}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLogout}
            data-testid="cashier-logout-btn"
            className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-rose-700/90 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{copy.logout}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 p-3 sm:p-5 max-w-7xl w-full mx-auto min-w-0">{children}</main>
    </div>
  );
};
