import React, { useState } from 'react';
import { CheckCircle2, Download, Printer, X } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { getPaymentReceiptNumber } from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import { getContrastTextHex, mixWithWhite, relativeLuminance, resolveInvoiceTheme } from '../../lib/invoiceColors';
import { generatePaymentReceiptPdf } from '../../lib/pdfGenerator';
import { useResolvedAssetUrl } from '../../lib/storage';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ModalPortal, StatusBadge } from '../ui/SharedUi';
import type { BusinessProfile, Client, Invoice, InvoiceColorTheme, Payment } from '../../types/models';

interface Props {
  payment: Payment | null;
  businessProfile: BusinessProfile;
  invoice?: Invoice;
  client?: Client;
  colorTheme?: InvoiceColorTheme;
  onClose: () => void;
}

export const PaymentReceiptModal: React.FC<Props> = ({
  payment,
  businessProfile,
  invoice,
  client,
  colorTheme,
  onClose,
}) => {
  const resolvedLogoUrl = useResolvedAssetUrl(businessProfile.logoDataUrl);
  const { pushToast } = useAppData();
  const [pdfBusy, setPdfBusy] = useState(false);

  if (!payment) return null;

  const receiptNumber = getPaymentReceiptNumber(payment);
  const effectiveColorTheme =
    invoice?.colorTheme || (!invoice?.accentColor ? colorTheme : undefined);
  const theme = resolveInvoiceTheme(
    'modern-card',
    effectiveColorTheme,
    invoice?.accentColor
  );
  const headerContrastText = getContrastTextHex(theme.darkPrimary);
  const headerIsDark = relativeLuminance(theme.darkPrimary) <= 0.42;
  const headerSubText = headerIsDark ? 'rgba(255,255,255,0.74)' : 'rgba(20,25,23,0.70)';
  const headerAccentText = headerIsDark
    ? relativeLuminance(theme.secondary) > 0.36
      ? theme.secondary
      : mixWithWhite(theme.primary, 0.42)
    : theme.primary;

  const clientDisplay =
    payment.clientName ||
    invoice?.clientSnapshot.company ||
    invoice?.clientSnapshot.name ||
    client?.company ||
    client?.name ||
    'Client';

  const contactName = invoice?.clientSnapshot.name || client?.name;
  const clientEmail = invoice?.clientSnapshot.email || client?.email;
  const clientAddress = invoice?.clientSnapshot.billingAddress || client?.billingAddress;
  const clientTax = invoice?.clientSnapshot.taxNumber || client?.taxNumber;

  const handleDownload = async () => {
    setPdfBusy(true);
    try {
      await generatePaymentReceiptPdf({
        payment,
        businessProfile,
        invoice,
        client,
        colorTheme: effectiveColorTheme,
      });
    } catch (err) {
      pushToast({
        title: 'Unable to export receipt PDF',
        description: extractReadableError(err, 'PDF generation failed.'),
        variant: 'error',
      });
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex flex-col overflow-hidden print-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={`Payment Receipt ${receiptNumber}`}
      >
        {/* Top Action Bar */}
        <div className="no-print px-3.5 py-2.5 sm:px-6 sm:py-3 bg-[var(--card)] border-b border-[var(--line)] text-[var(--ink)] flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label="Close payment receipt preview"
              onClick={onClose}
              className="w-10 h-10 sm:w-8 sm:h-8 grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
            <span className="font-inter-num text-sm font-semibold truncate">{receiptNumber}</span>
            <StatusBadge status="Received" />
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              disabled={pdfBusy}
              onClick={() => void handleDownload()}
              className="flex-1 sm:flex-initial min-h-[38px] sm:min-h-0 justify-center px-4 py-2 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
            >
              {pdfBusy ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
              {pdfBusy ? 'Exporting...' : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[38px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-1.5 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
          </div>
        </div>

        {/* White-Paper A4 Receipt Canvas */}
        <div className="flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-6 md:p-10 bg-[var(--bg)] print-modal-scroll">
          <div className="max-w-[780px] mx-auto overflow-x-auto print:overflow-visible">
            <div className="font-sans bg-white text-slate-900 shadow-sm border border-slate-200 print-only-sheet overflow-hidden">
              {/* Banner */}
              <div
                className="px-4 py-5 sm:px-8 sm:py-7 border-b-4"
                style={{
                  backgroundColor: theme.darkPrimary,
                  color: headerContrastText,
                  borderBottomColor: theme.primary,
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    {resolvedLogoUrl && (
                      <img
                        src={resolvedLogoUrl}
                        alt={businessProfile.businessName}
                        className="w-12 h-12 object-contain rounded bg-white/10 p-1"
                      />
                    )}
                    <div>
                      <h2 className="text-lg font-bold tracking-tight" style={{ color: headerContrastText }}>
                        {businessProfile.businessName}
                      </h2>
                      <p className="text-xs mt-1" style={{ color: headerSubText }}>
                        {[businessProfile.email, businessProfile.phone, businessProfile.website]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {businessProfile.address && (
                        <p className="text-xs whitespace-pre-line mt-1" style={{ color: headerSubText }}>
                          {businessProfile.address}
                        </p>
                      )}
                      {businessProfile.taxNumber && (
                        <p className="text-[11px] mt-1" style={{ color: headerSubText }}>
                          Tax ID: {businessProfile.taxNumber}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <div className="text-xl sm:text-2xl font-extrabold tracking-tight" style={{ color: headerContrastText }}>
                      PAYMENT RECEIPT
                    </div>
                    <div className="font-inter-num text-sm font-semibold mt-1" style={{ color: headerAccentText }}>
                      {receiptNumber}
                    </div>
                    <div className="text-[11px] mt-1" style={{ color: headerSubText }}>
                      Status: Received
                    </div>
                  </div>
                </div>
              </div>

              {/* Body */}
              <div className="p-4 sm:p-8 space-y-5 sm:space-y-6">
                {/* Amount Highlight Card */}
                <div
                  className="border rounded-lg p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 sm:gap-4"
                  style={{ backgroundColor: theme.lightBg, borderColor: theme.border }}
                >
                  <div>
                    <p className="text-[10px] font-bold tracking-wider uppercase" style={{ color: theme.primary }}>
                      Amount Received
                    </p>
                    <p className="font-inter-num text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
                      {formatMoney(payment.amount, payment.currency)}
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-bold tracking-wider text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    PAYMENT RECEIVED
                  </div>
                </div>

                {/* Received From + Receipt Details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-6">
                  <div>
                    <p className="text-[10px] font-bold tracking-wider mb-1.5" style={{ color: theme.secondary }}>
                      RECEIVED FROM
                    </p>
                    <p className="text-sm font-bold text-slate-900">{clientDisplay}</p>
                    {contactName && contactName !== clientDisplay && (
                      <p className="text-xs text-slate-600 mt-0.5">Attn: {contactName}</p>
                    )}
                    {clientAddress && (
                      <p className="text-xs text-slate-600 whitespace-pre-line mt-1">{clientAddress}</p>
                    )}
                    {clientEmail && <p className="text-xs text-slate-600 mt-1 break-all">{clientEmail}</p>}
                    {clientTax && <p className="text-[11px] text-slate-500 mt-1">Tax ID: {clientTax}</p>}
                  </div>

                  <div className="sm:text-right space-y-1.5 text-xs">
                    <p className="text-[10px] font-bold tracking-wider mb-1.5" style={{ color: theme.secondary }}>
                      RECEIPT DETAILS
                    </p>
                    <div className="flex justify-between sm:justify-end gap-4">
                      <span className="text-slate-500">Receipt Number</span>
                      <span className="font-inter-num font-semibold text-slate-900 sm:w-32 text-right">
                        {receiptNumber}
                      </span>
                    </div>
                    <div className="flex justify-between sm:justify-end gap-4">
                      <span className="text-slate-500">Payment Date</span>
                      <span className="font-inter-num font-semibold text-slate-900 sm:w-32 text-right">
                        {payment.paymentDate}
                      </span>
                    </div>
                    <div className="flex justify-between sm:justify-end gap-4">
                      <span className="text-slate-500">Method</span>
                      <span className="font-medium text-slate-900 sm:w-32 text-right">{payment.method}</span>
                    </div>
                    {payment.referenceNumber && (
                      <div className="flex justify-between sm:justify-end gap-4">
                        <span className="text-slate-500">Reference #</span>
                        <span className="font-inter-num font-medium text-slate-900 sm:w-32 text-right">
                          {payment.referenceNumber}
                        </span>
                      </div>
                    )}
                    {payment.invoiceNumber && (
                      <div className="flex justify-between sm:justify-end gap-4">
                        <span className="text-slate-500">Applied to Invoice</span>
                        <span className="font-inter-num font-semibold text-slate-900 sm:w-32 text-right">
                          {payment.invoiceNumber}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Payment Summary Table */}
                <div className="border rounded-lg overflow-x-auto" style={{ borderColor: theme.border }}>
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="text-[10px] font-bold tracking-wider bg-slate-900 text-white" style={{ backgroundColor: theme.tableHeader }}>
                        <th className="py-2.5 px-3">DESCRIPTION</th>
                        <th className="py-2.5 px-3 text-right">METHOD</th>
                        <th className="py-2.5 px-3 text-right">AMOUNT</th>
                      </tr>
                    </thead>
                    <tbody className="text-[12px] text-slate-800">
                      <tr>
                        <td className="py-3 px-3 font-medium text-slate-900">
                          {payment.invoiceNumber
                            ? `Payment received toward Invoice ${payment.invoiceNumber}`
                            : `Payment received from ${clientDisplay}`}
                        </td>
                        <td className="py-3 px-3 text-right text-slate-600">{payment.method}</td>
                        <td className="py-3 px-3 text-right font-inter-num font-semibold text-slate-900">
                          {formatMoney(payment.amount, payment.currency)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {invoice && (
                  <div className="w-full max-w-[280px] ml-auto space-y-1.5 text-[12px] text-slate-600">
                    <div className="flex justify-between">
                      <span>Invoice Total</span>
                      <span className="font-inter-num text-slate-900">
                        {formatMoney(invoice.grandTotal, invoice.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>This Payment</span>
                      <span className="font-inter-num">{formatMoney(payment.amount, payment.currency)}</span>
                    </div>
                    <div
                      className="flex justify-between pt-1 border-t font-bold text-slate-900 text-[13px]"
                      style={{ borderColor: theme.border }}
                    >
                      <span>Remaining Balance</span>
                      <span className="font-inter-num">
                        {formatMoney(invoice.outstandingBalance, invoice.currency)}
                      </span>
                    </div>
                  </div>
                )}

                {/* Notes & Signature */}
                <div
                  className="pt-5 border-t grid grid-cols-1 sm:grid-cols-12 gap-6 text-[11px] text-slate-600"
                  style={{ borderColor: theme.border }}
                >
                  <div className="sm:col-span-8">
                    {payment.notes && (
                      <div>
                        <p className="text-[10px] font-bold tracking-wider text-slate-500 mb-1">NOTES</p>
                        <p className="whitespace-pre-line leading-relaxed">{payment.notes}</p>
                      </div>
                    )}
                  </div>
                  <div className="sm:col-span-4 flex flex-col justify-end items-end">
                    <div className="w-44 text-right pt-6">
                      <div className="border-t border-slate-400 pt-1.5 text-[11px] font-medium text-slate-700">
                        {businessProfile.businessName || 'Authorized Signatory'}
                      </div>
                      <p className="text-[10px] text-slate-400">Authorized Signature</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
