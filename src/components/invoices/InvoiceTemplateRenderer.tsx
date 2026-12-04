import React from 'react';
import { formatMoney } from '../../lib/currencies';
import { calculateLineItem, getEffectiveInvoiceStatus, isInvoiceTaxEnabled, isQuoteDocument } from '../../lib/finance';
import {
  getContrastTextHex,
  mixWithWhite,
  relativeLuminance,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
import { resolveInvoiceUpi, useUpiQrDataUrl } from '../../lib/upi';
import { useResolvedAssetUrl } from '../../lib/storage';
import type { Invoice, InvoiceItem, InvoiceTemplateId } from '../../types/models';

export const TEMPLATE_CATALOG: {
  id: InvoiceTemplateId;
  code: string;
  name: string;
  category: string;
  description: string;
}[] = [
  {
    id: 'bold-statement',
    code: 'Template 01',
    name: 'Bold / Statement',
    category: 'High-Contrast Architectural',
    description: 'Deep masthead header, sharp accent rule, clean tabular grid, and high-impact total block.',
  },
  {
    id: 'minimal-editorial',
    code: 'Template 02',
    name: 'Minimal / Editorial',
    category: 'Refined Serif Typographic',
    description: 'Generous A4 margins, Cormorant serif heading, thin 1px hairline rules, and unboxed breakdown.',
  },
  {
    id: 'modern-card',
    code: 'Template 03',
    name: 'Modern / Card-based',
    category: 'Structured Clarity',
    description: 'Accent top bar, soft recipient and metadata cards, striped table, and highlighted total.',
  },
  {
    id: 'creative-agency',
    code: 'Template 04',
    name: 'Creative / Agency',
    category: 'Studio Masthead & Spine',
    description: 'Vertical accent spine, bold studio nameplate, asymmetric header, and tailored agency sign-off.',
  },
];

interface Props {
  invoice: Invoice;
  itemsOverride?: InvoiceItem[];
  compact?: boolean;
}

export const InvoiceTemplateRenderer: React.FC<Props> = ({ invoice, itemsOverride, compact = false }) => {
  const items = itemsOverride ?? invoice.items ?? [];
  const biz = invoice.businessSnapshot;
  const cli = invoice.clientSnapshot;
  const currency = invoice.currency;
  const status = getEffectiveInvoiceStatus(invoice);
  const isQuote = isQuoteDocument(invoice);
  const tpl = invoice.templateId;
  const taxEnabled = isInvoiceTaxEnabled(invoice);
  const taxLabel = invoice.taxLabel?.trim() || 'Tax';
  const theme = resolveInvoiceTheme(tpl, invoice.colorTheme, invoice.accentColor);
  const customFields = (invoice.customFields || []).filter((cf) => cf.label.trim() && cf.value.trim());

  const headerContrastText = getContrastTextHex(theme.darkPrimary);
  const headerIsDark = relativeLuminance(theme.darkPrimary) <= 0.42;
  const headerSubText = headerIsDark ? 'rgba(255,255,255,0.74)' : 'rgba(20,25,23,0.70)';
  const headerAccentText = headerIsDark
    ? relativeLuminance(theme.secondary) > 0.36
      ? theme.secondary
      : mixWithWhite(theme.primary, 0.42)
    : theme.primary;

  const totalHighlightText = getContrastTextHex(theme.totalHighlight);
  const totalHighlightIsDark = relativeLuminance(theme.totalHighlight) <= 0.42;
  const totalHighlightAmountColor = totalHighlightIsDark
    ? relativeLuminance(theme.secondary) > 0.36
      ? theme.secondary
      : '#FFFFFF'
    : theme.darkPrimary;

  const tableHeaderText = getContrastTextHex(theme.tableHeader);

  const upiResolution = resolveInvoiceUpi(invoice);
  const upiQrDataUrl = useUpiQrDataUrl(upiResolution);
  const resolvedLogoUrl = useResolvedAssetUrl(biz.logoDataUrl);

  const renderTotalsStack = (variant: 'bold' | 'editorial' | 'card' | 'agency') => (
    <div className="w-full max-w-[265px] ml-auto space-y-1.5 text-[12px] text-slate-600">
      <div className="flex justify-between">
        <span>Subtotal</span>
        <span className="font-inter-num text-slate-900">{formatMoney(invoice.subtotal, currency)}</span>
      </div>
      {invoice.totalDiscounts > 0 && (
        <div className="flex justify-between text-emerald-700">
          <span>Discounts</span>
          <span className="font-inter-num">-{formatMoney(invoice.totalDiscounts, currency)}</span>
        </div>
      )}
      {taxEnabled && invoice.totalTaxes > 0 && (
        <div className="flex justify-between">
          <span>
            {invoice.taxMode === 'inclusive'
              ? `Included ${taxLabel}`
              : `${taxLabel}${invoice.invoiceTaxRate > 0 ? ` (${invoice.invoiceTaxRate}%)` : ''}`}
          </span>
          <span className="font-inter-num text-slate-900">{formatMoney(invoice.totalTaxes, currency)}</span>
        </div>
      )}
      {invoice.additionalCharges > 0 && (
        <div className="flex justify-between">
          <span>Additional Charges</span>
          <span className="font-inter-num text-slate-900">{formatMoney(invoice.additionalCharges, currency)}</span>
        </div>
      )}

      {variant === 'bold' ? (
        <div
          className="mt-2 px-3.5 py-2.5 flex items-center justify-between"
          style={{ backgroundColor: theme.totalHighlight, color: totalHighlightText }}
        >
          <span className="text-[11px] font-bold tracking-wider">{isQuote ? 'QUOTED TOTAL' : 'GRAND TOTAL'}</span>
          <span className="font-inter-num text-sm font-bold" style={{ color: totalHighlightAmountColor }}>
            {formatMoney(invoice.grandTotal, currency)}
          </span>
        </div>
      ) : variant === 'card' ? (
        <div
          className="mt-2 rounded-md px-3.5 py-2.5 flex items-center justify-between"
          style={{ backgroundColor: theme.totalHighlight, color: totalHighlightText }}
        >
          <span className="text-[11px] font-bold tracking-wider">{isQuote ? 'ESTIMATED TOTAL' : 'TOTAL DUE'}</span>
          <span className="font-inter-num text-sm font-bold">{formatMoney(invoice.grandTotal, currency)}</span>
        </div>
      ) : variant === 'agency' ? (
        <div
          className="mt-2 pt-2 pb-1.5 px-2.5 border-t-2 flex justify-between font-bold text-sm"
          style={{
            borderTopColor: theme.totalHighlight,
            backgroundColor: theme.lightBg,
            color: getContrastTextHex(theme.lightBg),
          }}
        >
          <span>{isQuote ? 'Quoted Total' : 'Grand Total'}</span>
          <span className="font-inter-num">{formatMoney(invoice.grandTotal, currency)}</span>
        </div>
      ) : (
        <div
          className="pt-2 border-t flex justify-between font-bold text-slate-900 text-sm"
          style={{ borderColor: theme.primary }}
        >
          <span>{isQuote ? 'Quoted Total' : 'Grand Total'}</span>
          <span className="font-inter-num">{formatMoney(invoice.grandTotal, currency)}</span>
        </div>
      )}

      {!isQuote && invoice.amountPaid > 0 && (
        <div className="flex justify-between pt-1 text-emerald-700">
          <span>Amount Paid</span>
          <span className="font-inter-num">-{formatMoney(invoice.amountPaid, currency)}</span>
        </div>
      )}
      {!isQuote && (
        <div
          className="flex justify-between pt-1 border-t font-bold text-slate-900 text-[13px]"
          style={{ borderColor: theme.border }}
        >
          <span>Balance Due</span>
          <span className="font-inter-num">{formatMoney(invoice.outstandingBalance, currency)}</span>
        </div>
      )}
    </div>
  );

  const renderUpiSection = () => {
    if (isQuote || upiResolution.state === 'hidden') return null;

    if (upiResolution.state === 'paid') {
      return (
        <div
          data-testid="invoice-upi-paid"
          className="inline-flex items-center gap-2 border border-emerald-200 bg-emerald-50 text-emerald-800 rounded-md px-3 py-2 text-[11px] font-semibold"
        >
          <span>PAID</span>
          <span className="font-normal text-emerald-700">· Invoice settled in full</span>
        </div>
      );
    }

    return (
      <div
        data-testid="invoice-upi-qr"
        className="border rounded-md p-3 flex items-center gap-3.5 max-w-xs"
        style={{ backgroundColor: theme.surface, borderColor: theme.border }}
      >
        {upiQrDataUrl ? (
          <img
            src={upiQrDataUrl}
            alt="Scan to pay"
            className="w-24 h-24 object-contain bg-white border rounded p-1 shrink-0"
            style={{ borderColor: theme.border }}
          />
        ) : (
          <div
            className="w-24 h-24 bg-white border rounded flex items-center justify-center text-[10px] text-slate-400 shrink-0"
            style={{ borderColor: theme.border }}
          >
            QR Loading
          </div>
        )}
        <div className="min-w-0 space-y-0.5 text-[11px] text-slate-700">
          <p className="text-[10px] font-bold tracking-wider uppercase" style={{ color: theme.primary }}>
            Scan to Pay
          </p>
          {upiResolution.upiId && (
            <p className="font-inter-num font-semibold text-slate-900 truncate">{upiResolution.upiId}</p>
          )}
          {upiResolution.payeeName && <p className="text-slate-600 truncate">{upiResolution.payeeName}</p>}
          {upiResolution.qrMode === 'dynamic' && (
            <p className="font-inter-num font-bold text-slate-900 pt-0.5">
              {formatMoney(upiResolution.payableAmount, 'INR')}
            </p>
          )}
          <p className="text-[10px] text-slate-500">Ref: {invoice.invoiceNumber}</p>
          {upiResolution.instructions && (
            <p className="text-[10px] text-slate-500 pt-0.5 leading-snug">{upiResolution.instructions}</p>
          )}
        </div>
      </div>
    );
  };

  const renderFooterNotes = () => (
    <div
      className="mt-8 pt-5 border-t grid grid-cols-1 sm:grid-cols-12 gap-6 text-[11px] text-slate-600"
      style={{ borderColor: theme.border }}
    >
      <div className="sm:col-span-8 space-y-3">
        {customFields.length > 0 && (
          <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 pb-1">
            {customFields.map((cf) => (
              <div key={cf.id}>
                <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">{cf.label}</p>
                <p className="text-slate-800">{cf.value}</p>
              </div>
            ))}
          </div>
        )}
        {invoice.paymentInstructions && (
          <div>
            <p className="text-[10px] font-bold tracking-wider text-slate-500 mb-1">PAYMENT INSTRUCTIONS</p>
            <p className="whitespace-pre-line leading-relaxed text-slate-700">{invoice.paymentInstructions}</p>
          </div>
        )}
        {renderUpiSection()}
        {invoice.notes && (
          <div>
            <p className="text-[10px] font-bold tracking-wider text-slate-500 mb-1">NOTES</p>
            <p className="whitespace-pre-line leading-relaxed">{invoice.notes}</p>
          </div>
        )}
        {invoice.terms && (
          <div>
            <p className="text-[10px] font-bold tracking-wider text-slate-500 mb-1">TERMS & CONDITIONS</p>
            <p className="whitespace-pre-line leading-relaxed text-slate-500">{invoice.terms}</p>
          </div>
        )}
      </div>
      <div className="sm:col-span-4 flex flex-col justify-end items-end">
        {invoice.signatureName && (
          <div className="w-44 text-right pt-6">
            <div className="border-t border-slate-400 pt-1.5 text-[11px] font-medium text-slate-700">
              {invoice.signatureName}
            </div>
            <p className="text-[10px] text-slate-400">Authorized Signature</p>
          </div>
        )}
      </div>
    </div>
  );

  const renderLineItemsTable = (variant: 'bold' | 'editorial' | 'card' | 'agency') => {
    const headerStyle: React.CSSProperties =
      variant === 'editorial'
        ? { borderBottom: `1px solid ${theme.primary}`, color: theme.secondary }
        : { backgroundColor: theme.tableHeader, color: tableHeaderText };

    return (
      <div
        className={`w-full overflow-x-auto ${variant === 'card' ? 'border rounded-lg overflow-hidden' : ''}`}
        style={variant === 'card' ? { borderColor: theme.border } : undefined}
      >
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="text-[10px] font-bold tracking-wider" style={headerStyle}>
              <th className="py-2.5 px-3">DESCRIPTION</th>
              <th className="py-2.5 px-3 text-right">QTY</th>
              <th className="py-2.5 px-3 text-right">RATE</th>
              {taxEnabled && <th className="py-2.5 px-3 text-right">{taxLabel.toUpperCase()}</th>}
              <th className="py-2.5 px-3 text-right">AMOUNT</th>
            </tr>
          </thead>
          <tbody className="text-[12px] text-slate-800">
            {items.length === 0 ? (
              <tr>
                <td colSpan={taxEnabled ? 5 : 4} className="py-6 text-center text-slate-400">
                  No line items added yet.
                </td>
              </tr>
            ) : (
              items.map((item, idx) => {
                const b = calculateLineItem(
                  item,
                  currency,
                  taxEnabled ? invoice.invoiceTaxRate : 0,
                  invoice.taxMode,
                  taxEnabled
                );
                const effTax =
                  item.taxRate !== undefined && item.taxRate !== null && Number(item.taxRate) > 0
                    ? item.taxRate
                    : invoice.invoiceTaxRate;
                return (
                  <tr
                    key={item.id || idx}
                    className="border-b"
                    style={{
                      borderColor: theme.border,
                      backgroundColor: variant === 'card' && idx % 2 === 1 ? theme.surface : '#FFFFFF',
                    }}
                  >
                    <td className="py-2.5 px-3 align-top">
                      <div className="font-medium text-slate-900">{item.description || 'Service item'}</div>
                      {(item.discountValue ?? 0) > 0 && (
                        <div className="text-[10px] text-emerald-700 mt-0.5">
                          Item discount:{' '}
                          {item.discountType === 'percentage'
                            ? `${item.discountValue}%`
                            : formatMoney(item.discountValue || 0, currency)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-inter-num text-slate-600 whitespace-nowrap align-top">
                      {item.quantity} {item.unit || ''}
                    </td>
                    <td className="py-2.5 px-3 text-right font-inter-num text-slate-600 whitespace-nowrap align-top">
                      {formatMoney(item.unitPrice, currency)}
                    </td>
                    {taxEnabled && (
                      <td className="py-2.5 px-3 text-right font-inter-num text-slate-500 whitespace-nowrap align-top">
                        {effTax > 0 ? `${effTax}%` : '—'}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right font-inter-num font-semibold text-slate-900 whitespace-nowrap align-top">
                      {formatMoney(b.lineTotal, currency)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    );
  };

  // Strict White-Paper A4 Invoice Document Canvas (Independent of App UI Theme)
  const containerCls = `font-sans bg-white text-slate-900 shadow-sm border border-slate-200 print-only-sheet overflow-hidden ${
    compact ? 'text-[11px]' : ''
  }`;

  if (tpl === 'bold-statement') {
    return (
      <div className={containerCls} data-template="bold-statement">
        <div
          className="px-5 py-5 sm:px-8 sm:py-7 border-b-4"
          style={{
            backgroundColor: theme.darkPrimary,
            color: headerContrastText,
            borderBottomColor: theme.primary,
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3 sm:gap-4 min-w-0">
              {resolvedLogoUrl && (
                <img
                  src={resolvedLogoUrl}
                  alt={biz.businessName}
                  className="w-10 h-10 sm:w-12 sm:h-12 object-contain rounded bg-white/10 p-1 shrink-0"
                />
              )}
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold tracking-tight break-words" style={{ color: headerContrastText }}>
                  {biz.businessName}
                </h2>
                <p className="text-xs mt-1 break-words" style={{ color: headerSubText }}>
                  {[biz.email, biz.phone, biz.website].filter(Boolean).join(' · ')}
                </p>
                {biz.address && (
                  <p className="text-xs whitespace-pre-line mt-1" style={{ color: headerSubText }}>
                    {biz.address}
                  </p>
                )}
                {biz.taxNumber && (
                  <p className="text-[11px] mt-1" style={{ color: headerSubText }}>
                    Tax ID: {biz.taxNumber}
                  </p>
                )}
              </div>
            </div>
            <div className="sm:text-right">
              <div className="text-2xl sm:text-3xl font-extrabold tracking-tight" style={{ color: headerContrastText }}>
                {isQuote ? 'QUOTE' : 'INVOICE'}
              </div>
              <div className="font-inter-num text-sm font-semibold mt-1" style={{ color: headerAccentText }}>
                {invoice.invoiceNumber}
              </div>
              <div className="text-[11px] mt-1" style={{ color: headerSubText }}>
                Status: {status}
              </div>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-8 space-y-5 sm:space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <p className="text-[10px] font-bold tracking-wider mb-1.5" style={{ color: theme.secondary }}>
                {isQuote ? 'PREPARED FOR' : 'BILLED TO'}
              </p>
              <p className="text-sm font-bold text-slate-900">{cli.company || cli.name}</p>
              {cli.company && cli.name && <p className="text-xs text-slate-600">Attn: {cli.name}</p>}
              {cli.billingAddress && (
                <p className="text-xs text-slate-600 whitespace-pre-line mt-1">{cli.billingAddress}</p>
              )}
              {cli.email && <p className="text-xs text-slate-600 mt-1">{cli.email}</p>}
              {cli.taxNumber && <p className="text-[11px] text-slate-500 mt-1">Tax ID: {cli.taxNumber}</p>}
            </div>
            <div className="sm:text-right space-y-1.5 text-xs">
              <div className="flex justify-between sm:justify-end gap-4">
                <span className="text-slate-500">Issue Date</span>
                <span className="font-inter-num font-semibold text-slate-900 sm:w-24 text-right">{invoice.issueDate}</span>
              </div>
              <div className="flex justify-between sm:justify-end gap-4">
                <span className="text-slate-500">{isQuote ? 'Valid Until' : 'Due Date'}</span>
                <span className="font-inter-num font-semibold text-slate-900 sm:w-24 text-right">{invoice.dueDate}</span>
              </div>
              <div className="flex justify-between sm:justify-end gap-4">
                <span className="text-slate-500">Terms</span>
                <span className="font-medium text-slate-900 sm:w-24 text-right">{invoice.paymentTerms || 'Net 15'}</span>
              </div>
              <div className="flex justify-between sm:justify-end gap-4">
                <span className="text-slate-500">Currency</span>
                <span className="font-inter-num font-medium text-slate-900 sm:w-24 text-right">{currency}</span>
              </div>
              {invoice.referenceNumber && (
                <div className="flex justify-between sm:justify-end gap-4">
                  <span className="text-slate-500">Reference</span>
                  <span className="font-inter-num font-medium text-slate-900 sm:w-24 text-right">
                    {invoice.referenceNumber}
                  </span>
                </div>
              )}
            </div>
          </div>

          {renderLineItemsTable('bold')}
          {renderTotalsStack('bold')}
          {renderFooterNotes()}
        </div>
      </div>
    );
  }

  if (tpl === 'minimal-editorial') {
    return (
      <div className={`${containerCls} p-5 sm:p-11`} data-template="minimal-editorial">
        <div
          className="flex flex-wrap items-start justify-between gap-4 sm:gap-6 pb-5 sm:pb-7 border-b"
          style={{ borderColor: theme.border }}
        >
          <div>
            <h2
              className="text-3xl sm:text-4xl font-semibold tracking-tight"
              style={{ fontFamily: 'var(--font-editorial)', color: theme.primary }}
            >
              {isQuote ? 'Quote' : 'Invoice'}
            </h2>
            <p className="font-inter-num text-xs text-slate-500 mt-1.5 tracking-widest">
              NO. {invoice.invoiceNumber} · {status.toUpperCase()}
            </p>
          </div>
          <div className="sm:text-right text-xs text-slate-600 space-y-0.5">
            {resolvedLogoUrl && (
              <img src={resolvedLogoUrl} alt={biz.businessName} className="w-10 h-10 object-contain sm:ml-auto mb-2" />
            )}
            <p className="text-sm font-semibold text-slate-900">{biz.businessName}</p>
            {biz.address && <p className="whitespace-pre-line">{biz.address}</p>}
            <p className="break-words">{[biz.email, biz.phone].filter(Boolean).join(' · ')}</p>
            {biz.taxNumber && <p className="text-[11px] text-slate-400">Tax ID: {biz.taxNumber}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-7">
          <div>
            <p className="text-[10px] tracking-[0.18em] mb-2" style={{ color: theme.secondary }}>
              {isQuote ? 'PREPARED FOR' : 'BILLED TO'}
            </p>
            <p className="text-lg font-semibold text-slate-900">
              {cli.company || cli.name}
            </p>
            {cli.company && cli.name && <p className="text-xs text-slate-600 mt-0.5">{cli.name}</p>}
            {cli.billingAddress && <p className="text-xs text-slate-500 whitespace-pre-line mt-1">{cli.billingAddress}</p>}
            {cli.email && <p className="text-xs text-slate-500 mt-1">{cli.email}</p>}
          </div>
          <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs self-start sm:max-w-[260px] sm:ml-auto">
            <span className="text-slate-400">Issued</span>
            <span className="font-inter-num text-right text-slate-800">{invoice.issueDate}</span>
            <span className="text-slate-400">{isQuote ? 'Valid until' : 'Due'}</span>
            <span className="font-inter-num text-right text-slate-800">{invoice.dueDate}</span>
            <span className="text-slate-400">Terms</span>
            <span className="text-right text-slate-800">{invoice.paymentTerms || 'Net 15'}</span>
            <span className="text-slate-400">Currency</span>
            <span className="font-inter-num text-right text-slate-800">{currency}</span>
          </div>
        </div>

        <div className="space-y-6">
          {renderLineItemsTable('editorial')}
          {renderTotalsStack('editorial')}
          {renderFooterNotes()}
        </div>
      </div>
    );
  }

  if (tpl === 'modern-card') {
    return (
      <div className={containerCls} data-template="modern-card">
        <div className="h-2" style={{ backgroundColor: theme.primary }} />
        <div className="p-5 sm:p-8 space-y-5 sm:space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {resolvedLogoUrl && (
                <img
                  src={resolvedLogoUrl}
                  alt={biz.businessName}
                  className="w-10 h-10 sm:w-11 sm:h-11 object-contain rounded-lg border p-1 shrink-0"
                  style={{ borderColor: theme.border }}
                />
              )}
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 break-words">{biz.businessName}</h2>
                <p className="text-xs text-slate-500 break-words">
                  {[biz.email, biz.phone, biz.website].filter(Boolean).join(' · ')}
                </p>
              </div>
            </div>
            <div
              className="border rounded-lg px-3.5 py-2 sm:px-4 sm:py-2.5 sm:text-right"
              style={{ backgroundColor: theme.lightBg, borderColor: theme.border }}
            >
              <p className="text-[10px] font-bold tracking-wider" style={{ color: theme.primary }}>
                {isQuote ? 'QUOTE' : 'INVOICE'}
              </p>
              <p className="font-inter-num text-base font-bold text-slate-900">{invoice.invoiceNumber}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div
              className="border rounded-lg p-4"
              style={{ backgroundColor: theme.surface, borderColor: theme.border }}
            >
              <p className="text-[10px] font-bold tracking-wider mb-1.5" style={{ color: theme.secondary }}>
                {isQuote ? 'PREPARED FOR' : 'BILLED TO'}
              </p>
              <p className="text-sm font-bold text-slate-900">{cli.company || cli.name}</p>
              {cli.company && cli.name && <p className="text-xs text-slate-600">Attn: {cli.name}</p>}
              {cli.billingAddress && (
                <p className="text-xs text-slate-500 whitespace-pre-line mt-1">{cli.billingAddress}</p>
              )}
              {cli.email && <p className="text-xs text-slate-500 mt-1">{cli.email}</p>}
            </div>

            <div
              className="border rounded-lg p-4 grid grid-cols-2 gap-y-1.5 text-xs"
              style={{ backgroundColor: theme.surface, borderColor: theme.border }}
            >
              <span className="text-slate-500">Issue Date</span>
              <span className="font-inter-num text-right font-medium text-slate-900">{invoice.issueDate}</span>
              <span className="text-slate-500">{isQuote ? 'Valid Until' : 'Due Date'}</span>
              <span className="font-inter-num text-right font-medium text-slate-900">{invoice.dueDate}</span>
              <span className="text-slate-500">Payment Terms</span>
              <span className="text-right font-medium text-slate-900">{invoice.paymentTerms || 'Net 15'}</span>
              <span className="text-slate-500">Status</span>
              <span className="text-right font-semibold" style={{ color: theme.primary }}>
                {status}
              </span>
            </div>
          </div>

          {renderLineItemsTable('card')}
          {renderTotalsStack('card')}
          {renderFooterNotes()}
        </div>
      </div>
    );
  }

  // Template 04 — Creative / Agency
  return (
    <div className={`${containerCls} flex`} data-template="creative-agency">
      <div className="w-2 sm:w-3 shrink-0" style={{ backgroundColor: theme.primary }} />
      <div className="flex-1 min-w-0 p-5 sm:p-8 space-y-5 sm:space-y-6">
        <div
          className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b"
          style={{ borderColor: theme.border }}
        >
          <div className="flex items-start gap-3 min-w-0">
            {resolvedLogoUrl && (
              <img src={resolvedLogoUrl} alt={biz.businessName} className="w-10 h-10 sm:w-11 sm:h-11 object-contain shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 uppercase break-words">
                {biz.businessName}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 break-words">
                {[biz.website, biz.email, biz.phone].filter(Boolean).join('  |  ')}
              </p>
              {biz.address && <p className="text-xs text-slate-400 whitespace-pre-line mt-1">{biz.address}</p>}
            </div>
          </div>
          <div className="sm:text-right">
            <span className="text-xl sm:text-2xl font-black tracking-tight" style={{ color: theme.primary }}>
              {isQuote ? 'QUOTE' : 'INVOICE'}
            </span>
            <p className="font-inter-num text-sm font-bold text-slate-900 mt-0.5">#{invoice.invoiceNumber}</p>
            <p className="text-[11px] font-medium text-slate-500 mt-0.5">{status}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <p className="text-[10px] font-bold tracking-wider mb-1" style={{ color: theme.primary }}>
              {isQuote ? 'PREPARED FOR' : 'CLIENT'}
            </p>
            <p className="text-sm font-bold text-slate-900">{cli.company || cli.name}</p>
            {cli.company && cli.name && <p className="text-xs text-slate-600">{cli.name}</p>}
            {cli.billingAddress && (
              <p className="text-xs text-slate-500 whitespace-pre-line mt-1">{cli.billingAddress}</p>
            )}
            {cli.email && <p className="text-xs text-slate-500 mt-1">{cli.email}</p>}
          </div>
          <div className="sm:text-right text-xs space-y-1.5">
            <p className="text-[10px] font-bold tracking-wider mb-1" style={{ color: theme.primary }}>
              SCHEDULE & REF
            </p>
            <p>
              <span className="text-slate-500">Issued: </span>
              <span className="font-inter-num font-medium text-slate-900">{invoice.issueDate}</span>
            </p>
            <p>
              <span className="text-slate-500">{isQuote ? 'Valid until: ' : 'Due: '}</span>
              <span className="font-inter-num font-medium text-slate-900">{invoice.dueDate}</span>
            </p>
            {invoice.referenceNumber && (
              <p>
                <span className="text-slate-500">Ref: </span>
                <span className="font-inter-num font-medium text-slate-900">{invoice.referenceNumber}</span>
              </p>
            )}
          </div>
        </div>

        {renderLineItemsTable('agency')}
        {renderTotalsStack('agency')}
        {renderFooterNotes()}
      </div>
    </div>
  );
};
