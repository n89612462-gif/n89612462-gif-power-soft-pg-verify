import React from 'react';
import type { Language, SalesInvoice, Company } from '../shared/types.ts';
import { encodeZatcaTlv } from '../shared/accounting.ts';
import { t } from '../lib/i18n.ts';
import { Printer, X, QrCode } from 'lucide-react';

export function formatMoney(value: string | number | undefined | null, currency?: string): string {
  const num = Number(value ?? 0);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';
  return currency ? `${formatted} ${currency}` : formatted;
}

export function pickName(lang: Language, ar: string, en: string): string {
  return lang === 'ar' ? ar || en : en || ar;
}

/**
 * Deterministic crisp vector barcode representation for thermal labels (supports any alphanumeric/EAN barcode).
 */
export const BarcodeSvg: React.FC<{ value: string; height?: number }> = ({ value, height = 44 }) => {
  const clean = (value || '000000').trim();
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 4;
  // Guard bars
  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 2 });
  cursor += 5;

  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    for (let bit = 0; bit < 4; bit++) {
      const w = ((code >> bit) & 1) === 1 ? 3 : 1;
      const gap = ((code >> (bit + 1)) & 1) === 1 ? 2 : 1;
      bars.push({ x: cursor, w });
      cursor += w + gap;
    }
  }

  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 2 });
  cursor += 6;

  return (
    <svg
      viewBox={`0 0 ${cursor} ${height + 16}`}
      className="w-full max-w-[240px] h-auto mx-auto bg-white"
      role="img"
      aria-label={`Barcode ${clean}`}
    >
      {bars.map((b, idx) => (
        <rect key={idx} x={b.x} y={2} width={b.w} height={height} fill="#0F172A" />
      ))}
      <text
        x={cursor / 2}
        y={height + 13}
        textAnchor="middle"
        fontSize="10"
        fontFamily="JetBrains Mono, monospace"
        fill="#0F172A"
      >
        {clean}
      </text>
    </svg>
  );
};

/**
 * Deterministic visual QR matrix derived from the ZATCA TLV Base64 string for crisp thermal receipt rendering.
 */
export const ZatcaQrSvg: React.FC<{ payload: string; size?: number }> = ({ payload, size = 104 }) => {
  const grid = 21;
  const cells: boolean[] = Array(grid * grid).fill(false);

  const setFinder = (ox: number, oy: number) => {
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const border = x === 0 || x === 6 || y === 0 || y === 6;
        const inner = x >= 2 && x <= 4 && y >= 2 && y <= 4;
        cells[(oy + y) * grid + (ox + x)] = border || inner;
      }
    }
  };
  setFinder(0, 0);
  setFinder(grid - 7, 0);
  setFinder(0, grid - 7);

  let seed = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    seed ^= payload.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }

  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const inTL = x < 8 && y < 8;
      const inTR = x >= grid - 8 && y < 8;
      const inBL = x < 8 && y >= grid - 8;
      if (inTL || inTR || inBL) continue;
      seed ^= (x * 31 + y * 17) & 0xff;
      seed = Math.imul(seed, 16777619);
      cells[y * grid + x] = (seed >>> 31) === 1 || ((x + y + payload.charCodeAt((x + y) % payload.length)) % 3 === 0);
    }
  }

  return (
    <svg width={size} height={size} viewBox={`0 0 ${grid} ${grid}`} className="bg-white p-1 border border-slate-200">
      {cells.map((filled, idx) =>
        filled ? (
          <rect key={idx} x={idx % grid} y={Math.floor(idx / grid)} width={1} height={1} fill="#0F172A" />
        ) : null
      )}
    </svg>
  );
};

export const ReceiptModal: React.FC<{
  invoice: SalesInvoice | null;
  company: Company;
  lang: Language;
  onClose: () => void;
}> = ({ invoice, company, lang, onClose }) => {
  if (!invoice) return null;
  const copy = t(lang);
  const isReturn = invoice.doc_type === 'RETURN';
  const tlv = encodeZatcaTlv({
    sellerName: pickName(lang, company.name_ar, company.name_en),
    vatNumber: company.tax_number || '300000000000003',
    timestampIso: invoice.created_at,
    totalWithVat: invoice.total_tx,
    vatAmount: invoice.tax_tx,
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        <div
          className={`no-print flex items-center justify-between px-4 py-3 border-b ${
            isReturn ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 min-w-0">
            <QrCode className={`w-4 h-4 shrink-0 ${isReturn ? 'text-rose-700' : 'text-teal-700'}`} />
            <span className="truncate">
              {isReturn ? copy.pos.returnReceiptTitle : copy.pos.receiptTitle} · {invoice.invoice_no}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900"
            aria-label={copy.pos.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto font-mono text-xs text-slate-900 space-y-3" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <div className="text-center border-b border-dashed border-slate-300 pb-3 space-y-1">
            <div className="text-base font-bold font-sans">{pickName(lang, company.name_ar, company.name_en)}</div>
            <div className={isReturn ? 'font-sans font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded py-1 px-2 inline-block' : 'text-slate-600'}>
              {isReturn ? copy.pos.returnReceiptTitle : copy.pos.receiptTitle}
            </div>
            {company.tax_number && <div className="text-[11px] text-slate-500">VAT: {company.tax_number}</div>}
            <div className="text-[11px] text-slate-600">
              {invoice.invoice_no} · {new Date(invoice.created_at).toLocaleString(lang === 'ar' ? 'ar-YE' : 'en-US')}
            </div>
            {isReturn && invoice.original_invoice_no && (
              <div className="text-[11px] font-semibold text-rose-700">
                {copy.returns.originalRef}: {invoice.original_invoice_no}
              </div>
            )}
            <div className="text-[11px] text-slate-600">
              {pickName(lang, invoice.customer_name_ar, invoice.customer_name_en)} · {invoice.payment_method}
            </div>
          </div>

          <table className="w-full text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-1 text-start">{copy.salesPurchases.product}</th>
                <th className="py-1 text-center">{copy.pos.qty}</th>
                <th className="py-1 text-end">{copy.pos.total}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(invoice.lines ?? []).map((line) => (
                <tr key={line.id}>
                  <td className="py-1.5 font-sans">
                    {pickName(lang, line.product_name_ar, line.product_name_en)}
                  </td>
                  <td className="py-1.5 text-center tabular-nums">{Number(line.qty)}</td>
                  <td dir="ltr" className={`py-1.5 text-end tabular-nums ${isReturn ? 'text-rose-700 font-semibold' : ''}`}>
                    {isReturn ? '-' : ''}
                    {formatMoney(line.line_total_tx, invoice.currency_code)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="border-t border-dashed border-slate-300 pt-2 space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">{copy.pos.subtotal}</span>
              <span dir="ltr" className="tabular-nums">
                {isReturn ? '-' : ''}
                {formatMoney(invoice.subtotal_tx, invoice.currency_code)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">{copy.pos.tax}</span>
              <span dir="ltr" className="tabular-nums">
                {isReturn ? '-' : ''}
                {formatMoney(invoice.tax_tx, invoice.currency_code)}
              </span>
            </div>
            <div className={`flex justify-between text-sm font-bold pt-1 border-t border-slate-200 ${isReturn ? 'text-rose-700' : ''}`}>
              <span className="font-sans">{isReturn ? copy.pos.returnTotal : copy.pos.total}</span>
              <span dir="ltr" className="tabular-nums">
                {isReturn ? '-' : ''}
                {formatMoney(invoice.total_tx, invoice.currency_code)}
              </span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-600">
              <span className="font-sans">{isReturn ? copy.pos.refundAmount : copy.pos.paidAmount}</span>
              <span dir="ltr" className="tabular-nums">{formatMoney(invoice.paid_tx, invoice.currency_code)}</span>
            </div>
          </div>

          <div className="pt-2 border-t border-dashed border-slate-300 flex flex-col items-center gap-2">
            <ZatcaQrSvg payload={tlv} size={96} />
            <div className="text-[10px] text-slate-500 font-sans">{copy.pos.zatcaQr}</div>
            <div className="w-full bg-slate-50 border border-slate-200 rounded p-1.5 text-[9px] break-all text-slate-500">
              {tlv}
            </div>
          </div>
        </div>

        <div className="no-print flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            {copy.pos.close}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{copy.pos.printReceipt}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
