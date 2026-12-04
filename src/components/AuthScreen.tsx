import React, { useEffect, useState } from 'react';
import type { Language, PriceTaxMode } from '../shared/types.ts';
import { api, setAuthToken, type AuthResponse } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { Building2, Globe, Lock, ShieldCheck, ArrowRight, ArrowLeft } from 'lucide-react';

interface AuthScreenProps {
  lang: Language;
  onToggleLang: () => void;
  onAuthenticated: (auth: AuthResponse) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ lang, onToggleLang, onAuthenticated }) => {
  const copy = t(lang);
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [companies, setCompanies] = useState<Array<{ id: string; name_ar: string; name_en: string; base_currency: string; is_demo: boolean }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Login form state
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

  useEffect(() => {
    api
      .listCompanies()
      .then((res) => setCompanies(res.companies))
      .catch(() => {
        // Ignore initial discovery error when offline
      });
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
      });
      setAuthToken(auth.token);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const realCompanies = companies.filter((c) => !c.is_demo);
  const DirArrow = lang === 'ar' ? ArrowLeft : ArrowRight;

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between px-4 py-6 sm:px-8"
    >
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center font-bold text-lg shadow-xs">
            PS
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight text-slate-900">{copy.brand}</div>
            <div className="text-xs text-slate-500">{copy.tagline}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleLang}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
        >
          <Globe className="w-4 h-4 text-teal-700" />
          <span>{lang === 'ar' ? 'English (LTR)' : 'العربية (RTL)'}</span>
        </button>
      </header>

      <main className="max-w-5xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left / Start column: Value proposition + Isolated Demo Quick-Entry */}
        <section className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xs">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-700 uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>Double-Entry · Multi-Currency · Offline PWA</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
              {lang === 'ar'
                ? 'منصة المحاسبة ونقاط البيع والمخزون المتكاملة'
                : 'Commercial ERP, POS, Inventory & Double-Entry Ledger'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {lang === 'ar'
                ? 'إدارة متكاملة للمتاجر والشركات: فواتير سريعة دون انقطاع عبر IndexedDB، تقييم مخزون بمتوسط التكلفة المرجح، تعدد عملات (YER / SAR / USD) مع فروق الصرف المحققة، وقيود محاسبية غير قابلة للتعديل.'
                : 'Built for groceries, retail, and multi-warehouse enterprises: offline-capable POS via IndexedDB, WAC inventory valuation, multi-currency FX gains/losses, and immutable double-entry accounting.'}
            </p>

            <div className="pt-2 border-t border-slate-100 grid grid-cols-3 gap-3 text-center">
              <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                <div className="font-mono text-sm font-bold text-slate-900">ACID</div>
                <div className="text-[11px] text-slate-500">{lang === 'ar' ? 'قيود محصنة' : 'Immutable GL'}</div>
              </div>
              <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                <div className="font-mono text-sm font-bold text-slate-900">FX</div>
                <div className="text-[11px] text-slate-500">YER · SAR · USD</div>
              </div>
              <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                <div className="font-mono text-sm font-bold text-slate-900">PWA</div>
                <div className="text-[11px] text-slate-500">{lang === 'ar' ? 'عمل دون نت' : 'Offline Sync'}</div>
              </div>
            </div>
          </div>

          <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-amber-800 uppercase tracking-wide">{copy.demoBadge}</span>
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

        {/* Right / End column: Sign In & Create Company */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
          <div className="flex border-b border-slate-200 mb-5">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`flex-1 pb-3 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                tab === 'login' ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {copy.signIn}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
              }}
              className={`flex-1 pb-3 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                tab === 'register' ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-500 hover:text-slate-800'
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

          {tab === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              {realCompanies.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.selectCompany}</label>
                  <select
                    value={selectedCompanyId}
                    onChange={(e) => setSelectedCompanyId(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="">{lang === 'ar' ? 'تحديد تلقائي حسب البريد' : 'Auto-detect by email'}</option>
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
          ) : (
            <form onSubmit={handleRegister} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.companyNameAr}</label>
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
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.companyNameEn}</label>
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
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{copy.baseCurrency}</label>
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

              <div className="sm:col-span-2">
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
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-slate-400">
        POWER SOFT · {copy.tagline}
      </footer>
    </div>
  );
};
