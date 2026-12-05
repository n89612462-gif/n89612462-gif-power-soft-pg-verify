import React, { useMemo, useState } from 'react';
import type { Language, Product } from '../shared/types.ts';
import type { WorkspaceBootstrap } from '../lib/api.ts';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { d, resolveScannedProductFields } from '../shared/accounting.ts';
import { BarcodeSvg, formatMoney, pickName } from './Formatters.tsx';
import { BarcodeScannerModal } from './BarcodeScannerModal.tsx';
import { ArrowLeftRight, Barcode, Building, Camera, CheckCircle2, Plus, Printer, Search, Upload, X } from 'lucide-react';

interface InventoryViewProps {
  lang: Language;
  workspace: WorkspaceBootstrap;
  onRefreshWorkspace: () => Promise<void>;
}

export const InventoryView: React.FC<InventoryViewProps> = ({ lang, workspace, onRefreshWorkspace }) => {
  const copy = t(lang);
  const baseCur = workspace.company.base_currency;
  const [subTab, setSubTab] = useState<'products' | 'movements'>('products');
  const [search, setSearch] = useState('');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add Product modal state
  const [addOpen, setAddOpen] = useState(false);
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [category, setCategory] = useState('مواد غذائية / Groceries');
  const [costPrice, setCostPrice] = useState('1000.00');
  const [salePrice, setSalePrice] = useState('1400.00');
  const [taxRate, setTaxRate] = useState(workspace.company.default_tax_rate);
  const [openingQty, setOpeningQty] = useState('20');
  const [minStock, setMinStock] = useState('5');
  const [productScannerOpen, setProductScannerOpen] = useState(false);
  const [scannedBarcodeNote, setScannedBarcodeNote] = useState<string | null>(null);

  // Stock Move / Transfer modal state
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveMode, setMoveMode] = useState<'ADJUSTMENT' | 'TRANSFER'>('ADJUSTMENT');
  const [moveProductId, setMoveProductId] = useState(workspace.products[0]?.id ?? '');
  const [fromWhId, setFromWhId] = useState(workspace.warehouses[0]?.id ?? '');
  const [toWhId, setToWhId] = useState(workspace.warehouses[1]?.id ?? workspace.warehouses[0]?.id ?? '');
  const [qtyDelta, setQtyDelta] = useState('5');
  const [moveReason, setMoveReason] = useState('');

  // Warehouse modal state
  const [whOpen, setWhOpen] = useState(false);
  const [whNameAr, setWhNameAr] = useState('');
  const [whNameEn, setWhNameEn] = useState('');

  // Batch import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState(
    JSON.stringify(
      [
        {
          sku: 'IMP-901',
          barcode: '6299000009011',
          name_ar: 'معكرونة إيطالية 500 جم',
          name_en: 'Italian Pasta 500g',
          cost_price: '700.00',
          sale_price: '950.00',
          opening_qty: '30',
        },
      ],
      null,
      2
    )
  );

  // Barcode print modal
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return workspace.products;
    return workspace.products.filter(
      (p) =>
        p.name_ar.toLowerCase().includes(q) ||
        p.name_en.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
    );
  }, [workspace.products, search]);

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await api.createProduct({
        sku,
        barcode: barcode || sku,
        name_ar: nameAr,
        name_en: nameEn || nameAr,
        category,
        cost_price: costPrice,
        sale_price: salePrice,
        tax_rate: taxRate,
        opening_qty: openingQty,
        min_stock: minStock,
      });
      await onRefreshWorkspace();
      setProductScannerOpen(false);
      setScannedBarcodeNote(null);
      setAddOpen(false);
      setSku('');
      setBarcode('');
      setNameAr('');
      setNameEn('');
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? 'تمت إضافة الصنف وترحيل رصيد المخزون الافتتاحي.' : 'Product added and opening inventory journal posted.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create product' });
    }
  };

  const handleCloseAddProduct = () => {
    setProductScannerOpen(false);
    setScannedBarcodeNote(null);
    setAddOpen(false);
  };

  const handleCapturedProductBarcode = (code: string) => {
    const resolved = resolveScannedProductFields(code, sku);
    if (!resolved.barcode) return;
    setBarcode(resolved.barcode);
    if (resolved.autoFilledSku) {
      setSku(resolved.sku);
    }
    setScannedBarcodeNote(
      resolved.autoFilledSku
        ? lang === 'ar'
          ? `تم التقاط الباركود وتعبئة الحقلين (${resolved.barcode})`
          : `Captured barcode & filled SKU (${resolved.barcode})`
        : lang === 'ar'
          ? `تم التقاط الباركود (${resolved.barcode})`
          : `Captured barcode (${resolved.barcode})`
    );
    setProductScannerOpen(false);
  };

  const handleStockMove = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await api.adjustOrTransferStock({
        mode: moveMode,
        product_id: moveProductId || workspace.products[0]?.id,
        warehouse_id: fromWhId,
        target_warehouse_id: moveMode === 'TRANSFER' ? toWhId : undefined,
        qty_delta: qtyDelta,
        reason: moveReason,
      });
      await onRefreshWorkspace();
      setMoveOpen(false);
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? 'تم تنفيذ الحركة المخزنية بنجاح.' : 'Stock movement recorded cleanly.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Stock movement failed' });
    }
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await api.createWarehouse({ name_ar: whNameAr, name_en: whNameEn || whNameAr });
      await onRefreshWorkspace();
      setWhOpen(false);
      setWhNameAr('');
      setWhNameEn('');
      setBanner({ type: 'ok', text: lang === 'ar' ? 'تم إنشاء المستودع الجديد.' : 'Warehouse created.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Warehouse creation failed' });
    }
  };

  const handleImportBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const parsed = JSON.parse(importJson);
      const res = await api.importProducts(parsed);
      await onRefreshWorkspace();
      setImportOpen(false);
      setBanner({
        type: 'ok',
        text: lang === 'ar' ? `تم استيراد ${res.importedCount} صنف بنجاح.` : `Imported ${res.importedCount} products.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Batch import failed' });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('products')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'products' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {copy.inventory.productsTab} ({workspace.products.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('movements')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'movements' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {copy.inventory.movementsTab} ({workspace.movements.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            data-testid="open-add-product-btn"
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{copy.inventory.addProduct}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!moveProductId && workspace.products[0]) setMoveProductId(workspace.products[0].id);
              setMoveOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-teal-700" />
            <span>{copy.inventory.stockMoveBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => setWhOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Building className="w-3.5 h-3.5 text-slate-500" />
            <span>{copy.inventory.newWarehouseBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" />
            <span>{copy.inventory.importJsonBtn}</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-lg border text-xs font-medium ${
            banner.type === 'ok' ? 'bg-teal-50 border-teal-200 text-teal-800' : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {banner.text}
        </div>
      )}

      {subTab === 'products' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="relative max-w-sm w-full">
              <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={copy.pos.scanPlaceholder}
                className="w-full h-9 ps-9 pe-3 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="text-xs text-slate-500">
              {copy.pos.warehouse}:{' '}
              <span className="font-semibold text-slate-800">
                {workspace.warehouses.map((w) => pickName(lang, w.name_ar, w.name_en)).join(' · ')}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{copy.inventory.sku}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.inventory.nameAr}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.inventory.barcode}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.inventory.stockQty}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.inventory.wacCost}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.inventory.salePrice}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.salesPurchases.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const isLow = d(p.qty_on_hand).lte(d(p.min_stock));
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-800 whitespace-nowrap">{p.sku}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{pickName(lang, p.name_ar, p.name_en)}</div>
                        <div className="text-[11px] text-slate-400">{p.category}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">{p.barcode}</td>
                      <td className={`px-4 py-3 text-end font-mono font-bold tabular-nums whitespace-nowrap ${isLow ? 'text-amber-700' : 'text-slate-900'}`}>
                        {Number(p.qty_on_hand)} {pickName(lang, p.uom_ar, p.uom_en)}
                      </td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMoney(p.avg_cost_base, baseCur)}
                      </td>
                      <td className="px-4 py-3 text-end font-mono font-semibold tabular-nums text-teal-700 whitespace-nowrap">
                        {formatMoney(p.sale_price, p.currency_code)}
                      </td>
                      <td className="px-4 py-3 text-end whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setLabelProduct(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Barcode className="w-3.5 h-3.5" />
                          <span>{copy.inventory.printBarcode}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      {lang === 'ar' ? 'لا توجد أصناف مطابقة.' : 'No matching products.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.date}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.salesPurchases.product}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.pos.warehouse}</th>
                  <th className="px-4 py-3 text-start font-semibold">Type</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.pos.qty}</th>
                  <th className="px-4 py-3 text-end font-semibold">{copy.inventory.costPrice}</th>
                  <th className="px-4 py-3 text-start font-semibold">{copy.parties.reference}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.movements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">{m.created_at.slice(0, 16).replace('T', ' ')}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{pickName(lang, m.product_name_ar, m.product_name_en)}</td>
                    <td className="px-4 py-2.5 text-slate-600">{pickName(lang, m.warehouse_name_ar, m.warehouse_name_en)}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">{m.movement_type}</td>
                    <td className={`px-4 py-2.5 text-end font-mono font-bold tabular-nums ${Number(m.qty_delta) < 0 ? 'text-red-700' : 'text-teal-700'}`}>
                      {Number(m.qty_delta) > 0 ? `+${Number(m.qty_delta)}` : Number(m.qty_delta)}
                    </td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums">{formatMoney(m.total_cost_base, baseCur)}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{m.reference_no}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Product Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={copy.inventory.addProduct}>
          <form onSubmit={handleCreateProduct} className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.inventory.addProduct}</h3>
              <button type="button" onClick={handleCloseAddProduct} aria-label={copy.pos.close} className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="prod-sku-input" className="block font-semibold text-slate-700 mb-1">{copy.inventory.sku}</label>
                <input id="prod-sku-input" required value={sku} onChange={(e) => setSku(e.target.value)} data-testid="prod-sku-input" placeholder="PR-500" className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label htmlFor="prod-barcode-input" className="block font-semibold text-slate-700 mb-1">{copy.inventory.barcode}</label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="prod-barcode-input"
                    value={barcode}
                    onChange={(e) => {
                      setBarcode(e.target.value);
                      if (scannedBarcodeNote) setScannedBarcodeNote(null);
                    }}
                    data-testid="prod-barcode-input"
                    placeholder="6291001009999"
                    className="flex-1 min-w-0 h-9 px-3 border border-slate-300 rounded-lg font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setProductScannerOpen(true)}
                    data-testid="prod-scan-barcode-btn"
                    aria-label={lang === 'ar' ? 'مسح الباركود بالكاميرا' : 'Scan Barcode with Camera'}
                    title={lang === 'ar' ? 'مسح الباركود بالكاميرا' : 'Scan Barcode with Camera'}
                    className="h-9 px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-teal-50 border border-teal-300 text-teal-800 font-semibold hover:bg-teal-100 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'مسح' : 'Scan'}</span>
                  </button>
                </div>
                {scannedBarcodeNote && (
                  <p data-testid="prod-barcode-scanned-note" className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    <span>{scannedBarcodeNote}</span>
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="prod-name-ar-input" className="block font-semibold text-slate-700 mb-1">{copy.inventory.nameAr}</label>
                <input id="prod-name-ar-input" required value={nameAr} onChange={(e) => setNameAr(e.target.value)} data-testid="prod-name-ar-input" className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="prod-name-en-input" className="block font-semibold text-slate-700 mb-1">{copy.inventory.nameEn}</label>
                <input id="prod-name-en-input" value={nameEn} onChange={(e) => setNameEn(e.target.value)} data-testid="prod-name-en-input" className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.category}</label>
                <input value={category} onChange={(e) => setCategory(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.pos.tax} (%)</label>
                <input type="number" step="0.01" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label htmlFor="prod-cost-input" className="block font-semibold text-slate-700 mb-1">{copy.inventory.costPrice} ({baseCur})</label>
                <input id="prod-cost-input" required type="number" step="0.01" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} data-testid="prod-cost-input" className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label htmlFor="prod-sale-input" className="block font-semibold text-slate-700 mb-1">{copy.inventory.salePrice} ({baseCur})</label>
                <input id="prod-sale-input" required type="number" step="0.01" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} data-testid="prod-sale-input" className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label htmlFor="prod-qty-input" className="block font-semibold text-slate-700 mb-1">{copy.inventory.openingQty}</label>
                <input id="prod-qty-input" type="number" step="0.01" value={openingQty} onChange={(e) => setOpeningQty(e.target.value)} data-testid="prod-qty-input" className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.lowStock}</label>
                <input type="number" step="1" value={minStock} onChange={(e) => setMinStock(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={handleCloseAddProduct} className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer">
                {copy.pos.close}
              </button>
              <button type="submit" data-testid="save-product-btn" className="px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">
                {copy.inventory.saveProduct}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* JIT Camera Barcode Scanner for New Product */}
      <BarcodeScannerModal
        open={addOpen && productScannerOpen}
        lang={lang}
        mode="CAPTURE"
        requirePermissionPrompt
        onCapturedCode={handleCapturedProductBarcode}
        onClose={() => setProductScannerOpen(false)}
      />

      {/* Stock Adjustment / Transfer Modal */}
      {moveOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleStockMove} className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.inventory.stockMoveBtn}</h3>
              <button type="button" onClick={() => setMoveOpen(false)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setMoveMode('ADJUSTMENT')} className={`h-9 rounded-lg font-semibold border ${moveMode === 'ADJUSTMENT' ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300'}`}>
                {copy.inventory.adjustment}
              </button>
              <button type="button" onClick={() => setMoveMode('TRANSFER')} className={`h-9 rounded-lg font-semibold border ${moveMode === 'TRANSFER' ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300'}`}>
                {copy.inventory.transfer}
              </button>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.salesPurchases.product}</label>
              <select value={moveProductId} onChange={(e) => setMoveProductId(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                {workspace.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {pickName(lang, p.name_ar, p.name_en)} ({p.sku})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.fromWarehouse}</label>
              <select value={fromWhId} onChange={(e) => setFromWhId(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                {workspace.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {pickName(lang, w.name_ar, w.name_en)}
                  </option>
                ))}
              </select>
            </div>
            {moveMode === 'TRANSFER' && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.toWarehouse}</label>
                <select value={toWhId} onChange={(e) => setToWhId(e.target.value)} className="w-full h-9 px-2.5 border border-slate-300 rounded-lg">
                  {workspace.warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {pickName(lang, w.name_ar, w.name_en)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.qtyDelta}</label>
              <input required type="number" step="0.01" value={qtyDelta} onChange={(e) => setQtyDelta(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.reason}</label>
              <input value={moveReason} onChange={(e) => setMoveReason(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMoveOpen(false)} className="px-3 py-2 border border-slate-300 rounded-lg">{copy.pos.close}</button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">{copy.inventory.submitMove}</button>
            </div>
          </form>
        </div>
      )}

      {/* New Warehouse Modal */}
      {whOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateWarehouse} className="bg-white border border-slate-200 rounded-xl w-full max-w-sm p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.inventory.newWarehouseBtn}</h3>
              <button type="button" onClick={() => setWhOpen(false)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.nameAr}</label>
              <input required value={whNameAr} onChange={(e) => setWhNameAr(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{copy.inventory.nameEn}</label>
              <input value={whNameEn} onChange={(e) => setWhNameEn(e.target.value)} className="w-full h-9 px-3 border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setWhOpen(false)} className="px-3 py-2 border border-slate-300 rounded-lg">{copy.pos.close}</button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">{copy.inventory.newWarehouseBtn}</button>
            </div>
          </form>
        </div>
      )}

      {/* Batch JSON Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleImportBatch} className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{copy.inventory.importJsonBtn}</h3>
              <button type="button" onClick={() => setImportOpen(false)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>
            <textarea
              rows={9}
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              className="w-full p-3 font-mono text-[11px] border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setImportOpen(false)} className="px-3 py-2 border border-slate-300 rounded-lg">{copy.pos.close}</button>
              <button type="submit" className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">{copy.inventory.importJsonBtn}</button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Barcode Label Modal */}
      {labelProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xs p-5 space-y-4 text-center">
            <div className="no-print flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="text-xs font-bold text-slate-900">{copy.inventory.printBarcode}</span>
              <button type="button" onClick={() => setLabelProduct(null)} className="p-1 text-slate-500"><X className="w-4 h-4" /></button>
            </div>
            <div className="border border-slate-200 rounded-lg p-4 space-y-2 bg-white">
              <div className="text-[11px] font-bold text-slate-700">
                {pickName(lang, workspace.company.name_ar, workspace.company.name_en)}
              </div>
              <div className="text-xs font-semibold text-slate-900">
                {pickName(lang, labelProduct.name_ar, labelProduct.name_en)}
              </div>
              <BarcodeSvg value={labelProduct.barcode || labelProduct.sku} height={46} />
              <div className="font-mono text-sm font-bold text-slate-900">
                {formatMoney(labelProduct.sale_price, labelProduct.currency_code)}
              </div>
            </div>
            <div className="no-print flex justify-end gap-2">
              <button type="button" onClick={() => setLabelProduct(null)} className="px-3 py-2 text-xs border border-slate-300 rounded-lg">
                {copy.pos.close}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{copy.inventory.printBarcode}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
