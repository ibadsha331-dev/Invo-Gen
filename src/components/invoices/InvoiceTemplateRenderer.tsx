import React from 'react';
import { Globe, Mail, MapPin, Phone } from 'lucide-react';
import { formatMoney } from '../../lib/currencies';
import { calculateLineItem, getEffectiveInvoiceStatus, isInvoiceTaxEnabled, isQuoteDocument } from '../../lib/finance';
import {
  getContrastTextHex,
  mixWithWhite,
  normalizeTemplateId,
  relativeLuminance,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
import { resolveInvoiceUpi, useUpiQrDataUrl } from '../../lib/upi';
import { formatClientName, formatClientPrimaryLabel } from '../../lib/salutation';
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
    id: 'editorial-split',
    code: 'Template 04',
    name: 'Editorial / Split',
    category: 'Monochrome Split Canvas',
    description: 'Crisp upper billing canvas with geometric rules, framed contact card, and dark split-pill ledger.',
  },
  {
    id: 'gradient-studio',
    code: 'Template 05',
    name: 'Gradient / Studio',
    category: 'Gradient Hero & Pill Rows',
    description: 'Full-bleed gradient studio banner, overlapping rounded white sheet, pill item rows, and gradient total bar.',
  },
  {
    id: 'framed-qr',
    code: 'Template 06',
    name: 'Framed / QR Card',
    category: 'Framed Border & QR Spine',
    description: 'Bold perimeter frame, dark side block with integrated QR card, metadata strip, and white ledger sheet.',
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
  const tpl = normalizeTemplateId(invoice.templateId);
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
              <p className="text-sm font-bold text-slate-900">{formatClientPrimaryLabel(cli)}</p>
              {cli.company && cli.name && <p className="text-xs text-slate-600">Attn: {formatClientName(cli.name, cli.salutation)}</p>}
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
              {formatClientPrimaryLabel(cli)}
            </p>
            {cli.company && cli.name && <p className="text-xs text-slate-600 mt-0.5">{formatClientName(cli.name, cli.salutation)}</p>}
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
              <p className="text-sm font-bold text-slate-900">{formatClientPrimaryLabel(cli)}</p>
              {cli.company && cli.name && <p className="text-xs text-slate-600">Attn: {formatClientName(cli.name, cli.salutation)}</p>}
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

  // Template 04 — Editorial / Split
  if (tpl === 'editorial-split') {
    const darkBg = theme.darkPrimary;
    const darkText = getContrastTextHex(darkBg);
    const darkSubText = relativeLuminance(darkBg) <= 0.42 ? 'rgba(255,255,255,0.72)' : 'rgba(20,25,23,0.68)';
    const darkRowRule = relativeLuminance(darkBg) <= 0.42 ? 'rgba(255,255,255,0.2)' : 'rgba(20,25,23,0.2)';
    const pillTotalLabel = isQuote
      ? 'TOTAL'
      : invoice.amountPaid > 0
        ? 'BALANCE'
        : 'TOTAL';
    const pillTotalValue = isQuote
      ? invoice.grandTotal
      : invoice.amountPaid > 0
        ? invoice.outstandingBalance
        : invoice.grandTotal;
    const contactEntries = [
      biz.phone ? { icon: Phone, text: biz.phone } : null,
      biz.email ? { icon: Mail, text: biz.email } : null,
      biz.website ? { icon: Globe, text: biz.website } : null,
      biz.address ? { icon: MapPin, text: biz.address.replace(/\n/g, ', ') } : null,
    ].filter((x): x is { icon: typeof Phone; text: string } => Boolean(x));

    return (
      <div className={`${containerCls} bg-[#F3F4F4]`} data-template="editorial-split">
        {/* Light Editorial Upper Canvas */}
        <div className="px-5 pt-6 pb-6 sm:px-9 sm:pt-8 sm:pb-7 space-y-5">
          {/* Top Hairline & Client / Meta Strip */}
          <div className="border-t pt-4 grid grid-cols-1 sm:grid-cols-12 gap-4 items-start" style={{ borderColor: 'rgba(20,25,23,0.35)' }}>
            <div className="sm:col-span-7 space-y-1.5">
              <p className="text-[11px] font-medium tracking-wide text-slate-600">
                {isQuote ? 'Quote For' : 'Invoice To'}
              </p>
              <h3 className="text-xl sm:text-2xl font-normal tracking-tight text-slate-900">
                {formatClientPrimaryLabel(cli)}
              </h3>
              {cli.company && cli.name && <p className="text-xs text-slate-600">Attn: {formatClientName(cli.name, cli.salutation)}</p>}
              {(cli.email || cli.taxNumber) && (
                <p className="text-[11px] text-slate-500 leading-snug">
                  {[cli.email, cli.taxNumber ? `Tax ID: ${cli.taxNumber}` : ''].filter(Boolean).join(' · ')}
                </p>
              )}
              {(cli.phone || cli.billingAddress) && (
                <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-700">
                  {cli.phone && (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-4 h-4 rounded-full grid place-items-center shrink-0"
                        style={{ backgroundColor: darkBg, color: darkText }}
                      >
                        <Phone className="w-2.5 h-2.5" />
                      </span>
                      {cli.phone}
                    </span>
                  )}
                  {cli.billingAddress && (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-4 h-4 rounded-full grid place-items-center shrink-0"
                        style={{ backgroundColor: darkBg, color: darkText }}
                      >
                        <MapPin className="w-2.5 h-2.5" />
                      </span>
                      <span className="line-clamp-1">{cli.billingAddress.replace(/\n/g, ', ')}</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="sm:col-span-5 sm:text-right space-y-2 text-xs pt-1">
              <div>
                <p className="font-bold text-slate-900">
                  No. {isQuote ? 'Quote' : 'Invoice'}:
                </p>
                <p className="font-inter-num text-slate-700 mt-0.5">{invoice.invoiceNumber}</p>
              </div>
              <div>
                <p className="font-bold text-slate-900">Date:</p>
                <p className="font-inter-num text-slate-700 mt-0.5">{invoice.issueDate}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">
                  {isQuote ? 'Valid Until: ' : 'Due Date: '}
                  <span className="font-inter-num font-medium text-slate-700">{invoice.dueDate}</span>
                </p>
              </div>
            </div>
          </div>

          {/* Geometric Divider with + Motif */}
          <div className="relative flex items-center pt-1">
            <span
              className="text-sm font-bold leading-none mr-2 select-none"
              style={{ color: darkBg }}
              aria-hidden="true"
            >
              +
            </span>
            <div className="flex-1 border-t" style={{ borderColor: 'rgba(20,25,23,0.4)' }} />
          </div>

          {/* Display Title + Dark Brand Pill + Contact Box */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-start">
            <div className="sm:col-span-7 space-y-4">
              <div>
                <h2
                  className="text-4xl sm:text-[50px] font-extrabold tracking-[-0.03em] leading-[0.95]"
                  style={{ color: darkBg }}
                >
                  {isQuote ? 'Quote' : 'Invoice'}
                </h2>
                <div
                  className="mt-3 pr-5 pb-3 border-t border-r rounded-tr-2xl relative"
                  style={{ borderColor: 'rgba(20,25,23,0.38)' }}
                >
                  <p className="pt-2.5 text-xs font-medium text-slate-700 leading-relaxed">
                    {[
                      biz.taxNumber ? `Tax ID: ${biz.taxNumber}` : null,
                      invoice.paymentTerms ? `Terms: ${invoice.paymentTerms}` : null,
                      invoice.referenceNumber ? `Ref: ${invoice.referenceNumber}` : null,
                      `Status: ${status}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <span
                    className="absolute -bottom-2 right-4 bg-[#F3F4F4] px-1 text-sm font-bold leading-none select-none"
                    style={{ color: darkBg }}
                    aria-hidden="true"
                  >
                    +
                  </span>
                </div>
              </div>

              {(invoice.terms || invoice.notes || invoice.paymentInstructions || customFields.length > 0) && (
                <div className="space-y-2.5 pt-1 text-[11px] text-slate-700">
                  {invoice.terms && (
                    <div>
                      <p className="text-[11px] font-bold tracking-wider text-slate-900 uppercase mb-1">
                        TERM &amp; CONDITIONS
                      </p>
                      <p className="whitespace-pre-line leading-relaxed text-slate-600">{invoice.terms}</p>
                    </div>
                  )}
                  {invoice.notes && (
                    <div>
                      <p className="text-[10px] font-bold tracking-wider text-slate-700 uppercase mb-0.5">
                        NOTES
                      </p>
                      <p className="whitespace-pre-line leading-relaxed text-slate-600">{invoice.notes}</p>
                    </div>
                  )}
                  {invoice.paymentInstructions && (
                    <div>
                      <p className="text-[10px] font-bold tracking-wider text-slate-700 uppercase mb-0.5">
                        PAYMENT DETAILS
                      </p>
                      <p className="whitespace-pre-line leading-relaxed text-slate-600">
                        {invoice.paymentInstructions}
                      </p>
                    </div>
                  )}
                  {customFields.length > 0 && (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-0.5">
                      {customFields.map((cf) => (
                        <div key={cf.id}>
                          <span className="text-[10px] font-bold uppercase text-slate-500">{cf.label}: </span>
                          <span className="text-slate-800">{cf.value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {renderUpiSection()}
            </div>

            <div className="sm:col-span-5 flex flex-col sm:items-end gap-4">
              {/* Brand Pill Badge */}
              <div
                className="inline-flex items-center gap-2.5 rounded-full pl-4 pr-2.5 py-2 shadow-xs max-w-full"
                style={{ backgroundColor: darkBg, color: darkText }}
              >
                <span className="text-[11px] font-bold tracking-wider uppercase truncate">
                  {biz.businessName}
                </span>
                <div className="w-7 h-7 rounded-full bg-white text-slate-900 grid place-items-center shrink-0 overflow-hidden p-0.5">
                  {resolvedLogoUrl ? (
                    <img src={resolvedLogoUrl} alt={biz.businessName} className="w-full h-full object-contain rounded-full" />
                  ) : (
                    <span className="text-[10px] font-black tracking-tighter">IG</span>
                  )}
                </div>
              </div>

              {/* Bordered Contact Card */}
              <div
                className="w-full border p-3.5 text-[11px] space-y-2.5 bg-white/40"
                style={{ borderColor: 'rgba(20,25,23,0.45)' }}
              >
                <p className="font-bold tracking-wide text-slate-900 uppercase leading-snug">
                  FIND US FOR MORE INFORMATION
                </p>
                <div className="space-y-1.5 text-slate-700">
                  {contactEntries.length > 0 ? (
                    contactEntries.map((entry, idx) => {
                      const Icon = entry.icon;
                      return (
                        <div key={idx} className="flex items-start gap-2">
                          <span
                            className="w-4 h-4 rounded-full grid place-items-center shrink-0 mt-0.5"
                            style={{ backgroundColor: darkBg, color: darkText }}
                          >
                            <Icon className="w-2.5 h-2.5" />
                          </span>
                          <span className="break-words leading-snug">{entry.text}</span>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-slate-500">{biz.businessName}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Dark Lower Section: Line Items & Pill Summary */}
        <div className="px-5 py-6 sm:px-9 sm:py-8 space-y-5" style={{ backgroundColor: darkBg, color: darkText }}>
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="text-[10px] font-bold tracking-wider uppercase border-b"
                  style={{ color: darkSubText, borderColor: darkRowRule }}
                >
                  <th className="py-2.5 pr-3">ITEM DESCRIPTION</th>
                  <th className="py-2.5 px-3 text-right">UNIT PRICE</th>
                  <th className="py-2.5 px-3 text-right">QUANTITY</th>
                  {taxEnabled && <th className="py-2.5 px-3 text-right">{taxLabel.toUpperCase()}</th>}
                  <th className="py-2.5 pl-3 text-right">AMOUNT</th>
                </tr>
              </thead>
              <tbody className="text-[12px]">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={taxEnabled ? 5 : 4} className="py-6 text-center" style={{ color: darkSubText }}>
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
                      <tr key={item.id || idx} className="border-b" style={{ borderColor: darkRowRule }}>
                        <td className="py-2.5 pr-3 align-top">
                          <div className="font-medium">{item.description || 'Service item'}</div>
                          {(item.discountValue ?? 0) > 0 && (
                            <div className="text-[10px] mt-0.5" style={{ color: darkSubText }}>
                              Discount:{' '}
                              {item.discountType === 'percentage'
                                ? `${item.discountValue}%`
                                : formatMoney(item.discountValue || 0, currency)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-inter-num whitespace-nowrap align-top" style={{ color: darkSubText }}>
                          {formatMoney(item.unitPrice, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-inter-num whitespace-nowrap align-top" style={{ color: darkSubText }}>
                          {String(item.quantity).padStart(2, '0')}
                          {item.unit ? ` ${item.unit}` : ''}
                        </td>
                        {taxEnabled && (
                          <td className="py-2.5 px-3 text-right font-inter-num whitespace-nowrap align-top" style={{ color: darkSubText }}>
                            {effTax > 0 ? `${effTax}%` : '—'}
                          </td>
                        )}
                        <td className="py-2.5 pl-3 text-right font-inter-num font-semibold whitespace-nowrap align-top">
                          {formatMoney(b.lineTotal, currency)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Lower Totals & Signature Strip */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
            <div className="text-[11px] space-y-1" style={{ color: darkSubText }}>
              {invoice.totalDiscounts > 0 && (
                <p className="font-inter-num">
                  Discounts: -{formatMoney(invoice.totalDiscounts, currency)}
                </p>
              )}
              {taxEnabled && invoice.totalTaxes > 0 && (
                <p className="font-inter-num">
                  {invoice.taxMode === 'inclusive'
                    ? `Included ${taxLabel}`
                    : `${taxLabel}${invoice.invoiceTaxRate > 0 ? ` (${invoice.invoiceTaxRate}%)` : ''}`}
                  : {formatMoney(invoice.totalTaxes, currency)}
                </p>
              )}
              {invoice.additionalCharges > 0 && (
                <p className="font-inter-num">
                  Additional Charges: {formatMoney(invoice.additionalCharges, currency)}
                </p>
              )}
              {!isQuote && invoice.amountPaid > 0 && (
                <p className="font-inter-num">
                  Amount Paid: -{formatMoney(invoice.amountPaid, currency)} (Grand Total:{' '}
                  {formatMoney(invoice.grandTotal, currency)})
                </p>
              )}
              {invoice.signatureName && (
                <p className="pt-1 font-medium" style={{ color: darkText }}>
                  Authorized: {invoice.signatureName}
                </p>
              )}
            </div>

            <div
              className="inline-flex items-center rounded-full border overflow-hidden self-end text-[11px] font-bold tracking-wide"
              style={{
                borderColor: relativeLuminance(darkBg) <= 0.42 ? 'rgba(255,255,255,0.65)' : '#141917',
              }}
            >
              <span className="px-3.5 py-2 font-inter-num whitespace-nowrap">
                SUB TOTAL: {formatMoney(invoice.subtotal, currency)}
              </span>
              <span className="px-4 py-2 rounded-full bg-white text-slate-900 font-inter-num whitespace-nowrap">
                {pillTotalLabel}: {formatMoney(pillTotalValue, currency)}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Template 05 — Gradient / Studio
  if (tpl === 'gradient-studio') {
    const studioGradient = `linear-gradient(125deg, ${theme.darkPrimary} 0%, ${theme.primary} 50%, ${theme.secondary} 100%)`;
    const bannerText = '#FFFFFF';
    const bannerSubText = 'rgba(255,255,255,0.82)';

    return (
      <div className={`${containerCls} bg-white`} data-template="gradient-studio">
        {/* Full-Bleed Gradient Header Banner */}
        <div
          className="px-5 pt-6 pb-14 sm:px-9 sm:pt-8 sm:pb-16"
          style={{ background: studioGradient, color: bannerText }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-start">
            <div className="sm:col-span-6 space-y-5">
              <div className="flex items-center gap-3">
                {resolvedLogoUrl ? (
                  <img
                    src={resolvedLogoUrl}
                    alt={biz.businessName}
                    className="w-10 h-10 object-contain rounded-lg bg-white/15 p-1 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-white/20 border border-white/30 grid place-items-center font-black text-base tracking-tight shrink-0">
                    {biz.businessName.slice(0, 1).toUpperCase() || 'I'}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-sm sm:text-base font-bold tracking-wide uppercase truncate">
                    {biz.businessName}
                  </p>
                  <p className="text-[10px] tracking-[0.16em] uppercase truncate" style={{ color: bannerSubText }}>
                    {biz.website || biz.country || 'STUDIO BILLING'}
                  </p>
                </div>
              </div>

              <div>
                <h2 className="text-3xl sm:text-[38px] font-black tracking-tight leading-none">
                  {isQuote ? 'QUOTE' : 'INVOICE'}
                </h2>
                <p className="font-inter-num text-xs font-semibold mt-1.5" style={{ color: bannerSubText }}>
                  # {invoice.invoiceNumber} · {status}
                </p>
              </div>

              <p className="text-[11px]" style={{ color: bannerSubText }}>
                {[biz.businessName, invoice.issueDate].filter(Boolean).join(', ')}
              </p>
            </div>

            <div className="sm:col-span-6 space-y-3 text-xs sm:pl-4">
              <div>
                <p className="font-bold text-white">Date Information</p>
                <p className="font-inter-num text-[11px] mt-0.5" style={{ color: bannerSubText }}>
                  {invoice.issueDate} · {isQuote ? 'Valid Until' : 'Due'}: {invoice.dueDate}
                </p>
              </div>
              <div>
                <p className="font-bold text-white">
                  {isQuote ? 'Quote Number' : 'Invoice Number'}
                </p>
                <p className="font-inter-num text-[11px] mt-0.5" style={{ color: bannerSubText }}>
                  {invoice.invoiceNumber}
                  {invoice.referenceNumber ? ` (Ref: ${invoice.referenceNumber})` : ''}
                </p>
              </div>
              <div>
                <p className="font-bold text-white tracking-wide uppercase text-[11px]">
                  {isQuote ? 'PREPARED FOR:' : 'INVOICE TO:'}
                </p>
                <p className="font-semibold text-white mt-0.5">{formatClientPrimaryLabel(cli)}</p>
                {cli.company && cli.name && (
                  <p className="text-[11px]" style={{ color: bannerSubText }}>Attn: {formatClientName(cli.name, cli.salutation)}</p>
                )}
                {cli.billingAddress && (
                  <p className="text-[11px] whitespace-pre-line" style={{ color: bannerSubText }}>
                    {cli.billingAddress}
                  </p>
                )}
                {cli.email && (
                  <p className="text-[11px]" style={{ color: bannerSubText }}>{cli.email}</p>
                )}
              </div>
              <div className="pt-0.5">
                <p className="font-inter-num font-bold text-sm text-white">
                  {isQuote ? 'Quoted Total: ' : 'Total Due: '}
                  {currency} {formatMoney(isQuote ? invoice.grandTotal : invoice.outstandingBalance, currency)}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Overlapping White Rounded Sheet */}
        <div className="-mt-8 mx-3 sm:mx-7 bg-white rounded-t-2xl px-3 sm:px-6 pt-5 pb-4">
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-separate border-spacing-y-1.5">
              <thead>
                <tr className="text-[11px] font-bold text-slate-900">
                  <th
                    className="py-2.5 pl-4 pr-2 rounded-l-lg"
                    style={{ backgroundColor: theme.lightBg }}
                  >
                    NO.
                  </th>
                  <th className="py-2.5 px-3" style={{ backgroundColor: theme.lightBg }}>
                    Item Description
                  </th>
                  <th className="py-2.5 px-3 text-right" style={{ backgroundColor: theme.lightBg }}>
                    Price
                  </th>
                  <th className="py-2.5 px-3 text-right" style={{ backgroundColor: theme.lightBg }}>
                    Qty.
                  </th>
                  {taxEnabled && (
                    <th className="py-2.5 px-3 text-right" style={{ backgroundColor: theme.lightBg }}>
                      {taxLabel}
                    </th>
                  )}
                  <th
                    className="py-2.5 pl-3 pr-4 text-right rounded-r-lg"
                    style={{ backgroundColor: theme.lightBg }}
                  >
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="text-[12px] text-slate-800">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={taxEnabled ? 6 : 5} className="py-6 text-center text-slate-400">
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
                    const rowBg = idx % 2 === 1 ? theme.surface : '#FFFFFF';
                    return (
                      <tr key={item.id || idx}>
                        <td
                          className="py-2.5 pl-4 pr-2 font-inter-num text-slate-500 rounded-l-lg align-top whitespace-nowrap"
                          style={{ backgroundColor: rowBg }}
                        >
                          {String(idx + 1).padStart(2, '0')}.
                        </td>
                        <td className="py-2.5 px-3 align-top" style={{ backgroundColor: rowBg }}>
                          <div className="font-semibold text-slate-900">{item.description || 'Service item'}</div>
                          {(item.discountValue ?? 0) > 0 && (
                            <div className="text-[10px] text-emerald-700 mt-0.5">
                              Item discount:{' '}
                              {item.discountType === 'percentage'
                                ? `${item.discountValue}%`
                                : formatMoney(item.discountValue || 0, currency)}
                            </div>
                          )}
                        </td>
                        <td
                          className="py-2.5 px-3 text-right font-inter-num text-slate-600 whitespace-nowrap align-top"
                          style={{ backgroundColor: rowBg }}
                        >
                          {formatMoney(item.unitPrice, currency)}
                        </td>
                        <td
                          className="py-2.5 px-3 text-right font-inter-num text-slate-600 whitespace-nowrap align-top"
                          style={{ backgroundColor: rowBg }}
                        >
                          {item.quantity} {item.unit || ''}
                        </td>
                        {taxEnabled && (
                          <td
                            className="py-2.5 px-3 text-right font-inter-num text-slate-500 whitespace-nowrap align-top"
                            style={{ backgroundColor: rowBg }}
                          >
                            {effTax > 0 ? `${effTax}%` : '—'}
                          </td>
                        )}
                        <td
                          className="py-2.5 pl-3 pr-4 text-right font-inter-num font-semibold text-slate-900 rounded-r-lg whitespace-nowrap align-top"
                          style={{ backgroundColor: rowBg }}
                        >
                          {formatMoney(b.lineTotal, currency)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Lower Details & Gradient Total Pill */}
        <div className="px-5 sm:px-10 pb-8 pt-2 grid grid-cols-1 sm:grid-cols-12 gap-6 items-start">
          <div className="sm:col-span-7 space-y-4 text-[11px] text-slate-600">
            <div className="space-y-1.5">
              <p className="text-sm font-bold text-slate-900">Thank you for your business</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
                {biz.phone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-500" />
                    {biz.phone}
                  </span>
                )}
                {biz.email && (
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-500" />
                    {biz.email}
                  </span>
                )}
              </div>
            </div>

            {customFields.length > 0 && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                {customFields.map((cf) => (
                  <div key={cf.id}>
                    <p className="text-[10px] font-bold uppercase text-slate-500">{cf.label}</p>
                    <p className="text-slate-800">{cf.value}</p>
                  </div>
                ))}
              </div>
            )}

            {invoice.paymentInstructions && (
              <div>
                <p className="text-[11px] font-bold text-slate-900 uppercase tracking-wide mb-1">
                  PAYMENT METHOD
                </p>
                <p className="whitespace-pre-line leading-relaxed text-slate-600">{invoice.paymentInstructions}</p>
              </div>
            )}

            {renderUpiSection()}

            {(invoice.terms || invoice.notes) && (
              <div className="space-y-2">
                {invoice.terms && (
                  <div>
                    <p className="text-[11px] font-bold text-slate-900 uppercase tracking-wide mb-1">
                      TERMS &amp; CONDITIONS
                    </p>
                    <p className="whitespace-pre-line leading-relaxed text-slate-500">{invoice.terms}</p>
                  </div>
                )}
                {invoice.notes && (
                  <div>
                    <p className="text-[10px] font-bold text-slate-700 uppercase tracking-wide mb-0.5">NOTES</p>
                    <p className="whitespace-pre-line leading-relaxed text-slate-500">{invoice.notes}</p>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="sm:col-span-5 space-y-3">
            <div className="space-y-1.5 text-[12px] text-slate-600">
              <div className="flex justify-between">
                <span>Sub total</span>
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
            </div>

            <div
              className="rounded-lg px-4 py-2.5 flex items-center justify-between text-white font-bold text-sm"
              style={{ background: studioGradient }}
            >
              <span>{isQuote ? 'Quoted Total' : 'Total'}</span>
              <span className="font-inter-num">{formatMoney(invoice.grandTotal, currency)}</span>
            </div>

            {!isQuote && invoice.amountPaid > 0 && (
              <div className="space-y-1 text-[12px] pt-1">
                <div className="flex justify-between text-emerald-700">
                  <span>Amount Paid</span>
                  <span className="font-inter-num">-{formatMoney(invoice.amountPaid, currency)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 border-t pt-1" style={{ borderColor: theme.border }}>
                  <span>Balance Due</span>
                  <span className="font-inter-num">{formatMoney(invoice.outstandingBalance, currency)}</span>
                </div>
              </div>
            )}

            {invoice.signatureName && (
              <div className="pt-5 text-center sm:text-right">
                <p className="text-xs font-bold text-slate-900">{invoice.signatureName}</p>
                <p className="text-[10px] text-slate-500">Authorized Signature</p>
                <div className="mt-2 ml-auto w-36 border-t border-slate-400" />
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Template 06 — Framed / QR Card
  const frameBg = theme.darkPrimary;
  const frameText = getContrastTextHex(frameBg);
  const frameSubText = relativeLuminance(frameBg) <= 0.42 ? 'rgba(255,255,255,0.72)' : 'rgba(20,25,23,0.68)';

  return (
    <div
      className={`${containerCls} p-3 sm:p-4`}
      style={{ backgroundColor: frameBg }}
      data-template="framed-qr"
    >
      <div className="bg-[#F3F4F6] text-slate-900 p-4 sm:p-8 space-y-6">
        {/* Top Asymmetric Split: Dark Left QR/Client Block + Right Title/Meta Card */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-start">
          <div className="sm:col-span-5 flex flex-col items-center">
            {/* Floating Top White Square (UPI QR / Paid Stamp / Logo / Architectural Mark) */}
            <div
              className="w-24 h-24 sm:w-28 sm:h-28 bg-white p-2 shadow-sm -mb-12 relative z-10 flex flex-col items-center justify-center border"
              style={{ borderColor: theme.border }}
            >
              {!isQuote && upiResolution.state === 'qr' && upiQrDataUrl ? (
                <img
                  src={upiQrDataUrl}
                  alt="Scan to pay"
                  data-testid="invoice-upi-qr"
                  className="w-full h-full object-contain"
                />
              ) : !isQuote && upiResolution.state === 'paid' ? (
                <div
                  data-testid="invoice-upi-paid"
                  className="w-full h-full rounded border-2 border-emerald-500 bg-emerald-50 flex flex-col items-center justify-center text-emerald-700"
                >
                  <span className="text-xs font-black tracking-wider">PAID</span>
                  <span className="text-[9px] font-medium mt-0.5">Settled</span>
                </div>
              ) : resolvedLogoUrl ? (
                <img src={resolvedLogoUrl} alt={biz.businessName} className="w-full h-full object-contain p-1" />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-center" style={{ color: frameBg }}>
                  <div className="grid grid-cols-3 gap-1 w-11 h-11 p-1 border-2" style={{ borderColor: frameBg }}>
                    <span className="rounded-[1px]" style={{ backgroundColor: frameBg }} />
                    <span className="rounded-[1px]" style={{ backgroundColor: theme.primary }} />
                    <span className="rounded-[1px]" style={{ backgroundColor: frameBg }} />
                    <span className="rounded-[1px]" style={{ backgroundColor: theme.secondary }} />
                    <span className="rounded-[1px]" style={{ backgroundColor: frameBg }} />
                    <span className="rounded-[1px]" style={{ backgroundColor: theme.secondary }} />
                    <span className="rounded-[1px]" style={{ backgroundColor: frameBg }} />
                    <span className="rounded-[1px]" style={{ backgroundColor: theme.primary }} />
                    <span className="rounded-[1px]" style={{ backgroundColor: frameBg }} />
                  </div>
                  <span className="text-[8px] font-bold tracking-wider uppercase mt-1 truncate max-w-full">
                    {invoice.invoiceNumber}
                  </span>
                </div>
              )}
            </div>

            {/* Dark Vertical Client & Date Spine */}
            <div
              className="w-full pt-16 pb-6 px-5 text-xs space-y-3"
              style={{ backgroundColor: frameBg, color: frameText }}
            >
              <div>
                <p className="font-bold">Date :</p>
                <p className="font-inter-num mt-0.5" style={{ color: frameSubText }}>{invoice.issueDate}</p>
              </div>
              <div>
                <p className="font-bold">{isQuote ? 'Valid Until :' : 'Due Date :'}</p>
                <p className="font-inter-num mt-0.5" style={{ color: frameSubText }}>{invoice.dueDate}</p>
              </div>
              <div className="w-7 h-[1px]" style={{ backgroundColor: frameSubText }} />
              <div className="space-y-1">
                <p className="font-bold">{isQuote ? 'Prepared For' : 'To'}</p>
                <p className="font-semibold">{formatClientPrimaryLabel(cli)}</p>
                {cli.company && cli.name && (
                  <p className="text-[11px]" style={{ color: frameSubText }}>Attn: {formatClientName(cli.name, cli.salutation)}</p>
                )}
                {cli.phone && (
                  <p className="font-inter-num text-[11px]" style={{ color: frameSubText }}>{cli.phone}</p>
                )}
                {cli.email && (
                  <p className="text-[11px] break-words" style={{ color: frameSubText }}>{cli.email}</p>
                )}
                {cli.billingAddress && (
                  <p className="text-[11px] whitespace-pre-line" style={{ color: frameSubText }}>
                    {cli.billingAddress}
                  </p>
                )}
              </div>
              {!isQuote && upiResolution.state === 'qr' && upiResolution.upiId && (
                <div className="pt-2 border-t text-[10px]" style={{ borderColor: 'rgba(255,255,255,0.2)' }}>
                  <p className="font-bold uppercase tracking-wider">UPI Scan to Pay</p>
                  <p className="font-inter-num truncate mt-0.5" style={{ color: frameSubText }}>
                    {upiResolution.upiId}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="sm:col-span-7 space-y-4">
            <div className="flex items-center gap-3">
              {resolvedLogoUrl ? (
                <img src={resolvedLogoUrl} alt={biz.businessName} className="w-8 h-8 object-contain rounded shrink-0" />
              ) : (
                <div
                  className="w-8 h-8 rounded-full border-[5px] shrink-0"
                  style={{ borderColor: frameBg }}
                />
              )}
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">{biz.businessName}</h3>
                <p className="text-[11px] text-slate-500 truncate">
                  {[biz.website, biz.taxNumber ? `Tax ID: ${biz.taxNumber}` : '', biz.country]
                    .filter(Boolean)
                    .join(' · ') || 'Invoice & Billing Summary'}
                </p>
              </div>
            </div>

            <div>
              <h2
                className="text-4xl sm:text-[44px] font-black tracking-tight leading-none"
                style={{ color: frameBg }}
              >
                {isQuote ? 'QUOTE' : 'INVOICE'}
              </h2>
              <p className="text-xs text-slate-500 mt-1.5">
                Document Payment Information · Status: <span className="font-semibold text-slate-700">{status}</span>
              </p>
            </div>

            {/* White Reference & Invoice No Card */}
            <div
              className="bg-white border px-4 py-3 grid grid-cols-2 gap-4 text-xs"
              style={{ borderColor: theme.border }}
            >
              <div>
                <p className="text-[11px] text-slate-500">
                  {invoice.referenceNumber ? 'Reference No:' : 'Payment Terms:'}
                </p>
                <p className="font-inter-num font-semibold text-slate-900 mt-0.5">
                  {invoice.referenceNumber || invoice.paymentTerms || 'Net 15'}
                </p>
              </div>
              <div className="border-l pl-4" style={{ borderColor: theme.border }}>
                <p className="text-[11px] text-slate-500">
                  {isQuote ? 'Quote No:' : 'Invoice No:'}
                </p>
                <p className="font-inter-num font-semibold text-slate-900 mt-0.5">#{invoice.invoiceNumber}</p>
              </div>
            </div>

            {/* Payment Method Row */}
            <div className="grid grid-cols-12 gap-3 text-xs pt-1">
              <div className="col-span-4">
                <p className="font-bold text-slate-900 leading-snug">
                  Payment
                  <br />
                  Method
                </p>
                <div className="w-6 h-[2px] mt-1.5" style={{ backgroundColor: frameBg }} />
              </div>
              <div className="col-span-8 text-[11px] text-slate-600 space-y-0.5 leading-relaxed">
                {invoice.paymentInstructions ? (
                  <p className="whitespace-pre-line">{invoice.paymentInstructions}</p>
                ) : (
                  <p>{biz.businessName} · {currency}</p>
                )}
                {!isQuote && upiResolution.state === 'qr' && upiResolution.upiId && (
                  <p className="font-inter-num text-slate-700 font-medium">UPI: {upiResolution.upiId}</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Full-Width Dark-Header White Card Table & Summary */}
        <div className="bg-white border shadow-[0_1px_2px_rgba(0,0,0,0.03)]" style={{ borderColor: theme.border }}>
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="text-[11px] font-bold tracking-wide"
                  style={{ backgroundColor: frameBg, color: frameText }}
                >
                  <th className="py-3 px-4">Item Description</th>
                  <th className="py-3 px-3 text-right">Rate</th>
                  <th className="py-3 px-3 text-right">Unit / Qty</th>
                  {taxEnabled && <th className="py-3 px-3 text-right">{taxLabel}</th>}
                  <th className="py-3 px-4 text-right">Subtotal</th>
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
                      <tr key={item.id || idx} className="border-b border-slate-100">
                        <td className="py-2.5 px-4 align-top">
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
                          {formatMoney(item.unitPrice, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-inter-num text-slate-600 whitespace-nowrap align-top">
                          {item.quantity} {item.unit || ''}
                        </td>
                        {taxEnabled && (
                          <td className="py-2.5 px-3 text-right font-inter-num text-slate-500 whitespace-nowrap align-top">
                            {effTax > 0 ? `${effTax}%` : '—'}
                          </td>
                        )}
                        <td className="py-2.5 px-4 text-right font-inter-num font-semibold text-slate-900 whitespace-nowrap align-top">
                          {formatMoney(b.lineTotal, currency)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Card Summary Totals */}
          <div className="px-4 py-4 border-t flex justify-end" style={{ borderColor: theme.border }}>
            <div className="w-full max-w-[270px] space-y-1.5 text-[12px] text-slate-700">
              <div className="flex justify-between">
                <span className="font-semibold text-slate-900">Subtotal</span>
                <span className="font-inter-num font-medium">{formatMoney(invoice.subtotal, currency)}</span>
              </div>
              {invoice.totalDiscounts > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discounts</span>
                  <span className="font-inter-num">-{formatMoney(invoice.totalDiscounts, currency)}</span>
                </div>
              )}
              {taxEnabled && invoice.totalTaxes > 0 && (
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-900">
                    {invoice.taxMode === 'inclusive'
                      ? `Included ${taxLabel}`
                      : `${taxLabel}${invoice.invoiceTaxRate > 0 ? ` (${invoice.invoiceTaxRate}%)` : ''}`}
                  </span>
                  <span className="font-inter-num">{formatMoney(invoice.totalTaxes, currency)}</span>
                </div>
              )}
              {invoice.additionalCharges > 0 && (
                <div className="flex justify-between">
                  <span>Additional Charges</span>
                  <span className="font-inter-num">{formatMoney(invoice.additionalCharges, currency)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 border-t border-slate-200 font-bold text-sm text-slate-900">
                <span>{isQuote ? 'Quoted Total' : 'Total'}</span>
                <span className="font-inter-num">{formatMoney(invoice.grandTotal, currency)}</span>
              </div>
              {!isQuote && invoice.amountPaid > 0 && (
                <>
                  <div className="flex justify-between text-emerald-700">
                    <span>Amount Paid</span>
                    <span className="font-inter-num">-{formatMoney(invoice.amountPaid, currency)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-900">
                    <span>Balance Due</span>
                    <span className="font-inter-num">{formatMoney(invoice.outstandingBalance, currency)}</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Footer: Notes/Terms + Icon-Badged Business Contacts */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-end pt-1">
          <div className="sm:col-span-7 space-y-2 text-[11px] text-slate-600">
            {customFields.length > 0 && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                {customFields.map((cf) => (
                  <div key={cf.id}>
                    <span className="text-[10px] font-bold uppercase text-slate-500">{cf.label}: </span>
                    <span className="text-slate-800">{cf.value}</span>
                  </div>
                ))}
              </div>
            )}
            {invoice.notes && <p className="whitespace-pre-line leading-relaxed">{invoice.notes}</p>}
            {invoice.terms && <p className="whitespace-pre-line leading-relaxed text-slate-500">{invoice.terms}</p>}
          </div>

          <div className="sm:col-span-5 space-y-2 text-[11px] text-slate-700">
            {biz.email && (
              <div className="flex items-start gap-2.5">
                <span
                  className="w-5 h-5 rounded-sm grid place-items-center shrink-0 mt-0.5"
                  style={{ backgroundColor: frameBg, color: frameText }}
                >
                  <Mail className="w-3 h-3" />
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 leading-none">E-mail</p>
                  <p className="text-slate-600 break-words mt-0.5">{biz.email}</p>
                </div>
              </div>
            )}
            {(biz.address || biz.phone) && (
              <div className="flex items-start gap-2.5">
                <span
                  className="w-5 h-5 rounded-sm grid place-items-center shrink-0 mt-0.5"
                  style={{ backgroundColor: frameBg, color: frameText }}
                >
                  <MapPin className="w-3 h-3" />
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 leading-none">
                    {biz.address ? 'Address' : 'Phone'}
                  </p>
                  <p className="text-slate-600 whitespace-pre-line mt-0.5">
                    {biz.address || biz.phone}
                  </p>
                </div>
              </div>
            )}
            {invoice.signatureName && (
              <div className="pt-2 text-right">
                <span className="text-[11px] font-semibold text-slate-900 border-t border-slate-400 pt-1 inline-block">
                  {invoice.signatureName}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
