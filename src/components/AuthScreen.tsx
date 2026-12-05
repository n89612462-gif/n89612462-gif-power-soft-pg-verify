import React, { useEffect, useState } from 'react';
import type { Language, PriceTaxMode } from '../shared/types.ts';
import { api, setAuthToken, type AuthResponse } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Delete,
  Globe,
  KeyRound,
  Lock,
  MonitorSmartphone,
  ShieldCheck,
  Store,
} from 'lucide-react';

interface AuthScreenProps {
  lang: Language;
  initialTab?: 'login' | 'register';
  onToggleLang: () => void;
  onBackToLanding?: () => void;
  onAuthenticated: (auth: AuthResponse) => void;
}

type PortalMode = 'gateway' | 'manager' | 'cashier';
type ManagerAuthTab = 'pin' | 'login' | 'register';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  lang,
  initialTab = 'login',
  onToggleLang,
  onBackToLanding,
  onAuthenticated,
}) => {
  const copy = t(lang);
  const [portalMode, setPortalMode] = useState<PortalMode>(() =>
    initialTab === 'register' ? 'manager' : 'gateway'
  );
  const [managerTab, setManagerTab] = useState<ManagerAuthTab>(() =>
    initialTab === 'register' ? 'register' : 'pin'
  );

  const [companies, setCompanies] = useState<
    Array<{ id: string; name_ar: string; name_en: string; base_currency: string; is_demo: boolean }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cashier Shift Access Code Login state
  const [shiftCode, setShiftCode] = useState('');

  // Manager PIN Login state
  const [managerPin, setManagerPin] = useState('');
  const [managerPinCompanyId, setManagerPinCompanyId] = useState('');

  // Manager Email+Password Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');

  // Register form state
  const [companyNameAr, setCompanyNameAr] = useState('');
  const [companyNameEn, setCompanyNameEn] = useState('');
  const [baseCurrency, setBaseCurrency] = useState('YER');
  const [taxMode, setTaxMode] = useState<PriceTaxMode>('EXCLUSIVE');
  const [taxRate, setTaxRate] = useState('5.00');
  const [openingCash, setOpeningCash] = useState('500000');
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regManagerPin, setRegManagerPin] = useState('1234');

  useEffect(() => {
    if (initialTab === 'register') {
      setPortalMode('manager');
      setManagerTab('register');
    }
  }, [initialTab]);

  useEffect(() => {
    api
      .listCompanies()
      .then((res) => {
        setCompanies(res.companies);
        const demo = res.companies.find((c) => c.is_demo) ?? res.companies[0];
        if (demo && !managerPinCompanyId) {
          setManagerPinCompanyId(demo.id);
        }
      })
      .catch(() => {
        // Ignore offline discovery failures
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Support ?autostart=1 for automated E2E verification
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      handleDemoEnter();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDemoEnter = async () => {
    setError(null);
    setLoading(true);
    try {
      const auth = await api.demoLogin();
      setAuthToken(auth.token);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleManagerPinLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const auth = await api.managerPinLogin({
        company_id: managerPinCompanyId || undefined,
        pin: managerPin,
      });
      setAuthToken(auth.token);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Manager PIN');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const auth = await api.login({
        email,
        password,
        company_id: selectedCompanyId || undefined,
      });
      setAuthToken(auth.token);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const auth = await api.register({
        company_name_ar: companyNameAr,
        company_name_en: companyNameEn || companyNameAr,
        base_currency: baseCurrency,
        price_tax_mode: taxMode,
        default_tax_rate: taxRate,
        opening_cash: openingCash,
        full_name: fullName,
        email: regEmail,
        password: regPassword,
        manager_pin: regManagerPin,
      });
      setAuthToken(auth.token);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleShiftLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (shiftCode.trim().length < 4) {
      setError(lang === 'ar' ? 'أدخل رمز الوردية المكون من 4 إلى 8 أرقام' : 'Enter a 4-8 digit Shift Access Code');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const auth = await api.shiftLogin({ shift_access_code: shiftCode.trim() });
      setAuthToken(auth.token);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Shift Access Code');
    } finally {
      setLoading(false);
    }
  };

  const appendShiftDigit = (digit: string) => {
    setError(null);
    setShiftCode((prev) => (prev.length < 8 ? prev + digit : prev));
  };

  const realCompanies = companies.filter((c) => !c.is_demo);
  const DirArrow = lang === 'ar' ? ArrowLeft : ArrowRight;
  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between px-4 py-6 sm:px-8"
    >
      {/* Top Executive Header */}
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center font-bold text-lg shadow-xs">
            PS
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight text-slate-900">{copy.brand}</div>
            <div className="text-xs text-slate-500">{copy.tagline}</div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onBackToLanding && (
            <button
              type="button"
              onClick={onBackToLanding}
              data-testid="auth-back-to-tour-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
            >
              <span>{copy.gateway.productTourLink}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleLang}
            data-testid="gateway-lang-toggle-btn"
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Globe className="w-4 h-4 text-teal-700" />
            <span>{lang === 'ar' ? 'English (LTR)' : 'العربية (RTL)'}</span>
          </button>
        </div>
      </header>

      {/* Main Executive Welcome Gateway or Portal Auth */}
      <main className="max-w-5xl w-full mx-auto my-8">
        {portalMode === 'gateway' && (
          <div className="space-y-8" data-testid="executive-welcome-gateway">
            <div className="text-center max-w-2xl mx-auto space-y-2.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-50 border border-teal-200 text-[11px] font-bold text-teal-800 uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{copy.gateway.eyebrow}</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900">
                {copy.gateway.title}
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                {copy.gateway.subtitle}
              </p>
            </div>

            {/* Two Distinct Role Entry Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Manager Portal Card */}
              <div className="bg-white border-2 border-slate-200 hover:border-slate-900 rounded-2xl p-6 sm:p-7 shadow-xs transition-all flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                      <Building2 className="w-6 h-6" />
                    </div>
                    <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
                      {copy.gateway.managerBadge}
                    </span>
                  </div>

                  <div>
                    <h2 className="text-xl font-bold text-slate-900">{copy.gateway.managerCardTitle}</h2>
                    <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                      {copy.gateway.managerCardDesc}
                    </p>
                  </div>

                  <ul className="space-y-2 text-xs text-slate-700 pt-1">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-slate-800 shrink-0" />
                      <span>
                        {lang === 'ar'
                          ? 'السندات، الفواتير، المراجعة المحاسبية، وميزان المراجعة'
                          : 'Vouchers, Invoices, Trial Balance & Financial Audit'}
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-slate-800 shrink-0" />
                      <span>
                        {lang === 'ar'
                          ? 'إدارة الجلسات والورديات، المخزون، وإضافة الكاشيرين'
                          : 'Cash Register Shifts Review, Inventory & Cashier Permissions'}
                      </span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  data-testid="gateway-manager-btn"
                  onClick={() => {
                    setError(null);
                    setManagerTab('pin');
                    setPortalMode('manager');
                  }}
                  className="w-full h-12 inline-flex items-center justify-center gap-2 bg-slate-900 text-white text-sm font-bold rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>{copy.gateway.managerEnterBtn}</span>
                  <DirArrow className="w-4 h-4" />
                </button>
              </div>

              {/* Cashier Portal Card */}
              <div className="bg-white border-2 border-teal-200 hover:border-teal-700 rounded-2xl p-6 sm:p-7 shadow-xs transition-all flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="w-12 h-12 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
                      <MonitorSmartphone className="w-6 h-6" />
                    </div>
                    <span className="px-2.5 py-1 rounded-md bg-teal-50 border border-teal-200 text-[11px] font-bold text-teal-800">
                      {copy.gateway.cashierBadge}
                    </span>
                  </div>

                  <div>
                    <h2 className="text-xl font-bold text-slate-900">{copy.gateway.cashierCardTitle}</h2>
                    <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                      {copy.gateway.cashierCardDesc}
                    </p>
                  </div>

                  <ul className="space-y-2 text-xs text-slate-700 pt-1">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                      <span>
                        {lang === 'ar'
                          ? 'فتح وإغلاق وردية الصندوق مع الدفع السريع (نقد / آجل)'
                          : 'Cash Drawer Shift Binding + One-Tap Cash / Credit Checkout'}
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                      <span>
                        {lang === 'ar'
                          ? 'شاشة بيع صافية بدون قوائم الإدارة أو الحسابات المالية'
                          : 'Zero Back-Office Distraction + Anti-Fraud Void/Edit Control'}
                      </span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  data-testid="gateway-cashier-btn"
                  onClick={() => {
                    setError(null);
                    setShiftCode('');
                    setPortalMode('cashier');
                  }}
                  className="w-full h-12 inline-flex items-center justify-center gap-2 bg-teal-700 text-white text-sm font-bold rounded-xl hover:bg-teal-800 transition-colors cursor-pointer"
                >
                  <Store className="w-4 h-4" />
                  <span>{copy.gateway.cashierEnterBtn}</span>
                  <DirArrow className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Subtle Demo Quick-Access Bar */}
            <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-amber-900">{copy.demoBadge}</div>
                <div className="text-xs text-slate-700">{copy.enterDemoDesc}</div>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={handleDemoEnter}
                data-testid="demo-enter-btn"
                className="inline-flex items-center justify-center gap-2 px-4 h-10 text-xs font-bold text-amber-950 bg-amber-200 hover:bg-amber-300 rounded-lg disabled:opacity-60 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <span>{copy.enterDemo}</span>
                <DirArrow className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Cashier / POS Terminal Portal (Single-Field Shift Access Code Login) */}
        {portalMode === 'cashier' && (
          <div className="max-w-lg mx-auto space-y-5" data-testid="cashier-login-panel">
            <button
              type="button"
              data-testid="back-to-gateway-btn"
              onClick={() => {
                setError(null);
                setPortalMode('gateway');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <BackArrow className="w-4 h-4" />
              <span>{copy.gateway.backToGateway}</span>
            </button>

            <form
              onSubmit={handleShiftLogin}
              className="bg-white border-2 border-teal-200 rounded-2xl p-6 sm:p-7 shadow-xs space-y-5"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
                  <MonitorSmartphone className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{copy.gateway.cashierCardTitle}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">{copy.gateway.cashierCardDesc}</p>
                </div>
              </div>

              <div>
                <label htmlFor="shift-access-code-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                  {copy.gateway.shiftCodeLabel}
                </label>
                <input
                  id="shift-access-code-input"
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  required
                  minLength={4}
                  maxLength={8}
                  value={shiftCode}
                  onChange={(e) => {
                    setError(null);
                    setShiftCode(e.target.value.replace(/\D/g, ''));
                  }}
                  placeholder={copy.gateway.shiftCodePlaceholder}
                  data-testid="shift-access-code-input"
                  className="w-full h-13 px-4 text-center font-mono text-2xl tracking-[0.45em] bg-slate-50 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-teal-700 focus:bg-white"
                />
              </div>

              {/* Touch-friendly Numeric Keypad */}
              <div className="grid grid-cols-3 gap-2" dir="ltr">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => appendShiftDigit(d)}
                    className="h-11 rounded-lg bg-slate-100 hover:bg-slate-200 text-base font-mono font-bold text-slate-800 cursor-pointer"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setShiftCode('');
                  }}
                  className="h-11 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                >
                  C
                </button>
                <button
                  type="button"
                  onClick={() => appendShiftDigit('0')}
                  className="h-11 rounded-lg bg-slate-100 hover:bg-slate-200 text-base font-mono font-bold text-slate-800 cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setShiftCode((p) => p.slice(0, -1));
                  }}
                  aria-label="Backspace"
                  className="h-11 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
                >
                  <Delete className="w-4 h-4" />
                </button>
              </div>

              {error && (
                <div
                  data-testid="shift-login-error"
                  className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || shiftCode.length < 4}
                data-testid="shift-login-submit-btn"
                className="w-full h-12 inline-flex items-center justify-center gap-2 bg-teal-700 text-white text-sm font-bold rounded-xl hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                <Store className="w-4 h-4" />
                <span>{copy.gateway.shiftLoginBtn}</span>
              </button>

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-2">
                <div>{copy.gateway.demoShiftsHint}</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="demo-shift-7711-btn"
                    onClick={() => {
                      setError(null);
                      setShiftCode('7711');
                    }}
                    className="px-2.5 py-1 rounded-md bg-white border border-amber-300 font-mono font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
                  >
                    7711 · POS-01
                  </button>
                  <button
                    type="button"
                    data-testid="demo-shift-7722-btn"
                    onClick={() => {
                      setError(null);
                      setShiftCode('7722');
                    }}
                    className="px-2.5 py-1 rounded-md bg-white border border-amber-300 font-mono font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
                  >
                    7722 · POS-02
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Manager Portal (PIN / Email+Password / Create Company) */}
        {portalMode === 'manager' && (
          <div className="space-y-5" data-testid="manager-login-panel">
            <button
              type="button"
              data-testid="back-to-gateway-btn"
              onClick={() => {
                setError(null);
                setPortalMode('gateway');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <BackArrow className="w-4 h-4" />
              <span>{copy.gateway.backToGateway}</span>
            </button>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-5 space-y-4">
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 shadow-xs">
                  <div className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                    <Building2 className="w-4 h-4 text-teal-700" />
                    <span>{copy.gateway.managerCardTitle}</span>
                  </div>
                  <h2 className="text-xl font-bold text-slate-900">
                    {lang === 'ar'
                      ? 'بوابة الإدارة المالية والمحاسبية الشاملة'
                      : 'Full Back-Office ERP & Financial Governance'}
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">{copy.gateway.managerCardDesc}</p>
                </div>

                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-800 uppercase tracking-wide">
                      {copy.demoBadge}
                    </span>
                    <span className="font-mono text-[11px] text-amber-700">demo@powersoft.app</span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{copy.enterDemoDesc}</p>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleDemoEnter}
                    data-testid="demo-enter-btn"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>{copy.enterDemo}</span>
                    <DirArrow className="w-4 h-4" />
                  </button>
                </div>
              </section>

              <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
                <div className="flex border-b border-slate-200 mb-5 gap-1 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setManagerTab('pin');
                      setError(null);
                    }}
                    className={`px-3 pb-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                      managerTab === 'pin'
                        ? 'border-slate-900 text-slate-900'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {copy.gateway.managerPinTab}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManagerTab('login');
                      setError(null);
                    }}
                    className={`px-3 pb-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                      managerTab === 'login'
                        ? 'border-slate-900 text-slate-900'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {copy.gateway.emailPasswordTab}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManagerTab('register');
                      setError(null);
                    }}
                    className={`px-3 pb-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                      managerTab === 'register'
                        ? 'border-teal-700 text-teal-800'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {copy.createCompany}
                  </button>
                </div>

                {error && (
                  <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                    {error}
                  </div>
                )}

                {managerTab === 'pin' && (
                  <form onSubmit={handleManagerPinLogin} className="space-y-4">
                    {companies.length > 0 && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          {copy.selectCompany}
                        </label>
                        <select
                          value={managerPinCompanyId}
                          onChange={(e) => setManagerPinCompanyId(e.target.value)}
                          className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                        >
                          {companies.map((c) => (
                            <option key={c.id} value={c.id}>
                              {lang === 'ar' ? c.name_ar : c.name_en} ({c.base_currency})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {copy.gateway.managerPinLabel}
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        required
                        minLength={4}
                        maxLength={8}
                        value={managerPin}
                        onChange={(e) => setManagerPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="••••"
                        data-testid="manager-pin-input"
                        className="w-full h-11 px-3 font-mono text-lg tracking-widest border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                      />
                      <div className="mt-1.5 text-[11px] text-amber-800 font-medium">
                        {copy.gateway.demoManagerPinHint}
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading || managerPin.length < 4}
                      data-testid="manager-pin-submit-btn"
                      className="w-full h-11 inline-flex items-center justify-center gap-2 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                    >
                      <KeyRound className="w-4 h-4" />
                      <span>{copy.gateway.managerPinLoginBtn}</span>
                    </button>
                  </form>
                )}

                {managerTab === 'login' && (
                  <form onSubmit={handleLogin} className="space-y-4">
                    {realCompanies.length > 0 && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          {copy.selectCompany}
                        </label>
                        <select
                          value={selectedCompanyId}
                          onChange={(e) => setSelectedCompanyId(e.target.value)}
                          className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                        >
                          <option value="">
                            {lang === 'ar' ? 'تحديد تلقائي حسب البريد' : 'Auto-detect by email'}
                          </option>
                          {realCompanies.map((c) => (
                            <option key={c.id} value={c.id}>
                              {lang === 'ar' ? c.name_ar : c.name_en} ({c.base_currency})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.email}</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="owner@company.com"
                        className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.password}</label>
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-11 inline-flex items-center justify-center gap-2 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                    >
                      <Lock className="w-4 h-4" />
                      <span>{copy.loginBtn}</span>
                    </button>
                  </form>
                )}

                {managerTab === 'register' && (
                  <form onSubmit={handleRegister} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {copy.companyNameAr}
                      </label>
                      <input
                        type="text"
                        required
                        value={companyNameAr}
                        onChange={(e) => setCompanyNameAr(e.target.value)}
                        placeholder="مؤسسة السالم للتجارة"
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {copy.companyNameEn}
                      </label>
                      <input
                        type="text"
                        required
                        value={companyNameEn}
                        onChange={(e) => setCompanyNameEn(e.target.value)}
                        placeholder="Al-Salem Trading Est."
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {copy.baseCurrency}
                      </label>
                      <select
                        value={baseCurrency}
                        onChange={(e) => setBaseCurrency(e.target.value)}
                        className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      >
                        <option value="YER">YER — {lang === 'ar' ? 'ريال يمني' : 'Yemeni Rial'}</option>
                        <option value="SAR">SAR — {lang === 'ar' ? 'ريال سعودي' : 'Saudi Riyal'}</option>
                        <option value="USD">USD — {lang === 'ar' ? 'دولار أمريكي' : 'US Dollar'}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.taxMode}</label>
                      <select
                        value={taxMode}
                        onChange={(e) => setTaxMode(e.target.value as PriceTaxMode)}
                        className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      >
                        <option value="EXCLUSIVE">{copy.taxExclusive}</option>
                        <option value="INCLUSIVE">{copy.taxInclusive}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.taxRate}</label>
                      <input
                        type="number"
                        step="0.01"
                        value={taxRate}
                        onChange={(e) => setTaxRate(e.target.value)}
                        className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.openingCash}</label>
                      <input
                        type="number"
                        step="0.01"
                        value={openingCash}
                        onChange={(e) => setOpeningCash(e.target.value)}
                        className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.fullName}</label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {copy.gateway.managerPinLabel}
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        required
                        minLength={4}
                        maxLength={8}
                        value={regManagerPin}
                        onChange={(e) => setRegManagerPin(e.target.value.replace(/\D/g, ''))}
                        className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.email}</label>
                      <input
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.password}</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>

                    <div className="sm:col-span-2 pt-1">
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-11 inline-flex items-center justify-center gap-2 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                      >
                        <Building2 className="w-4 h-4" />
                        <span>{copy.registerBtn}</span>
                      </button>
                    </div>
                  </form>
                )}
              </section>
            </div>
          </div>
        )}
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-slate-400">
        POWER SOFT · {copy.tagline}
      </footer>
    </div>
  );
};
