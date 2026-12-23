import { jsPDF } from 'jspdf';
import { formatMoneyPdf } from './currencies';
import {
  calculateLineItem,
  getEffectiveInvoiceStatus,
  getPaymentReceiptNumber,
  isInvoiceTaxEnabled,
  isQuoteDocument,
  toLocalIsoDate,
} from './finance';
import {
  getContrastTextRgb,
  hexToRgb,
  mixHex,
  normalizeTemplateId,
  relativeLuminance,
  resolveInvoiceTheme,
} from './invoiceColors';
import { formatClientName, formatClientPrimaryLabel } from './salutation';
import { getInvoiceQrImageDataUrl, resolveInvoiceUpi, type ResolvedInvoiceUpi } from './upi';
import { resolveAssetToDataUrl } from './storage';
import type {
  BusinessProfile,
  Client,
  CurrencyCode,
  Invoice,
  InvoiceColorTheme,
  InvoiceItem,
  Payment,
} from '../types/models';

const PAGE_W = 210;
const PAGE_H = 297;

function safeText(val?: string): string {
  return (val || '').trim();
}

function addWrappedText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight = 4.6
): number {
  if (!text) return y;
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  doc.text(lines, x, y);
  return y + lines.length * lineHeight;
}

function tryAddImage(
  doc: jsPDF,
  dataUrl: string | undefined,
  x: number,
  y: number,
  maxW: number,
  maxH: number
): boolean {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false;
  const mimeMatch = /^data:(image\/[a-zA-Z0-9+.-]+);/i.exec(dataUrl);
  const mime = mimeMatch?.[1].toLowerCase() ?? '';
  let format: 'PNG' | 'JPEG' | null = null;
  if (mime === 'image/png') {
    format = 'PNG';
  } else if (mime === 'image/jpeg' || mime === 'image/jpg') {
    format = 'JPEG';
  }
  if (!format) return false;
  try {
    doc.addImage(dataUrl, format, x, y, maxW, maxH, undefined, 'FAST');
    return true;
  } catch {
    return false;
  }
}

export async function generateInvoicePdf(invoice: Invoice, itemsOverride?: InvoiceItem[]): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const items = itemsOverride ?? invoice.items ?? [];
  const effectiveStatus = getEffectiveInvoiceStatus(invoice);
  const isQuote = isQuoteDocument(invoice);
  const biz = invoice.businessSnapshot;
  const cli = invoice.clientSnapshot;
  const currency = invoice.currency;
  const tpl = normalizeTemplateId(invoice.templateId);
  const taxEnabled = isInvoiceTaxEnabled(invoice);
  const taxLabel = invoice.taxLabel?.trim() || 'Tax';

  const theme = resolveInvoiceTheme(tpl, invoice.colorTheme, invoice.accentColor);
  const primaryRgb = hexToRgb(theme.primary);
  const darkPrimaryRgb = hexToRgb(theme.darkPrimary);
  const secondaryRgb = hexToRgb(theme.secondary);
  const lightBgRgb = hexToRgb(theme.lightBg);
  const surfaceRgb = hexToRgb(theme.surface);
  const tableHeaderRgb = hexToRgb(theme.tableHeader);
  const tableHeaderTextRgb = getContrastTextRgb(theme.tableHeader);
  const totalHighlightRgb = hexToRgb(theme.totalHighlight);
  const totalHighlightTextRgb = getContrastTextRgb(theme.totalHighlight);
  const borderRgb = hexToRgb(theme.border);

  const headerContrastRgb = getContrastTextRgb(theme.darkPrimary);
  const headerIsDark = relativeLuminance(theme.darkPrimary) <= 0.42;
  const headerSubRgb: [number, number, number] = headerIsDark ? [203, 213, 225] : [82, 91, 86];
  const headerAccentRgb = hexToRgb(
    headerIsDark
      ? relativeLuminance(theme.secondary) > 0.36
        ? theme.secondary
        : mixHex(theme.primary, '#FFFFFF', 0.42)
      : theme.primary
  );

  const totalIsDark = relativeLuminance(theme.totalHighlight) <= 0.42;
  const totalAmountRgb = hexToRgb(
    totalIsDark
      ? relativeLuminance(theme.secondary) > 0.36
        ? theme.secondary
        : '#FFFFFF'
      : theme.darkPrimary
  );

  const upiResolution: ResolvedInvoiceUpi = isQuote
    ? { state: 'hidden', upiId: '', payeeName: '', qrMode: 'dynamic', upiUri: '', payableAmount: 0 }
    : resolveInvoiceUpi(invoice);
  const [upiQrDataUrl, resolvedBizLogoDataUrl] = await Promise.all([
    isQuote ? Promise.resolve(null) : getInvoiceQrImageDataUrl(upiResolution),
    resolveAssetToDataUrl(biz.logoDataUrl),
  ]);

  const drawGradientRect = (
    gx: number,
    gy: number,
    gw: number,
    gh: number,
    stops: [[number, number, number], [number, number, number], [number, number, number]],
    steps = 44
  ) => {
    const sliceW = gw / steps;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const [c1, c2, localT] =
        t < 0.5 ? [stops[0], stops[1], t * 2] : [stops[1], stops[2], (t - 0.5) * 2];
      const r = Math.round(c1[0] + (c2[0] - c1[0]) * localT);
      const g = Math.round(c1[1] + (c2[1] - c1[1]) * localT);
      const b = Math.round(c1[2] + (c2[2] - c1[2]) * localT);
      doc.setFillColor(r, g, b);
      doc.rect(gx + i * sliceW, gy, sliceW + 0.35, gh, 'F');
    }
  };

  const margin = 16;
  const contentRight = PAGE_W - 16;
  const contentW = contentRight - margin;
  const customFields = (invoice.customFields || []).filter((cf) => cf.label.trim() && cf.value.trim());

  if (tpl === 'editorial-split') {
    // Upper light editorial canvas
    doc.setFillColor(243, 244, 244);
    doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

    doc.setDrawColor(95, 102, 99);
    doc.setLineWidth(0.35);
    doc.line(margin, 15, contentRight, 15);

    // Top-left Invoice To / Client
    let ly = 22;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(isQuote ? 'Quote For' : 'Invoice To', margin, ly);
    ly += 6.5;
    doc.setFontSize(16);
    doc.setTextColor(15, 23, 42);
    doc.text(safeText(formatClientPrimaryLabel(cli)), margin, ly);
    ly += 5;
    doc.setFontSize(8.2);
    doc.setTextColor(82, 91, 86);
    if (cli.company && cli.name) {
      doc.text(`Attn: ${formatClientName(cli.name, cli.salutation)}`, margin, ly);
      ly += 4;
    }
    const clientMeta = [cli.phone, cli.email, cli.billingAddress?.replace(/\n/g, ', ')]
      .filter(Boolean)
      .join('  ·  ');
    if (clientMeta) {
      ly = addWrappedText(doc, clientMeta, margin, ly, 108, 3.8);
    }

    // Top-right Invoice No & Date
    let ry = 22;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`No. ${isQuote ? 'Quote' : 'Invoice'}:`, contentRight, ry, { align: 'right' });
    ry += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    doc.text(invoice.invoiceNumber, contentRight, ry, { align: 'right' });
    ry += 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Date:', contentRight, ry, { align: 'right' });
    ry += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    doc.text(invoice.issueDate, contentRight, ry, { align: 'right' });
    ry += 4.5;
    doc.setFontSize(8);
    doc.text(`${isQuote ? 'Valid' : 'Due'}: ${invoice.dueDate}`, contentRight, ry, { align: 'right' });

    let y = Math.max(ly, ry) + 5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
    doc.text('+', margin, y + 1.2);
    doc.setDrawColor(95, 102, 99);
    doc.setLineWidth(0.35);
    doc.line(margin + 5, y, contentRight, y);
    y += 8;

    // Middle Hero: Bold Invoice Title left + Business Pill & Contact Box right
    const heroStartY = y;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(34);
    doc.setTextColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
    doc.text(isQuote ? 'Quote' : 'Invoice', margin, y + 8);
    y += 14;

    // Geometric corner bracket below title
    doc.setDrawColor(95, 102, 99);
    doc.setLineWidth(0.35);
    doc.line(margin, y, margin + 88, y);
    doc.line(margin + 88, y, margin + 88, y + 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    const subSummary = [
      biz.taxNumber ? `Tax ID: ${biz.taxNumber}` : '',
      invoice.paymentTerms ? `Terms: ${invoice.paymentTerms}` : '',
      `Status: ${effectiveStatus}`,
    ]
      .filter(Boolean)
      .join(' · ');
    addWrappedText(doc, subSummary, margin, y + 4.8, 84, 3.8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
    doc.text('+', margin + 78, y + 12.2);
    y += 16;

    if (invoice.terms) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text('TERM & CONDITIONS', margin, y);
      y += 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      y = addWrappedText(doc, invoice.terms, margin, y, 96, 3.6) + 2.5;
    }
    if (invoice.notes) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text('NOTES', margin, y);
      y += 3.8;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      y = addWrappedText(doc, invoice.notes, margin, y, 96, 3.6) + 2.5;
    }
    if (invoice.paymentInstructions) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text('PAYMENT DETAILS', margin, y);
      y += 3.8;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      y = addWrappedText(doc, invoice.paymentInstructions, margin, y, 96, 3.6) + 2.5;
    }
    if (upiResolution.state === 'qr' && upiQrDataUrl) {
      tryAddImage(doc, upiQrDataUrl, margin, y + 1, 18, 18);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text('SCAN TO PAY (UPI)', margin + 21, y + 6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      if (upiResolution.upiId) doc.text(upiResolution.upiId, margin + 21, y + 10.5);
      doc.text(`Ref: ${invoice.invoiceNumber}`, margin + 21, y + 15);
      y += 22;
    }

    // Right Business Pill & Find Us Card
    const pillW = 66;
    const pillX = contentRight - pillW;
    doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
    doc.roundedRect(pillX, heroStartY, pillW, 11, 5.5, 5.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
    doc.text(safeText(biz.businessName).toUpperCase().slice(0, 24), pillX + 5, heroStartY + 6.8);
    doc.setFillColor(255, 255, 255);
    doc.circle(contentRight - 5.5, heroStartY + 5.5, 4, 'F');
    if (resolvedBizLogoDataUrl) {
      tryAddImage(doc, resolvedBizLogoDataUrl, contentRight - 8.5, heroStartY + 2.5, 6, 6);
    }

    const boxY = heroStartY + 16;
    const boxLines = [biz.phone, biz.email, biz.website, biz.address?.replace(/\n/g, ', ')].filter(
      Boolean
    ) as string[];
    const boxH = Math.max(28, 14 + boxLines.length * 5.2);
    doc.setDrawColor(82, 91, 86);
    doc.setLineWidth(0.35);
    doc.rect(pillX, boxY, pillW, boxH);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text('FIND US FOR MORE', pillX + 4, boxY + 6);
    doc.text('INFORMATION', pillX + 4, boxY + 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(51, 65, 85);
    let bly = boxY + 15.5;
    for (const line of boxLines) {
      doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
      doc.circle(pillX + 5.5, bly - 1, 1.3, 'F');
      doc.text(line, pillX + 9, bly, { maxWidth: pillW - 12 });
      bly += 5;
    }

    // Dark Lower Half Ledger
    const darkStartY = Math.max(y + 4, boxY + boxH + 8, 152);
    doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
    doc.rect(0, darkStartY, PAGE_W, PAGE_H - darkStartY, 'F');

    let dy = darkStartY + 11;
    const drawDarkTableHeader = (hy: number) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
      doc.text('ITEM DESCRIPTION', margin, hy);
      if (taxEnabled) {
        doc.text('UNIT PRICE', contentRight - 84, hy, { align: 'right' });
        doc.text('QUANTITY', contentRight - 56, hy, { align: 'right' });
        doc.text(taxLabel.toUpperCase(), contentRight - 30, hy, { align: 'right' });
      } else {
        doc.text('UNIT PRICE', contentRight - 66, hy, { align: 'right' });
        doc.text('QUANTITY', contentRight - 36, hy, { align: 'right' });
      }
      doc.text('AMOUNT', contentRight, hy, { align: 'right' });
      doc.setDrawColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
      doc.setLineWidth(0.2);
      doc.line(margin, hy + 3, contentRight, hy + 3);
      return hy + 9;
    };

    dy = drawDarkTableHeader(dy);
    items.forEach((item) => {
      const descLines = doc.splitTextToSize(item.description || 'Line item', taxEnabled ? 72 : 88) as string[];
      const rowH = Math.max(8, descLines.length * 4.2 + 3.5);
      if (dy + rowH > PAGE_H - 36) {
        doc.addPage();
        doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
        doc.rect(0, 0, PAGE_W, PAGE_H, 'F');
        dy = drawDarkTableHeader(18);
      }
      const breakdown = calculateLineItem(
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
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
      doc.text(descLines, margin, dy);
      doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
      doc.text(formatMoneyPdf(item.unitPrice, currency), taxEnabled ? contentRight - 84 : contentRight - 66, dy, {
        align: 'right',
      });
      doc.text(
        `${String(item.quantity).padStart(2, '0')}${item.unit ? ` ${item.unit}` : ''}`,
        taxEnabled ? contentRight - 56 : contentRight - 36,
        dy,
        { align: 'right' }
      );
      if (taxEnabled) {
        doc.text(effTax > 0 ? `${effTax}%` : '—', contentRight - 30, dy, { align: 'right' });
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
      doc.text(formatMoneyPdf(breakdown.lineTotal, currency), contentRight, dy, { align: 'right' });

      doc.setDrawColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
      doc.setLineWidth(0.15);
      doc.line(margin, dy + rowH - 3.2, contentRight, dy + rowH - 3.2);
      dy += rowH;
    });

    if (dy > PAGE_H - 36) {
      doc.addPage();
      doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
      doc.rect(0, 0, PAGE_W, PAGE_H, 'F');
      dy = 22;
    }

    dy += 8;
    // Left summary notes (discounts / taxes / paid / signature)
    let sy = dy;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
    if (invoice.totalDiscounts > 0) {
      doc.text(`Discounts: -${formatMoneyPdf(invoice.totalDiscounts, currency)}`, margin, sy);
      sy += 4.2;
    }
    if (taxEnabled && invoice.totalTaxes > 0) {
      doc.text(`${taxLabel}: ${formatMoneyPdf(invoice.totalTaxes, currency)}`, margin, sy);
      sy += 4.2;
    }
    if (!isQuote && invoice.amountPaid > 0) {
      doc.text(`Paid: -${formatMoneyPdf(invoice.amountPaid, currency)}`, margin, sy);
      sy += 4.2;
    }
    if (invoice.signatureName) {
      doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
      doc.text(`Authorized: ${invoice.signatureName}`, margin, sy + 1);
    }

    // Two-tone pill total bar
    const totalPillVal = isQuote
      ? invoice.grandTotal
      : invoice.amountPaid > 0
        ? invoice.outstandingBalance
        : invoice.grandTotal;
    const totalPillLabel = isQuote ? 'TOTAL' : invoice.amountPaid > 0 ? 'BALANCE' : 'TOTAL';
    const subPillText = `SUB TOTAL: ${formatMoneyPdf(invoice.subtotal, currency)}`;
    const totPillText = `${totalPillLabel}: ${formatMoneyPdf(totalPillVal, currency)}`;
    const pillTotalW = 92;
    const pillHalfW = 46;
    const tpX = contentRight - pillTotalW;
    doc.setDrawColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
    doc.setLineWidth(0.35);
    doc.roundedRect(tpX, dy - 4.5, pillTotalW, 9.5, 4.7, 4.7, 'D');
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(tpX + pillHalfW, dy - 4.5, pillHalfW, 9.5, 4.7, 4.7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
    doc.text(subPillText, tpX + pillHalfW / 2, dy + 1.5, { align: 'center' });
    doc.setTextColor(15, 23, 42);
    doc.text(totPillText, tpX + pillHalfW + pillHalfW / 2, dy + 1.5, { align: 'center' });
  } else if (tpl === 'gradient-studio') {
    const gradStops: [[number, number, number], [number, number, number], [number, number, number]] = [
      darkPrimaryRgb,
      primaryRgb,
      secondaryRgb,
    ];
    const drawBanner = (isCont: boolean) => {
      const h = isCont ? 20 : 80;
      drawGradientRect(0, 0, PAGE_W, h, gradStops, 54);
      doc.setTextColor(255, 255, 255);
      if (isCont) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.text(
          `${biz.businessName} — ${isQuote ? 'QUOTE' : 'INVOICE'} #${invoice.invoiceNumber} (Continued)`,
          margin,
          12.5
        );
      } else {
        let bx = margin;
        if (tryAddImage(doc, resolvedBizLogoDataUrl, margin, 12, 12, 12)) {
          bx += 15;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.text(safeText(biz.businessName).toUpperCase(), bx, 17);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.text((biz.website || biz.country || 'STUDIO BILLING').toUpperCase(), bx, 21.5);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(26);
        doc.text(isQuote ? 'QUOTE' : 'INVOICE', margin, 44);
        doc.setFontSize(10);
        doc.text(`# ${invoice.invoiceNumber}  ·  ${effectiveStatus}`, margin, 51);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.text(`${biz.businessName}, ${invoice.issueDate}`, margin, 62);

        // Right metadata stack inside gradient banner
        const rx = 112;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.8);
        doc.text('Date Information', rx, 15);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(`${invoice.issueDate}  ·  ${isQuote ? 'Valid' : 'Due'}: ${invoice.dueDate}`, rx, 19.5);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.8);
        doc.text(isQuote ? 'Quote Number' : 'Invoice Number', rx, 27);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(invoice.invoiceNumber, rx, 31.5);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.8);
        doc.text(isQuote ? 'PREPARED FOR:' : 'INVOICE TO:', rx, 39);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        let cdy = 43.5;
        doc.text(safeText(formatClientPrimaryLabel(cli)), rx, cdy);
        cdy += 4;
        if (cli.company && cli.name) {
          doc.text(`Attn: ${formatClientName(cli.name, cli.salutation)}`, rx, cdy);
          cdy += 3.8;
        }
        if (cli.billingAddress) {
          cdy = addWrappedText(doc, cli.billingAddress.replace(/\n/g, ', '), rx, cdy, 82, 3.6);
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        const dueAmt = isQuote ? invoice.grandTotal : invoice.outstandingBalance;
        doc.text(
          `${isQuote ? 'Quoted Total' : 'Total Due'}: ${currency} ${formatMoneyPdf(dueAmt, currency)}`,
          rx,
          Math.max(cdy + 2, 62)
        );
      }
    };

    drawBanner(false);
    // Overlapping rounded white card header
    let y = 70;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin - 3, y, contentW + 6, 18, 4, 4, 'F');
    y += 5;

    const drawPillHeader = (hy: number) => {
      doc.setFillColor(lightBgRgb[0], lightBgRgb[1], lightBgRgb[2]);
      doc.roundedRect(margin, hy, contentW, 9, 2, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 23, 42);
      doc.text('NO.', margin + 4, hy + 6);
      doc.text('Item Description', margin + 18, hy + 6);
      if (taxEnabled) {
        doc.text('Price', contentRight - 82, hy + 6, { align: 'right' });
        doc.text('Qty.', contentRight - 54, hy + 6, { align: 'right' });
        doc.text(taxLabel, contentRight - 30, hy + 6, { align: 'right' });
      } else {
        doc.text('Price', contentRight - 64, hy + 6, { align: 'right' });
        doc.text('Qty.', contentRight - 38, hy + 6, { align: 'right' });
      }
      doc.text('Total', contentRight - 4, hy + 6, { align: 'right' });
      return hy + 12;
    };

    y = drawPillHeader(y);
    items.forEach((item, idx) => {
      const descLines = doc.splitTextToSize(item.description || 'Service item', taxEnabled ? 66 : 78) as string[];
      const rowH = Math.max(9.5, descLines.length * 4.2 + 4.5);
      if (y + rowH > PAGE_H - 36) {
        doc.addPage();
        drawBanner(true);
        y = drawPillHeader(26);
      }
      if (idx % 2 === 1) {
        doc.setFillColor(surfaceRgb[0], surfaceRgb[1], surfaceRgb[2]);
        doc.roundedRect(margin, y - 3.5, contentW, rowH, 2, 2, 'F');
      }
      const breakdown = calculateLineItem(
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
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.6);
      doc.setTextColor(100, 116, 139);
      doc.text(`${String(idx + 1).padStart(2, '0')}.`, margin + 4, y + 1.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(descLines, margin + 18, y + 1.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(formatMoneyPdf(item.unitPrice, currency), taxEnabled ? contentRight - 82 : contentRight - 64, y + 1.5, {
        align: 'right',
      });
      doc.text(
        `${item.quantity}${item.unit ? ` ${item.unit}` : ''}`,
        taxEnabled ? contentRight - 54 : contentRight - 38,
        y + 1.5,
        { align: 'right' }
      );
      if (taxEnabled) {
        doc.text(effTax > 0 ? `${effTax}%` : '—', contentRight - 30, y + 1.5, { align: 'right' });
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(formatMoneyPdf(breakdown.lineTotal, currency), contentRight - 4, y + 1.5, { align: 'right' });
      y += rowH + 1.5;
    });

    if (y + 58 > PAGE_H - 22) {
      doc.addPage();
      drawBanner(true);
      y = 28;
    }

    y += 8;
    const footerStartY = y;
    // Left column: Thank you, Contact, Payment Method, Terms, UPI QR
    let ly = footerStartY;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Thank you for your business', margin, ly);
    ly += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    const bizLine = [biz.phone, biz.email].filter(Boolean).join('   ·   ');
    if (bizLine) {
      doc.text(bizLine, margin, ly);
      ly += 6;
    }
    if (invoice.paymentInstructions) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text('PAYMENT METHOD', margin, ly);
      ly += 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      ly = addWrappedText(doc, invoice.paymentInstructions, margin, ly, 92, 3.8) + 3.5;
    }
    if (upiResolution.state === 'qr' && upiQrDataUrl) {
      tryAddImage(doc, upiQrDataUrl, margin, ly, 20, 20);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.text('SCAN TO PAY', margin + 23, ly + 6);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      if (upiResolution.upiId) doc.text(upiResolution.upiId, margin + 23, ly + 11);
      doc.text(`Ref: ${invoice.invoiceNumber}`, margin + 23, ly + 15.5);
      ly += 24;
    }
    if (invoice.terms) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text('TERMS & CONDITIONS', margin, ly);
      ly += 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      ly = addWrappedText(doc, invoice.terms, margin, ly, 92, 3.6) + 2;
    }

    // Right column: Sub total, Tax, Gradient Total pill & Signature
    let ry = footerStartY;
    const tLeft = contentRight - 72;
    const drawGradRow = (label: string, val: string) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(71, 85, 105);
      doc.text(label, tLeft, ry);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(val, contentRight - 2, ry, { align: 'right' });
      ry += 5.5;
    };
    drawGradRow('Sub total', formatMoneyPdf(invoice.subtotal, currency));
    if (invoice.totalDiscounts > 0) {
      drawGradRow('Discounts', `-${formatMoneyPdf(invoice.totalDiscounts, currency)}`);
    }
    if (taxEnabled && invoice.totalTaxes > 0) {
      drawGradRow(
        `${taxLabel}${invoice.invoiceTaxRate > 0 ? ` (${invoice.invoiceTaxRate}%)` : ''}`,
        formatMoneyPdf(invoice.totalTaxes, currency)
      );
    }
    if (invoice.additionalCharges > 0) {
      drawGradRow('Charges', formatMoneyPdf(invoice.additionalCharges, currency));
    }
    ry += 2;
    drawGradientRect(tLeft - 3, ry - 4.5, 75, 10, gradStops, 32);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text(isQuote ? 'Quoted Total' : 'Total', tLeft + 1, ry + 2);
    doc.text(formatMoneyPdf(invoice.grandTotal, currency), contentRight - 3, ry + 2, { align: 'right' });
    ry += 12;

    if (!isQuote && invoice.amountPaid > 0) {
      drawGradRow('Amount Paid', `-${formatMoneyPdf(invoice.amountPaid, currency)}`);
      drawGradRow('Balance Due', formatMoneyPdf(invoice.outstandingBalance, currency));
    }
    if (invoice.signatureName) {
      ry += 10;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(invoice.signatureName, contentRight, ry, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text('Authorized Signature', contentRight, ry + 4, { align: 'right' });
      doc.setDrawColor(148, 163, 184);
      doc.line(contentRight - 42, ry + 7, contentRight, ry + 7);
    }
  } else if (tpl === 'framed-qr') {
    const drawFrameChrome = () => {
      doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
      doc.rect(0, 0, PAGE_W, PAGE_H, 'F');
      doc.setFillColor(243, 244, 246);
      doc.rect(6, 6, PAGE_W - 12, PAGE_H - 12, 'F');
    };
    drawFrameChrome();

    const innerMargin = 16;
    const innerRight = PAGE_W - 16;
    const innerW = innerRight - innerMargin;

    // Left dark vertical card + top white QR square
    const leftColW = 66;
    doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
    doc.rect(innerMargin, 30, leftColW, 74, 'F');

    const qrBoxSize = 28;
    const qrBoxX = innerMargin + (leftColW - qrBoxSize) / 2;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
    doc.rect(qrBoxX, 14, qrBoxSize, qrBoxSize, 'FD');

    if (!isQuote && upiResolution.state === 'qr' && upiQrDataUrl) {
      tryAddImage(doc, upiQrDataUrl, qrBoxX + 1.5, 15.5, qrBoxSize - 3, qrBoxSize - 3);
    } else if (!isQuote && upiResolution.state === 'paid') {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(4, 120, 87);
      doc.text('PAID', qrBoxX + qrBoxSize / 2, 29, { align: 'center' });
    } else if (resolvedBizLogoDataUrl) {
      tryAddImage(doc, resolvedBizLogoDataUrl, qrBoxX + 3, 17, qrBoxSize - 6, qrBoxSize - 6);
    } else {
      doc.setDrawColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
      doc.setLineWidth(0.6);
      doc.rect(qrBoxX + 6, 18.5, 16, 16);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
      doc.text(invoice.invoiceNumber, qrBoxX + qrBoxSize / 2, 39.5, { align: 'center' });
    }

    let lcy = 49;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
    doc.text('Date :', innerMargin + 6, lcy);
    lcy += 4.2;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
    doc.text(invoice.issueDate, innerMargin + 6, lcy);
    lcy += 6;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
    doc.text(isQuote ? 'Valid Until :' : 'Due Date :', innerMargin + 6, lcy);
    lcy += 4.2;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
    doc.text(invoice.dueDate, innerMargin + 6, lcy);
    lcy += 5;
    doc.setDrawColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
    doc.setLineWidth(0.25);
    doc.line(innerMargin + 6, lcy, innerMargin + 15, lcy);
    lcy += 6;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
    doc.text(isQuote ? 'Prepared For' : 'To', innerMargin + 6, lcy);
    lcy += 4.5;
    doc.text(safeText(formatClientPrimaryLabel(cli)), innerMargin + 6, lcy, { maxWidth: leftColW - 12 });
    lcy += 4.5;
    if (cli.company && cli.name) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
      doc.text(`Attn: ${formatClientName(cli.name, cli.salutation)}`, innerMargin + 6, lcy, { maxWidth: leftColW - 12 });
      lcy += 3.8;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
    const cliLines = [cli.phone, cli.email, cli.billingAddress?.replace(/\n/g, ', ')].filter(Boolean);
    for (const cl of cliLines) {
      lcy = addWrappedText(doc, cl as string, innerMargin + 6, lcy, leftColW - 12, 3.6);
    }

    // Right column: Brand, Huge INVOICE, White Metadata Card, Payment Method
    const rightColX = innerMargin + leftColW + 10;
    const rightColW = innerRight - rightColX;
    let rbx = rightColX;
    if (tryAddImage(doc, resolvedBizLogoDataUrl, rightColX, 15, 9, 9)) {
      rbx += 12;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(safeText(biz.businessName), rbx, 19);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(biz.website || biz.country || 'Invoice & Billing Summary', rbx, 23.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(29);
    doc.setTextColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
    doc.text(isQuote ? 'QUOTE' : 'INVOICE', rightColX, 41);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`Document Payment Information  ·  ${effectiveStatus}`, rightColX, 47);

    // White Metadata Box
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
    doc.rect(rightColX, 53, rightColW, 18, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(invoice.referenceNumber ? 'Reference No:' : 'Payment Terms:', rightColX + 5, 59.5);
    doc.text(isQuote ? 'Quote No:' : 'Invoice No:', rightColX + rightColW / 2 + 4, 59.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(invoice.referenceNumber || invoice.paymentTerms || 'Net 15', rightColX + 5, 65.5);
    doc.text(`#${invoice.invoiceNumber}`, rightColX + rightColW / 2 + 4, 65.5);

    // Payment Method row
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Payment', rightColX, 81);
    doc.text('Method', rightColX, 85);
    doc.setDrawColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
    doc.setLineWidth(0.5);
    doc.line(rightColX, 88, rightColX + 8, 88);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    const pmInfo = [
      invoice.paymentInstructions,
      !isQuote && upiResolution.state === 'qr' && upiResolution.upiId ? `UPI: ${upiResolution.upiId}` : '',
    ]
      .filter(Boolean)
      .join('\n') || `${biz.businessName} · ${currency}`;
    addWrappedText(doc, pmInfo, rightColX + 26, 81, rightColW - 26, 3.8);

    // White card with Dark Header Bar
    let y = 114;
    const drawFramedHeader = (hy: number) => {
      doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
      doc.rect(innerMargin, hy, innerW, 9.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
      doc.text('Item Description', innerMargin + 5, hy + 6.2);
      if (taxEnabled) {
        doc.text('Rate', innerRight - 82, hy + 6.2, { align: 'right' });
        doc.text('Unit / Qty', innerRight - 54, hy + 6.2, { align: 'right' });
        doc.text(taxLabel, innerRight - 30, hy + 6.2, { align: 'right' });
      } else {
        doc.text('Rate', innerRight - 64, hy + 6.2, { align: 'right' });
        doc.text('Unit / Qty', innerRight - 38, hy + 6.2, { align: 'right' });
      }
      doc.text('Subtotal', innerRight - 5, hy + 6.2, { align: 'right' });
      return hy + 13;
    };

    const tableTopY = y;
    // White backdrop for item card (we draw individual white stripes under rows)
    y = drawFramedHeader(y);

    items.forEach((item) => {
      const descLines = doc.splitTextToSize(item.description || 'Service item', taxEnabled ? 68 : 82) as string[];
      const rowH = Math.max(8.5, descLines.length * 4.2 + 4);
      if (y + rowH > PAGE_H - 42) {
        doc.addPage();
        drawFrameChrome();
        y = drawFramedHeader(16);
      }
      doc.setFillColor(255, 255, 255);
      doc.rect(innerMargin, y - 3.5, innerW, rowH, 'F');
      const breakdown = calculateLineItem(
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
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(15, 23, 42);
      doc.text(descLines, innerMargin + 5, y + 1);
      doc.setTextColor(71, 85, 105);
      doc.text(formatMoneyPdf(item.unitPrice, currency), taxEnabled ? innerRight - 82 : innerRight - 64, y + 1, {
        align: 'right',
      });
      doc.text(
        `${item.quantity}${item.unit ? ` ${item.unit}` : ''}`,
        taxEnabled ? innerRight - 54 : innerRight - 38,
        y + 1,
        { align: 'right' }
      );
      if (taxEnabled) {
        doc.text(effTax > 0 ? `${effTax}%` : '—', innerRight - 30, y + 1, { align: 'right' });
      }
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(formatMoneyPdf(breakdown.lineTotal, currency), innerRight - 5, y + 1, { align: 'right' });
      doc.setDrawColor(236, 239, 243);
      doc.setLineWidth(0.2);
      doc.line(innerMargin, y + rowH - 3.5, innerRight, y + rowH - 3.5);
      y += rowH;
    });

    // Totals box inside white card
    const summaryH = 28 + (invoice.totalDiscounts > 0 ? 5 : 0) + (taxEnabled && invoice.totalTaxes > 0 ? 5 : 0) + (invoice.amountPaid > 0 ? 10 : 0);
    if (y + summaryH > PAGE_H - 36) {
      doc.addPage();
      drawFrameChrome();
      y = 18;
    }
    doc.setFillColor(255, 255, 255);
    doc.rect(innerMargin, y - 3, innerW, summaryH, 'F');
    doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
    doc.line(innerMargin + 5, y, innerRight - 5, y);
    y += 6;
    const tLeft = innerRight - 68;
    const drawCardSum = (label: string, val: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(bold ? 9.5 : 8.6);
      doc.setTextColor(15, 23, 42);
      doc.text(label, tLeft, y);
      doc.text(val, innerRight - 5, y, { align: 'right' });
      y += 5.2;
    };
    drawCardSum('Subtotal', formatMoneyPdf(invoice.subtotal, currency), true);
    if (invoice.totalDiscounts > 0) {
      drawCardSum('Discounts', `-${formatMoneyPdf(invoice.totalDiscounts, currency)}`);
    }
    if (taxEnabled && invoice.totalTaxes > 0) {
      drawCardSum(
        `${taxLabel}${invoice.invoiceTaxRate > 0 ? ` (${invoice.invoiceTaxRate}%)` : ''}`,
        formatMoneyPdf(invoice.totalTaxes, currency)
      );
    }
    if (invoice.additionalCharges > 0) {
      drawCardSum('Charges', formatMoneyPdf(invoice.additionalCharges, currency));
    }
    drawCardSum(isQuote ? 'Quoted Total' : 'Total', formatMoneyPdf(invoice.grandTotal, currency), true);
    if (!isQuote && invoice.amountPaid > 0) {
      drawCardSum('Amount Paid', `-${formatMoneyPdf(invoice.amountPaid, currency)}`);
      drawCardSum('Balance Due', formatMoneyPdf(invoice.outstandingBalance, currency), true);
    }

    // Silence unused var warning for tableTopY
    void tableTopY;

    // Bottom footer: Notes/Terms left + Icon-badged Business Contacts right
    const fy = Math.min(Math.max(y + 10, 224), PAGE_H - 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    let ny = fy;
    if (invoice.notes) {
      ny = addWrappedText(doc, invoice.notes, innerMargin, ny, 92, 3.8) + 2;
    }
    if (invoice.terms) {
      addWrappedText(doc, invoice.terms, innerMargin, ny, 92, 3.6);
    }

    let cy = fy;
    if (biz.email) {
      doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
      doc.rect(innerRight - 70, cy - 3, 4.5, 4.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      doc.text('E-mail', innerRight - 63, cy);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(biz.email, innerRight - 63, cy + 3.8, { maxWidth: 62 });
      cy += 11;
    }
    if (biz.address || biz.phone) {
      doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
      doc.rect(innerRight - 70, cy - 3, 4.5, 4.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      doc.text(biz.address ? 'Address' : 'Phone', innerRight - 63, cy);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      addWrappedText(doc, biz.address || biz.phone || '', innerRight - 63, cy + 3.8, 62, 3.5);
    }
  } else {
    // Templates 01, 02, 03
    const drawTemplateChrome = (isContinuation: boolean) => {
      if (tpl === 'bold-statement') {
        doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
        doc.rect(0, 0, PAGE_W, isContinuation ? 18 : 46, 'F');
        doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.rect(0, isContinuation ? 18 : 46, PAGE_W, 1.2, 'F');

        doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
        if (isContinuation) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.text(
            `${biz.businessName} — ${isQuote ? 'QUOTE' : 'INVOICE'} ${invoice.invoiceNumber} (Continued)`,
            margin,
            11.5
          );
        } else {
          let leftX = margin;
          if (tryAddImage(doc, resolvedBizLogoDataUrl, margin, 10, 14, 14)) {
            leftX += 18;
          }
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(14);
          doc.text(safeText(biz.businessName) || 'Business', leftX, 16);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
          const subLine = [biz.email, biz.phone, biz.website].filter(Boolean).join('  ·  ');
          if (subLine) doc.text(subLine, leftX, 22);
          if (biz.address) {
            doc.text(biz.address.replace(/\n/g, ', '), leftX, 27.5, { maxWidth: 95 });
          }
          if (biz.taxNumber) {
            doc.text(`Tax ID: ${biz.taxNumber}`, leftX, 37.5);
          }

          doc.setTextColor(headerContrastRgb[0], headerContrastRgb[1], headerContrastRgb[2]);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(26);
          doc.text(isQuote ? 'QUOTE' : 'INVOICE', contentRight, 20, { align: 'right' });
          doc.setFontSize(10.5);
          doc.setTextColor(headerAccentRgb[0], headerAccentRgb[1], headerAccentRgb[2]);
          doc.text(invoice.invoiceNumber, contentRight, 28, { align: 'right' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
          doc.text(`Status: ${effectiveStatus.toUpperCase()}`, contentRight, 34.5, { align: 'right' });
        }
      } else if (tpl === 'minimal-editorial') {
        if (isContinuation) {
          doc.setFont('times', 'italic');
          doc.setFontSize(10);
          doc.setTextColor(100, 116, 139);
          doc.text(`${isQuote ? 'Quote' : 'Invoice'} ${invoice.invoiceNumber} — Continued`, margin, 14);
          doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
          doc.setLineWidth(0.3);
          doc.line(margin, 17, contentRight, 17);
        } else {
          doc.setFont('times', 'normal');
          doc.setFontSize(28);
          doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
          doc.text(isQuote ? 'Quote' : 'Invoice', margin, 24);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.setTextColor(100, 116, 139);
          doc.text(`NO. ${invoice.invoiceNumber}`, margin, 31);

          let rightY = 17;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.setTextColor(15, 23, 42);
          doc.text(safeText(biz.businessName), contentRight, rightY, { align: 'right' });
          rightY += 4.8;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(100, 116, 139);
          if (biz.address) {
            for (const line of biz.address.split('\n')) {
              doc.text(line, contentRight, rightY, { align: 'right' });
              rightY += 4.2;
            }
          }
          if (biz.email) {
            doc.text(biz.email, contentRight, rightY, { align: 'right' });
            rightY += 4.2;
          }
          if (biz.taxNumber) {
            doc.text(`Tax ID: ${biz.taxNumber}`, contentRight, rightY, { align: 'right' });
          }

          doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
          doc.setLineWidth(0.35);
          doc.line(margin, 40, contentRight, 40);
        }
      } else {
        // modern-card
        doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.rect(0, 0, PAGE_W, 4, 'F');
        if (isContinuation) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(15, 23, 42);
          doc.text(`${biz.businessName} · ${invoice.invoiceNumber} (Continued)`, margin, 14);
        } else {
          let leftX = margin;
          if (tryAddImage(doc, resolvedBizLogoDataUrl, margin, 12, 12, 12)) {
            leftX += 15;
          }
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(14);
          doc.setTextColor(15, 23, 42);
          doc.text(safeText(biz.businessName), leftX, 17);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(71, 85, 105);
          doc.text([biz.email, biz.phone].filter(Boolean).join(' · '), leftX, 22.5);

          doc.setFillColor(lightBgRgb[0], lightBgRgb[1], lightBgRgb[2]);
          doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
          doc.roundedRect(contentRight - 56, 11, 56, 18, 2, 2, 'FD');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
          doc.text(isQuote ? 'QUOTE' : 'INVOICE', contentRight - 51, 16.5);
          doc.setFontSize(12);
          doc.setTextColor(15, 23, 42);
          doc.text(invoice.invoiceNumber, contentRight - 51, 23.5);
        }
      }
    };

    drawTemplateChrome(false);

    // Billing & Meta Section
    let y = tpl === 'bold-statement' ? 56 : tpl === 'minimal-editorial' ? 48 : 36;

    if (tpl === 'modern-card') {
      const cardW = (contentW - 6) / 2;
      doc.setFillColor(surfaceRgb[0], surfaceRgb[1], surfaceRgb[2]);
      doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
      doc.roundedRect(margin, y, cardW, 34, 2, 2, 'FD');
      doc.roundedRect(margin + cardW + 6, y, cardW, 34, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(secondaryRgb[0], secondaryRgb[1], secondaryRgb[2]);
      doc.text(isQuote ? 'PREPARED FOR' : 'BILLED TO', margin + 4, y + 6);
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(safeText(formatClientPrimaryLabel(cli)), margin + 4, y + 12);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      let cy = y + 16.5;
      if (cli.company && cli.name) {
        doc.text(`Attn: ${formatClientName(cli.name, cli.salutation)}`, margin + 4, cy);
        cy += 4.2;
      }
      if (cli.billingAddress) {
        cy = addWrappedText(doc, cli.billingAddress, margin + 4, cy, cardW - 8, 4);
      }
      if (cli.email) doc.text(cli.email, margin + 4, cy);

      const mx = margin + cardW + 10;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(secondaryRgb[0], secondaryRgb[1], secondaryRgb[2]);
      doc.text(isQuote ? 'QUOTE DETAILS' : 'INVOICE DETAILS', mx, y + 6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      const metaRows: [string, string, boolean][] = [
        ['Issue Date:', invoice.issueDate, false],
        [isQuote ? 'Valid Until:' : 'Due Date:', invoice.dueDate, false],
        ['Terms:', invoice.paymentTerms || 'Due on receipt', false],
        ['Currency:', invoice.currency, false],
        ['Status:', effectiveStatus, true],
      ];
      let my = y + 12;
      for (const [k, v, isStatus] of metaRows) {
        doc.setTextColor(100, 116, 139);
        doc.text(k, mx, my);
        if (isStatus) {
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        } else {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(15, 23, 42);
        }
        doc.text(v, margin + contentW - 4, my, { align: 'right' });
        my += 4.5;
      }
      y += 42;
    } else {
      const leftStartY = y;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(secondaryRgb[0], secondaryRgb[1], secondaryRgb[2]);
      doc.text(isQuote ? 'PREPARED FOR' : 'BILL TO', margin, y);
      y += 5;

      doc.setFont(tpl === 'minimal-editorial' ? 'times' : 'helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(safeText(formatClientPrimaryLabel(cli)), margin, y);
      y += 4.8;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(71, 85, 105);
      if (cli.company && cli.name) {
        doc.text(`Attn: ${formatClientName(cli.name, cli.salutation)}`, margin, y);
        y += 4.4;
      }
      if (cli.billingAddress) {
        y = addWrappedText(doc, cli.billingAddress, margin, y, 88, 4.3);
      }
      if (cli.email) {
        doc.text(cli.email, margin, y);
        y += 4.4;
      }
      if (cli.taxNumber) {
        doc.text(`Tax ID: ${cli.taxNumber}`, margin, y);
        y += 4.4;
      }

      let ry = leftStartY;
      const metaXLabel = contentRight - 58;
      const metaPairs: [string, string][] = [
        ['Issue Date', invoice.issueDate],
        [isQuote ? 'Valid Until' : 'Due Date', invoice.dueDate],
        ['Payment Terms', invoice.paymentTerms || 'Net 15'],
        ['Currency', invoice.currency],
        ['Status', effectiveStatus],
      ];
      if (invoice.referenceNumber) {
        metaPairs.push(['Reference', invoice.referenceNumber]);
      }
      for (const [k, v] of metaPairs) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(k, metaXLabel, ry);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(v, contentRight, ry, { align: 'right' });
        ry += 5.2;
      }
      y = Math.max(y, ry) + 6;
    }

    // Table geometry
    const colDesc = margin;
    const colQty = taxEnabled ? contentRight - 80 : contentRight - 64;
    const colRate = taxEnabled ? contentRight - 50 : contentRight - 36;
    const colTax = contentRight - 28;
    const colTotal = contentRight;

    const drawTableHeader = (headerY: number) => {
      if (tpl === 'minimal-editorial') {
        doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.setLineWidth(0.4);
        doc.line(margin, headerY + 8, contentRight, headerY + 8);
        doc.setTextColor(secondaryRgb[0], secondaryRgb[1], secondaryRgb[2]);
      } else {
        doc.setFillColor(tableHeaderRgb[0], tableHeaderRgb[1], tableHeaderRgb[2]);
        doc.rect(margin, headerY, contentW, 8.5, 'F');
        doc.setTextColor(tableHeaderTextRgb[0], tableHeaderTextRgb[1], tableHeaderTextRgb[2]);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      const textY = headerY + 5.6;
      doc.text('DESCRIPTION', colDesc + 2, textY);
      doc.text('QTY', colQty, textY, { align: 'right' });
      doc.text('RATE', colRate, textY, { align: 'right' });
      if (taxEnabled) {
        doc.text(taxLabel.toUpperCase(), colTax, textY, { align: 'right' });
      }
      doc.text('AMOUNT', colTotal - 2, textY, { align: 'right' });
      return headerY + 10.5;
    };

    const ensureSpace = (neededMm: number, repeatTableHeader = false) => {
      if (y + neededMm > PAGE_H - 22) {
        doc.addPage();
        drawTemplateChrome(true);
        y = 24;
        if (repeatTableHeader) {
          y = drawTableHeader(y);
        }
      }
    };

    y = drawTableHeader(y);

    // Table rows
    items.forEach((item, idx) => {
      const descLines = doc.splitTextToSize(
        item.description || 'Line item',
        contentW - (taxEnabled ? 102 : 88)
      ) as string[];
      const rowH = Math.max(8, descLines.length * 4.4 + 4);
      ensureSpace(rowH + 4, true);

      if (tpl === 'modern-card' && idx % 2 === 1) {
        doc.setFillColor(surfaceRgb[0], surfaceRgb[1], surfaceRgb[2]);
        doc.rect(margin, y - 3.5, contentW, rowH, 'F');
      }

      const breakdown = calculateLineItem(
        item,
        currency,
        taxEnabled ? invoice.invoiceTaxRate : 0,
        invoice.taxMode,
        taxEnabled
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(descLines, colDesc + 2, y + 1);

      const qtyLabel = item.unit ? `${item.quantity} ${item.unit}` : String(item.quantity);
      doc.setTextColor(71, 85, 105);
      doc.text(qtyLabel, colQty, y + 1, { align: 'right' });
      doc.text(formatMoneyPdf(item.unitPrice, currency), colRate, y + 1, { align: 'right' });

      if (taxEnabled) {
        const effTax =
          item.taxRate !== undefined && item.taxRate !== null && Number(item.taxRate) > 0
            ? item.taxRate
            : invoice.invoiceTaxRate;
        doc.text(effTax > 0 ? `${effTax}%` : '—', colTax, y + 1, { align: 'right' });
      }

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(formatMoneyPdf(breakdown.lineTotal, currency), colTotal - 2, y + 1, { align: 'right' });

      doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowH - 3.5, contentRight, y + rowH - 3.5);
      y += rowH;
    });

    // Totals Section
    ensureSpace(46, false);
    y += 6;
    const totalsLeft = contentRight - 72;

    const drawTotalLine = (label: string, val: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(bold ? 10 : 9);
      doc.setTextColor(bold ? 15 : 71, bold ? 23 : 85, bold ? 42 : 105);
      doc.text(label, totalsLeft, y);
      doc.text(val, contentRight - 2, y, { align: 'right' });
      y += 5.5;
    };

    drawTotalLine('Subtotal', formatMoneyPdf(invoice.subtotal, currency));
    if (invoice.totalDiscounts > 0) {
      drawTotalLine('Discounts', `-${formatMoneyPdf(invoice.totalDiscounts, currency)}`);
    }
    if (taxEnabled && invoice.totalTaxes > 0) {
      const labelStr =
        invoice.taxMode === 'inclusive'
          ? `Included ${taxLabel}`
          : `${taxLabel}${invoice.invoiceTaxRate > 0 ? ` (${invoice.invoiceTaxRate}%)` : ''}`;
      drawTotalLine(labelStr, formatMoneyPdf(invoice.totalTaxes, currency));
    }
    if (invoice.additionalCharges > 0) {
      drawTotalLine('Additional Charges', formatMoneyPdf(invoice.additionalCharges, currency));
    }

    y += 1.5;
    if (tpl === 'bold-statement') {
      doc.setFillColor(totalHighlightRgb[0], totalHighlightRgb[1], totalHighlightRgb[2]);
      doc.rect(totalsLeft - 3, y - 4.5, 75, 10, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(totalHighlightTextRgb[0], totalHighlightTextRgb[1], totalHighlightTextRgb[2]);
      doc.text(isQuote ? 'QUOTED TOTAL' : 'GRAND TOTAL', totalsLeft, y + 2);
      doc.setTextColor(totalAmountRgb[0], totalAmountRgb[1], totalAmountRgb[2]);
      doc.text(formatMoneyPdf(invoice.grandTotal, currency), contentRight - 2, y + 2, { align: 'right' });
      y += 11;
    } else if (tpl === 'modern-card') {
      doc.setFillColor(totalHighlightRgb[0], totalHighlightRgb[1], totalHighlightRgb[2]);
      doc.roundedRect(totalsLeft - 3, y - 4.5, 75, 10, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(totalHighlightTextRgb[0], totalHighlightTextRgb[1], totalHighlightTextRgb[2]);
      doc.text(isQuote ? 'ESTIMATED TOTAL' : 'TOTAL DUE', totalsLeft, y + 2);
      doc.text(formatMoneyPdf(invoice.grandTotal, currency), contentRight - 2, y + 2, { align: 'right' });
      y += 11;
    } else {
      doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.setLineWidth(0.5);
      doc.line(totalsLeft - 2, y - 2.5, contentRight, y - 2.5);
      drawTotalLine(isQuote ? 'Quoted Total' : 'Grand Total', formatMoneyPdf(invoice.grandTotal, currency), true);
    }

    if (!isQuote && invoice.amountPaid > 0) {
      drawTotalLine('Amount Paid', `-${formatMoneyPdf(invoice.amountPaid, currency)}`);
    }
    if (!isQuote) {
      drawTotalLine('Balance Due', formatMoneyPdf(invoice.outstandingBalance, currency), true);
    }

    // Custom Fields, Notes, Payment Instructions, UPI QR & Signature
    ensureSpace(44, false);
    y += 6;

    if (customFields.length > 0) {
      for (const cf of customFields) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(cf.label.toUpperCase(), margin, y);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(51, 65, 85);
        doc.text(cf.value, margin + 38, y);
        y += 4.6;
      }
      y += 2;
    }

    if (invoice.paymentInstructions) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text('PAYMENT INSTRUCTIONS', margin, y);
      y += 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      y = addWrappedText(doc, invoice.paymentInstructions, margin, y, contentW * 0.62, 4.2) + 4;
    }

    if (upiResolution.state === 'paid') {
      ensureSpace(14, false);
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(167, 243, 208);
      doc.roundedRect(margin, y, 56, 8, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(4, 120, 87);
      doc.text('PAID · SETTLED IN FULL', margin + 4, y + 5.3);
      y += 12;
    } else if (upiResolution.state === 'qr' && upiQrDataUrl) {
      const hasInstructions = Boolean(upiResolution.instructions?.trim());
      const boxH = hasInstructions ? 32 : 28;
      ensureSpace(boxH + 6, false);
      doc.setFillColor(surfaceRgb[0], surfaceRgb[1], surfaceRgb[2]);
      doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
      doc.roundedRect(margin, y, 90, boxH, 2, 2, 'FD');
      tryAddImage(doc, upiQrDataUrl, margin + 2.5, y + 2.5, 23, 23);

      const textX = margin + 29;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.text('SCAN TO PAY', textX, y + 6.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      if (upiResolution.upiId) {
        doc.text(upiResolution.upiId, textX, y + 11.5, { maxWidth: 57 });
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      if (upiResolution.payeeName) {
        doc.text(upiResolution.payeeName, textX, y + 16, { maxWidth: 57 });
      }
      if (upiResolution.qrMode === 'dynamic') {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(formatMoneyPdf(upiResolution.payableAmount, 'INR'), textX, y + 21);
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(`Ref: ${invoice.invoiceNumber}`, textX, y + 25);
      if (hasInstructions && upiResolution.instructions) {
        doc.setFontSize(7);
        doc.text(upiResolution.instructions, textX, y + 29, { maxWidth: 57 });
      }
      y += boxH + 5;
    }

    if (invoice.notes || invoice.terms) {
      ensureSpace(22, false);
      if (invoice.notes) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text('NOTES', margin, y);
        y += 4.5;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        y = addWrappedText(doc, invoice.notes, margin, y, contentW, 4.2) + 3;
      }
      if (invoice.terms) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text('TERMS & CONDITIONS', margin, y);
        y += 4.5;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        y = addWrappedText(doc, invoice.terms, margin, y, contentW, 4) + 3;
      }
    }

    if (invoice.signatureName) {
      ensureSpace(18, false);
      const sigY = Math.max(y + 6, PAGE_H - 30);
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.3);
      doc.line(contentRight - 55, sigY, contentRight, sigY);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(invoice.signatureName, contentRight, sigY + 4.5, { align: 'right' });
    }
  }

  // Page numbering footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Generated by INVO GEN  ·  ${invoice.invoiceNumber}  ·  Page ${p} of ${totalPages}`,
      PAGE_W / 2,
      PAGE_H - 8,
      { align: 'center' }
    );
  }

  doc.save(`${invoice.invoiceNumber}.pdf`);
}

export async function generatePaymentReceiptPdf(params: {
  payment: Payment;
  businessProfile: BusinessProfile;
  invoice?: Invoice;
  client?: Client;
  colorTheme?: InvoiceColorTheme;
}): Promise<void> {
  const { payment, businessProfile, invoice, client, colorTheme } = params;
  const resolvedLogoDataUrl = await resolveAssetToDataUrl(businessProfile.logoDataUrl);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const receiptNumber = getPaymentReceiptNumber(payment);
  const effectiveColorTheme =
    invoice?.colorTheme || (!invoice?.accentColor ? colorTheme : undefined);
  const theme = resolveInvoiceTheme('modern-card', effectiveColorTheme, invoice?.accentColor);
  const primaryRgb = hexToRgb(theme.primary);
  const darkPrimaryRgb = hexToRgb(theme.darkPrimary);
  const lightBgRgb = hexToRgb(theme.lightBg);
  const borderRgb = hexToRgb(theme.border);
  const headerTextRgb = getContrastTextRgb(theme.darkPrimary);

  const margin = 16;
  const contentRight = PAGE_W - 16;
  const contentW = contentRight - margin;

  // Header Banner
  doc.setFillColor(darkPrimaryRgb[0], darkPrimaryRgb[1], darkPrimaryRgb[2]);
  doc.rect(0, 0, PAGE_W, 44, 'F');
  doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.rect(0, 44, PAGE_W, 1.4, 'F');

  let leftX = margin;
  if (tryAddImage(doc, resolvedLogoDataUrl, margin, 10, 14, 14)) {
    leftX += 18;
  }

  doc.setTextColor(headerTextRgb[0], headerTextRgb[1], headerTextRgb[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(safeText(businessProfile.businessName) || 'Business', leftX, 16.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const headerSubRgb: [number, number, number] =
    relativeLuminance(theme.darkPrimary) <= 0.42 ? [203, 213, 225] : [82, 91, 86];
  doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
  const contactLine = [businessProfile.email, businessProfile.phone, businessProfile.website]
    .filter(Boolean)
    .join('  ·  ');
  if (contactLine) doc.text(contactLine, leftX, 22.5);
  if (businessProfile.address) {
    doc.text(businessProfile.address.replace(/\n/g, ', '), leftX, 28, { maxWidth: 96 });
  }
  if (businessProfile.taxNumber) {
    doc.text(`Tax ID: ${businessProfile.taxNumber}`, leftX, 37.5);
  }

  doc.setTextColor(headerTextRgb[0], headerTextRgb[1], headerTextRgb[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('PAYMENT RECEIPT', contentRight, 19.5, { align: 'right' });
  doc.setFontSize(10.5);
  doc.text(receiptNumber, contentRight, 27, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(headerSubRgb[0], headerSubRgb[1], headerSubRgb[2]);
  doc.text('STATUS: RECEIVED', contentRight, 33.5, { align: 'right' });

  let y = 58;

  // Amount Paid Highlight Card
  doc.setFillColor(lightBgRgb[0], lightBgRgb[1], lightBgRgb[2]);
  doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
  doc.roundedRect(margin, y, contentW, 28, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.text('AMOUNT RECEIVED', margin + 6, y + 8.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  doc.text(formatMoneyPdf(payment.amount, payment.currency), margin + 6, y + 20);

  // Payment Received Stamp
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(16, 185, 129);
  doc.roundedRect(contentRight - 46, y + 7, 40, 13, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(4, 120, 87);
  doc.text('PAYMENT RECEIVED', contentRight - 26, y + 15, { align: 'center' });

  y += 38;

  // Received From & Receipt Details columns
  const colW = (contentW - 8) / 2;
  const startY = y;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.text('RECEIVED FROM', margin, y);
  y += 5.5;

  const clientDisplay =
    (invoice ? formatClientPrimaryLabel(invoice.clientSnapshot, '') : '') ||
    (client ? formatClientPrimaryLabel(client, '') : '') ||
    payment.clientName ||
    'Client';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(clientDisplay, margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(71, 85, 105);
  const contactName = invoice?.clientSnapshot.name
    ? formatClientName(invoice.clientSnapshot.name, invoice.clientSnapshot.salutation)
    : client?.name
      ? formatClientName(client.name, client.salutation)
      : '';
  if (contactName && contactName !== clientDisplay) {
    doc.text(`Attn: ${contactName}`, margin, y);
    y += 4.5;
  }
  const clientEmail = invoice?.clientSnapshot.email || client?.email;
  if (clientEmail) {
    doc.text(clientEmail, margin, y);
    y += 4.5;
  }
  const clientAddress = invoice?.clientSnapshot.billingAddress || client?.billingAddress;
  if (clientAddress) {
    y = addWrappedText(doc, clientAddress, margin, y, colW, 4.3);
  }
  const clientTax = invoice?.clientSnapshot.taxNumber || client?.taxNumber;
  if (clientTax) {
    doc.text(`Tax ID: ${clientTax}`, margin, y);
    y += 4.5;
  }

  let ry = startY;
  const rx = margin + colW + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.text('RECEIPT DETAILS', rx, ry);
  ry += 5.5;

  const details: [string, string][] = [
    ['Receipt Number', receiptNumber],
    ['Payment Date', payment.paymentDate],
    ['Payment Method', payment.method],
    ['Currency', payment.currency],
  ];
  if (payment.referenceNumber) {
    details.push(['Reference #', payment.referenceNumber]);
  }
  if (payment.invoiceNumber) {
    details.push(['Applied to Invoice', payment.invoiceNumber]);
  }

  for (const [k, v] of details) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(100, 116, 139);
    doc.text(k, rx, ry);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(v, contentRight, ry, { align: 'right' });
    ry += 5.4;
  }

  y = Math.max(y, ry) + 10;

  // Payment Breakdown Table
  doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.rect(margin, y, contentW, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('PAYMENT DESCRIPTION', margin + 3, y + 5.6);
  doc.text('METHOD', contentRight - 46, y + 5.6, { align: 'right' });
  doc.text('AMOUNT', contentRight - 3, y + 5.6, { align: 'right' });
  y += 12;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const descText = payment.invoiceNumber
    ? `Payment received toward Invoice ${payment.invoiceNumber}`
    : `Payment received from ${clientDisplay}`;
  doc.text(descText, margin + 3, y);
  doc.setTextColor(71, 85, 105);
  doc.text(payment.method, contentRight - 46, y, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(formatMoneyPdf(payment.amount, payment.currency), contentRight - 3, y, { align: 'right' });
  y += 5;
  doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
  doc.setLineWidth(0.25);
  doc.line(margin, y, contentRight, y);
  y += 8;

  if (invoice) {
    const totalsLeft = contentRight - 76;
    const drawSummaryRow = (label: string, value: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(9);
      doc.setTextColor(bold ? 15 : 71, bold ? 23 : 85, bold ? 42 : 105);
      doc.text(label, totalsLeft, y);
      doc.text(value, contentRight - 3, y, { align: 'right' });
      y += 5.5;
    };
    drawSummaryRow('Invoice Total', formatMoneyPdf(invoice.grandTotal, invoice.currency));
    drawSummaryRow('This Payment', formatMoneyPdf(payment.amount, payment.currency));
    drawSummaryRow(
      'Remaining Invoice Balance',
      formatMoneyPdf(invoice.outstandingBalance, invoice.currency),
      true
    );
    y += 4;
  }

  if (payment.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('NOTES', margin, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    y = addWrappedText(doc, payment.notes, margin, y, contentW, 4.4) + 6;
  }

  // Signature & Footer
  const sigY = Math.max(y + 12, PAGE_H - 38);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(contentRight - 56, sigY, contentRight, sigY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(safeText(businessProfile.businessName) || 'Authorized Signatory', contentRight, sigY + 4.5, {
    align: 'right',
  });
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('Authorized Signature', contentRight, sigY + 8.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Generated by INVO GEN  ·  ${receiptNumber}  ·  Official Payment Receipt`,
    PAGE_W / 2,
    PAGE_H - 8,
    { align: 'center' }
  );

  doc.save(`${receiptNumber}.pdf`);
}

export function exportFinancialReportPdf(params: {
  businessName: string;
  periodLabel: string;
  currencySummaries: {
    currency: CurrencyCode;
    totalBilled: number;
    totalReceived: number;
    pendingAmount: number;
    overdueAmount: number;
  }[];
  invoiceStats: {
    total: number;
    paid: number;
    partiallyPaid: number;
    unpaid: number;
    overdue: number;
    cancelled: number;
  };
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFillColor(13, 18, 24);
  doc.rect(0, 0, PAGE_W, 34, 'F');
  doc.setFillColor(84, 137, 170);
  doc.rect(0, 34, PAGE_W, 1, 'F');
  doc.setTextColor(243, 245, 247);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('FINANCIAL & OPERATIONS REPORT', 16, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(183, 192, 202);
  doc.text(`${params.businessName}  ·  Period: ${params.periodLabel}`, 16, 24);

  let y = 46;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(32, 39, 34);
  doc.text('Currency Financial Summary', 16, y);
  y += 7;

  doc.setFillColor(236, 239, 236);
  doc.rect(16, y, 178, 8, 'F');
  doc.setFontSize(8);
  doc.setTextColor(81, 91, 84);
  doc.text('CURRENCY', 19, y + 5.5);
  doc.text('BILLED', 72, y + 5.5, { align: 'right' });
  doc.text('RECEIVED', 112, y + 5.5, { align: 'right' });
  doc.text('OUTSTANDING', 152, y + 5.5, { align: 'right' });
  doc.text('OVERDUE', 191, y + 5.5, { align: 'right' });
  y += 11;

  for (const row of params.currencySummaries) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(32, 39, 34);
    doc.text(row.currency, 19, y);
    doc.setFont('helvetica', 'normal');
    doc.text(formatMoneyPdf(row.totalBilled, row.currency), 72, y, { align: 'right' });
    doc.text(formatMoneyPdf(row.totalReceived, row.currency), 112, y, { align: 'right' });
    doc.text(formatMoneyPdf(row.pendingAmount, row.currency), 152, y, { align: 'right' });
    doc.text(formatMoneyPdf(row.overdueAmount, row.currency), 191, y, { align: 'right' });
    y += 7;
  }

  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Invoice Breakdown', 16, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const invRows = [
    `Total Invoices: ${params.invoiceStats.total}`,
    `Paid: ${params.invoiceStats.paid}`,
    `Partially Paid: ${params.invoiceStats.partiallyPaid}`,
    `Unpaid (Sent/Viewed): ${params.invoiceStats.unpaid}`,
    `Overdue: ${params.invoiceStats.overdue}`,
    `Cancelled: ${params.invoiceStats.cancelled}`,
  ];
  for (const line of invRows) {
    doc.text(line, 18, y);
    y += 5.5;
  }

  doc.save(`invo-gen-report-${toLocalIsoDate()}.pdf`);
}
