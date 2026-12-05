import React, { useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import type { Language } from '../shared/types.ts';
import { t } from '../lib/i18n.ts';
import {
  ArrowLeft,
  ArrowRight,
  Barcode,
  Building2,
  Camera,
  CheckCircle2,
  Globe,
  Layers,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';

export interface LandingPageProps {
  lang: Language;
  demoLoading?: boolean;
  demoError?: string | null;
  onToggleLang: () => void;
  onLaunchDemo: () => Promise<void> | void;
  onOpenAuth: (tab: 'login' | 'register') => void;
}

type TourModuleKey = 'pos_barcode' | 'returns' | 'ledger_fx' | 'offline';

interface TourModuleSpec {
  id: TourModuleKey;
  number: string;
  labelAr: string;
  labelEn: string;
  headlineAr: string;
  headlineEn: string;
  summaryAr: string;
  summaryEn: string;
  stepsAr: Array<{ title: string; detail: string }>;
  stepsEn: Array<{ title: string; detail: string }>;
  accentClass: string;
  terminalHeaderAr: string;
  terminalHeaderEn: string;
  previewRows: Array<{
    code: string;
    labelAr: string;
    labelEn: string;
    value: string;
    tone?: 'default' | 'teal' | 'rose' | 'amber';
  }>;
  footerMetricAr: string;
  footerMetricEn: string;
  footerValue: string;
}

const TOUR_MODULES: TourModuleSpec[] = [
  {
    id: 'pos_barcode',
    number: '01',
    labelAr: 'نقاط البيع والباركود',
    labelEn: 'POS & Camera Barcodes',
    headlineAr: 'كاشير فوري ومسح باركود بالكاميرا داخل نقطة البيع وإضافة الصنف',
    headlineEn: 'High-speed POS checkout with on-demand camera barcode scanning',
    summaryAr:
      'افتح الكاميرا عند الطلب فقط عبر تنبيه أذونات واضح، وامسح EAN-13 أو UPC أو Code-128 أو QR لتعبئة بيانات الصنف الجديد أو إضافته للسلة فوراً مع إغلاق الكاميرا تلقائياً فور الالتقاط.',
    summaryEn:
      'Request camera access strictly on-demand with a clear pre-permission prompt. Decode EAN-13, EAN-8, UPC, Code-128, Code-39, or QR into New Product fields or POS carts, releasing hardware tracks immediately on capture.',
    stepsAr: [
      { title: 'طلب إذن عند الحاجة فقط', detail: 'رسالة توضيحية قبل تشغيل الكاميرا مع خيار الإدخال اليدوي الفوري.' },
      { title: 'دعم 7 تنسيقات وتبديل العدسات', detail: 'كشف تلقائي عبر BarcodeDetector / ZXing مع فلاش وتبديل الكاميرا.' },
      { title: 'إيصال ضريبي ZATCA TLV', detail: 'توليد رمز QR ضريبي Base64 وطباعة حرارية 80mm مباشرة.' },
    ],
    stepsEn: [
      { title: 'Just-in-time camera prompt', detail: 'Contextual explanation before getUserMedia, plus one-click manual fallback.' },
      { title: '7 symbologies + lens switching', detail: 'Dual BarcodeDetector & ZXing engine with torch, zoom, and haptic feedback.' },
      { title: '80mm ZATCA TLV receipts', detail: 'UTF-8 TLV Base64 QR generation and thermal receipt printing out of the box.' },
    ],
    accentClass: 'text-teal-400',
    terminalHeaderAr: 'مسح باركود · تعريف صنف وفاتورة كاشير',
    terminalHeaderEn: 'BARCODE CAPTURE · NEW PRODUCT & POS',
    previewRows: [
      { code: 'EAN-13', labelAr: 'الباركود الممسوح: 6291009998881', labelEn: 'Detected Barcode: 6291009998881', value: 'AUTO-FILL', tone: 'teal' },
      { code: 'SKU', labelAr: 'تعبئة رمز الصنف تلقائياً عند الفراغ', labelEn: 'Auto-populated SKU when empty', value: '6291009998881', tone: 'default' },
      { code: 'TRACK', labelAr: 'تحرير مسار الكاميرا فور الالتقاط', labelEn: 'Camera MediaStreamTrack released', value: 'track.stop()', tone: 'amber' },
      { code: 'ZATCA', labelAr: 'تشفير فاتورة مبسطة UTF-8 TLV', labelEn: 'Simplified Tax Invoice TLV QR', value: 'VERIFIED', tone: 'teal' },
    ],
    footerMetricAr: 'حالة الماسح بعد الالتقاط',
    footerMetricEn: 'Hardware State After Capture',
    footerValue: 'STOPPED · 0 ACTIVE TRACKS',
  },
  {
    id: 'returns',
    number: '02',
    labelAr: 'المرتجعات المحاسبية',
    labelEn: 'Controlled Returns',
    headlineAr: 'قسم مرتجعات مستقل يمنع الإرجاع المكرر ويعكس القيود والمخزون لحظياً',
    headlineEn: 'Dedicated Returns Control with strict quantity caps & instant ledger reversal',
    summaryAr:
      'واجهة مميزة بوسم [مرتجع / RETURN] تربط كل مرتجع مبيعات أو مشتريات بالفاتورة الأصلية، وتحسب الكمية المتبقية بدقة Decimal لمنع تجاوز الكمية المباعة أو المشتراة.',
    summaryEn:
      'High-contrast [RETURN] workflows link every sales or purchase credit note to its original invoice, calculating remaining returnable quantities with Decimal precision so over-returns are impossible.',
    stepsAr: [
      { title: 'تحقق صارم من الكمية المتبقية', detail: 'خصم المرتجعات السابقة تلقائياً ومنع أي كمية إضافية.' },
      { title: 'عكس محاسبي مزدوج آلي', detail: 'عكس الإيراد، الضريبة، وتكلفة البضاعة المباعة COGS تلقائياً.' },
      { title: 'تسوية المخزون والنقد أو الذمم', detail: 'استعادة/خصم المخزون الفعلي وتحديث رصيد العميل أو المورد.' },
    ],
    stepsEn: [
      { title: 'Remaining-quantity guard', detail: 'Prior partial returns are tracked per line to block duplicate or excess claims.' },
      { title: 'Automated ledger reversal', detail: 'Reverses sales revenue, output/input VAT, and COGS entries in one ACID transaction.' },
      { title: 'Instant stock & AR/AP sync', detail: 'Restores or deducts warehouse stock and settles cash refunds or party balances.' },
    ],
    accentClass: 'text-rose-400',
    terminalHeaderAr: 'مركز المرتجعات · [مرتجع / RETURN]',
    terminalHeaderEn: 'RETURNS CENTER · [مرتجع / RETURN]',
    previewRows: [
      { code: 'ORIG', labelAr: 'فاتورة مبيعات #INV-1042 (الكمية الأصلية: 5)', labelEn: 'Original Invoice #INV-1042 (Orig Qty: 5)', value: '5.0000', tone: 'default' },
      { code: 'PREV', labelAr: 'مرتجع سابق معتمد #RET-018', labelEn: 'Prior Approved Return #RET-018', value: '2.0000', tone: 'amber' },
      { code: 'CAP', labelAr: 'الحد الأقصى المتبقي للإرجاع الآن', labelEn: 'Max Remaining Returnable Qty', value: '3.0000', tone: 'rose' },
      { code: 'GL', labelAr: 'عكس قيد الإيراد + الضريبة + المخزون', labelEn: 'Reversal GL + Stock Restocked', value: 'DELTA 0.00', tone: 'teal' },
    ],
    footerMetricAr: 'تطابق الميزان بعد المرتجع',
    footerMetricEn: 'Ledger Balance After Reversal',
    footerValue: 'DR = CR · 0.00',
  },
  {
    id: 'ledger_fx',
    number: '03',
    labelAr: 'المحاسبة وتعدد العملات',
    labelEn: 'Double-Entry & FX',
    headlineAr: 'دفتر أستاذ غير قابل للتعديل مع تقييم WAC وفروق الصرف المحققة',
    headlineEn: 'Immutable Double-Entry GL, WAC inventory costing & realized FX',
    summaryAr:
      'تُرحّل كافة الفواتير والمصروفات وسندات القبض والصرف بقيود مزدوجة محصنة بمشغلات قاعدة البيانات، مع دعم عملات YER و SAR و USD وحساب فروق العملة المحققة عند السداد.',
    summaryEn:
      'Every sale, purchase, expense, and settlement posts immutable double-entry journals guarded by database triggers, supporting YER, SAR, and USD with automatic realized FX gain/loss calculation.',
    stepsAr: [
      { title: 'قيود محصنة لا تُحذف', detail: 'التصحيح يتم حصراً بقيد عكسي مؤرخ ومرتبط بسجل التدقيق المتسلسل.' },
      { title: 'متوسط التكلفة المرجح (WAC)', detail: 'تحديث تكلفة المخزون تلقائياً عند كل فاتورة مشتريات جديدة.' },
      { title: 'ميزان مراجعة لحظي', detail: 'قائمة الدخل والمركز المالي تتحدث فورياً مع تحقق توازن الأصول والخصوم.' },
    ],
    stepsEn: [
      { title: 'Trigger-enforced immutability', detail: 'Posted journals cannot be edited or deleted—corrections post clean reversal entries.' },
      { title: 'Weighted average cost (WAC)', detail: 'Purchases recalculate unit cost layers automatically to keep COGS accurate.' },
      { title: 'Real-time financial statements', detail: 'Trial Balance, Income Statement, and Balance Sheet refresh on every posting.' },
    ],
    accentClass: 'text-amber-400',
    terminalHeaderAr: 'دفتر الأستاذ العام · حسابات متعددة العملات',
    terminalHeaderEn: 'GENERAL LEDGER · MULTI-CURRENCY FX',
    previewRows: [
      { code: '1101', labelAr: 'النقدية والبنك (تحصيل YER / SAR)', labelEn: 'Cash & Bank (YER / SAR Settlement)', value: '+53,500.00', tone: 'teal' },
      { code: '4101', labelAr: 'إيرادات المبيعات الصافية', labelEn: 'Net Sales Revenue', value: '50,476.19', tone: 'default' },
      { code: '2103', labelAr: 'ضريبة القيمة المضافة المستحقة', labelEn: 'VAT Output Payable', value: '2,523.81', tone: 'default' },
      { code: '4202', labelAr: 'أرباح فروق العملة المحققة (FX)', labelEn: 'Realized FX Settlement Gain', value: '+500.00', tone: 'amber' },
    ],
    footerMetricAr: 'فحص المعادلة المحاسبية',
    footerMetricEn: 'Balance Sheet Equation',
    footerValue: 'ASSETS = L + E · BALANCED',
  },
  {
    id: 'offline',
    number: '04',
    labelAr: 'العمل دون إنترنت وRTL',
    labelEn: 'Offline-First & RTL',
    headlineAr: 'مواصلة البيع دون انقطاع عبر IndexedDB مع تبديل فوري بين العربية والإنجليزية',
    headlineEn: 'Uninterrupted IndexedDB offline POS queue with native Arabic RTL & English LTR',
    summaryAr:
      'احفظ لقطة الأصناف والعملاء محلياً في المتصفح عبر Dexie IndexedDB، وسجّل فواتير الكاشير أثناء انقطاع الشبكة بمفتاح عدم تكرار Idempotency Key لتتم المزامنة تلقائياً فور عودة الاتصال.',
    summaryEn:
      'Cache catalogs locally via Dexie IndexedDB, queue POS invoices offline with strict idempotency keys, and flush batches automatically on reconnect without duplicate ledger postings.',
    stepsAr: [
      { title: 'لقطة بيانات محلية ذكية', detail: 'الكتالوج والعملاء والعملات متاحة فوراً حتى في وضع عدم الاتصال.' },
      { title: 'مزامنة بمفتاح منع التكرار', detail: 'كل عملية مؤجلة تحمل Idempotency Key لمنع الترحيل المزدوج.' },
      { title: 'تطبيق PWA قابل للتثبيت', detail: 'يعمل كتطبيق مستقل على سطح المكتب والأندرويد بواجهتي RTL و LTR.' },
    ],
    stepsEn: [
      { title: 'Local IndexedDB snapshot', detail: 'Products, parties, accounts, and tax rules stay accessible offline.' },
      { title: 'Idempotent batch sync', detail: 'Queued transactions carry unique idempotency keys so reconnects never double-post.' },
      { title: 'Installable bilingual PWA', detail: 'Instant direction flip between Arabic RTL and English LTR across every screen.' },
    ],
    accentClass: 'text-sky-400',
    terminalHeaderAr: 'طابور المزامنة · IndexedDB Outbox',
    terminalHeaderEn: 'OFFLINE SYNC ENGINE · INDEXEDDB',
    previewRows: [
      { code: 'IDB', labelAr: 'نسخة الكتالوج والحسابات المحلية', labelEn: 'Cached Products & COA Snapshot', value: 'READY', tone: 'teal' },
      { code: 'QUEUE', labelAr: 'فواتير مسجلة أثناء انقطاع الشبكة', labelEn: 'Offline Invoices Queued Locally', value: '3 PENDING', tone: 'amber' },
      { code: 'SYNC', labelAr: 'مزامنة تلقائية عند عودة الاتصال', labelEn: 'Auto-Flush on Network Restore', value: 'IDEMPOTENT', tone: 'teal' },
      { code: 'DIR', labelAr: 'تخطيط ثنائي اللغة', labelEn: 'Bidirectional Layout Mode', value: 'RTL / LTR', tone: 'default' },
    ],
    footerMetricAr: 'ضمان عدم تكرار القيود',
    footerMetricEn: 'Idempotency Guarantee',
    footerValue: 'ZERO DUPLICATES',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  lang,
  demoLoading = false,
  demoError = null,
  onToggleLang,
  onLaunchDemo,
  onOpenAuth,
}) => {
  const copy = t(lang);
  const isRtl = lang === 'ar';
  const DirArrow = isRtl ? ArrowLeft : ArrowRight;
  const [activeTour, setActiveTour] = useState<TourModuleKey>('pos_barcode');

  const currentModule = TOUR_MODULES.find((m) => m.id === activeTour) ?? TOUR_MODULES[0];

  const handleHeroDemoClick = () => {
    void onLaunchDemo();
  };

  return (
    <MotionConfig reducedMotion="user">
      <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen overflow-x-clip bg-[#F8FAFC] text-slate-900 flex flex-col">
        {/* Clean 3-Zone Top Navigation Bar */}
        <header className="sticky top-0 z-40 h-16 border-b border-slate-200/85 bg-[#F8FAFC]/92 backdrop-blur-md">
          <div className="max-w-7xl mx-auto h-full px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-6">
            {/* Zone 1: Clean Brand Wordmark (No attached subtitle/pills) */}
            <a href="#top" className="inline-flex items-center gap-2 shrink-0 focus:outline-none">
              <span className="w-8 h-8 rounded-lg bg-slate-950 text-white flex items-center justify-center font-mono text-xs font-bold tracking-tight">
                PS
              </span>
              <span className={`text-sm sm:text-base font-bold text-slate-950 whitespace-nowrap ${isRtl ? '' : 'tracking-tight'}`}>
                {copy.brand}
              </span>
            </a>

            {/* Zone 2: Single-line Center Navigation Links */}
            <nav aria-label={isRtl ? 'التنقل الرئيسي' : 'Primary Navigation'} className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600">
              <a href="#workflow" className="hover:text-slate-950 transition-colors whitespace-nowrap">
                {isRtl ? 'جولة النظام' : 'Product Tour'}
              </a>
              <a href="#capabilities" className="hover:text-slate-950 transition-colors whitespace-nowrap">
                {isRtl ? 'القدرات' : 'Capabilities'}
              </a>
              <a href="#architecture" className="hover:text-slate-950 transition-colors whitespace-nowrap">
                {isRtl ? 'المحاسبة والمزامنة' : 'Ledger & Sync'}
              </a>
              <a href="#onboarding" className="hover:text-slate-950 transition-colors whitespace-nowrap">
                {isRtl ? 'ابدأ الآن' : 'Get Started'}
              </a>
            </nav>

            {/* Zone 3: Language Switch + Single Primary CTA */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onToggleLang}
                data-testid="landing-lang-toggle"
                aria-label={isRtl ? 'Switch to English LTR' : 'التبديل إلى العربية RTL'}
                className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Globe className="w-3.5 h-3.5 text-teal-700" />
                <span>{isRtl ? 'English' : 'العربية'}</span>
              </button>
              <button
                type="button"
                disabled={demoLoading}
                onClick={handleHeroDemoClick}
                data-testid="landing-header-demo-btn"
                className="inline-flex items-center gap-1.5 h-9 px-3 sm:px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{demoLoading ? (isRtl ? 'جارٍ الدخول...' : 'Launching...') : isRtl ? 'تشغيل العرض' : 'Launch Demo'}</span>
                <DirArrow className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        <main id="top" className="flex-1">
          {/* HERO SECTION */}
          <section className="border-b border-slate-200 bg-gradient-to-b from-white via-[#F8FAFC] to-[#F1F5F9]/70">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Narrative & Primary Conversion */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                className="lg:col-span-6 min-w-0 space-y-6"
              >
                <div className={`text-[11px] sm:text-xs font-semibold uppercase text-teal-800 ${isRtl ? '' : 'tracking-wider'}`}>
                  {isRtl
                    ? 'نقطة بيع · مخزون باركود · دفتر أستاذ مزدوج · مزامنة دون نت'
                    : 'POS CHECKOUT · BARCODE INVENTORY · DOUBLE-ENTRY GL · OFFLINE SYNC'}
                </div>

                <h1
                  style={{ fontSize: 'clamp(2rem, 3.8vw, 3.4rem)', textWrap: 'balance' }}
                  className={`font-bold text-slate-950 leading-[1.16] ${isRtl ? '' : 'tracking-tight'}`}
                >
                  {isRtl
                    ? 'منصة إدارة تجارية ومحاسبية دقيقة تعمل بلا انقطاع.'
                    : 'Commercial ERP, POS, and Double-Entry Books built to never stall.'}
                </h1>

                <p className="text-base sm:text-[17px] text-slate-600 leading-relaxed max-w-xl">
                  {isRtl
                    ? 'شغّل نقطة البيع، التقط باركود الأصناف الجديدة بالكاميرا عند الطلب، اضبط المرتجعات بربط الفواتير الأصلية، وحافظ على اتزان ميزان المراجعة في وضع الاتصال أو عبر طابور IndexedDB.'
                    : 'Run fast multi-currency POS checkout, scan new product barcodes just-in-time via camera, enforce controlled returns against original invoices, and keep your trial balance locked at zero delta online or offline.'}
                </p>

                {demoError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                    {demoError}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={demoLoading}
                    onClick={handleHeroDemoClick}
                    data-testid="landing-hero-demo-btn"
                    className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {demoLoading
                        ? isRtl
                          ? 'جارٍ فتح البيئة التجريبية...'
                          : 'Opening Demo Workspace...'
                        : isRtl
                          ? 'تشغيل البيئة التجريبية فوراً'
                          : 'Launch Interactive Demo'}
                    </span>
                    <DirArrow className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    data-testid="landing-hero-register-btn"
                    className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm font-semibold hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Building2 className="w-4 h-4 text-teal-700" />
                    <span>{isRtl ? 'تأسيس شركة جديدة' : 'Create Company'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    data-testid="landing-hero-login-btn"
                    className="inline-flex items-center justify-center gap-1.5 h-11 px-3 text-sm font-semibold text-slate-700 hover:text-teal-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>{isRtl ? 'تسجيل الدخول' : 'Sign In'}</span>
                  </button>
                </div>

                {/* Unboxed Proof Metrics */}
                <div className="pt-6 border-t border-slate-200 grid grid-cols-3 gap-3 sm:gap-6">
                  <div>
                    <div dir="ltr" className="inline-block font-mono text-lg sm:text-2xl font-bold tabular-nums text-slate-950">0.00</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {isRtl ? 'فارق توازن القيود' : 'Trial Balance Delta'}
                    </div>
                  </div>
                  <div>
                    <div dir="ltr" className="inline-block font-mono text-lg sm:text-2xl font-bold tabular-nums text-slate-950">7+</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {isRtl ? 'تنسيقات باركود بالكاميرا' : 'Barcode Symbologies'}
                    </div>
                  </div>
                  <div>
                    <div dir="ltr" className="inline-block font-mono text-lg sm:text-2xl font-bold tabular-nums text-slate-950">RTL/LTR</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {isRtl ? 'عربي وإنجليزي متكامل' : 'Bilingual Native UI'}
                    </div>
                  </div>
                </div>
              </motion.div>

              {/* Live Interactive Workspace Preview Stage */}
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                className="lg:col-span-6 min-w-0"
              >
                <div className="bg-[#0B1220] text-slate-100 rounded-2xl border border-slate-800 shadow-2xl overflow-hidden">
                  {/* Top Bar of Preview Frame */}
                  <div className="px-4 py-3 border-b border-slate-800 bg-slate-950/70 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Layers className="w-4 h-4 text-teal-400 shrink-0" />
                      <span className={`text-[11px] font-semibold text-slate-300 truncate ${isRtl ? '' : 'font-mono tracking-wide'}`}>
                        {isRtl ? currentModule.terminalHeaderAr : currentModule.terminalHeaderEn}
                      </span>
                    </div>
                    <span dir="ltr" className={`font-mono text-[11px] font-bold ${currentModule.accentClass} shrink-0`}>
                      {currentModule.number}
                    </span>
                  </div>

                  {/* Quick Module Selector inside Preview */}
                  <div className="px-3 pt-3 flex items-center gap-1.5 overflow-x-auto border-b border-slate-800/80 pb-2.5">
                    {TOUR_MODULES.map((mod) => {
                      const active = mod.id === activeTour;
                      return (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => setActiveTour(mod.id)}
                          className={`relative px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="hero-preview-active-bg"
                              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                              className="absolute inset-0 rounded-md bg-slate-800 border border-slate-700"
                            />
                          )}
                          <span className="relative z-10">{isRtl ? mod.labelAr : mod.labelEn}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Animated Preview Rows */}
                  <div className="p-4 sm:p-5 min-h-[275px] flex flex-col justify-between">
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={currentModule.id}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.22 }}
                        className="space-y-2.5"
                      >
                        {currentModule.previewRows.map((row) => {
                          const toneClass =
                            row.tone === 'teal'
                              ? 'text-teal-300'
                              : row.tone === 'rose'
                                ? 'text-rose-300'
                                : row.tone === 'amber'
                                  ? 'text-amber-300'
                                  : 'text-slate-200';
                          return (
                            <div
                              key={row.code}
                              className="px-3 py-2.5 rounded-lg bg-slate-900/90 border border-slate-800/90 flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span dir="ltr" className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                                  {row.code}
                                </span>
                                <span className="text-xs text-slate-200 truncate">
                                  {isRtl ? row.labelAr : row.labelEn}
                                </span>
                              </div>
                              <span dir="ltr" className={`font-mono text-[11px] sm:text-xs font-semibold tabular-nums shrink-0 ${toneClass}`}>
                                {row.value}
                              </span>
                            </div>
                          );
                        })}
                      </motion.div>
                    </AnimatePresence>

                    <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400 truncate">
                        {isRtl ? currentModule.footerMetricAr : currentModule.footerMetricEn}
                      </span>
                      <span dir="ltr" className="font-mono text-[11px] sm:text-xs font-bold text-emerald-400 tabular-nums shrink-0">
                        {currentModule.footerValue}
                      </span>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </section>

          {/* SECTION 2: INTERACTIVE FEATURE & WORKFLOW WALKTHROUGH */}
          <section id="workflow" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20 space-y-8">
            <div className="max-w-2xl space-y-2">
              <div className={`text-xs font-semibold uppercase text-teal-800 ${isRtl ? '' : 'tracking-wider'}`}>
                {isRtl ? 'مسار التشغيل الفعلي' : 'Interactive Product Walkthrough'}
              </div>
              <h2 className={`text-2xl sm:text-3xl font-bold text-slate-950 ${isRtl ? '' : 'tracking-tight'}`} style={{ textWrap: 'balance' }}>
                {isRtl
                  ? 'استكشف كيف تتكامل نقطة البيع والباركود والمرتجعات في دورة واحدة'
                  : 'Explore how POS, camera barcodes, returns, and the ledger operate in lockstep'}
              </h2>
            </div>

            {/* Interactive Selector Tabs */}
            <div
              role="tablist"
              aria-label={isRtl ? 'وحدات النظام التفاعلية' : 'Interactive ERP Modules'}
              className="grid grid-cols-2 lg:grid-cols-4 gap-2.5"
            >
              {TOUR_MODULES.map((mod) => {
                const isSelected = mod.id === activeTour;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-testid={`tour-tab-${mod.id}`}
                    onClick={() => setActiveTour(mod.id)}
                    className={`relative p-3.5 rounded-xl border text-start transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-950 text-white border-slate-950 shadow-sm'
                        : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className={`font-mono text-[11px] font-bold ${isSelected ? 'text-teal-300' : 'text-slate-400'}`}>
                      {mod.number}
                    </div>
                    <div className="text-sm font-bold mt-1">{isRtl ? mod.labelAr : mod.labelEn}</div>
                  </button>
                );
              })}
            </div>

            {/* Animated Active Walkthrough Detail */}
            <AnimatePresence mode="wait">
              <motion.div
                key={currentModule.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.24 }}
                data-testid="tour-active-panel"
                className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
              >
                <div className="lg:col-span-5 space-y-4">
                  <div className="font-mono text-xs font-bold text-teal-800">
                    {currentModule.number} · {isRtl ? currentModule.labelAr : currentModule.labelEn}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-slate-950 leading-snug">
                    {isRtl ? currentModule.headlineAr : currentModule.headlineEn}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {isRtl ? currentModule.summaryAr : currentModule.summaryEn}
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      disabled={demoLoading}
                      onClick={handleHeroDemoClick}
                      className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-slate-950 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <span>{isRtl ? 'جرّب هذه الوحدة في العرض المباشر' : 'Test this workflow in Live Demo'}</span>
                      <DirArrow className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {(isRtl ? currentModule.stepsAr : currentModule.stepsEn).map((step, idx) => (
                    <div key={step.title} className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2">
                      <div className="font-mono text-xs font-bold text-teal-700">0{idx + 1}</div>
                      <div className="text-sm font-bold text-slate-900">{step.title}</div>
                      <p className="text-xs text-slate-600 leading-relaxed">{step.detail}</p>
                    </div>
                  ))}
                </div>
              </motion.div>
            </AnimatePresence>
          </section>

          {/* SECTION 3: ASYMMETRIC CORE CAPABILITIES & LEDGER PROOF */}
          <section id="capabilities" className="border-y border-slate-200 bg-white">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20 space-y-8">
              <div className="max-w-2xl space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-teal-800">
                  {isRtl ? 'قدرات إنتاجية جاهزة للتشغيل' : 'Production Capabilities'}
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                  {isRtl
                    ? 'هندسة دقيقة لكل عملية بيع، جرد، ومرتجع'
                    : 'Engineered for every invoice, barcode capture, and stock movement'}
                </h2>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Marquee Capability Card (7 cols) */}
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.35 }}
                  className="lg:col-span-7 rounded-2xl border border-slate-200 bg-slate-50/70 p-6 sm:p-7 flex flex-col justify-between gap-6"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-xs font-bold text-teal-800">01 · CAMERA BARCODE ENGINE</span>
                      <Camera className="w-5 h-5 text-teal-700" />
                    </div>
                    <h3 className="text-xl font-bold text-slate-950">
                      {isRtl
                        ? 'ماسح باركود بالكاميرا داخل شاشة إضافة المنتج ونقطة البيع'
                        : 'Camera Barcode Capture in Add New Product & POS'}
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {isRtl
                        ? 'لا يفتح الكاميرا تلقائياً عند دخول الشاشة؛ بل يطلب الإذن عند الضغط على زر المسح برسالة واضحة، ويدعم EAN-13 و EAN-8 و UPC و Code-128 و Code-39 و QR مع تعبئة الباركود وSKU تلقائياً وتحرير الكاميرا فور الإغلاق.'
                        : 'Never opens the camera unprompted. Requests permission strictly just-in-time on button click, decodes EAN-13, EAN-8, UPC-A/E, Code-128, Code-39, and QR, auto-fills Product Barcode/SKU, and stops all hardware tracks on exit.'}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-200 text-xs">
                    <div>
                      <div className="font-mono font-bold text-slate-900">JIT Prompt</div>
                      <div className="text-slate-500">{isRtl ? 'إذن عند الطلب' : 'On-demand access'}</div>
                    </div>
                    <div>
                      <div className="font-mono font-bold text-slate-900">Torch + Zoom</div>
                      <div className="text-slate-500">{isRtl ? 'فلاش وتقريب' : 'Low-light ready'}</div>
                    </div>
                    <div>
                      <div className="font-mono font-bold text-slate-900">Dual Engine</div>
                      <div className="text-slate-500">Native + ZXing</div>
                    </div>
                    <div>
                      <div className="font-mono font-bold text-slate-900">Manual Retry</div>
                      <div className="text-slate-500">{isRtl ? 'بديل يدوي فوري' : 'Zero dead-ends'}</div>
                    </div>
                  </div>
                </motion.div>

                {/* Returns Control Card (5 cols) */}
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.35, delay: 0.06 }}
                  className="lg:col-span-5 rounded-2xl border border-rose-200 bg-rose-50/55 p-6 sm:p-7 flex flex-col justify-between gap-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-xs font-bold text-rose-800">02 · [مرتجع / RETURN]</span>
                      <RotateCcw className="w-5 h-5 text-rose-700" />
                    </div>
                    <h3 className="text-xl font-bold text-slate-950">
                      {isRtl ? 'إبراز وضبط المرتجعات محاسبياً' : 'High-Contrast Controlled Returns'}
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {isRtl
                        ? 'تمييز فوري للمرتجعات في القوائم ونقطة البيع، مع ربط الفاتورة الأصلية ومنع إرجاع كمية تتجاوز المتبقي، وعكس قيود المبيعات والمشتريات لحظياً.'
                        : 'Visually unmistakable return workflows linked to original invoices with strict remaining-quantity validation and instant inventory + GL reversal.'}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-rose-200/80 flex items-center justify-between text-xs font-semibold text-rose-900">
                    <span>{isRtl ? 'منع الإرجاع المكرر' : 'Over-Return Guard'}</span>
                    <span className="font-mono">ACTIVE · ACID</span>
                  </div>
                </motion.div>

                {/* Architecture Card Left (5 cols) */}
                <motion.div
                  id="architecture"
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.35 }}
                  className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-xs font-bold text-slate-500">03 · OFFLINE INDEXEDDB PWA</span>
                    <WifiOff className="w-5 h-5 text-slate-700" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-950">
                    {isRtl ? 'استمرارية كاملة دون اتصال بالشبكة' : 'Offline-First Synchronization Outbox'}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {isRtl
                      ? 'تُحفظ الفواتير محلياً في IndexedDB مع مفتاح عدم التكرار، وتُزامَن آلياً مع الخادم فور استعادة الاتصال دون فقدان أو تكرار أي قيد.'
                      : 'Invoices queue safely inside Dexie IndexedDB during network drops and reconcile automatically via idempotency keys when connectivity returns.'}
                  </p>
                </motion.div>

                {/* Architecture Card Right (7 cols) */}
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.35, delay: 0.06 }}
                  className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-xs font-bold text-slate-500">04 · DOUBLE-ENTRY & ZATCA</span>
                    <ShieldCheck className="w-5 h-5 text-teal-700" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-950">
                    {isRtl
                      ? 'قيود يومية محصنة، تكلفة WAC، وفوترة متعددة العملات (YER / SAR / USD)'
                      : 'Immutable Journals, WAC Costing & Multi-Currency FX'}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {isRtl
                      ? 'حسابات دقيقة بـ Decimal.js، وسجل تدقيق متسلسل Hash-Chained، ودعم كامل لضريبة القيمة المضافة الشاملة والحصرية وتقارير ميزان المراجعة وقائمة الدخل والمركز المالي.'
                      : 'Precision Decimal.js arithmetic, hash-chained audit logs, tax-inclusive or exclusive pricing modes, and live Trial Balance, P&L, and Balance Sheet reporting.'}
                  </p>
                </motion.div>
              </div>
            </div>
          </section>

          {/* SECTION 4: CLEAR ONBOARDING / GETTING STARTED CTAs */}
          <section id="onboarding" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <div className="text-xs font-semibold uppercase tracking-wider text-teal-800">
                  {isRtl ? 'ابدأ خلال ثوانٍ' : 'Start Onboarding'}
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                  {isRtl ? 'اختر طريقة الدخول المناسبة لنشاطك' : 'Choose how you want to enter POWER SOFT'}
                </h2>
              </div>
              <div className="text-xs text-slate-500 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                <span>
                  {isRtl
                    ? 'بيانات العرض معزولة بالكامل عن الشركات الحقيقية'
                    : 'Demo sandbox is strictly isolated from real company workspaces'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Path 1: Live Demo */}
              <div className="rounded-2xl border-2 border-teal-700 bg-white p-6 flex flex-col justify-between gap-6 shadow-xs">
                <div className="space-y-2.5">
                  <div className="font-mono text-xs font-bold text-teal-700">01 · SANDBOX TOUR</div>
                  <h3 className="text-lg font-bold text-slate-950">
                    {isRtl ? 'استكشف البيئة التجريبية فوراً' : 'Launch Isolated Live Demo'}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {isRtl
                      ? 'ادخل مباشرة إلى شركة النخبة للتجارة وجرّب الكاشير، إضافة صنف بالباركود، والمرتجعات، والتقارير المالية دون الحاجة لإنشاء حساب.'
                      : 'Enter Al-Nukhba Trading Co. immediately to test POS checkout, New Product barcode scanning, Returns, and financial statements.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={demoLoading}
                  onClick={handleHeroDemoClick}
                  data-testid="onboarding-demo-btn"
                  className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${demoLoading ? 'animate-spin' : ''}`} />
                  <span>{isRtl ? 'دخول البيئة التجريبية' : 'Enter Live Demo'}</span>
                </button>
              </div>

              {/* Path 2: Create New Company */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 flex flex-col justify-between gap-6">
                <div className="space-y-2.5">
                  <div className="font-mono text-xs font-bold text-slate-500">02 · NEW WORKSPACE</div>
                  <h3 className="text-lg font-bold text-slate-950">
                    {isRtl ? 'تأسيس شركة ودفتر أستاذ جديد' : 'Register New Company'}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {isRtl
                      ? 'حدد اسم الشركة، العملة الأساسية (YER / SAR / USD)، نظام الضريبة، ورأس المال الافتتاحي لتهيئة دليل الحسابات فوراً.'
                      : 'Configure company name, base currency (YER / SAR / USD), tax mode, and opening cash capital with an instant Chart of Accounts.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  data-testid="onboarding-register-btn"
                  className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-slate-950 text-white text-sm font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Building2 className="w-4 h-4" />
                  <span>{isRtl ? 'إنشاء شركة جديدة' : 'Create Company'}</span>
                </button>
              </div>

              {/* Path 3: Existing Account Sign In */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 flex flex-col justify-between gap-6">
                <div className="space-y-2.5">
                  <div className="font-mono text-xs font-bold text-slate-500">03 · EXISTING ACCOUNT</div>
                  <h3 className="text-lg font-bold text-slate-950">
                    {isRtl ? 'تسجيل الدخول لحساب قائم' : 'Sign In to Your Company'}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {isRtl
                      ? 'ادخل ببريدك الإلكتروني وكلمة المرور مع اختيار الشركة المطلوبة لمتابعة العمل والمزامنة السحابية.'
                      : 'Access your existing company workspace, POS registers, inventory ledgers, and audit history with your credentials.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  data-testid="onboarding-login-btn"
                  className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm font-semibold hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <Barcode className="w-4 h-4 text-teal-700" />
                  <span>{isRtl ? 'تسجيل الدخول' : 'Sign In'}</span>
                </button>
              </div>
            </div>
          </section>
        </main>

        {/* Minimal Footer */}
        <footer className="border-t border-slate-200 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900">{copy.brand}</span>
              <span>·</span>
              <span>{copy.tagline}</span>
            </div>
            <div className="flex items-center gap-5">
              <a href="#workflow" className="hover:text-slate-900 transition-colors">
                {isRtl ? 'جولة النظام' : 'Tour'}
              </a>
              <a href="#capabilities" className="hover:text-slate-900 transition-colors">
                {isRtl ? 'القدرات' : 'Capabilities'}
              </a>
              <button
                type="button"
                onClick={onToggleLang}
                className="font-semibold text-teal-800 hover:underline cursor-pointer"
              >
                {isRtl ? 'English (LTR)' : 'العربية (RTL)'}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
};
