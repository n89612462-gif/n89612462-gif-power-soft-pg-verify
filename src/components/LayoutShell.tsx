import React, { useState } from 'react';
import type { Language } from '../shared/types.ts';
import type { WorkspaceBootstrap, AuthUser } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { pickName } from './Formatters.tsx';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  ReceiptText,
  Users,
  BookOpen,
  Settings,
  Globe,
  Wifi,
  WifiOff,
  RefreshCw,
  LogOut,
  Download,
  Menu,
  X,
  RotateCcw,
} from 'lucide-react';

export type NavTab =
  | 'dashboard'
  | 'pos'
  | 'returns'
  | 'inventory'
  | 'sales_purchases'
  | 'parties_expenses'
  | 'accounting'
  | 'settings';

interface LayoutShellProps {
  lang: Language;
  onToggleLang: () => void;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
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

export const LayoutShell: React.FC<LayoutShellProps> = ({
  lang,
  onToggleLang,
  activeTab,
  onSelectTab,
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
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const navItems: Array<{
    id: NavTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: copy.nav.dashboard, shortLabel: lang === 'ar' ? 'الرئيسية' : 'Home', icon: LayoutDashboard },
    { id: 'pos', label: copy.nav.pos, shortLabel: lang === 'ar' ? 'الكاشير' : 'POS', icon: ShoppingCart },
    { id: 'returns', label: copy.nav.returns, shortLabel: lang === 'ar' ? 'المرتجع' : 'Returns', icon: RotateCcw },
    { id: 'inventory', label: copy.nav.inventory, shortLabel: lang === 'ar' ? 'المخزون' : 'Stock', icon: Package },
    { id: 'sales_purchases', label: copy.nav.sales_purchases, shortLabel: lang === 'ar' ? 'الفواتير' : 'Invoices', icon: ReceiptText },
    { id: 'parties_expenses', label: copy.nav.parties_expenses, shortLabel: lang === 'ar' ? 'الأطراف' : 'Parties', icon: Users },
    { id: 'accounting', label: copy.nav.accounting, shortLabel: lang === 'ar' ? 'المحاسبة' : 'Ledger', icon: BookOpen },
    { id: 'settings', label: copy.nav.settings, shortLabel: lang === 'ar' ? 'الإعدادات' : 'Settings', icon: Settings },
  ];

  const mobilePrimary: NavTab[] = ['dashboard', 'pos', 'returns', 'accounting'];
  const mobileDrawerIds: NavTab[] = ['inventory', 'sales_purchases', 'parties_expenses', 'settings'];

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row overflow-x-hidden"
    >
      {/* Desktop Sidebar (fixed 256px) */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-e border-slate-200 min-h-screen sticky top-0 h-screen">
        <div className="px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center font-bold text-sm shrink-0">
              PS
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-slate-900 truncate">{copy.brand}</div>
              <div className="text-[11px] text-slate-500 truncate">
                {pickName(lang, workspace.company.name_ar, workspace.company.name_en)}
              </div>
            </div>
          </div>
          {workspace.company.is_demo && (
            <div className="mt-2.5 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1">
              {copy.demoBadge}
            </div>
          )}
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const isReturnsNav = item.id === 'returns';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                data-nav-id={item.id}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isReturnsNav
                    ? active
                      ? 'bg-rose-700 text-white font-semibold'
                      : 'bg-rose-50/70 text-rose-800 hover:bg-rose-100 border border-rose-200/70'
                    : active
                      ? 'bg-teal-50 text-teal-800 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isReturnsNav ? (active ? 'text-white' : 'text-rose-700') : active ? 'text-teal-700' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-2 text-xs">
          <div className="px-2 py-1 text-slate-600 truncate">
            <div className="font-semibold text-slate-800 truncate">{user.full_name}</div>
            <div className="text-[11px] text-slate-400 truncate">
              {user.role} · {workspace.company.base_currency}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-700 font-medium cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{copy.logout}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Utility Header */}
        <header className="no-print sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="lg:hidden w-7 h-7 rounded-md bg-teal-700 text-white flex items-center justify-center font-bold text-xs shrink-0">
              PS
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 truncate">
                {navItems.find((n) => n.id === activeTab)?.label}
              </div>
              <div className="hidden sm:block text-[11px] text-slate-500 truncate">
                {pickName(lang, workspace.company.name_ar, workspace.company.name_en)} ·{' '}
                <span className="font-mono">{workspace.company.base_currency}</span> ·{' '}
                {workspace.company.price_tax_mode}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {pendingOutboxCount > 0 && (
              <button
                type="button"
                disabled={syncing || isOfflineSimulated}
                onClick={onSyncNow}
                data-testid="sync-now-btn"
                className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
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
              title={copy.toggleOffline}
              className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isOfflineSimulated
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {isOfflineSimulated ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 text-teal-700" />}
              <span className="hidden sm:inline">{isOfflineSimulated ? copy.offline : copy.online}</span>
            </button>

            <button
              type="button"
              onClick={onToggleLang}
              data-testid="lang-toggle-btn"
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Globe className="w-3.5 h-3.5 text-teal-700" />
              <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            {canInstall && (
              <button
                type="button"
                onClick={install}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{copy.installApp}</span>
              </button>
            )}
          </div>
        </header>

        {/* Scrollable page body with bottom padding for mobile nav */}
        <main className="flex-1 p-3 sm:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto min-w-0">{children}</main>
      </div>

      {/* Mobile More Modules Bottom Sheet */}
      {mobileMoreOpen && (
        <div
          className="no-print lg:hidden fixed inset-0 z-40 bg-slate-900/40 flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl border-t border-slate-200 p-4 pb-20 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <div className="text-sm font-bold text-slate-900">
                {pickName(lang, workspace.company.name_ar, workspace.company.name_en)}
              </div>
              <button type="button" onClick={() => setMobileMoreOpen(false)} className="p-1.5 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            {navItems
              .filter((item) => mobileDrawerIds.includes(item.id))
              .map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      setMobileMoreOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 h-11 rounded-xl text-sm font-semibold ${
                      active ? 'bg-teal-50 text-teal-800' : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-teal-700" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            {canInstall && (
              <button
                type="button"
                onClick={install}
                className="w-full flex items-center gap-3 px-3.5 h-11 rounded-xl text-sm font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Download className="w-4 h-4 text-teal-700" />
                <span>{copy.installApp}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-3 px-3.5 h-11 rounded-xl text-sm font-semibold text-red-700 hover:bg-red-50"
            >
              <LogOut className="w-4 h-4" />
              <span>{copy.logout}</span>
            </button>
          </div>
        </div>
      )}

      {/* Mobile Bottom Thumb Nav Bar (64px, >= 44px touch targets, concise 1-word labels) */}
      <nav
        aria-label="Mobile Navigation"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white border-t border-slate-200 grid grid-cols-5 px-1"
      >
        {navItems
          .filter((item) => mobilePrimary.includes(item.id))
          .map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const isReturnsNav = item.id === 'returns';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  setMobileMoreOpen(false);
                }}
                className={`flex flex-col items-center justify-center min-h-[44px] gap-1 text-[11px] font-medium whitespace-nowrap ${
                  isReturnsNav
                    ? active
                      ? 'text-rose-700 font-bold bg-rose-50/70'
                      : 'text-rose-700 font-semibold'
                    : active
                      ? 'text-teal-700 font-semibold'
                      : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        <button
          type="button"
          onClick={() => setMobileMoreOpen((prev) => !prev)}
          className={`flex flex-col items-center justify-center min-h-[44px] gap-1 text-[11px] font-medium whitespace-nowrap ${
            mobileMoreOpen || mobileDrawerIds.includes(activeTab) ? 'text-teal-700 font-semibold' : 'text-slate-500'
          }`}
        >
          <Menu className="w-5 h-5" />
          <span>{lang === 'ar' ? 'المزيد' : 'More'}</span>
        </button>
      </nav>
    </div>
  );
};
