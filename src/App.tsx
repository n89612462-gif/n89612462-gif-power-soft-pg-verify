import { useCallback, useEffect, useState } from 'react';
import type { Language } from './shared/types.ts';
import { api, setAuthToken, type AuthResponse, type WorkspaceBootstrap } from './lib/api.ts';
import {
  cacheWorkspaceSnapshot,
  clearSyncedOutbox,
  getCachedWorkspaceSnapshot,
  listOutboxItems,
  updateOutboxStatus,
  type OfflineOutboxItem,
} from './lib/offlineDb.ts';
import { CashierTerminalShell } from './components/CashierTerminalShell.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { LayoutShell, type NavTab } from './components/LayoutShell.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { PosView } from './components/PosView.tsx';
import { InventoryView } from './components/InventoryView.tsx';
import { SalesPurchasesView } from './components/SalesPurchasesView.tsx';
import { PartiesExpensesView } from './components/PartiesExpensesView.tsx';
import { AccountingReportsView } from './components/AccountingReportsView.tsx';
import { SettingsAuditView } from './components/SettingsAuditView.tsx';
import { ReturnsCenterView } from './components/ReturnsCenterView.tsx';

export default function App() {
  const [lang, setLang] = useState<Language>('ar');
  const [auth, setAuth] = useState<AuthResponse | null>(null);
  const [entryView, setEntryView] = useState<'landing' | 'auth'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('view') === 'tour') {
        return 'landing';
      }
    }
    return 'auth';
  });
  const [authInitialTab, setAuthInitialTab] = useState<'login' | 'register'>('login');
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceBootstrap | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [posInitialMode, setPosInitialMode] = useState<'SALE' | 'RETURN'>('SALE');

  const [browserOffline, setBrowserOffline] = useState(!navigator.onLine);
  const [manualOffline, setManualOffline] = useState(false);
  const [outboxItems, setOutboxItems] = useState<OfflineOutboxItem[]>([]);
  const [syncing, setSyncing] = useState(false);

  const isOffline = browserOffline || manualOffline;

  // Keep <html lang> and <html dir> synchronized
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const onOnline = () => setBrowserOffline(false);
    const onOffline = () => setBrowserOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshOutbox = useCallback(async (companyId: string) => {
    const items = await listOutboxItems(companyId);
    setOutboxItems(items);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!auth) return;
    setLoadingWorkspace(true);
    setLoadError(null);
    try {
      const data = await api.bootstrap();
      setWorkspace(data);
      await cacheWorkspaceSnapshot({
        companyId: data.company.id,
        products: data.products,
        parties: data.parties,
        currencies: data.currencies,
        branches: data.branches,
        warehouses: data.warehouses,
        accounts: data.accounts,
        updatedAt: new Date().toISOString(),
      });
      await refreshOutbox(data.company.id);
    } catch (err) {
      const cached = await getCachedWorkspaceSnapshot(auth.company.id);
      if (cached) {
        setWorkspace((prev) =>
          prev ?? {
            company: auth.company,
            branches: cached.branches,
            warehouses: cached.warehouses,
            currencies: cached.currencies,
            products: cached.products,
            parties: cached.parties,
            accounts: cached.accounts,
            sales: [],
            purchases: [],
            payments: [],
            expenses: [],
            journals: [],
            movements: [],
            auditLogs: [],
            sessions: [],
            staff: [],
            statements: {
              trial_balance: [],
              income_statement: {
                revenue_base: '0.00',
                cogs_base: '0.00',
                gross_profit_base: '0.00',
                expenses_base: '0.00',
                fx_net_base: '0.00',
                net_income_base: '0.00',
              },
              balance_sheet: {
                assets_base: '0.00',
                liabilities_base: '0.00',
                equity_base: '0.00',
                net_income_base: '0.00',
                liabilities_plus_equity_base: '0.00',
                is_balanced: true,
                delta_base: '0.00',
              },
            },
            storageAdapter: {
              engine: 'IndexedDB Cached Snapshot (Offline)',
              pgMigrationDir: 'db/postgres/migrations/',
              immutabilityTriggersActive: true,
            },
          }
        );
      } else {
        setLoadError(err instanceof Error ? err.message : 'Unable to load workspace');
      }
    } finally {
      setLoadingWorkspace(false);
    }
  }, [auth, refreshOutbox]);

  useEffect(() => {
    if (auth) {
      refreshWorkspace();
    }
  }, [auth, refreshWorkspace]);

  const syncOutboxNow = useCallback(async () => {
    if (!auth || isOffline) return;
    const items = await listOutboxItems(auth.company.id);
    const pending = items.filter((i) => i.status === 'PENDING' || i.status === 'FAILED');
    if (pending.length === 0) return;

    setSyncing(true);
    try {
      const res = await api.pushSyncBatch(
        pending.map((p) => ({
          idempotency_key: p.idempotencyKey,
          type: p.type,
          payload: p.payload,
        }))
      );
      for (const r of res.results) {
        if (r.status === 'SYNCED') {
          await updateOutboxStatus(r.idempotency_key, 'SYNCED');
        } else {
          await updateOutboxStatus(r.idempotency_key, 'FAILED', r.error);
        }
      }
      await clearSyncedOutbox(auth.company.id);
      await refreshWorkspace();
    } finally {
      setSyncing(false);
    }
  }, [auth, isOffline, refreshWorkspace]);

  // Automatically flush offline outbox when returning online
  useEffect(() => {
    if (!isOffline && auth && outboxItems.some((i) => i.status === 'PENDING')) {
      syncOutboxNow();
    }
  }, [isOffline, auth, outboxItems, syncOutboxNow]);

  const handleLogout = () => {
    setAuthToken(null);
    setAuth(null);
    setWorkspace(null);
    setActiveTab('dashboard');
    setEntryView('auth');
  };

  const handleLaunchDemoFromLanding = useCallback(async () => {
    setDemoError(null);
    setDemoLoading(true);
    try {
      const demoAuth = await api.demoLogin();
      setAuthToken(demoAuth.token);
      setAuth(demoAuth);
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Demo sign-in failed');
    } finally {
      setDemoLoading(false);
    }
  }, []);

  if (!auth) {
    if (entryView === 'landing') {
      return (
        <LandingPage
          lang={lang}
          demoLoading={demoLoading}
          demoError={demoError}
          onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
          onLaunchDemo={handleLaunchDemoFromLanding}
          onOpenAuth={(tab) => {
            setAuthInitialTab(tab);
            setEntryView('auth');
          }}
        />
      );
    }

    return (
      <AuthScreen
        lang={lang}
        initialTab={authInitialTab}
        onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
        onBackToLanding={() => setEntryView('landing')}
        onAuthenticated={(a) => {
          setAuth(a);
          setActiveTab(a.user.role === 'CASHIER' ? 'pos' : 'dashboard');
        }}
      />
    );
  }

  if (!workspace) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-700">
        {loadingWorkspace
          ? lang === 'ar'
            ? 'جارٍ تحميل بيانات الشركة والدفتر المحاسبي...'
            : 'Loading company workspace & general ledger...'
          : loadError || 'Loading...'}
      </div>
    );
  }

  const pendingCount = outboxItems.filter((i) => i.status !== 'SYNCED').length;

  // Strict Role Separation: CASHIER opens EXCLUSIVELY the distraction-free POS Terminal
  if (auth.user.role === 'CASHIER') {
    return (
      <CashierTerminalShell
        lang={lang}
        onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
        workspace={workspace}
        user={auth.user}
        isOfflineSimulated={isOffline}
        onToggleOffline={() => setManualOffline((prev) => !prev)}
        pendingOutboxCount={pendingCount}
        syncing={syncing}
        onSyncNow={syncOutboxNow}
        onLogout={handleLogout}
      >
        <PosView
          lang={lang}
          workspace={workspace}
          user={auth.user}
          isCashierTerminal={true}
          isOffline={isOffline}
          initialMode="SALE"
          onRefreshWorkspace={refreshWorkspace}
          onOutboxChanged={() => refreshOutbox(workspace.company.id)}
          onLogout={handleLogout}
        />
      </CashierTerminalShell>
    );
  }

  return (
    <LayoutShell
      lang={lang}
      onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
      activeTab={activeTab}
      onSelectTab={(tab) => {
        if (tab === 'pos') setPosInitialMode('SALE');
        setActiveTab(tab);
      }}
      workspace={workspace}
      user={auth.user}
      isOfflineSimulated={isOffline}
      onToggleOffline={() => setManualOffline((prev) => !prev)}
      pendingOutboxCount={pendingCount}
      syncing={syncing}
      onSyncNow={syncOutboxNow}
      onLogout={handleLogout}
    >
      {activeTab === 'dashboard' && (
        <DashboardView lang={lang} workspace={workspace} onNavigate={setActiveTab} />
      )}
      {activeTab === 'pos' && (
        <PosView
          lang={lang}
          workspace={workspace}
          user={auth.user}
          isOffline={isOffline}
          initialMode={posInitialMode}
          onRefreshWorkspace={refreshWorkspace}
          onOutboxChanged={() => refreshOutbox(workspace.company.id)}
        />
      )}
      {activeTab === 'returns' && (
        <ReturnsCenterView
          lang={lang}
          workspace={workspace}
          onRefreshWorkspace={refreshWorkspace}
          onOpenPosReturn={() => {
            setPosInitialMode('RETURN');
            setActiveTab('pos');
          }}
        />
      )}
      {activeTab === 'inventory' && (
        <InventoryView lang={lang} workspace={workspace} onRefreshWorkspace={refreshWorkspace} />
      )}
      {activeTab === 'sales_purchases' && (
        <SalesPurchasesView lang={lang} workspace={workspace} onRefreshWorkspace={refreshWorkspace} />
      )}
      {activeTab === 'parties_expenses' && (
        <PartiesExpensesView lang={lang} workspace={workspace} onRefreshWorkspace={refreshWorkspace} />
      )}
      {activeTab === 'accounting' && (
        <AccountingReportsView lang={lang} workspace={workspace} onRefreshWorkspace={refreshWorkspace} />
      )}
      {activeTab === 'settings' && (
        <SettingsAuditView
          lang={lang}
          workspace={workspace}
          outboxItems={outboxItems}
          onRefreshWorkspace={refreshWorkspace}
          onSyncNow={syncOutboxNow}
        />
      )}
    </LayoutShell>
  );
}

