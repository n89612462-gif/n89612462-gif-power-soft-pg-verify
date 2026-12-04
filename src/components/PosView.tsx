import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Language, Product, SalesInvoice } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { enqueueOfflineSale } from '../lib/offlineDb.ts';
import { calculateLineTotals, d, normalizeBarcodeInput, roundMoney } from '../shared/accounting.ts';
import { formatMoney, pickName, ReceiptModal } from './Formatters.tsx';
import {
  Camera,
  CheckCircle2,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';

interface PosViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  isOffline: boolean;
  onRefreshWorkspace: () => Promise<void>;
  onOutboxChanged: () => Promise<void>;
}

interface CartItem {
  product: Product;
  qty: number;
  unitPriceTx: string;
  discountTx: string;
}

export const PosView: React.FC<PosViewProps> = ({
  lang,
  workspace,
  isOffline,
  onRefreshWorkspace,
  onOutboxChanged,
}) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState('');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState(
    workspace.warehouses.find((w) => w.is_default)?.id ?? workspace.warehouses[0]?.id ?? ''
  );
  const [selectedCurrency, setSelectedCurrency] = useState(baseCur);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'CARD' | 'BANK' | 'CREDIT'>('CASH');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [receiptInvoice, setReceiptInvoice] = useState<SalesInvoice | null>(null);

  // Camera scanner modal
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Quick customer modal
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [newCustNameAr, setNewCustNameAr] = useState('');
  const [newCustNameEn, setNewCustNameEn] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustLimit, setNewCustLimit] = useState('250000');

  const curRate = useMemo(() => {
    const found = workspace.currencies.find((c) => c.code === selectedCurrency);
    return found ? found.rate_to_base : '1.0000';
  }, [workspace.currencies, selectedCurrency]);

  const customers = useMemo(
    () => workspace.parties.filter((p) => p.party_type === 'CUSTOMER'),
    [workspace.parties]
  );

  // Convert product base/currency price into selected checkout currency
  const priceInSelectedCurrency = (p: Product): string => {
    const prodRate = workspace.currencies.find((c) => c.code === p.currency_code)?.rate_to_base ?? '1.0000';
    const basePrice = d(p.sale_price).mul(d(prodRate));
    return basePrice.div(d(curRate)).toDecimalPlaces(2).toFixed(2);
  };

  // Recalculate cart unit prices when checkout currency changes
  useEffect(() => {
    setCart((prev) =>
      prev.map((item) => ({
        ...item,
        unitPriceTx: priceInSelectedCurrency(item.product),
      }))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCurrency]);

  const filteredProducts = useMemo(() => {
    const q = normalizeBarcodeInput(search).toLowerCase();
    if (!q) return workspace.products;
    return workspace.products.filter(
      (p) =>
        p.name_ar.toLowerCase().includes(q) ||
        p.name_en.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
    );
  }, [workspace.products, search]);

  const addToCart = (product: Product) => {
    setBanner(null);
    const unitPriceTx = priceInSelectedCurrency(product);
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { product, qty: 1, unitPriceTx, discountTx: '0.00' }];
    });
  };

  const handleBarcodeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = normalizeBarcodeInput(search);
    if (!code) return;
    const exact = workspace.products.find(
      (p) => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase()
    );
    if (exact) {
      addToCart(exact);
      setSearch('');
    } else if (filteredProducts.length === 1) {
      addToCart(filteredProducts[0]);
      setSearch('');
    }
  };

  // Camera Scanner lifecycle
  useEffect(() => {
    if (!cameraOpen) return;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;

    const startCamera = async () => {
      setCameraError(null);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(lang === 'ar' ? 'الكاميرا غير متاحة في هذا المتصفح.' : 'Camera API is unavailable in this browser.');
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const BarcodeDetectorCtor = (window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
          };
        }).BarcodeDetector;
        if (BarcodeDetectorCtor && videoRef.current) {
          const detector = new BarcodeDetectorCtor({ formats: ['ean_13', 'ean_8', 'code_128', 'qr_code'] });
          const tick = async () => {
            if (cancelled || !videoRef.current) return;
            try {
              const found = await detector.detect(videoRef.current);
              if (found.length > 0 && found[0].rawValue) {
                const norm = normalizeBarcodeInput(found[0].rawValue);
                const match = workspace.products.find((p) => p.barcode === norm || p.sku === norm);
                if (match) {
                  addToCart(match);
                  setCameraOpen(false);
                  return;
                }
              }
            } catch {
              // ignore frame detection error
            }
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
        }
      } catch (err) {
        setCameraError(err instanceof Error ? err.message : 'Unable to start camera');
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraOpen]);

  const totals = useMemo(() => {
    let net = d(0);
    let tax = d(0);
    let gross = d(0);
    for (const item of cart) {
      const calc = calculateLineTotals({
        qty: String(item.qty),
        unitPrice: item.unitPriceTx,
        discountAmount: item.discountTx || '0',
        taxRatePercent: item.product.tax_rate || workspace.company.default_tax_rate,
        taxMode: workspace.company.price_tax_mode,
      });
      net = net.add(d(calc.net_tx));
      tax = tax.add(d(calc.tax_tx));
      gross = gross.add(d(calc.gross_tx));
    }
    return {
      netTx: net.toFixed(2),
      taxTx: tax.toFixed(2),
      grossTx: gross.toFixed(2),
    };
  }, [cart, workspace.company.default_tax_rate, workspace.company.price_tax_mode]);

  const effectivePaidTx = useMemo(() => {
    if (paymentMethod === 'CREDIT') {
      return roundMoney(paidAmountInput || '0');
    }
    return paidAmountInput ? roundMoney(paidAmountInput) : totals.grossTx;
  }, [paymentMethod, paidAmountInput, totals.grossTx]);

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setBanner(null);

    if (d(effectivePaidTx).lt(d(totals.grossTx)) && !selectedCustomerId) {
      setBanner({
        type: 'err',
        text:
          lang === 'ar'
            ? 'يرجى اختيار عميل مسجل للفواتير الآجلة أو المدفوعة جزئياً.'
            : 'Please select a registered customer for credit or partially paid sales.',
      });
      return;
    }

    const idempotencyKey = `pos-${crypto.randomUUID()}`;
    const payload = {
      branch_id: workspace.branches[0]?.id,
      warehouse_id: selectedWarehouseId,
      customer_id: selectedCustomerId || null,
      doc_type: 'SALE' as const,
      currency_code: selectedCurrency,
      exchange_rate: curRate,
      payment_method: paymentMethod,
      paid_tx: effectivePaidTx,
      offline_ref: isOffline ? `OFF-${Date.now().toString().slice(-6)}` : null,
      lines: cart.map((c) => ({
        product_id: c.product.id,
        qty: String(c.qty),
        unit_price: c.unitPriceTx,
        discount_amount: c.discountTx || '0',
        tax_rate: c.product.tax_rate,
      })),
    };

    setSubmitting(true);
    try {
      if (isOffline) {
        await enqueueOfflineSale({
          idempotencyKey,
          companyId: workspace.company.id,
          type: 'SALE',
          payload: { ...payload, offline_ref: payload.offline_ref ?? `OFF-${Date.now().toString().slice(-6)}` },
          summary: `${cart.length} items · ${paymentMethod}`,
          totalTx: totals.grossTx,
          currencyCode: selectedCurrency,
          status: 'PENDING',
          createdAt: new Date().toISOString(),
        });
        await onOutboxChanged();
        setCart([]);
        setPaidAmountInput('');
        setBanner({
          type: 'ok',
          text:
            lang === 'ar'
              ? `تم حفظ الفاتورة (${totals.grossTx} ${selectedCurrency}) في طابور عدم الاتصال (IndexedDB) للمزامنة.`
              : `Sale (${totals.grossTx} ${selectedCurrency}) queued offline in IndexedDB for automatic sync.`,
        });
        return;
      }

      const { invoice } = await api.createSale({ ...payload, idempotency_key: idempotencyKey });
      setCart([]);
      setPaidAmountInput('');
      setReceiptInvoice(invoice);
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم ترحيل الفاتورة ${invoice.invoice_no} وتحديث المخزون والقيود بنجاح.`
            : `Invoice ${invoice.invoice_no} posted with inventory & double-entry journal updates.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Checkout failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { party } = await api.createParty({
        party_type: 'CUSTOMER',
        name_ar: newCustNameAr,
        name_en: newCustNameEn || newCustNameAr,
        phone: newCustPhone,
        credit_limit: newCustLimit,
      });
      await onRefreshWorkspace();
      setSelectedCustomerId(party.id);
      setCustModalOpen(false);
      setNewCustNameAr('');
      setNewCustNameEn('');
      setNewCustPhone('');
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Customer creation failed' });
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Left / Catalog & Search */}
      <div className="xl:col-span-7 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute top-3 start-3 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleBarcodeKeyDown}
                data-testid="pos-search-input"
                placeholder={copy.pos.scanPlaceholder}
                className="w-full h-10 ps-9 pe-3 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </div>
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="inline-flex items-center justify-center gap-2 px-3.5 h-10 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Camera className="w-4 h-4 text-teal-700" />
              <span>{copy.pos.cameraScan}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">{copy.pos.warehouse}</label>
              <select
                value={selectedWarehouseId}
                onChange={(e) => setSelectedWarehouseId(e.target.value)}
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                {workspace.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {pickName(lang, w.name_ar, w.name_en)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">{copy.pos.currency}</label>
              <select
                value={selectedCurrency}
                onChange={(e) => setSelectedCurrency(e.target.value)}
                data-testid="pos-currency-select"
                className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
              >
                {workspace.currencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({Number(c.rate_to_base).toFixed(2)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-slate-500">{copy.pos.customer}</label>
                {!isOffline && (
                  <button
                    type="button"
                    onClick={() => setCustModalOpen(true)}
                    className="text-[11px] font-semibold text-teal-700 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>{copy.pos.newCustomerQuick}</span>
                  </button>
                )}
              </div>
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                data-testid="pos-customer-select"
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="">{copy.pos.walkIn}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {pickName(lang, c.name_ar, c.name_en)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Product Touch Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {filteredProducts.map((p) => {
            const unitPrice = priceInSelectedCurrency(p);
            const qtyAvail = Number(p.qty_on_hand);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => addToCart(p)}
                data-testid={`pos-product-${p.sku}`}
                className="bg-white border border-slate-200 hover:border-teal-600 rounded-xl p-3.5 text-start transition-colors flex flex-col justify-between min-h-[110px] cursor-pointer active:scale-[0.99]"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-400 font-mono">
                    <span>{p.sku}</span>
                    <span className={qtyAvail <= Number(p.min_stock) ? 'text-amber-700 font-semibold' : 'text-slate-500'}>
                      {qtyAvail} {pickName(lang, p.uom_ar, p.uom_en)}
                    </span>
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-slate-900 line-clamp-2">
                    {pickName(lang, p.name_ar, p.name_en)}
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between">
                  <span className="font-mono text-sm font-bold text-teal-700 tabular-nums">
                    {formatMoney(unitPrice, selectedCurrency)}
                  </span>
                  <span className="w-6 h-6 rounded-md bg-teal-50 text-teal-700 flex items-center justify-center">
                    <Plus className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right / Sticky Checkout Cart */}
      <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-4 xl:sticky xl:top-20">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
            <ShoppingBag className="w-4 h-4 text-teal-700" />
            <span>
              {copy.nav.pos} ({cart.reduce((s, c) => s + c.qty, 0)})
            </span>
          </div>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
            >
              {copy.pos.clearCart}
            </button>
          )}
        </div>

        {banner && (
          <div
            data-testid="pos-banner"
            className={`p-3 rounded-lg border text-xs font-medium flex items-start gap-2 ${
              banner.type === 'ok'
                ? 'bg-teal-50 border-teal-200 text-teal-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {banner.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{banner.text}</span>
          </div>
        )}

        {cart.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
            {copy.pos.cartEmpty}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {cart.map((item) => (
              <div key={item.product.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-900 truncate">
                    {pickName(lang, item.product.name_ar, item.product.name_en)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {formatMoney(item.unitPriceTx, selectedCurrency)} × {item.qty}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setCart((prev) =>
                        prev
                          .map((c) => (c.product.id === item.product.id ? { ...c, qty: c.qty - 1 } : c))
                          .filter((c) => c.qty > 0)
                      )
                    }
                    className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                    aria-label="Decrease qty"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-7 text-center font-mono font-bold tabular-nums">{item.qty}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setCart((prev) =>
                        prev.map((c) => (c.product.id === item.product.id ? { ...c, qty: c.qty + 1 } : c))
                      )
                    }
                    className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                    aria-label="Increase qty"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCart((prev) => prev.filter((c) => c.product.id !== item.product.id))}
                    className="w-8 h-8 rounded-lg text-red-600 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                    aria-label="Remove item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Payment Method & Paid Input */}
        <div className="space-y-3 pt-2 border-t border-slate-200">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {(
              [
                ['CASH', copy.pos.payCash],
                ['CARD', copy.pos.payCard],
                ['BANK', copy.pos.payBank],
                ['CREDIT', copy.pos.payCredit],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setPaymentMethod(m);
                  if (m === 'CREDIT') setPaidAmountInput('0');
                  else setPaidAmountInput('');
                }}
                className={`h-9 px-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  paymentMethod === m
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {paymentMethod === 'CREDIT' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {copy.pos.paidAmount} ({selectedCurrency})
              </label>
              <input
                type="number"
                step="0.01"
                value={paidAmountInput}
                onChange={(e) => setPaidAmountInput(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
          )}

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>{copy.pos.subtotal}</span>
              <span className="font-mono tabular-nums">{formatMoney(totals.netTx, selectedCurrency)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>{copy.pos.tax}</span>
              <span className="font-mono tabular-nums">{formatMoney(totals.taxTx, selectedCurrency)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900 pt-1.5 border-t border-slate-200">
              <span>{copy.pos.total}</span>
              <span className="font-mono tabular-nums text-teal-700" data-testid="pos-total-due">
                {formatMoney(totals.grossTx, selectedCurrency)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={handleCheckout}
            data-testid="pos-checkout-btn"
            className={`w-full h-12 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
              isOffline ? 'bg-amber-600 hover:bg-amber-700' : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {isOffline && <WifiOff className="w-4 h-4" />}
            <span>{isOffline ? copy.pos.queueOffline : copy.pos.completeSale}</span>
          </button>
        </div>
      </div>

      {/* Camera Scanner Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <span className="text-sm font-bold text-slate-900">{copy.pos.cameraScan}</span>
              <button type="button" onClick={() => setCameraOpen(false)} className="p-1 text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {cameraError ? (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                  {cameraError}
                </div>
              ) : (
                <video ref={videoRef} className="w-full aspect-video bg-slate-900 rounded-lg object-cover" muted playsInline />
              )}
              <p className="text-xs text-slate-500">
                {lang === 'ar'
                  ? 'وجّه الكاميرا نحو الباركود أو أدخله مباشرة في مربع البحث باستخدام ماسح USB/Bluetooth.'
                  : 'Point camera at barcode, or scan directly into the search bar with a USB/Bluetooth HID scanner.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Customer Modal */}
      {custModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleQuickCreateCustomer} className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.parties.addCustomer}</h3>
              <button type="button" onClick={() => setCustModalOpen(false)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{copy.inventory.nameAr}</label>
                <input
                  required
                  value={newCustNameAr}
                  onChange={(e) => setNewCustNameAr(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{copy.inventory.nameEn}</label>
                <input
                  value={newCustNameEn}
                  onChange={(e) => setNewCustNameEn(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{copy.parties.phone}</label>
                  <input
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{copy.parties.creditLimit}</label>
                  <input
                    type="number"
                    value={newCustLimit}
                    onChange={(e) => setNewCustLimit(e.target.value)}
                    className="w-full h-9 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCustModalOpen(false)}
                className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg"
              >
                {copy.pos.close}
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800"
              >
                {copy.parties.addCustomer}
              </button>
            </div>
          </form>
        </div>
      )}

      <ReceiptModal invoice={receiptInvoice} company={workspace.company} lang={lang} onClose={() => setReceiptInvoice(null)} />
    </div>
  );
};
