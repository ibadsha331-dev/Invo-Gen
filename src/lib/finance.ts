import { getCurrencyMeta } from './currencies';
import type {
  CurrencyCode,
  DiscountType,
  DocumentType,
  Invoice,
  InvoiceItem,
  InvoiceStatus,
  Payment,
  TaxMode,
} from '../types/models';

const RATE_SCALE = 10000;

export function toLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addLocalDaysIso(days: number, base: Date = new Date()): string {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return toLocalIsoDate(next);
}

export function toLocalYearMonth(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function roundCurrency(value: number, currency: CurrencyCode = 'INR'): number {
  const decimals = getCurrencyMeta(currency).decimals;
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function toMinorUnits(value: number, currency: CurrencyCode): number {
  const decimals = getCurrencyMeta(currency).decimals;
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor);
}

function fromMinorUnits(units: number, currency: CurrencyCode): number {
  const decimals = getCurrencyMeta(currency).decimals;
  const factor = Math.pow(10, decimals);
  return units / factor;
}

export interface LineItemInput {
  quantity: number;
  unitPrice: number;
  discountType?: DiscountType;
  discountValue?: number;
  taxRate?: number;
}

export interface LineItemBreakdown {
  grossAmount: number;
  discountAmount: number;
  netAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export function calculateLineItem(
  item: LineItemInput,
  currency: CurrencyCode = 'INR',
  fallbackTaxRate = 0,
  taxMode: TaxMode = 'exclusive',
  taxEnabled = true
): LineItemBreakdown {
  const qty = Math.max(0, Number(item.quantity) || 0);
  const price = Math.max(0, Number(item.unitPrice) || 0);

  // Integer scaled calculation to eliminate IEEE 754 float inaccuracy
  const scaledQty = Math.round(qty * RATE_SCALE);
  const scaledPrice = Math.round(price * RATE_SCALE);
  const grossRaw = (scaledQty * scaledPrice) / (RATE_SCALE * RATE_SCALE);
  const grossUnits = toMinorUnits(grossRaw, currency);

  const dVal = Math.max(0, Number(item.discountValue) || 0);
  const dType = item.discountType ?? 'percentage';
  let discountUnits = 0;
  if (dType === 'percentage') {
    const clampedPct = Math.min(100, dVal);
    discountUnits = Math.round((grossUnits * Math.round(clampedPct * 100)) / 10000);
  } else {
    discountUnits = Math.min(grossUnits, toMinorUnits(dVal, currency));
  }

  const netUnits = Math.max(0, grossUnits - discountUnits);
  const rawRate =
    item.taxRate !== undefined && item.taxRate !== null ? Number(item.taxRate) : fallbackTaxRate;
  const effectiveTaxRate = taxEnabled ? Math.max(0, Math.min(100, rawRate)) : 0;

  let taxUnits = 0;
  let totalUnits = netUnits;

  if (effectiveTaxRate > 0 && netUnits > 0) {
    if (taxMode === 'exclusive') {
      taxUnits = Math.round((netUnits * Math.round(effectiveTaxRate * 100)) / 10000);
      totalUnits = netUnits + taxUnits;
    } else {
      const divisor = 1 + effectiveTaxRate / 100;
      const baseUnits = Math.round(netUnits / divisor);
      taxUnits = Math.max(0, netUnits - baseUnits);
      totalUnits = netUnits;
    }
  }

  return {
    grossAmount: fromMinorUnits(grossUnits, currency),
    discountAmount: fromMinorUnits(discountUnits, currency),
    netAmount: fromMinorUnits(netUnits, currency),
    taxAmount: fromMinorUnits(taxUnits, currency),
    lineTotal: fromMinorUnits(totalUnits, currency),
  };
}

export interface InvoiceCalculationInput {
  items: LineItemInput[];
  currency: CurrencyCode;
  taxEnabled?: boolean;
  taxMode: TaxMode;
  discountType: DiscountType;
  discountValue: number;
  invoiceTaxRate: number;
  additionalCharges: number;
  amountPaid: number;
}

export interface InvoiceTotals {
  subtotal: number;
  itemDiscountsTotal: number;
  invoiceDiscountAmount: number;
  totalDiscounts: number;
  taxableAmount: number;
  totalTaxes: number;
  additionalCharges: number;
  grandTotal: number;
  amountPaid: number;
  outstandingBalance: number;
}

export function calculateInvoiceTotals(input: InvoiceCalculationInput): InvoiceTotals {
  const {
    items,
    currency,
    taxEnabled = true,
    taxMode,
    discountType,
    discountValue,
    invoiceTaxRate,
    additionalCharges,
    amountPaid,
  } = input;

  let subtotalUnits = 0;
  let itemDiscountUnits = 0;
  const netItems: { netUnits: number; taxRate: number }[] = [];

  for (const item of items) {
    const breakdown = calculateLineItem(item, currency, invoiceTaxRate, taxMode, taxEnabled);
    const grossU = toMinorUnits(breakdown.grossAmount, currency);
    const discU = toMinorUnits(breakdown.discountAmount, currency);
    const netU = Math.max(0, grossU - discU);

    subtotalUnits += grossU;
    itemDiscountUnits += discU;
    const rate = taxEnabled
      ? item.taxRate !== undefined && item.taxRate !== null && Number(item.taxRate) > 0
        ? Number(item.taxRate)
        : Number(invoiceTaxRate) || 0
      : 0;
    netItems.push({ netUnits: netU, taxRate: Math.max(0, Math.min(100, rate)) });
  }

  const afterItemDiscountsUnits = Math.max(0, subtotalUnits - itemDiscountUnits);

  const safeInvDisc = Math.max(0, Number(discountValue) || 0);
  let invDiscountUnits = 0;
  if (discountType === 'percentage') {
    const clamped = Math.min(100, safeInvDisc);
    invDiscountUnits = Math.round((afterItemDiscountsUnits * Math.round(clamped * 100)) / 10000);
  } else {
    invDiscountUnits = Math.min(afterItemDiscountsUnits, toMinorUnits(safeInvDisc, currency));
  }

  const totalDiscountUnits = itemDiscountUnits + invDiscountUnits;
  const taxableUnits = Math.max(0, subtotalUnits - totalDiscountUnits);

  // Distribute invoice-level discount proportionally across line items for accurate per-rate taxation
  let totalTaxUnits = 0;
  if (taxEnabled) {
    for (const ni of netItems) {
      if (ni.netUnits <= 0 || ni.taxRate <= 0) continue;
      const proportionalDiscount =
        afterItemDiscountsUnits > 0
          ? Math.round((invDiscountUnits * ni.netUnits) / afterItemDiscountsUnits)
          : 0;
      const itemTaxableUnits = Math.max(0, ni.netUnits - proportionalDiscount);
      if (taxMode === 'exclusive') {
        totalTaxUnits += Math.round((itemTaxableUnits * Math.round(ni.taxRate * 100)) / 10000);
      } else {
        const divisor = 1 + ni.taxRate / 100;
        const baseUnits = Math.round(itemTaxableUnits / divisor);
        totalTaxUnits += Math.max(0, itemTaxableUnits - baseUnits);
      }
    }
  }

  const chargesUnits = Math.max(0, toMinorUnits(Number(additionalCharges) || 0, currency));
  const grandTotalUnits =
    taxEnabled && taxMode === 'exclusive'
      ? taxableUnits + totalTaxUnits + chargesUnits
      : taxableUnits + chargesUnits;

  const paidUnits = Math.max(0, toMinorUnits(Number(amountPaid) || 0, currency));
  const outstandingUnits = Math.max(0, grandTotalUnits - paidUnits);

  return {
    subtotal: fromMinorUnits(subtotalUnits, currency),
    itemDiscountsTotal: fromMinorUnits(itemDiscountUnits, currency),
    invoiceDiscountAmount: fromMinorUnits(invDiscountUnits, currency),
    totalDiscounts: fromMinorUnits(totalDiscountUnits, currency),
    taxableAmount: fromMinorUnits(taxableUnits, currency),
    totalTaxes: fromMinorUnits(totalTaxUnits, currency),
    additionalCharges: fromMinorUnits(chargesUnits, currency),
    grandTotal: fromMinorUnits(grandTotalUnits, currency),
    amountPaid: fromMinorUnits(paidUnits, currency),
    outstandingBalance: fromMinorUnits(outstandingUnits, currency),
  };
}

export function isInvoiceTaxEnabled(invoice: Pick<Invoice, 'taxEnabled' | 'totalTaxes' | 'invoiceTaxRate'>): boolean {
  if (invoice.taxEnabled !== undefined) return invoice.taxEnabled;
  return (invoice.totalTaxes || 0) > 0 || (invoice.invoiceTaxRate || 0) > 0;
}

export function isQuoteDocument(doc?: Pick<Invoice, 'documentType'> | null): boolean {
  return doc?.documentType === 'quote';
}

export function computeInvoiceStatus(
  params: {
    currentStatus: InvoiceStatus;
    grandTotal: number;
    amountPaid: number;
    dueDate: string;
    currency?: CurrencyCode;
    documentType?: DocumentType;
  },
  todayIso: string = toLocalIsoDate()
): InvoiceStatus {
  const { currentStatus, grandTotal, amountPaid, dueDate, currency = 'INR', documentType = 'invoice' } = params;
  if (documentType === 'quote') {
    if (
      currentStatus === 'Cancelled' ||
      currentStatus === 'Draft' ||
      currentStatus === 'Accepted' ||
      currentStatus === 'Declined'
    ) {
      return currentStatus;
    }
    if (dueDate && dueDate < todayIso) {
      return 'Expired';
    }
    return currentStatus === 'Viewed' ? 'Viewed' : 'Sent';
  }

  if (currentStatus === 'Cancelled') return 'Cancelled';
  if (currentStatus === 'Draft') return 'Draft';

  const grandUnits = toMinorUnits(grandTotal, currency);
  const paidUnits = toMinorUnits(amountPaid, currency);
  const outstandingUnits = Math.max(0, grandUnits - paidUnits);

  if (grandUnits > 0 && outstandingUnits === 0) {
    return 'Paid';
  }
  if (grandUnits === 0 && currentStatus === 'Paid') {
    return 'Paid';
  }

  if (dueDate && dueDate < todayIso && outstandingUnits > 0) {
    return 'Overdue';
  }

  if (paidUnits > 0 && outstandingUnits > 0) {
    return 'Partially Paid';
  }

  return currentStatus === 'Viewed' ? 'Viewed' : 'Sent';
}

export function getEffectiveInvoiceStatus(
  invoice: Pick<Invoice, 'status' | 'grandTotal' | 'amountPaid' | 'dueDate' | 'currency' | 'documentType'>,
  todayIso: string = toLocalIsoDate()
): InvoiceStatus {
  return computeInvoiceStatus(
    {
      currentStatus: invoice.status,
      grandTotal: invoice.grandTotal,
      amountPaid: invoice.amountPaid,
      dueDate: invoice.dueDate,
      currency: invoice.currency,
      documentType: invoice.documentType,
    },
    todayIso
  );
}

export function computeNextInvoiceNumber(prefix: string, nextNumber: number): string {
  const cleanPrefix = (prefix || 'INV').trim();
  const padded = String(Math.max(1, Math.floor(nextNumber))).padStart(4, '0');
  return `${cleanPrefix}-${padded}`;
}

export function computeNextQuoteNumber(prefix = 'QT', nextNumber = 1001): string {
  const cleanPrefix = (prefix || 'QT').trim();
  const padded = String(Math.max(1, Math.floor(nextNumber))).padStart(4, '0');
  return `${cleanPrefix}-${padded}`;
}

export function computeNextAvailableDocNumber(
  prefix: string,
  nextNumber: number,
  existingNumbers: Iterable<string>,
  fallbackPrefix = 'INV'
): { number: string; sequence: number } {
  const cleanPrefix = (prefix || fallbackPrefix).trim() || fallbackPrefix;
  const used = new Set<string>();
  for (const num of existingNumbers) {
    const key = String(num || '').trim().toLowerCase();
    if (key) used.add(key);
  }
  let seq = Math.max(1, Math.floor(Number(nextNumber) || 1));
  let candidate = `${cleanPrefix}-${String(seq).padStart(4, '0')}`;
  let guard = 0;
  while (used.has(candidate.toLowerCase()) && guard < 10_000) {
    seq += 1;
    candidate = `${cleanPrefix}-${String(seq).padStart(4, '0')}`;
    guard += 1;
  }
  return { number: candidate, sequence: seq };
}

/**
 * Returns true only when a newly saved document number matches the expected
 * prefix + numeric sequence pattern at or above the current counter value.
 * Manually typed custom numbers (e.g. "PO-ALPHA-9") leave the auto-counter intact.
 */
export function shouldAdvanceDocumentCounter(
  savedNumber: string,
  prefix: string,
  currentNextNumber: number,
  fallbackPrefix = 'INV'
): number | null {
  const cleanPrefix = (prefix || fallbackPrefix).trim() || fallbackPrefix;
  const trimmed = (savedNumber || '').trim();
  const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^${escaped}-(\\d+)$`, 'i').exec(trimmed);
  if (!match) return null;
  const parsed = Math.floor(Number(match[1]));
  if (!Number.isFinite(parsed) || parsed < 1) return null;
  const current = Math.max(1, Math.floor(Number(currentNextNumber) || 1));
  if (parsed < current) return null;
  return parsed + 1;
}

export function getPaymentReceiptNumber(payment: Pick<Payment, 'id' | 'receiptNumber'>): string {
  if (payment.receiptNumber && payment.receiptNumber.trim()) {
    return payment.receiptNumber.trim();
  }
  const clean = payment.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const numMatch = clean.match(/(\d+)$/);
  if (numMatch) {
    return `RCPT-${numMatch[1].padStart(4, '0')}`;
  }
  return `RCPT-${clean.slice(-6) || '0001'}`;
}

export function computeNextReceiptNumber(payments: Pick<Payment, 'receiptNumber'>[]): string {
  let maxNum = 1000;
  for (const p of payments) {
    const match = (p.receiptNumber || '').match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `RCPT-${String(maxNum + 1).padStart(4, '0')}`;
}

export function normalizeItemsWithTotals(
  items: InvoiceItem[],
  currency: CurrencyCode,
  invoiceTaxRate: number,
  taxMode: TaxMode,
  taxEnabled = true
): InvoiceItem[] {
  return items.map((item, idx) => {
    const breakdown = calculateLineItem(item, currency, invoiceTaxRate, taxMode, taxEnabled);
    return {
      ...item,
      taxRate: taxEnabled ? item.taxRate : 0,
      sortOrder: idx,
      lineTotal: breakdown.lineTotal,
    };
  });
}
