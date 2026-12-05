import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CashRegisterSession, Language, Product, SalesInvoice } from '../shared/types.ts';
import type { AuthUser, WorkspaceBootstrap } from '../lib/api.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { enqueueOfflineSale } from '../lib/offlineDb.ts';
import {
  calculateLineTotals,
  calculateRemainingReturnQuantities,
  d,
  normalizeBarcodeInput,
  roundMoney,
  validatePosCheckoutGuards,
} from '../shared/accounting.ts';
import { formatMoney, pickName, ReceiptModal } from './Formatters.tsx';
import { BarcodeScannerModal } from './BarcodeScannerModal.tsx';
import {
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  KeyRound,
  Lock,
  Minus,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  UserCheck,
  UserPlus,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';

interface PosViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  user?: AuthUser;
  isCashierTerminal?: boolean;
  isOffline: boolean;
  initialMode?: 'SALE' | 'RETURN';
  onRefreshWorkspace: () => Promise<void>;
  onOutboxChanged: () => Promise<void>;
  onLogout?: () => void;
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
  user,
  isCashierTerminal = false,
  isOffline,
  initialMode = 'SALE',
  onRefreshWorkspace,
  onOutboxChanged,
  onLogout,
}) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [posSubTab, setPosSubTab] = useState<'register' | 'invoices'>('register');
  const [docMode, setDocMode] = useState<'SALE' | 'RETURN'>(initialMode);
  const [linkedInvoiceId, setLinkedInvoiceId] = useState<string>('');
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

  // Shift / Cash Register Session state
  const lockedShift: CashRegisterSession | null = useMemo(() => {
    if (!user?.shift_id) return null;
    return (workspace.sessions ?? []).find((s) => s.id === user.shift_id) ?? null;
  }, [workspace.sessions, user?.shift_id]);

  const activeSession: CashRegisterSession | null = useMemo(() => {
    const sessions = workspace.sessions ?? [];
    if (lockedShift) {
      return lockedShift.status === 'ACTIVE' ? lockedShift : null;
    }
    if (user) {
      return sessions.find((s) => s.status === 'ACTIVE' && s.cashier_id === user.id) ?? null;
    }
    return sessions.find((s) => s.status === 'ACTIVE') ?? null;
  }, [workspace.sessions, lockedShift, user]);

  const [openShiftModalOpen, setOpenShiftModalOpen] = useState(false);
  const [openingCashFloat, setOpeningCashFloat] = useState('0');
  const [openShiftWarehouseId, setOpenShiftWarehouseId] = useState(
    workspace.warehouses.find((w) => w.is_default)?.id ?? workspace.warehouses[0]?.id ?? ''
  );

  const [closeShiftModalOpen, setCloseShiftModalOpen] = useState(false);
  const [countedCashInput, setCountedCashInput] = useState('');
  const [closeShiftNotes, setCloseShiftNotes] = useState('');
  const [lastClosedSummary, setLastClosedSummary] = useState<CashRegisterSession | null>(null);

  // Post-Checkout Void & Edit Modals
  const [voidTarget, setVoidTarget] = useState<SalesInvoice | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidManagerPin, setVoidManagerPin] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<SalesInvoice | null>(null);
  const [editPaymentMethod, setEditPaymentMethod] = useState<'CASH' | 'CARD' | 'BANK' | 'CREDIT'>('CASH');
  const [editCustomerId, setEditCustomerId] = useState<string>('');
  const [editLines, setEditLines] = useState<
    Array<{ product_id: string; name: string; qty: number; unit_price: string; tax_rate: string }>
  >([]);
  const [editReason, setEditReason] = useState('');
  const [editManagerPin, setEditManagerPin] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  // Camera barcode scanner modal
  const [cameraOpen, setCameraOpen] = useState(false);

  // Quick customer modal
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [newCustNameAr, setNewCustNameAr] = useState('');
  const [newCustNameEn, setNewCustNameEn] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustLimit, setNewCustLimit] = useState('250000');

  useEffect(() => {
    setDocMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (activeSession?.warehouse_id) {
      setSelectedWarehouseId(activeSession.warehouse_id);
    }
  }, [activeSession?.warehouse_id]);

  const isCashierRole = user?.role === 'CASHIER';
  const isBlindClose = isCashierRole || Boolean(activeSession?.blind_mode);
  const shiftClosedLocked =
    isCashierRole &&
    Boolean(lockedShift) &&
    (lockedShift?.status === 'CLOSED_PENDING_AUDIT' || lockedShift?.status === 'AUDITED_POSTED');
  const shiftLocked = isCashierRole && !activeSession && !isOffline && !shiftClosedLocked;

  const allowCreditSales = activeSession ? activeSession.allow_credit_sales : true;
  const maxDiscountPct = activeSession ? Number(activeSession.max_discount_pct || '100') : 100;
  const needsVoidOverride = isCashierRole && (activeSession ? !activeSession.allow_invoice_edit_void : !user?.can_void_invoice);
  const needsEditOverride = isCashierRole && (activeSession ? !activeSession.allow_invoice_edit_void : !user?.can_edit_invoice);

  useEffect(() => {
    if (!allowCreditSales && paymentMethod === 'CREDIT') {
      setPaymentMethod('CASH');
      setPaidAmountInput('');
    }
  }, [allowCreditSales, paymentMethod]);

  const curRate = useMemo(() => {
    const found = workspace.currencies.find((c) => c.code === selectedCurrency);
    return found ? found.rate_to_base : '1.0000';
  }, [workspace.currencies, selectedCurrency]);

  const customers = useMemo(
    () => workspace.parties.filter((p) => p.party_type === 'CUSTOMER'),
    [workspace.parties]
  );

  // Exclude VOIDED invoices from returnable source invoices
  const originalSalesList = useMemo(
    () =>
      workspace.sales
        .filter((s) => s.doc_type === 'SALE' && s.status !== 'VOIDED')
        .map((inv) => {
          const priorLines = workspace.sales
            .filter((r) => r.doc_type === 'RETURN' && r.status !== 'VOIDED' && r.original_invoice_id === inv.id)
            .flatMap((r) => (r.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
          const allowance = calculateRemainingReturnQuantities(
            (inv.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })),
            priorLines
          );
          const remainingUnits = Object.values(allowance).reduce((sum, a) => sum + Number(a.remainingQty), 0);
          return { ...inv, remainingUnits };
        }),
    [workspace.sales]
  );

  const selectedOriginalInvoice = useMemo(
    () => originalSalesList.find((s) => s.id === linkedInvoiceId) ?? null,
    [originalSalesList, linkedInvoiceId]
  );

  const returnAllowanceMap = useMemo(() => {
    if (docMode !== 'RETURN') return {};
    if (selectedOriginalInvoice) {
      const priorLines = workspace.sales
        .filter((s) => s.doc_type === 'RETURN' && s.status !== 'VOIDED' && s.original_invoice_id === selectedOriginalInvoice.id)
        .flatMap((s) => (s.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
      return calculateRemainingReturnQuantities(
        (selectedOriginalInvoice.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })),
        priorLines
      );
    }

    const soldLines = workspace.sales
      .filter((s) => s.doc_type === 'SALE' && s.status !== 'VOIDED')
      .flatMap((s) => (s.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
    const returnedLines = workspace.sales
      .filter((s) => s.doc_type === 'RETURN' && s.status !== 'VOIDED')
      .flatMap((s) => (s.lines ?? []).map((l) => ({ product_id: l.product_id, qty: l.qty })));
    return calculateRemainingReturnQuantities(soldLines, returnedLines);
  }, [docMode, selectedOriginalInvoice, workspace.sales]);

  const shiftInvoices = useMemo(() => {
    if (activeSession) {
      return workspace.sales.filter((s) => s.session_id === activeSession.id);
    }
    if (user && isCashierRole) {
      return workspace.sales.filter((s) => s.cashier_id === user.id);
    }
    return workspace.sales.slice(0, 25);
  }, [workspace.sales, activeSession, user, isCashierRole]);

  const priceInSelectedCurrency = (p: Product): string => {
    const prodRate = workspace.currencies.find((c) => c.code === p.currency_code)?.rate_to_base ?? '1.0000';
    const basePrice = d(p.sale_price).mul(d(prodRate));
    return basePrice.div(d(curRate)).toDecimalPlaces(2).toFixed(2);
  };

  useEffect(() => {
    if (docMode === 'RETURN' && selectedOriginalInvoice) return;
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

  const switchMode = (nextMode: 'SALE' | 'RETURN') => {
    if (nextMode === docMode) return;
    setDocMode(nextMode);
    setCart([]);
    setBanner(null);
    setPaidAmountInput('');
    if (nextMode === 'SALE') {
      setLinkedInvoiceId('');
    }
  };

  const handleSelectOriginalInvoice = (invoiceId: string) => {
    setLinkedInvoiceId(invoiceId);
    setCart([]);
    setBanner(null);
    const inv = originalSalesList.find((s) => s.id === invoiceId);
    if (inv) {
      setSelectedWarehouseId(inv.warehouse_id);
      setSelectedCurrency(inv.currency_code);
      setSelectedCustomerId(inv.customer_id ?? '');
      setPaymentMethod(inv.payment_method);
    }
  };

  const handleLoadRemainingFromInvoice = () => {
    if (!selectedOriginalInvoice) return;
    setBanner(null);
    const nextCart: CartItem[] = [];
    const seen = new Set<string>();
    for (const line of selectedOriginalInvoice.lines ?? []) {
      if (seen.has(line.product_id)) continue;
      seen.add(line.product_id);
      const allowance = returnAllowanceMap[line.product_id];
      const rem = allowance ? Number(allowance.remainingQty) : 0;
      if (rem <= 0) continue;
      const prod = workspace.products.find((p) => p.id === line.product_id);
      if (!prod) continue;
      nextCart.push({
        product: prod,
        qty: rem,
        unitPriceTx: line.unit_price_tx,
        discountTx: '0.00',
      });
    }
    if (nextCart.length === 0) {
      setBanner({
        type: 'err',
        text:
          lang === 'ar'
            ? `الفاتورة ${selectedOriginalInvoice.invoice_no} مُرتجعة بالكامل ولا توجد كميات متبقية.`
            : `Invoice ${selectedOriginalInvoice.invoice_no} is already fully returned.`,
      });
      return;
    }
    setCart(nextCart);
    setBanner({
      type: 'ok',
      text:
        lang === 'ar'
          ? `تم تحميل الأصناف المتبقية للإرجاع من الفاتورة ${selectedOriginalInvoice.invoice_no}.`
          : `Loaded remaining returnable items from ${selectedOriginalInvoice.invoice_no}.`,
    });
  };

  const addToCart = (product: Product): { ok: boolean; message?: string } => {
    setBanner(null);

    if (docMode === 'RETURN') {
      const allowance = returnAllowanceMap[product.id];
      const maxRem = allowance ? Number(allowance.remainingQty) : 0;
      const currentQty = cart.find((c) => c.product.id === product.id)?.qty ?? 0;

      if (maxRem <= 0) {
        const msg = selectedOriginalInvoice
          ? lang === 'ar'
            ? `الصنف "${pickName(lang, product.name_ar, product.name_en)}" غير متاح للإرجاع في الفاتورة ${selectedOriginalInvoice.invoice_no}.`
            : `Product "${pickName(lang, product.name_ar, product.name_en)}" has no remaining quantity on ${selectedOriginalInvoice.invoice_no}.`
          : lang === 'ar'
            ? `لا توجد كمية مباعة متبقية لإرجاع "${pickName(lang, product.name_ar, product.name_en)}".`
            : `No net sold quantity available to return for "${pickName(lang, product.name_ar, product.name_en)}".`;
        setBanner({ type: 'err', text: msg });
        return { ok: false, message: msg };
      }

      if (currentQty + 1 > maxRem) {
        const msg =
          lang === 'ar'
            ? `لا يمكن إرجاع أكثر من الكمية المتبقية (${maxRem}) للصنف "${pickName(lang, product.name_ar, product.name_en)}".`
            : `Cannot return more than remaining qty (${maxRem}) for "${pickName(lang, product.name_ar, product.name_en)}".`;
        setBanner({ type: 'err', text: msg });
        return { ok: false, message: msg };
      }
    }

    const origLinePrice = selectedOriginalInvoice?.lines?.find((l) => l.product_id === product.id)?.unit_price_tx;
    const unitPriceTx = origLinePrice ?? priceInSelectedCurrency(product);

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { product, qty: 1, unitPriceTx, discountTx: '0.00' }];
    });

    return {
      ok: true,
      message:
        docMode === 'RETURN'
          ? lang === 'ar'
            ? `أُضيف للمرتجع: ${pickName(lang, product.name_ar, product.name_en)}`
            : `Added to return: ${pickName(lang, product.name_ar, product.name_en)}`
          : lang === 'ar'
            ? `تمت الإضافة: ${pickName(lang, product.name_ar, product.name_en)}`
            : `Added: ${pickName(lang, product.name_ar, product.name_en)}`,
    };
  };

  const setCartItemQty = (productId: string, nextQtyRaw: number) => {
    const qty = Math.floor(nextQtyRaw);
    if (!Number.isFinite(qty) || qty <= 0) {
      setCart((prev) => prev.filter((c) => c.product.id !== productId));
      return;
    }
    if (docMode === 'RETURN') {
      const maxRem = Number(returnAllowanceMap[productId]?.remainingQty ?? 0);
      if (qty > maxRem) {
        setBanner({
          type: 'err',
          text:
            lang === 'ar'
              ? `الحد الأقصى المتاح للإرجاع هو ${maxRem}.`
              : `Maximum returnable quantity is ${maxRem}.`,
        });
        return;
      }
    }
    setCart((prev) => prev.map((c) => (c.product.id === productId ? { ...c, qty } : c)));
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

  const totals = useMemo(() => {
    let net = d(0);
    let tax = d(0);
    let gross = d(0);
    let totalUnits = 0;
    for (const item of cart) {
      totalUnits += item.qty;
      const qtyDec = d(Math.max(0.0001, item.qty));
      const priceDec = d(item.unitPriceTx || '0');
      const grossBefore = qtyDec.mul(priceDec);
      const rawDiscNum = Number(item.discountTx);
      let safeDisc = !Number.isFinite(rawDiscNum) || rawDiscNum < 0 ? d(0) : d(rawDiscNum);
      if (safeDisc.gt(grossBefore)) safeDisc = grossBefore;

      const calc = calculateLineTotals({
        qty: String(item.qty),
        unitPrice: item.unitPriceTx,
        discountAmount: safeDisc.toFixed(2),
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
      totalUnits,
    };
  }, [cart, workspace.company.default_tax_rate, workspace.company.price_tax_mode]);

  const effectivePaidTx = useMemo(() => {
    if (paymentMethod === 'CREDIT') {
      return roundMoney(paidAmountInput || '0');
    }
    return paidAmountInput ? roundMoney(paidAmountInput) : totals.grossTx;
  }, [paymentMethod, paidAmountInput, totals.grossTx]);

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const { session } = await api.openSession({
        branch_id: workspace.branches[0]?.id,
        warehouse_id: openShiftWarehouseId || selectedWarehouseId,
        opening_cash_base: openingCashFloat || '0',
      });
      setOpenShiftModalOpen(false);
      setLastClosedSummary(null);
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم فتح الوردية ${session.session_no} بعهدة ${formatMoney(session.opening_cash_base, baseCur)}.`
            : `Opened shift ${session.session_no} with opening float ${formatMoney(session.opening_cash_base, baseCur)}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to open shift' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) return;
    if (countedCashInput.trim() === '') return;
    setBanner(null);
    setSubmitting(true);
    try {
      const { session } = await api.closeSession(activeSession.id, {
        closing_cash_counted_base: countedCashInput.trim(),
        notes: closeShiftNotes,
      });
      setCloseShiftModalOpen(false);
      setCountedCashInput('');
      setCloseShiftNotes('');
      setLastClosedSummary(session);
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text: isBlindClose
          ? lang === 'ar'
            ? `تم الإغلاق الأعمى وتسليم الوردية ${session.session_no} بنجاح وإرسالها لتدقيق المدير.`
            : `Blind close submitted for shift ${session.session_no} — awaiting Manager Audit.`
          : lang === 'ar'
            ? `تم إغلاق الوردية ${session.session_no} بنجاح وإرسالها لمراجعة المدير (الفرق: ${session.cash_variance_base} ${baseCur}).`
            : `Shift ${session.session_no} closed for Manager Audit (Variance: ${session.cash_variance_base} ${baseCur}).`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to close shift' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setBanner(null);

    try {
      for (const c of cart) {
        const disc = Number(c.discountTx || '0');
        if (!Number.isFinite(disc) || disc < 0) {
          throw new Error(lang === 'ar' ? 'قيمة الخصم غير صالحة' : 'Invalid discount amount');
        }
        const lineMax = d(c.qty).mul(d(c.unitPriceTx || '0'));
        if (d(disc).gt(lineMax)) {
          throw new Error(
            lang === 'ar' ? 'الخصم يتجاوز قيمة الصنف أو حد الوردية المسموح' : 'Discount exceeds line amount or shift limit'
          );
        }
      }
      validatePosCheckoutGuards({
        enforceOpenShift: isCashierRole && !isOffline,
        hasOpenShift: Boolean(activeSession),
        lineCount: cart.length,
        docType: docMode,
        paymentMethod,
        totalTx: totals.grossTx,
        paidTx: effectivePaidTx,
        customerId: selectedCustomerId || null,
        allowCreditSales: activeSession ? activeSession.allow_credit_sales : undefined,
        maxDiscountPct: docMode === 'SALE' && activeSession ? activeSession.max_discount_pct : undefined,
        lines: cart.map((c) => ({
          qty: String(c.qty),
          unit_price: c.unitPriceTx,
          discount_amount: c.discountTx || '0',
        })),
      });
    } catch (guardErr) {
      const errMsg = guardErr instanceof Error ? guardErr.message : 'Checkout blocked';
      setBanner({
        type: 'err',
        text: /credit sales are disabled/i.test(errMsg)
          ? copy.pos.creditBlockedByShift
          : /registered customer/i.test(errMsg)
            ? copy.pos.creditCustomerRequired
            : errMsg,
      });
      return;
    }

    const idempotencyKey = `${docMode === 'RETURN' ? 'pos-ret' : 'pos'}-${crypto.randomUUID()}`;
    const payload = {
      branch_id: workspace.branches[0]?.id,
      warehouse_id: selectedWarehouseId,
      session_id: activeSession?.id ?? null,
      terminal_id: activeSession?.terminal_id ?? user?.terminal_id ?? null,
      customer_id: selectedCustomerId || null,
      doc_type: docMode,
      original_invoice_id: docMode === 'RETURN' ? linkedInvoiceId || null : null,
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
          summary: `${docMode} · ${cart.length} items · ${paymentMethod}`,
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
              ? `تم حفظ المستند (${totals.grossTx} ${selectedCurrency}) في طابور عدم الاتصال (IndexedDB) للمزامنة.`
              : `Document (${totals.grossTx} ${selectedCurrency}) queued offline in IndexedDB for automatic sync.`,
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
          docMode === 'RETURN'
            ? lang === 'ar'
              ? `تم ترحيل مرتجع المبيعات ${invoice.invoice_no} وعكس القيد المحاسبي واستعادة المخزون.`
              : `Sales return ${invoice.invoice_no} posted with ledger reversal & stock restored.`
            : lang === 'ar'
              ? `تم ترحيل الفاتورة ${invoice.invoice_no} وتحديث المخزون والقيود بنجاح.`
              : `Invoice ${invoice.invoice_no} posted with inventory & double-entry journal updates.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Checkout failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const openVoidModal = (inv: SalesInvoice) => {
    setVoidTarget(inv);
    setVoidReason('');
    setVoidManagerPin('');
    setVoidError(null);
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    setVoidError(null);
    setSubmitting(true);
    try {
      const { invoice } = await api.voidInvoice(voidTarget.id, {
        reason: voidReason,
        manager_pin: needsVoidOverride ? voidManagerPin : undefined,
      });
      setVoidTarget(null);
      await onRefreshWorkspace();
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم إلغاء الفاتورة ${invoice.invoice_no} وعكس القيد المحاسبي والمخزون وتوثيق السبب في سجل التدقيق.`
            : `Voided ${invoice.invoice_no} with full accounting & stock reversal logged to audit.`,
      });
    } catch (err) {
      setVoidError(err instanceof Error ? err.message : 'Void failed');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (inv: SalesInvoice) => {
    setEditTarget(inv);
    setEditPaymentMethod(inv.payment_method);
    setEditCustomerId(inv.customer_id ?? '');
    setEditLines(
      (inv.lines ?? []).map((l) => ({
        product_id: l.product_id,
        name: pickName(lang, l.product_name_ar || '', l.product_name_en || ''),
        qty: Math.max(1, Math.round(Number(l.qty))),
        unit_price: l.unit_price_tx,
        tax_rate: l.tax_rate,
      }))
    );
    setEditReason('');
    setEditManagerPin('');
    setEditError(null);
  };

  const handleConfirmEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (editPaymentMethod === 'CREDIT' && !editCustomerId) {
      setEditError(copy.pos.creditCustomerRequired);
      return;
    }
    setEditError(null);
    setSubmitting(true);
    try {
      const { invoice } = await api.editInvoice(editTarget.id, {
        reason: editReason,
        manager_pin: needsEditOverride ? editManagerPin : undefined,
        customer_id: editCustomerId || null,
        payment_method: editPaymentMethod,
        paid_tx: editPaymentMethod === 'CREDIT' ? '0' : undefined,
        lines: editLines.map((l) => ({
          product_id: l.product_id,
          qty: String(l.qty),
          unit_price: l.unit_price,
          tax_rate: l.tax_rate,
        })),
      });
      setEditTarget(null);
      await onRefreshWorkspace();
      setReceiptInvoice(invoice);
      setBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم تعديل الفاتورة ${invoice.invoice_no} وعكس القيد القديم وترحيل القيد الجديد بنجاح.`
            : `Updated invoice ${invoice.invoice_no} with full audit trail & new balanced ledger entry.`,
      });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Edit failed');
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

  const isReturn = docMode === 'RETURN';
  const closeVariancePreview = activeSession
    ? d(countedCashInput || activeSession.expected_cash_base).sub(d(activeSession.expected_cash_base))
    : d(0);

  // Closed Shift Lock Gate (after Blind Close, Cashier cannot issue new invoices on this Shift Code)
  if (shiftClosedLocked && lockedShift) {
    return (
      <div className="max-w-lg mx-auto my-8 space-y-4" data-testid="shift-closed-gate">
        <div className="bg-white border-2 border-teal-200 rounded-2xl p-6 sm:p-7 space-y-4 shadow-xs text-center">
          <div className="w-12 h-12 mx-auto rounded-xl bg-teal-700 text-white flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-slate-100 font-mono text-xs font-bold text-slate-800">
              <span>{lockedShift.terminal_id}</span>
              <span>·</span>
              <span>{lockedShift.session_no}</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 pt-1">{copy.pos.shiftClosedTitle}</h2>
            <p className="text-xs text-slate-600 leading-relaxed">{copy.pos.shiftClosedDesc}</p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600">{copy.pos.countedCashLabel}</span>
            <span dir="ltr" className="font-mono font-bold text-slate-900 tabular-nums" data-testid="blind-closed-counted-cash">
              {formatMoney(lockedShift.closing_cash_counted_base ?? '0.00', baseCur)}
            </span>
          </div>

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              data-testid="shift-closed-logout-btn"
              className="w-full h-11 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 cursor-pointer"
            >
              {copy.logout}
            </button>
          )}
        </div>
      </div>
    );
  }

  // Cashier Open Shift Gate (for legacy sessions without pre-authorized Shift Code)
  if (shiftLocked) {
    return (
      <div className="max-w-lg mx-auto my-6 space-y-4" data-testid="shift-open-gate">
        {lastClosedSummary && (
          <div className="bg-teal-50 border border-teal-200 rounded-2xl p-5 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-teal-900 text-sm">
              <CheckCircle2 className="w-4 h-4 text-teal-700" />
              <span>
                {lang === 'ar'
                  ? `تم إغلاق الوردية ${lastClosedSummary.session_no}`
                  : `Shift ${lastClosedSummary.session_no} Submitted`}
              </span>
            </div>
            <div className="p-2 bg-white rounded-lg border border-teal-100 flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans text-slate-600">{copy.pos.countedCashLabel}</span>
              <span className="font-bold text-slate-900">{formatMoney(lastClosedSummary.closing_cash_counted_base ?? '0', baseCur)}</span>
            </div>
          </div>
        )}

        <form onSubmit={handleOpenShift} className="bg-white border-2 border-teal-200 rounded-2xl p-6 space-y-4 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">{copy.pos.shiftRequiredTitle}</h2>
              <p className="text-xs text-slate-600 mt-0.5">{copy.pos.shiftRequiredDesc}</p>
            </div>
          </div>

          {banner && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {banner.text}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">{copy.pos.warehouse}</label>
            <select
              value={openShiftWarehouseId}
              onChange={(e) => setOpenShiftWarehouseId(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-xl"
            >
              {workspace.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {pickName(lang, w.name_ar, w.name_en)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              {copy.pos.openingCashLabel} ({baseCur})
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              required
              value={openingCashFloat}
              onChange={(e) => setOpeningCashFloat(e.target.value)}
              data-testid="open-shift-cash-input"
              className="w-full h-11 px-3 text-base font-mono font-bold border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            data-testid="open-shift-submit-btn"
            className="w-full h-12 rounded-xl bg-teal-700 text-white text-sm font-bold hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
          >
            {copy.pos.startShiftBtn}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top POS Bar: Register vs Shift Invoices + Sale vs Return + Shift Control */}
      <div
        className={`rounded-xl border p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-colors ${
          isReturn && posSubTab === 'register' ? 'bg-rose-50 border-rose-300' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => setPosSubTab('register')}
              data-testid="pos-subtab-register"
              className={`px-3 h-9 rounded-md text-xs font-bold cursor-pointer whitespace-nowrap ${
                posSubTab === 'register' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              {copy.pos.posTerminalTab}
            </button>
            <button
              type="button"
              onClick={() => setPosSubTab('invoices')}
              data-testid="pos-subtab-invoices"
              className={`px-3 h-9 rounded-md text-xs font-bold cursor-pointer whitespace-nowrap ${
                posSubTab === 'invoices' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              {copy.pos.shiftInvoicesTab} ({shiftInvoices.length})
            </button>
          </div>

          {posSubTab === 'register' && (
            <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => switchMode('SALE')}
                data-testid="pos-mode-sale-btn"
                className={`px-3.5 h-9 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  !isReturn ? 'bg-teal-700 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                {copy.pos.saleMode}
              </button>
              <button
                type="button"
                onClick={() => switchMode('RETURN')}
                data-testid="pos-mode-return-btn"
                className={`inline-flex items-center gap-1.5 px-3.5 h-9 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  isReturn ? 'bg-rose-700 text-white shadow-xs' : 'text-rose-800 hover:bg-rose-100/70'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{copy.pos.returnMode}</span>
              </button>
            </div>
          )}
        </div>

        {/* Shift Action Pill */}
        <div className="flex items-center gap-2 flex-wrap">
          {activeSession ? (
            <>
              <div className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg bg-teal-50 border border-teal-200 text-xs font-semibold text-teal-900">
                <Clock className="w-3.5 h-3.5 text-teal-700" />
                <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-bold">
                  {activeSession.terminal_id}
                </span>
                <span className="font-mono font-bold">{activeSession.session_no}</span>
                {!isBlindClose && (
                  <>
                    <span className="text-slate-400">·</span>
                    <span dir="ltr" className="font-mono tabular-nums font-bold">
                      {formatMoney(activeSession.expected_cash_base, baseCur)}
                    </span>
                  </>
                )}
              </div>
              <span className="hidden md:inline-flex items-center px-2 h-8 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
                {copy.pos.maxDiscountBadge}: <span className="font-mono font-bold ms-1">{maxDiscountPct}%</span>
              </span>
              {!isOffline && (
                <button
                  type="button"
                  data-testid="pos-close-shift-btn"
                  onClick={() => {
                    setCountedCashInput(isBlindClose ? '' : activeSession.expected_cash_base);
                    setCloseShiftModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{copy.pos.shiftCloseBtn}</span>
                </button>
              )}
            </>
          ) : (
            !isOffline && (
              <button
                type="button"
                data-testid="pos-open-shift-btn"
                onClick={() => setOpenShiftModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-teal-700 text-white text-xs font-bold hover:bg-teal-800 cursor-pointer whitespace-nowrap"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{copy.pos.shiftOpenBtn}</span>
              </button>
            )
          )}
        </div>
      </div>

      {posSubTab === 'invoices' ? (
        /* Shift Invoices & Anti-Fraud Post-Checkout Edit / Void Table */
        <div className="space-y-3" data-testid="pos-shift-invoices-panel">
          {banner && (
            <div
              data-testid="pos-banner"
              className={`p-3 rounded-lg border text-xs font-medium flex items-start gap-2 ${
                banner.type === 'ok'
                  ? 'bg-teal-50 border-teal-200 text-teal-800'
                  : 'bg-rose-50 border-rose-300 text-rose-800'
              }`}
            >
              {banner.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{banner.text}</span>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-900">
                {copy.pos.shiftInvoicesTab}
                {activeSession ? ` (${activeSession.session_no})` : ''}
              </div>
              <div className="text-[11px] text-slate-500">
                {isCashierRole && (needsVoidOverride || needsEditOverride)
                  ? lang === 'ar'
                    ? 'إلغاء/تعديل الفواتير المرحّلة يتطلب سبباً إلزامياً + رمز تفويض المدير'
                    : 'Post-checkout edit/void requires mandatory reason + Manager PIN override'
                  : lang === 'ar'
                    ? 'جميع التعديلات والإلغاءات موثقة في سجل التدقيق'
                    : 'All post-checkout edits and voids are permanently audited'}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.invoiceNo}</th>
                    <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.party}</th>
                    <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.method}</th>
                    <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.total}</th>
                    <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shiftInvoices.map((inv) => {
                    const isVoided = inv.status === 'VOIDED';
                    const isRet = inv.doc_type === 'RETURN';
                    return (
                      <tr
                        key={inv.id}
                        className={isVoided ? 'bg-slate-100/70 opacity-75' : isRet ? 'bg-rose-50/40' : 'hover:bg-slate-50/70'}
                      >
                        <td className="px-4 py-3 font-mono font-bold whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={isVoided ? 'line-through text-slate-500' : 'text-slate-900'}>
                              {inv.invoice_no}
                            </span>
                            {isVoided && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-700 text-white font-sans text-[10px] font-bold">
                                {copy.pos.voidedBadge}
                              </span>
                            )}
                            {!isVoided && inv.last_edited_at && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-sans text-[10px] font-bold">
                                {copy.pos.editedBadge}
                              </span>
                            )}
                            {isRet && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-700 text-white font-sans text-[10px] font-bold">
                                RETURN
                              </span>
                            )}
                          </div>
                          {(inv.void_reason || inv.edit_reason) && (
                            <div className="text-[10px] font-sans font-normal text-slate-500 mt-0.5">
                              {inv.void_reason || inv.edit_reason}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-800">
                          {pickName(lang, inv.customer_name_ar, inv.customer_name_en)}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600">{inv.payment_method}</td>
                        <td
                          dir="ltr"
                          className={`px-4 py-3 text-end font-mono font-bold tabular-nums whitespace-nowrap ${
                            isVoided ? 'line-through text-slate-400' : isRet ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {isRet ? '-' : ''}
                          {formatMoney(inv.total_tx, inv.currency_code)}
                        </td>
                        <td className="px-4 py-3 text-end whitespace-nowrap space-x-1.5 rtl:space-x-reverse">
                          <button
                            type="button"
                            onClick={() => setReceiptInvoice(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>{copy.salesPurchases.viewReceipt}</span>
                          </button>
                          {!isVoided && !isRet && !isOffline && (
                            <>
                              <button
                                type="button"
                                data-testid={`pos-edit-invoice-${inv.invoice_no}`}
                                onClick={() => openEditModal(inv)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>{copy.pos.editInvoiceBtn}</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`pos-void-invoice-${inv.invoice_no}`}
                                onClick={() => openVoidModal(inv)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-300 bg-rose-50 text-rose-800 font-semibold hover:bg-rose-100 cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>{copy.pos.voidInvoiceBtn}</span>
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {shiftInvoices.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        {lang === 'ar' ? 'لا توجد فواتير مسجلة في هذه الوردية بعد.' : 'No invoices posted in this shift yet.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Original Invoice Link Bar in Return Mode */}
          {isReturn && (
            <div
              data-testid="pos-return-link-bar"
              className="bg-rose-50/60 border border-rose-200 rounded-xl p-3.5 flex flex-col md:flex-row md:items-end gap-3"
            >
              <div className="flex-1">
                <label htmlFor="pos-orig-invoice-select" className="block text-[11px] font-bold text-rose-900 mb-1">
                  {copy.pos.linkOriginalInvoice}
                </label>
                <select
                  id="pos-orig-invoice-select"
                  value={linkedInvoiceId}
                  onChange={(e) => handleSelectOriginalInvoice(e.target.value)}
                  data-testid="pos-orig-invoice-select"
                  className="w-full h-9 px-2.5 text-xs bg-white border border-rose-300 rounded-lg font-mono text-slate-900"
                >
                  <option value="">{copy.pos.selectInvoicePlaceholder}</option>
                  {originalSalesList.map((inv) => (
                    <option key={inv.id} value={inv.id} disabled={inv.remainingUnits <= 0}>
                      {inv.invoice_no} · {pickName(lang, inv.customer_name_ar, inv.customer_name_en)} ·{' '}
                      {formatMoney(inv.total_tx, inv.currency_code)} ·{' '}
                      {inv.remainingUnits > 0
                        ? lang === 'ar'
                          ? `(متبقي ${inv.remainingUnits})`
                          : `(${inv.remainingUnits} rem)`
                        : lang === 'ar'
                          ? '(مُرتجع بالكامل)'
                          : '(Fully returned)'}
                    </option>
                  ))}
                </select>
              </div>
              {selectedOriginalInvoice && (
                <button
                  type="button"
                  onClick={handleLoadRemainingFromInvoice}
                  data-testid="pos-load-return-items-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 h-9 rounded-lg bg-rose-700 text-white text-xs font-bold hover:bg-rose-800 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{copy.pos.loadReturnItems}</span>
                </button>
              )}
            </div>
          )}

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
                    data-testid="pos-camera-scan-btn"
                    className={`inline-flex items-center justify-center gap-2 px-3.5 h-10 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                      isReturn
                        ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Camera className={`w-4 h-4 ${isReturn ? 'text-rose-700' : 'text-teal-700'}`} />
                    <span>{copy.pos.cameraScan}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">{copy.pos.warehouse}</label>
                    <select
                      value={selectedWarehouseId}
                      onChange={(e) => setSelectedWarehouseId(e.target.value)}
                      disabled={Boolean(isCashierRole && activeSession)}
                      className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg disabled:bg-slate-50"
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
                      <label
                        className={`text-[11px] font-medium ${
                          paymentMethod === 'CREDIT' && !selectedCustomerId ? 'text-rose-700 font-bold' : 'text-slate-500'
                        }`}
                      >
                        {copy.pos.customer} {paymentMethod === 'CREDIT' ? '*' : ''}
                      </label>
                      {!isOffline && !isReturn && (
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
                      className={`w-full h-9 px-2.5 text-xs bg-white border rounded-lg ${
                        paymentMethod === 'CREDIT' && !selectedCustomerId
                          ? 'border-rose-400 ring-2 ring-rose-100'
                          : 'border-slate-300'
                      }`}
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
                  const retAllowance = isReturn ? returnAllowanceMap[p.id] : undefined;
                  const retRem = retAllowance ? Number(retAllowance.remainingQty) : 0;
                  const disabledForReturn = isReturn && retRem <= 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addToCart(p)}
                      data-testid={`pos-product-${p.sku}`}
                      className={`bg-white border rounded-xl p-3.5 text-start transition-colors flex flex-col justify-between min-h-[112px] cursor-pointer active:scale-[0.99] ${
                        isReturn
                          ? disabledForReturn
                            ? 'border-slate-200 opacity-55 hover:border-rose-300'
                            : 'border-rose-200 hover:border-rose-600'
                          : 'border-slate-200 hover:border-teal-600'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1 text-[11px] text-slate-400 font-mono">
                          <span>{p.sku}</span>
                          {isReturn ? (
                            <span className={retRem > 0 ? 'text-rose-700 font-bold' : 'text-slate-400'}>
                              {lang === 'ar' ? `متبقي: ${retRem}` : `Rem: ${retRem}`}
                            </span>
                          ) : (
                            <span
                              className={
                                qtyAvail <= Number(p.min_stock) ? 'text-amber-700 font-semibold' : 'text-slate-500'
                              }
                            >
                              {qtyAvail} {pickName(lang, p.uom_ar, p.uom_en)}
                            </span>
                          )}
                        </div>
                        <div className="text-xs sm:text-sm font-semibold text-slate-900 line-clamp-2">
                          {pickName(lang, p.name_ar, p.name_en)}
                        </div>
                      </div>
                      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between">
                        <span
                          className={`font-mono text-sm font-bold tabular-nums ${
                            isReturn ? 'text-rose-700' : 'text-teal-700'
                          }`}
                        >
                          {formatMoney(unitPrice, selectedCurrency)}
                        </span>
                        <span
                          className={`w-6 h-6 rounded-md flex items-center justify-center ${
                            isReturn ? 'bg-rose-50 text-rose-700' : 'bg-teal-50 text-teal-700'
                          }`}
                        >
                          {isReturn ? <RotateCcw className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right / Sticky Checkout Cart */}
            <div
              className={`xl:col-span-5 bg-white border rounded-xl p-4 space-y-4 xl:sticky xl:top-20 ${
                isReturn ? 'border-rose-300 ring-1 ring-rose-100' : 'border-slate-200'
              }`}
            >
              <div
                className={`flex items-center justify-between border-b pb-3 ${
                  isReturn ? 'border-rose-200' : 'border-slate-200'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                  {isReturn ? (
                    <RotateCcw className="w-4 h-4 text-rose-700" />
                  ) : (
                    <ShoppingBag className="w-4 h-4 text-teal-700" />
                  )}
                  <span>
                    {isReturn ? copy.pos.returnMode : copy.nav.pos} ({cart.reduce((s, c) => s + c.qty, 0)})
                  </span>
                  {isReturn && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-700 text-white font-mono text-[10px] font-bold">
                      RETURN
                    </span>
                  )}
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
                      : 'bg-rose-50 border-rose-300 text-rose-800'
                  }`}
                >
                  {banner.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{banner.text}</span>
                </div>
              )}

              {cart.length === 0 ? (
                <div
                  className={`py-10 text-center text-xs border border-dashed rounded-lg px-4 ${
                    isReturn ? 'border-rose-200 text-rose-700 bg-rose-50/30' : 'border-slate-200 text-slate-500'
                  }`}
                >
                  {isReturn ? copy.pos.returnCartEmpty : copy.pos.cartEmpty}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {cart.map((item) => {
                    const maxRem = isReturn ? Number(returnAllowanceMap[item.product.id]?.remainingQty ?? 0) : Infinity;
                    return (
                      <div key={item.product.id} className="py-2.5 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-900 truncate">
                              {pickName(lang, item.product.name_ar, item.product.name_en)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {formatMoney(item.unitPriceTx, selectedCurrency)} × {item.qty}
                              {isReturn && Number.isFinite(maxRem) && (
                                <span className="ms-2 text-rose-700">
                                  ({lang === 'ar' ? `الحد: ${maxRem}` : `Max: ${maxRem}`})
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setCartItemQty(item.product.id, item.qty - 1)}
                              className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                              aria-label="Decrease qty"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              min="1"
                              step="1"
                              value={item.qty}
                              onChange={(e) => setCartItemQty(item.product.id, Number(e.target.value))}
                              aria-label="Item quantity"
                              className="w-11 h-8 text-center font-mono font-bold tabular-nums border border-slate-200 rounded-lg text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => addToCart(item.product)}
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
                        {!isReturn && (
                          <div className="flex items-center justify-between gap-2 ps-1">
                            <label className="text-[10px] text-slate-500">
                              {copy.pos.discount} ({selectedCurrency})
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.discountTx}
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((c) =>
                                    c.product.id === item.product.id ? { ...c, discountTx: e.target.value } : c
                                  )
                                )
                              }
                              data-testid={`pos-line-discount-${item.product.sku}`}
                              className="w-24 h-7 px-2 text-end font-mono text-[11px] border border-slate-200 rounded bg-slate-50"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* One-Tap Cash vs Credit + Secondary Card/Bank Toggle */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="pos-pay-CASH"
                    onClick={() => {
                      setPaymentMethod('CASH');
                      setPaidAmountInput('');
                    }}
                    className={`h-11 px-3 rounded-xl text-xs font-bold border-2 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      paymentMethod === 'CASH'
                        ? isReturn
                          ? 'bg-rose-800 text-white border-rose-800'
                          : 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Wallet className="w-4 h-4" />
                    <span>{copy.pos.cashLabel}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!allowCreditSales}
                    data-testid="pos-pay-CREDIT"
                    onClick={() => {
                      if (!allowCreditSales) return;
                      setPaymentMethod('CREDIT');
                      setPaidAmountInput('0');
                    }}
                    className={`h-11 px-3 rounded-xl text-xs font-bold border-2 inline-flex items-center justify-center gap-2 transition-colors ${
                      !allowCreditSales
                        ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                        : paymentMethod === 'CREDIT'
                          ? 'bg-amber-700 text-white border-amber-700 cursor-pointer'
                          : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    {!allowCreditSales ? <Lock className="w-3.5 h-3.5" /> : <UserCheck className="w-4 h-4" />}
                    <span>{copy.pos.creditLabel}</span>
                  </button>
                </div>

                {!allowCreditSales && (
                  <div
                    data-testid="credit-blocked-shift-badge"
                    className="p-2 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>{copy.pos.creditBlockedByShift}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['CARD', copy.pos.payCard],
                      ['BANK', copy.pos.payBank],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      data-testid={`pos-pay-${m}`}
                      onClick={() => {
                        setPaymentMethod(m);
                        setPaidAmountInput('');
                      }}
                      className={`h-8 px-2 rounded-lg text-[11px] font-semibold border inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                        paymentMethod === m
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {paymentMethod === 'CREDIT' && !selectedCustomerId && (
                  <div
                    data-testid="credit-customer-warning"
                    className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-800 flex items-center gap-2"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{copy.pos.creditCustomerRequired}</span>
                  </div>
                )}

                {paymentMethod === 'CREDIT' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {isReturn ? copy.pos.refundAmount : copy.pos.paidAmount} ({selectedCurrency})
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

                <div
                  className={`rounded-lg p-3 space-y-1.5 text-xs border ${
                    isReturn ? 'bg-rose-50/70 border-rose-200' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex justify-between text-slate-600">
                    <span>{copy.pos.subtotal}</span>
                    <span dir="ltr" className="font-mono tabular-nums">
                      {isReturn ? '-' : ''}
                      {formatMoney(totals.netTx, selectedCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>{copy.pos.tax}</span>
                    <span dir="ltr" className="font-mono tabular-nums">
                      {isReturn ? '-' : ''}
                      {formatMoney(totals.taxTx, selectedCurrency)}
                    </span>
                  </div>
                  <div
                    className={`flex justify-between text-base font-bold pt-1.5 border-t ${
                      isReturn ? 'border-rose-200' : 'border-slate-200'
                    }`}
                  >
                    <span>{isReturn ? copy.pos.returnTotal : copy.pos.total}</span>
                    <span
                      dir="ltr"
                      className={`font-mono tabular-nums ${isReturn ? 'text-rose-700' : 'text-teal-700'}`}
                      data-testid="pos-total-due"
                    >
                      {isReturn ? '-' : ''}
                      {formatMoney(totals.grossTx, selectedCurrency)}
                    </span>
                  </div>
                </div>

                {isReturn && cart.length > 0 && (
                  <div className="bg-slate-900 text-slate-100 rounded-lg p-2.5 text-[11px] font-mono space-y-1">
                    <div className="flex items-center justify-between text-rose-300 font-bold">
                      <span className="inline-flex items-center gap-1">
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>{copy.returns.accountingImpact}</span>
                      </span>
                      <span className="text-amber-300">
                        +{totals.totalUnits} {lang === 'ar' ? 'مخزون' : 'Stock'}
                      </span>
                    </div>
                    <div className="text-slate-300">
                      Dr: 4100/2200/1200 · Cr: {paymentMethod === 'CREDIT' ? '1100 AR' : '1000 Cash/Bank'}/5000 COGS
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={cart.length === 0 || submitting}
                  onClick={handleCheckout}
                  data-testid="pos-checkout-btn"
                  className={`w-full h-12 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
                    isOffline
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : isReturn
                        ? 'bg-rose-700 hover:bg-rose-800'
                        : 'bg-teal-700 hover:bg-teal-800'
                  }`}
                >
                  {isOffline && <WifiOff className="w-4 h-4" />}
                  {!isOffline && isReturn && <RotateCcw className="w-4 h-4" />}
                  <span>
                    {isOffline ? copy.pos.queueOffline : isReturn ? copy.pos.completeReturn : copy.pos.completeSale}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Open Shift Modal (for Managers or manual open) */}
      {openShiftModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleOpenShift} className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.pos.shiftOpenBtn}</h3>
              <button type="button" onClick={() => setOpenShiftModalOpen(false)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{copy.pos.warehouse}</label>
              <select
                value={openShiftWarehouseId}
                onChange={(e) => setOpenShiftWarehouseId(e.target.value)}
                className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg"
              >
                {workspace.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {pickName(lang, w.name_ar, w.name_en)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {copy.pos.openingCashLabel} ({baseCur})
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={openingCashFloat}
                onChange={(e) => setOpeningCashFloat(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpenShiftModalOpen(false)} className="px-3 py-2 text-xs border border-slate-300 rounded-lg">
                {copy.pos.close}
              </button>
              <button type="submit" disabled={submitting} className="px-4 py-2 text-xs font-bold bg-teal-700 text-white rounded-lg hover:bg-teal-800">
                {copy.pos.startShiftBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Close Shift Modal — Strict Blind Closing for Cashiers vs Full Reconciliation for Managers */}
      {closeShiftModalOpen && activeSession && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleCloseShift}
            data-testid={isBlindClose ? 'blind-close-shift-modal' : 'manager-close-shift-modal'}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{copy.pos.closeShiftTitle}</h3>
                <div className="text-[11px] font-mono text-slate-500">
                  {activeSession.terminal_id} · {activeSession.session_no} · {activeSession.cashier_name}
                </div>
              </div>
              <button type="button" onClick={() => setCloseShiftModalOpen(false)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            {isBlindClose ? (
              <>
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>{copy.pos.blindCloseNotice}</span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {copy.pos.countedCashLabel} ({baseCur})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    autoFocus
                    value={countedCashInput}
                    onChange={(e) => setCountedCashInput(e.target.value)}
                    placeholder="0.00"
                    data-testid="close-shift-counted-input"
                    className="w-full h-12 px-3 text-lg font-mono font-bold border-2 border-slate-300 rounded-xl focus:outline-none focus:border-slate-900"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs font-mono tabular-nums">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-sans text-slate-500">{copy.pos.openingCashLabel}</div>
                    <div className="font-bold text-slate-900">{formatMoney(activeSession.opening_cash_base, baseCur)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-teal-50 border border-teal-200">
                    <div className="text-[10px] font-sans text-teal-800">{copy.pos.cashLabel}</div>
                    <div className="font-bold text-teal-900">+{formatMoney(activeSession.total_cash_sales_base, baseCur)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                    <div className="text-[10px] font-sans text-amber-800">{copy.pos.creditLabel}</div>
                    <div className="font-bold text-amber-900">{formatMoney(activeSession.total_credit_sales_base, baseCur)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-[10px] font-sans text-slate-500">{copy.pos.payCard} / {copy.pos.payBank}</div>
                    <div className="font-bold text-slate-900">{formatMoney(activeSession.total_card_bank_sales_base, baseCur)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200">
                    <div className="text-[10px] font-sans text-rose-800">{copy.nav.returns}</div>
                    <div className="font-bold text-rose-800">-{formatMoney(activeSession.total_returns_base, baseCur)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-900 text-white">
                    <div className="text-[10px] font-sans text-slate-300">{copy.pos.expectedCashLabel}</div>
                    <div className="font-bold" data-testid="close-shift-expected-cash">
                      {formatMoney(activeSession.expected_cash_base, baseCur)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {copy.pos.countedCashLabel} ({baseCur})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={countedCashInput}
                      onChange={(e) => setCountedCashInput(e.target.value)}
                      data-testid="close-shift-counted-input"
                      className="w-full h-10 px-3 text-sm font-mono font-bold border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">{copy.pos.varianceLabel}</label>
                    <div
                      dir="ltr"
                      className={`h-10 px-3 rounded-lg border font-mono font-bold flex items-center tabular-nums text-sm ${
                        closeVariancePreview.eq(0)
                          ? 'bg-teal-50 border-teal-200 text-teal-800'
                          : 'bg-amber-50 border-amber-300 text-amber-900'
                      }`}
                    >
                      {formatMoney(closeVariancePreview.toFixed(2), baseCur)}
                    </div>
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{copy.parties.description}</label>
              <input
                type="text"
                value={closeShiftNotes}
                onChange={(e) => setCloseShiftNotes(e.target.value)}
                placeholder={lang === 'ar' ? 'ملاحظات إغلاق الدرج...' : 'Drawer handoff notes...'}
                className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setCloseShiftModalOpen(false)} className="px-3 py-2 text-xs border border-slate-300 rounded-lg">
                {copy.pos.close}
              </button>
              <button
                type="submit"
                disabled={submitting || countedCashInput.trim() === ''}
                data-testid="close-shift-submit-btn"
                className="px-4 py-2 text-xs font-bold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {copy.pos.confirmCloseShift}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Anti-Fraud Void Invoice Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleConfirmVoid} className="bg-white rounded-2xl border border-rose-200 w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-rose-900">{copy.pos.postVoidTitle}</h3>
                <div className="text-xs font-mono text-slate-600">
                  {voidTarget.invoice_no} · {formatMoney(voidTarget.total_tx, voidTarget.currency_code)}
                </div>
              </div>
              <button type="button" onClick={() => setVoidTarget(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            {voidError && (
              <div data-testid="void-modal-error" className="p-3 rounded-lg bg-rose-50 border border-rose-300 text-xs font-semibold text-rose-800">
                {voidError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">{copy.pos.mandatoryReasonLabel}</label>
              <input
                type="text"
                required
                minLength={3}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                data-testid="void-reason-input"
                placeholder={lang === 'ar' ? 'مثال: إلغاء طلب من العميل قبل التسليم' : 'e.g. Customer cancelled order'}
                className="w-full h-10 px-3 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            {needsVoidOverride && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                <div className="text-[11px] font-semibold text-amber-900 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>{copy.pos.overrideRequiredHint}</span>
                </div>
                <label className="block text-xs font-bold text-slate-800">{copy.pos.managerOverridePinLabel}</label>
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  minLength={4}
                  maxLength={8}
                  value={voidManagerPin}
                  onChange={(e) => setVoidManagerPin(e.target.value.replace(/\D/g, ''))}
                  data-testid="void-manager-pin-input"
                  placeholder="••••"
                  className="w-full h-10 px-3 font-mono text-base tracking-widest bg-white border border-amber-300 rounded-lg"
                />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setVoidTarget(null)} className="px-3 py-2 text-xs border border-slate-300 rounded-lg">
                {copy.pos.close}
              </button>
              <button
                type="submit"
                disabled={submitting || voidReason.trim().length < 3 || (needsVoidOverride && voidManagerPin.length < 4)}
                data-testid="confirm-void-submit-btn"
                className="px-4 py-2 text-xs font-bold bg-rose-700 text-white rounded-lg hover:bg-rose-800 disabled:opacity-50"
              >
                {copy.pos.confirmVoidBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Anti-Fraud Post-Checkout Edit Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleConfirmEdit} className="bg-white rounded-2xl border border-amber-200 w-full max-w-xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{copy.pos.postEditTitle}</h3>
                <div className="text-xs font-mono text-slate-600">{editTarget.invoice_no}</div>
              </div>
              <button type="button" onClick={() => setEditTarget(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-300 text-xs font-semibold text-rose-800">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">{copy.salesPurchases.method}</label>
                <select
                  value={editPaymentMethod}
                  onChange={(e) => setEditPaymentMethod(e.target.value as 'CASH' | 'CARD' | 'BANK' | 'CREDIT')}
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-lg"
                >
                  <option value="CASH">{copy.pos.payCash}</option>
                  <option value="CREDIT" disabled={!allowCreditSales}>
                    {copy.pos.payCredit}
                  </option>
                  <option value="CARD">{copy.pos.payCard}</option>
                  <option value="BANK">{copy.pos.payBank}</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{copy.pos.customer}</label>
                <select
                  value={editCustomerId}
                  onChange={(e) => setEditCustomerId(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-lg"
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

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl px-3">
              {editLines.map((line, idx) => (
                <div key={line.product_id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 truncate">{line.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{formatMoney(line.unit_price, editTarget.currency_code)}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setEditLines((prev) =>
                          prev.map((l, i) => (i === idx && l.qty > 1 ? { ...l, qty: l.qty - 1 } : l))
                        )
                      }
                      className="w-7 h-7 rounded border border-slate-200 flex items-center justify-center"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-7 text-center font-mono font-bold">{line.qty}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditLines((prev) => prev.map((l, i) => (i === idx ? { ...l, qty: l.qty + 1 } : l)))
                      }
                      className="w-7 h-7 rounded border border-slate-200 flex items-center justify-center"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    {editLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setEditLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="w-7 h-7 rounded text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">{copy.pos.mandatoryReasonLabel}</label>
              <input
                type="text"
                required
                minLength={3}
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                data-testid="edit-reason-input"
                placeholder={lang === 'ar' ? 'سبب تعديل الفاتورة...' : 'Reason for editing invoice...'}
                className="w-full h-10 px-3 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            {needsEditOverride && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                <div className="text-[11px] font-semibold text-amber-900 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>{copy.pos.overrideRequiredHint}</span>
                </div>
                <label className="block text-xs font-bold text-slate-800">{copy.pos.managerOverridePinLabel}</label>
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  minLength={4}
                  maxLength={8}
                  value={editManagerPin}
                  onChange={(e) => setEditManagerPin(e.target.value.replace(/\D/g, ''))}
                  data-testid="edit-manager-pin-input"
                  placeholder="••••"
                  className="w-full h-10 px-3 font-mono text-base tracking-widest bg-white border border-amber-300 rounded-lg"
                />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditTarget(null)} className="px-3 py-2 text-xs border border-slate-300 rounded-lg">
                {copy.pos.close}
              </button>
              <button
                type="submit"
                disabled={submitting || editReason.trim().length < 3 || (needsEditOverride && editManagerPin.length < 4)}
                data-testid="confirm-edit-submit-btn"
                className="px-4 py-2 text-xs font-bold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {copy.pos.confirmEditBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Enhanced Camera Barcode Scanner Modal */}
      <BarcodeScannerModal
        open={cameraOpen}
        lang={lang}
        products={workspace.products}
        mode={docMode}
        onDetectedProduct={(product) => addToCart(product)}
        onClose={() => setCameraOpen(false)}
      />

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
