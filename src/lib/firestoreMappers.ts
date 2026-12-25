import { toLocalIsoDate } from './finance';
import { INVOICE_THEME_PRESETS, normalizeTemplateId } from './invoiceColors';
import { CLIENT_SALUTATIONS, normalizeSalutation } from './salutation';
import { sanitizeUpiQrConfig } from './upi';
import type {
  ActivityLog,
  ApplicationSettings,
  BusinessProfile,
  BusinessSnapshot,
  Client,
  ClientSnapshot,
  CurrencyCode,
  DiscountType,
  Invoice,
  InvoiceColorTheme,
  InvoiceCustomField,
  InvoiceItem,
  InvoiceStatus,
  InvoiceTemplateId,
  NotificationItem,
  Payment,
  PaymentMethod,
  SavedInvoiceTheme,
  TaxMode,
  Transaction,
  TransactionType,
  UpiPaymentRequest,
  UpiPaymentStatus,
  UpiQrCardConfig,
  UpiQrMode,
  UpiSnapshot,
} from '../types/models';

const VALID_CURRENCIES = new Set<CurrencyCode>([
  'INR',
  'USD',
  'EUR',
  'GBP',
  'AED',
  'SAR',
  'CAD',
  'AUD',
  'SGD',
  'JPY',
  'CHF',
  'NZD',
]);

const VALID_INVOICE_STATUSES = new Set<InvoiceStatus>([
  'Draft',
  'Sent',
  'Viewed',
  'Partially Paid',
  'Paid',
  'Overdue',
  'Cancelled',
  'Accepted',
  'Declined',
  'Expired',
]);

const VALID_PAYMENT_METHODS = new Set<PaymentMethod>([
  'Bank Transfer',
  'UPI',
  'Cash',
  'PayPal',
  'Stripe',
  'Wise',
  'Other',
]);

const VALID_TX_TYPES = new Set<TransactionType>([
  'Income',
  'Refund',
  'Adjustment',
  'Manual Entry',
]);

const VALID_ACTIVITY_ENTITIES = new Set<ActivityLog['entityType']>([
  'client',
  'project',
  'invoice',
  'payment',
  'transaction',
  'settings',
]);

export const FIRESTORE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidFirestoreId(value?: string | null): boolean {
  return Boolean(value && FIRESTORE_ID_REGEX.test(value));
}

export function sanitizeDocId(rawId: unknown, fallbackPrefix = 'doc'): string {
  const raw = String(rawId ?? '').trim();
  if (FIRESTORE_ID_REGEX.test(raw)) {
    return raw;
  }
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  if (cleaned.length >= 1 && FIRESTORE_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${fallbackPrefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

export function tsToIso(val: unknown): string | undefined {
  if (!val) return undefined;
  if (typeof val === 'string') return val;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? undefined : val.toISOString();
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    const d = (val as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  if (typeof (val as { seconds?: unknown }).seconds === 'number') {
    const secs = (val as { seconds: number }).seconds;
    const ns = typeof (val as { nanoseconds?: unknown }).nanoseconds === 'number'
      ? (val as { nanoseconds: number }).nanoseconds
      : 0;
    return new Date(secs * 1000 + Math.floor(ns / 1_000_000)).toISOString();
  }
  return undefined;
}

function str(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : val == null ? '' : String(val);
  const clipped = s.slice(0, maxLen);
  return clipped || fallback;
}

function reqStr(val: unknown, maxLen: number, fallback: string): string {
  const trimmed = str(val, maxLen).trim();
  return (trimmed || fallback).slice(0, maxLen);
}

function num(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function nonNeg(val: unknown, fallback = 0): number {
  return Math.max(0, num(val, fallback));
}

function clampPct(val: unknown, fallback = 0): number {
  return Math.min(100, Math.max(0, num(val, fallback)));
}

function sanitizeAssetUrlField(val: unknown, maxLen = 200_000): string {
  const s = str(val, maxLen).trim();
  if (!s) return '';
  if (
    s.startsWith('data:image/') ||
    s.startsWith('https://') ||
    s.startsWith('http://localhost') ||
    s.startsWith('/')
  ) {
    return s;
  }
  return '';
}

export function sanitizeCurrency(val: unknown, fallback: CurrencyCode = 'INR'): CurrencyCode {
  const upper = str(val, 3).trim().toUpperCase() as CurrencyCode;
  if (VALID_CURRENCIES.has(upper)) return upper;
  return /^[A-Z]{3}$/.test(upper) ? upper : fallback;
}

export function sanitizeInvoiceStatus(val: unknown, fallback: InvoiceStatus = 'Draft'): InvoiceStatus {
  const s = str(val, 40) as InvoiceStatus;
  return VALID_INVOICE_STATUSES.has(s) ? s : fallback;
}

export function sanitizePaymentMethod(val: unknown, fallback: PaymentMethod = 'Bank Transfer'): PaymentMethod {
  const s = str(val, 40) as PaymentMethod;
  return VALID_PAYMENT_METHODS.has(s) ? s : fallback;
}

export function sanitizeDateStr(val: unknown, fallback = ''): string {
  return str(val, 20).trim() || fallback;
}

export function sanitizeColorTheme(
  theme: Partial<InvoiceColorTheme> | null | undefined
): InvoiceColorTheme | undefined {
  if (!theme || typeof theme !== 'object') return undefined;
  const fallback = INVOICE_THEME_PRESETS[0];
  const out: InvoiceColorTheme = {
    name: reqStr(theme.name, 60, fallback.name),
    primary: reqStr(theme.primary, 16, fallback.primary),
    darkPrimary: reqStr(theme.darkPrimary, 16, fallback.darkPrimary),
    secondary: reqStr(theme.secondary, 16, fallback.secondary),
    lightBg: reqStr(theme.lightBg, 16, fallback.lightBg),
    surface: reqStr(theme.surface, 16, fallback.surface),
    tableHeader: reqStr(theme.tableHeader, 16, fallback.tableHeader),
    totalHighlight: reqStr(theme.totalHighlight, 16, fallback.totalHighlight),
    border: reqStr(theme.border, 16, fallback.border),
    textPrimary: reqStr(theme.textPrimary, 16, fallback.textPrimary),
    textInverse: reqStr(theme.textInverse, 16, fallback.textInverse),
  };
  if (theme.presetId && String(theme.presetId).trim()) {
    out.presetId = str(theme.presetId, 48).trim();
  }
  return out;
}

export function sanitizeSavedThemes(list: SavedInvoiceTheme[] | undefined): SavedInvoiceTheme[] {
  if (!Array.isArray(list)) return [];
  const out: SavedInvoiceTheme[] = [];
  for (const entry of list.slice(0, 12)) {
    if (!entry || typeof entry !== 'object') continue;
    const cleanedTheme = sanitizeColorTheme(entry.theme);
    if (!cleanedTheme) continue;
    out.push({
      id: sanitizeDocId(entry.id, 'theme'),
      theme: cleanedTheme,
    });
  }
  return out;
}

export function sanitizeCustomFields(fields: InvoiceCustomField[] | undefined): InvoiceCustomField[] {
  if (!Array.isArray(fields)) return [];
  return fields.slice(0, 10).map((f, idx) => ({
    id: sanitizeDocId(f?.id, `cf_${idx}`),
    label: str(f?.label, 80),
    value: str(f?.value, 240),
  }));
}

export function sanitizeBusinessSnapshot(
  snap: Partial<BusinessSnapshot> | undefined
): BusinessSnapshot {
  const out: BusinessSnapshot = {
    businessName: reqStr(snap?.businessName, 160, 'Business'),
  };
  const logo = sanitizeAssetUrlField(snap?.logoDataUrl, 200_000);
  if (logo) out.logoDataUrl = logo;
  const email = str(snap?.email, 200).trim();
  if (email) out.email = email;
  const phone = str(snap?.phone, 40).trim();
  if (phone) out.phone = phone;
  const address = str(snap?.address, 400).trim();
  if (address) out.address = address;
  const website = str(snap?.website, 200).trim();
  if (website) out.website = website;
  const country = str(snap?.country, 80).trim();
  if (country) out.country = country;
  const taxNumber = str(snap?.taxNumber, 80).trim();
  if (taxNumber) out.taxNumber = taxNumber;
  return out;
}

export function sanitizeClientSnapshot(snap: Partial<ClientSnapshot> | undefined): ClientSnapshot {
  const out: ClientSnapshot = {
    name: reqStr(snap?.name, 160, 'Client'),
    salutation: normalizeSalutation(snap?.salutation),
  };
  const company = str(snap?.company, 160).trim();
  if (company) out.company = company;
  const email = str(snap?.email, 200).trim();
  if (email) out.email = email;
  const phone = str(snap?.phone, 40).trim();
  if (phone) out.phone = phone;
  const billingAddress = str(snap?.billingAddress, 400).trim();
  if (billingAddress) out.billingAddress = billingAddress;
  const country = str(snap?.country, 80).trim();
  if (country) out.country = country;
  const taxNumber = str(snap?.taxNumber, 80).trim();
  if (taxNumber) out.taxNumber = taxNumber;
  return out;
}

export function sanitizeUpiSnapshot(
  snap: UpiSnapshot | null | undefined
): UpiSnapshot | undefined {
  if (!snap || typeof snap !== 'object') return undefined;
  const enabled = Boolean(snap.enabled);
  const upiId = str(snap.upiId, 120).trim();
  const qr = sanitizeAssetUrlField(snap.staticQrDataUrl, 200_000);
  if (!enabled && !upiId && !qr) {
    return undefined;
  }
  const out: UpiSnapshot = {
    enabled,
    upiId,
    payeeName: str(snap.payeeName, 120).trim(),
    qrMode: snap.qrMode === 'static' ? 'static' : 'dynamic',
  };
  if (qr) out.staticQrDataUrl = qr;
  const instructions = str(snap.instructions, 300).trim();
  if (instructions) out.instructions = instructions;
  return out;
}

// --- Serializers for Firestore Writes (No `undefined`, no `null`, no `id`, no nested `items`) ---

export function toUserCreateDoc(params: {
  uid: string;
  displayName: string;
  email: string;
  photoUrl?: string;
}): Record<string, unknown> {
  const out: Record<string, unknown> = {
    uid: params.uid,
    displayName: reqStr(params.displayName, 120, 'Freelancer'),
    email: reqStr(params.email, 200, `${params.uid}@user.local`),
  };
  const photo = str(params.photoUrl, 1000).trim();
  if (photo) out.photoUrl = photo;
  return out;
}

export function toBusinessProfileCreateDoc(
  uid: string,
  profile: Partial<BusinessProfile>
): Record<string, unknown> {
  return {
    ownerId: uid,
    businessName: reqStr(profile.businessName, 160, 'My Freelance Studio'),
    logoDataUrl: sanitizeAssetUrlField(profile.logoDataUrl, 200_000),
    email: str(profile.email, 200),
    phone: str(profile.phone, 40),
    address: str(profile.address, 400),
    website: str(profile.website, 200),
    country: str(profile.country, 80),
    taxNumber: str(profile.taxNumber, 80),
  };
}

export function toBusinessProfileUpdateDoc(
  patch: Partial<BusinessProfile>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (patch.businessName !== undefined) out.businessName = reqStr(patch.businessName, 160, 'My Freelance Studio');
  if (patch.logoDataUrl !== undefined) out.logoDataUrl = sanitizeAssetUrlField(patch.logoDataUrl, 200_000);
  if (patch.email !== undefined) out.email = str(patch.email, 200);
  if (patch.phone !== undefined) out.phone = str(patch.phone, 40);
  if (patch.address !== undefined) out.address = str(patch.address, 400);
  if (patch.website !== undefined) out.website = str(patch.website, 200);
  if (patch.country !== undefined) out.country = str(patch.country, 80);
  if (patch.taxNumber !== undefined) out.taxNumber = str(patch.taxNumber, 80);
  return out;
}

export function toSettingsCreateDoc(
  uid: string,
  settings: Partial<ApplicationSettings>
): Record<string, unknown> {
  const colorTheme = sanitizeColorTheme(settings.defaultColorTheme);
  const out: Record<string, unknown> = {
    ownerId: uid,
    invoicePrefix: reqStr(settings.invoicePrefix, 16, 'INV'),
    nextInvoiceNumber: Math.max(1, Math.round(num(settings.nextInvoiceNumber, 1001))),
    quotePrefix: reqStr(settings.quotePrefix, 16, 'QT'),
    nextQuoteNumber: Math.max(1, Math.round(num(settings.nextQuoteNumber, 1001))),
    defaultCurrency: sanitizeCurrency(settings.defaultCurrency, 'INR'),
    defaultTaxEnabled: Boolean(settings.defaultTaxEnabled),
    defaultTaxLabel: str(settings.defaultTaxLabel ?? 'GST', 40),
    defaultTaxRate: clampPct(settings.defaultTaxRate, 18),
    taxMode: (settings.taxMode === 'inclusive' ? 'inclusive' : 'exclusive') as TaxMode,
    defaultPaymentTerms: str(settings.defaultPaymentTerms ?? 'Net 15', 160),
    defaultNotes: str(settings.defaultNotes ?? 'Thank you for your business.', 2000),
    defaultPaymentInstructions: str(settings.defaultPaymentInstructions, 1000),
    bankDetails: str(settings.bankDetails, 1000),
    upiEnabled: Boolean(settings.upiEnabled),
    upiId: str(settings.upiId, 120),
    upiPayeeName: str(settings.upiPayeeName, 120),
    upiQrMode: (settings.upiQrMode === 'static' ? 'static' : 'dynamic') as UpiQrMode,
    upiStaticQrDataUrl: sanitizeAssetUrlField(settings.upiStaticQrDataUrl, 200_000),
    upiInstructions: str(settings.upiInstructions, 300),
    paymentLink: str(settings.paymentLink, 300),
    defaultTemplate: normalizeTemplateId(settings.defaultTemplate),
    defaultAccentColor: str(settings.defaultAccentColor || colorTheme?.primary || '', 16),
    customThemes: sanitizeSavedThemes(settings.customThemes),
    theme: settings.theme === 'dark' ? 'dark' : 'light',
  };
  if (colorTheme) out.defaultColorTheme = colorTheme;
  if (settings.upiQrDesign) {
    out.upiQrDesign = sanitizeUpiQrConfig(settings.upiQrDesign);
  }
  return out;
}

export function toSettingsUpdateDoc(
  patch: Partial<ApplicationSettings>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (patch.invoicePrefix !== undefined) out.invoicePrefix = reqStr(patch.invoicePrefix, 16, 'INV');
  if (patch.nextInvoiceNumber !== undefined) {
    out.nextInvoiceNumber = Math.max(1, Math.round(num(patch.nextInvoiceNumber, 1001)));
  }
  if (patch.quotePrefix !== undefined) out.quotePrefix = reqStr(patch.quotePrefix, 16, 'QT');
  if (patch.nextQuoteNumber !== undefined) {
    out.nextQuoteNumber = Math.max(1, Math.round(num(patch.nextQuoteNumber, 1001)));
  }
  if (patch.defaultCurrency !== undefined) {
    out.defaultCurrency = sanitizeCurrency(patch.defaultCurrency, 'INR');
  }
  if (patch.defaultTaxEnabled !== undefined) out.defaultTaxEnabled = Boolean(patch.defaultTaxEnabled);
  if (patch.defaultTaxLabel !== undefined) out.defaultTaxLabel = str(patch.defaultTaxLabel, 40);
  if (patch.defaultTaxRate !== undefined) out.defaultTaxRate = clampPct(patch.defaultTaxRate, 18);
  if (patch.taxMode !== undefined) {
    out.taxMode = patch.taxMode === 'inclusive' ? 'inclusive' : 'exclusive';
  }
  if (patch.defaultPaymentTerms !== undefined) {
    out.defaultPaymentTerms = str(patch.defaultPaymentTerms, 160);
  }
  if (patch.defaultNotes !== undefined) out.defaultNotes = str(patch.defaultNotes, 2000);
  if (patch.defaultPaymentInstructions !== undefined) {
    out.defaultPaymentInstructions = str(patch.defaultPaymentInstructions, 1000);
  }
  if (patch.bankDetails !== undefined) out.bankDetails = str(patch.bankDetails, 1000);
  if (patch.upiEnabled !== undefined) out.upiEnabled = Boolean(patch.upiEnabled);
  if (patch.upiId !== undefined) out.upiId = str(patch.upiId, 120);
  if (patch.upiPayeeName !== undefined) out.upiPayeeName = str(patch.upiPayeeName, 120);
  if (patch.upiQrMode !== undefined) {
    out.upiQrMode = patch.upiQrMode === 'static' ? 'static' : 'dynamic';
  }
  if (patch.upiStaticQrDataUrl !== undefined) {
    out.upiStaticQrDataUrl = sanitizeAssetUrlField(patch.upiStaticQrDataUrl, 200_000);
  }
  if (patch.upiInstructions !== undefined) out.upiInstructions = str(patch.upiInstructions, 300);
  if (patch.upiQrDesign !== undefined) {
    out.upiQrDesign = sanitizeUpiQrConfig(patch.upiQrDesign);
  }
  if (patch.paymentLink !== undefined) out.paymentLink = str(patch.paymentLink, 300);
  if (patch.defaultTemplate !== undefined) {
    out.defaultTemplate = normalizeTemplateId(patch.defaultTemplate);
  }
  if (patch.defaultAccentColor !== undefined) {
    out.defaultAccentColor = str(patch.defaultAccentColor, 16);
  }
  if (patch.defaultColorTheme !== undefined) {
    const cleaned = sanitizeColorTheme(patch.defaultColorTheme);
    if (cleaned) out.defaultColorTheme = cleaned;
  }
  if (patch.customThemes !== undefined) {
    out.customThemes = sanitizeSavedThemes(patch.customThemes);
  }
  if (patch.theme !== undefined) {
    out.theme = patch.theme === 'dark' ? 'dark' : 'light';
  }
  return out;
}

export function toClientCreateDoc(uid: string, client: Client): Record<string, unknown> {
  return {
    ownerId: uid,
    salutation: normalizeSalutation(client.salutation),
    name: reqStr(client.name, 160, 'Unnamed Client'),
    company: str(client.company, 160),
    email: str(client.email, 200),
    phone: str(client.phone, 40),
    billingAddress: str(client.billingAddress, 400),
    country: str(client.country, 80),
    taxNumber: str(client.taxNumber, 80),
    notes: str(client.notes, 2000),
    archived: Boolean(client.archived),
  };
}

export function toClientUpdateDoc(client: Client): Record<string, unknown> {
  return {
    salutation: normalizeSalutation(client.salutation),
    name: reqStr(client.name, 160, 'Unnamed Client'),
    company: str(client.company, 160),
    email: str(client.email, 200),
    phone: str(client.phone, 40),
    billingAddress: str(client.billingAddress, 400),
    country: str(client.country, 80),
    taxNumber: str(client.taxNumber, 80),
    notes: str(client.notes, 2000),
    archived: Boolean(client.archived),
  };
}

export function toInvoiceCreateDoc(
  uid: string,
  invoice: Invoice & { projectId?: string }
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ownerId: uid,
    clientId: sanitizeDocId(invoice.clientId, 'cli'),
    documentType: invoice.documentType === 'quote' ? 'quote' : 'invoice',
    invoiceNumber: reqStr(invoice.invoiceNumber, 40, 'INV-0001'),
    templateId: normalizeTemplateId(invoice.templateId),
    accentColor: str(invoice.accentColor || invoice.colorTheme?.primary || '', 16),
    status: sanitizeInvoiceStatus(invoice.status, 'Draft'),
    issueDate: sanitizeDateStr(invoice.issueDate, toLocalIsoDate()),
    dueDate: sanitizeDateStr(invoice.dueDate, toLocalIsoDate()),
    currency: sanitizeCurrency(invoice.currency, 'INR'),
    paymentTerms: str(invoice.paymentTerms, 160),
    referenceNumber: str(invoice.referenceNumber, 80),
    taxEnabled: Boolean(invoice.taxEnabled),
    taxLabel: str(invoice.taxLabel, 40),
    taxMode: (invoice.taxMode === 'inclusive' ? 'inclusive' : 'exclusive') as TaxMode,
    discountType: (invoice.discountType === 'percentage' ? 'percentage' : 'fixed') as DiscountType,
    discountValue: nonNeg(invoice.discountValue, 0),
    invoiceTaxRate: clampPct(invoice.invoiceTaxRate, 0),
    additionalCharges: nonNeg(invoice.additionalCharges, 0),
    subtotal: nonNeg(invoice.subtotal, 0),
    totalDiscounts: nonNeg(invoice.totalDiscounts, 0),
    totalTaxes: nonNeg(invoice.totalTaxes, 0),
    grandTotal: nonNeg(invoice.grandTotal, 0),
    amountPaid: nonNeg(invoice.amountPaid, 0),
    outstandingBalance: nonNeg(invoice.outstandingBalance, 0),
    paymentInstructions: str(invoice.paymentInstructions, 1000),
    notes: str(invoice.notes, 2000),
    terms: str(invoice.terms, 2000),
    signatureName: str(invoice.signatureName, 120),
    customFields: sanitizeCustomFields(invoice.customFields),
    businessSnapshot: sanitizeBusinessSnapshot(invoice.businessSnapshot),
    clientSnapshot: sanitizeClientSnapshot(invoice.clientSnapshot),
  };

  if (invoice.projectId && isValidFirestoreId(invoice.projectId)) {
    out.projectId = invoice.projectId;
  }
  const colorTheme = sanitizeColorTheme(invoice.colorTheme);
  if (colorTheme) {
    out.colorTheme = colorTheme;
  }
  const upiSnapshot = sanitizeUpiSnapshot(invoice.upiSnapshot);
  if (upiSnapshot) {
    out.upiSnapshot = upiSnapshot;
  }
  return out;
}

export function toInvoiceUpdateDoc(
  uid: string,
  invoice: Invoice & { projectId?: string }
): Record<string, unknown> {
  const docBody = toInvoiceCreateDoc(uid, invoice);
  delete docBody.ownerId;
  return docBody;
}

export function toInvoiceItemCreateDoc(
  uid: string,
  invoiceId: string,
  item: InvoiceItem,
  idx: number
): Record<string, unknown> {
  return {
    ownerId: uid,
    invoiceId: sanitizeDocId(invoiceId, 'inv'),
    sortOrder: nonNeg(item.sortOrder ?? idx, idx),
    description: reqStr(item.description, 400, 'Service / Line Item'),
    quantity: Math.max(0.01, num(item.quantity, 1)),
    unit: str(item.unit, 40),
    unitPrice: nonNeg(item.unitPrice, 0),
    discountType: (item.discountType === 'percentage' ? 'percentage' : 'fixed') as DiscountType,
    discountValue: nonNeg(item.discountValue, 0),
    taxRate: clampPct(item.taxRate, 0),
    lineTotal: nonNeg(item.lineTotal, 0),
  };
}

export function toInvoiceItemUpdateDoc(item: InvoiceItem, idx: number): Record<string, unknown> {
  return {
    sortOrder: nonNeg(item.sortOrder ?? idx, idx),
    description: reqStr(item.description, 400, 'Service / Line Item'),
    quantity: Math.max(0.01, num(item.quantity, 1)),
    unit: str(item.unit, 40),
    unitPrice: nonNeg(item.unitPrice, 0),
    discountType: (item.discountType === 'percentage' ? 'percentage' : 'fixed') as DiscountType,
    discountValue: nonNeg(item.discountValue, 0),
    taxRate: clampPct(item.taxRate, 0),
    lineTotal: nonNeg(item.lineTotal, 0),
  };
}

export function toPaymentCreateDoc(uid: string, payment: Payment): Record<string, unknown> {
  const out: Record<string, unknown> = {
    ownerId: uid,
    receiptNumber: str(payment.receiptNumber, 40),
    invoiceNumber: str(payment.invoiceNumber, 40),
    clientId: sanitizeDocId(payment.clientId, 'cli'),
    clientName: str(payment.clientName, 160),
    amount: Math.max(0.01, num(payment.amount, 0.01)),
    currency: sanitizeCurrency(payment.currency, 'INR'),
    paymentDate: sanitizeDateStr(payment.paymentDate, toLocalIsoDate()),
    method: sanitizePaymentMethod(payment.method, 'Bank Transfer'),
    referenceNumber: str(payment.referenceNumber, 120),
    notes: str(payment.notes, 1000),
  };
  if (payment.invoiceId && isValidFirestoreId(payment.invoiceId)) {
    out.invoiceId = payment.invoiceId;
  } else {
    out.invoiceId = '';
  }
  return out;
}

export function toPaymentUpdateDoc(
  patch: Partial<Pick<Payment, 'receiptNumber' | 'amount' | 'paymentDate' | 'method' | 'referenceNumber' | 'notes'>>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (patch.receiptNumber !== undefined) out.receiptNumber = str(patch.receiptNumber, 40);
  if (patch.amount !== undefined) out.amount = Math.max(0.01, num(patch.amount, 0.01));
  if (patch.paymentDate !== undefined) out.paymentDate = sanitizeDateStr(patch.paymentDate);
  if (patch.method !== undefined) out.method = sanitizePaymentMethod(patch.method);
  if (patch.referenceNumber !== undefined) out.referenceNumber = str(patch.referenceNumber, 120);
  if (patch.notes !== undefined) out.notes = str(patch.notes, 1000);
  return out;
}

export function toUpiPaymentRequestCreateDoc(
  uid: string,
  req: Omit<UpiPaymentRequest, 'createdAt' | 'updatedAt' | 'paymentStatus' | 'transactionReference' | 'linkedPaymentId'>
): Record<string, unknown> {
  const paymentId = sanitizeDocId(req.paymentId, 'upiqr');
  const invoiceId = req.invoiceId && isValidFirestoreId(req.invoiceId) ? req.invoiceId : '';
  const roundedAmount = Math.round(Math.max(0.01, Math.min(99_999_999.99, num(req.amount, 0.01))) * 100) / 100;
  return {
    paymentId,
    userId: uid,
    invoiceId,
    invoiceNumber: str(req.invoiceNumber, 40).trim(),
    customerName: str(req.customerName, 160).trim(),
    upiId: str(req.upiId, 120).trim(),
    payeeName: reqStr(req.payeeName, 120, 'Business'),
    amount: roundedAmount,
    currency: 'INR',
    paymentDescription: str(req.paymentDescription, 120).trim(),
    paymentStatus: 'Awaiting payment' as UpiPaymentStatus,
    transactionReference: '',
    linkedPaymentId: '',
  };
}

export function toTransactionCreateDoc(uid: string, tx: Transaction): Record<string, unknown> {
  const txType: TransactionType = VALID_TX_TYPES.has(tx.type) ? tx.type : 'Income';
  const out: Record<string, unknown> = {
    ownerId: uid,
    date: sanitizeDateStr(tx.date, toLocalIsoDate()),
    description: reqStr(tx.description, 300, 'Transaction'),
    clientName: str(tx.clientName, 160),
    invoiceNumber: str(tx.invoiceNumber, 40),
    type: txType,
    amount: num(tx.amount, 0),
    currency: sanitizeCurrency(tx.currency, 'INR'),
    method: sanitizePaymentMethod(tx.method, 'Bank Transfer'),
    notes: str(tx.notes, 1000),
  };
  if (tx.clientId) out.clientId = str(tx.clientId, 128);
  if (tx.invoiceId) out.invoiceId = str(tx.invoiceId, 128);
  if (tx.paymentId) out.paymentId = str(tx.paymentId, 128);
  return out;
}

export function toTransactionUpdateDoc(tx: Transaction): Record<string, unknown> {
  const txType: TransactionType = VALID_TX_TYPES.has(tx.type) ? tx.type : 'Income';
  return {
    date: sanitizeDateStr(tx.date, toLocalIsoDate()),
    description: reqStr(tx.description, 300, 'Transaction'),
    type: txType,
    amount: num(tx.amount, 0),
    currency: sanitizeCurrency(tx.currency, 'INR'),
    method: sanitizePaymentMethod(tx.method, 'Bank Transfer'),
    notes: str(tx.notes, 1000),
  };
}

export function toNotificationCreateDoc(
  uid: string,
  notif: Omit<NotificationItem, 'ownerId' | 'createdAt'>
): Record<string, unknown> {
  const type = (['info', 'success', 'warning', 'error'] as const).includes(notif.type)
    ? notif.type
    : 'info';
  return {
    ownerId: uid,
    title: reqStr(notif.title, 160, 'Notification'),
    message: str(notif.message, 400),
    type,
    read: Boolean(notif.read),
  };
}

export function toActivityLogCreateDoc(
  uid: string,
  entry: Omit<ActivityLog, 'ownerId' | 'createdAt'>
): Record<string, unknown> {
  const entityType = VALID_ACTIVITY_ENTITIES.has(entry.entityType)
    ? entry.entityType
    : 'settings';
  return {
    ownerId: uid,
    action: reqStr(entry.action, 80, 'EVENT'),
    entityType,
    entityId: sanitizeDocId(entry.entityId, 'ent'),
    entityLabel: str(entry.entityLabel, 160),
    summary: reqStr(entry.summary, 400, entry.action || 'Activity event'),
  };
}

// --- Deserializers from Firestore Docs ---

export function mapBusinessProfileDoc(uid: string, data: Record<string, unknown>): BusinessProfile {
  return {
    ownerId: String(data.ownerId || uid),
    businessName: String(data.businessName || 'My Freelance Studio'),
    logoDataUrl: data.logoDataUrl ? String(data.logoDataUrl) : '',
    email: data.email ? String(data.email) : '',
    phone: data.phone ? String(data.phone) : '',
    address: data.address ? String(data.address) : '',
    website: data.website ? String(data.website) : '',
    country: data.country ? String(data.country) : '',
    taxNumber: data.taxNumber ? String(data.taxNumber) : '',
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapSettingsDoc(uid: string, data: Record<string, unknown>): ApplicationSettings {
  return {
    ownerId: String(data.ownerId || uid),
    invoicePrefix: String(data.invoicePrefix || 'INV'),
    nextInvoiceNumber: num(data.nextInvoiceNumber, 1001),
    quotePrefix: String(data.quotePrefix || 'QT'),
    nextQuoteNumber: num(data.nextQuoteNumber, 1001),
    defaultCurrency: sanitizeCurrency(data.defaultCurrency, 'INR'),
    defaultTaxEnabled: Boolean(data.defaultTaxEnabled),
    defaultTaxLabel: data.defaultTaxLabel ? String(data.defaultTaxLabel) : 'GST',
    defaultTaxRate: num(data.defaultTaxRate, 18),
    taxMode: (data.taxMode === 'inclusive' ? 'inclusive' : 'exclusive') as TaxMode,
    defaultPaymentTerms: String(data.defaultPaymentTerms || 'Net 15'),
    defaultNotes: String(data.defaultNotes || 'Thank you for your business.'),
    defaultPaymentInstructions: String(data.defaultPaymentInstructions || ''),
    bankDetails: String(data.bankDetails || ''),
    upiEnabled: Boolean(data.upiEnabled),
    upiId: String(data.upiId || ''),
    upiPayeeName: data.upiPayeeName ? String(data.upiPayeeName) : '',
    upiQrMode: (data.upiQrMode === 'static' ? 'static' : 'dynamic') as UpiQrMode,
    upiStaticQrDataUrl: data.upiStaticQrDataUrl ? String(data.upiStaticQrDataUrl) : '',
    upiInstructions: data.upiInstructions ? String(data.upiInstructions) : '',
    upiQrDesign:
      data.upiQrDesign && typeof data.upiQrDesign === 'object'
        ? sanitizeUpiQrConfig(data.upiQrDesign as Partial<UpiQrCardConfig>)
        : undefined,
    paymentLink: String(data.paymentLink || ''),
    defaultTemplate: normalizeTemplateId(data.defaultTemplate ? String(data.defaultTemplate) : undefined),
    defaultAccentColor: data.defaultAccentColor ? String(data.defaultAccentColor) : '',
    defaultColorTheme:
      sanitizeColorTheme(data.defaultColorTheme as InvoiceColorTheme | undefined) || INVOICE_THEME_PRESETS[0],
    customThemes: Array.isArray(data.customThemes)
      ? sanitizeSavedThemes(data.customThemes as SavedInvoiceTheme[])
      : [],
    theme: data.theme === 'dark' ? 'dark' : 'light',
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapClientDoc(id: string, data: Record<string, unknown>): Client {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    salutation: normalizeSalutation(data.salutation),
    name: String(data.name || ''),
    company: data.company ? String(data.company) : '',
    email: data.email ? String(data.email) : '',
    phone: data.phone ? String(data.phone) : '',
    billingAddress: data.billingAddress ? String(data.billingAddress) : '',
    country: data.country ? String(data.country) : '',
    taxNumber: data.taxNumber ? String(data.taxNumber) : '',
    notes: data.notes ? String(data.notes) : '',
    archived: Boolean(data.archived),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapInvoiceItemDoc(
  id: string,
  invoiceId: string,
  data: Record<string, unknown>
): InvoiceItem {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    invoiceId: String(data.invoiceId || invoiceId),
    sortOrder: num(data.sortOrder, 0),
    description: String(data.description || ''),
    quantity: num(data.quantity, 1),
    unit: data.unit ? String(data.unit) : '',
    unitPrice: num(data.unitPrice, 0),
    discountType: (data.discountType === 'percentage' ? 'percentage' : 'fixed') as DiscountType,
    discountValue: num(data.discountValue, 0),
    taxRate: num(data.taxRate, 0),
    lineTotal: num(data.lineTotal, 0),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapInvoiceDoc(
  id: string,
  data: Record<string, unknown>,
  items: InvoiceItem[] = []
): Invoice {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    clientId: String(data.clientId || ''),
    documentType: data.documentType === 'quote' ? 'quote' : 'invoice',
    invoiceNumber: String(data.invoiceNumber || ''),
    templateId: normalizeTemplateId(data.templateId ? String(data.templateId) : undefined),
    accentColor: data.accentColor ? String(data.accentColor) : '',
    colorTheme: (data.colorTheme as InvoiceColorTheme | undefined) ?? undefined,
    status: sanitizeInvoiceStatus(data.status, 'Draft'),
    issueDate: String(data.issueDate || ''),
    dueDate: String(data.dueDate || ''),
    currency: sanitizeCurrency(data.currency, 'INR'),
    paymentTerms: data.paymentTerms ? String(data.paymentTerms) : '',
    referenceNumber: data.referenceNumber ? String(data.referenceNumber) : '',
    taxEnabled: Boolean(data.taxEnabled),
    taxLabel: data.taxLabel ? String(data.taxLabel) : '',
    taxMode: (data.taxMode === 'inclusive' ? 'inclusive' : 'exclusive') as TaxMode,
    discountType: (data.discountType === 'percentage' ? 'percentage' : 'fixed') as DiscountType,
    discountValue: num(data.discountValue, 0),
    invoiceTaxRate: num(data.invoiceTaxRate, 0),
    additionalCharges: num(data.additionalCharges, 0),
    subtotal: num(data.subtotal, 0),
    totalDiscounts: num(data.totalDiscounts, 0),
    totalTaxes: num(data.totalTaxes, 0),
    grandTotal: num(data.grandTotal, 0),
    amountPaid: num(data.amountPaid, 0),
    outstandingBalance: num(data.outstandingBalance, 0),
    paymentInstructions: data.paymentInstructions ? String(data.paymentInstructions) : '',
    notes: data.notes ? String(data.notes) : '',
    terms: data.terms ? String(data.terms) : '',
    signatureName: data.signatureName ? String(data.signatureName) : '',
    customFields: Array.isArray(data.customFields)
      ? sanitizeCustomFields(data.customFields as InvoiceCustomField[])
      : [],
    upiSnapshot: (data.upiSnapshot as UpiSnapshot | undefined) ?? undefined,
    businessSnapshot: (data.businessSnapshot as BusinessSnapshot) || {
      businessName: 'Business',
    },
    clientSnapshot: (data.clientSnapshot as ClientSnapshot) || { name: 'Client' },
    items,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapPaymentDoc(id: string, data: Record<string, unknown>): Payment {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    receiptNumber: data.receiptNumber ? String(data.receiptNumber) : '',
    invoiceId: data.invoiceId ? String(data.invoiceId) : '',
    invoiceNumber: data.invoiceNumber ? String(data.invoiceNumber) : '',
    clientId: String(data.clientId || ''),
    clientName: data.clientName ? String(data.clientName) : '',
    amount: num(data.amount, 0),
    currency: sanitizeCurrency(data.currency, 'INR'),
    paymentDate: String(data.paymentDate || ''),
    method: sanitizePaymentMethod(data.method, 'Bank Transfer'),
    referenceNumber: data.referenceNumber ? String(data.referenceNumber) : '',
    notes: data.notes ? String(data.notes) : '',
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapUpiPaymentRequestDoc(
  id: string,
  data: Record<string, unknown>
): UpiPaymentRequest {
  const rawStatus = String(data.paymentStatus || 'Awaiting payment');
  const paymentStatus: UpiPaymentStatus =
    rawStatus === 'Paid' || rawStatus === 'Cancelled' ? rawStatus : 'Awaiting payment';
  return {
    paymentId: String(data.paymentId || id),
    userId: String(data.userId || ''),
    invoiceId: data.invoiceId ? String(data.invoiceId) : '',
    invoiceNumber: data.invoiceNumber ? String(data.invoiceNumber) : '',
    customerName: data.customerName ? String(data.customerName) : '',
    upiId: String(data.upiId || ''),
    payeeName: String(data.payeeName || ''),
    amount: num(data.amount, 0),
    currency: 'INR',
    paymentDescription: data.paymentDescription ? String(data.paymentDescription) : '',
    paymentStatus,
    transactionReference: data.transactionReference ? String(data.transactionReference) : '',
    linkedPaymentId: data.linkedPaymentId ? String(data.linkedPaymentId) : '',
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapTransactionDoc(id: string, data: Record<string, unknown>): Transaction {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    date: String(data.date || ''),
    description: String(data.description || ''),
    clientId: data.clientId ? String(data.clientId) : '',
    clientName: data.clientName ? String(data.clientName) : '',
    invoiceId: data.invoiceId ? String(data.invoiceId) : '',
    invoiceNumber: data.invoiceNumber ? String(data.invoiceNumber) : '',
    paymentId: data.paymentId ? String(data.paymentId) : '',
    type: (VALID_TX_TYPES.has(data.type as TransactionType)
      ? data.type
      : 'Income') as TransactionType,
    amount: num(data.amount, 0),
    currency: sanitizeCurrency(data.currency, 'INR'),
    method: sanitizePaymentMethod(data.method, 'Bank Transfer'),
    notes: data.notes ? String(data.notes) : '',
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapNotificationDoc(id: string, data: Record<string, unknown>): NotificationItem {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    title: String(data.title || 'Notification'),
    message: String(data.message || ''),
    type: (['info', 'success', 'warning', 'error'].includes(String(data.type))
      ? data.type
      : 'info') as NotificationItem['type'],
    read: Boolean(data.read),
    createdAt: tsToIso(data.createdAt),
  };
}

export function mapActivityLogDoc(id: string, data: Record<string, unknown>): ActivityLog {
  const et = String(data.entityType || 'settings');
  return {
    id,
    ownerId: String(data.ownerId || ''),
    action: String(data.action || 'EVENT'),
    entityType: (et === 'project' ? 'client' : et) as ActivityLog['entityType'],
    entityId: String(data.entityId || id),
    entityLabel: data.entityLabel ? String(data.entityLabel) : '',
    summary: String(data.summary || ''),
    createdAt: tsToIso(data.createdAt),
  };
}

export const MAX_PLAIN_BATCH_OPS = 450;
// Firestore enforces a hard limit of 20 cross-document get/exists/getAfter/existsAfter calls per batch/transaction.
export const MAX_ATOMIC_INVOICE_ITEMS = 6;
export const MAX_INVOICE_CREATE_BATCH_OPS = 4;
export const MAX_ITEM_MUTATION_BATCH_OPS = 4;
export const MAX_PAYMENT_CREATE_BATCH_OPS = 2;

const ALLOWED_BUSINESS_PROFILE_KEYS = new Set([
  'ownerId',
  'businessName',
  'logoDataUrl',
  'email',
  'phone',
  'address',
  'website',
  'country',
  'taxNumber',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_SETTINGS_KEYS = new Set([
  'ownerId',
  'invoicePrefix',
  'nextInvoiceNumber',
  'quotePrefix',
  'nextQuoteNumber',
  'defaultCurrency',
  'defaultTaxEnabled',
  'defaultTaxLabel',
  'defaultTaxRate',
  'taxMode',
  'defaultPaymentTerms',
  'defaultNotes',
  'defaultPaymentInstructions',
  'bankDetails',
  'upiEnabled',
  'upiId',
  'upiPayeeName',
  'upiQrMode',
  'upiStaticQrDataUrl',
  'upiInstructions',
  'upiQrDesign',
  'paymentLink',
  'defaultTemplate',
  'defaultAccentColor',
  'defaultColorTheme',
  'customThemes',
  'theme',
  'createdAt',
  'updatedAt',
]);

export function needsBusinessProfileSchemaRepair(data: Record<string, unknown>, uid: string): boolean {
  if (data.ownerId !== uid) return true;
  if (typeof data.businessName !== 'string' || !data.businessName.trim()) return true;
  if (!data.createdAt || !data.updatedAt) return true;
  for (const key of Object.keys(data)) {
    if (!ALLOWED_BUSINESS_PROFILE_KEYS.has(key)) return true;
  }
  return false;
}

export function needsSettingsSchemaRepair(data: Record<string, unknown>, uid: string): boolean {
  if (data.ownerId !== uid) return true;
  if (typeof data.invoicePrefix !== 'string' || !data.invoicePrefix.trim()) return true;
  if (typeof data.nextInvoiceNumber !== 'number' || data.nextInvoiceNumber < 1) return true;
  if (typeof data.defaultCurrency !== 'string' || !/^[A-Z]{3}$/.test(data.defaultCurrency)) {
    return true;
  }
  if (typeof data.defaultTemplate !== 'string' || !data.defaultTemplate) return true;
  if (data.theme !== 'dark' && data.theme !== 'light') return true;
  if (!data.createdAt || !data.updatedAt) return true;
  for (const key of Object.keys(data)) {
    if (!ALLOWED_SETTINGS_KEYS.has(key)) return true;
  }
  return false;
}

const INVOICE_REQUIRED_KEYS = [
  'ownerId',
  'clientId',
  'invoiceNumber',
  'templateId',
  'status',
  'issueDate',
  'dueDate',
  'currency',
  'grandTotal',
  'amountPaid',
  'outstandingBalance',
  'createdAt',
  'updatedAt',
] as const;

const INVOICE_ALLOWED_KEYS = new Set([
  'ownerId',
  'clientId',
  'projectId',
  'documentType',
  'invoiceNumber',
  'templateId',
  'accentColor',
  'colorTheme',
  'status',
  'issueDate',
  'dueDate',
  'currency',
  'paymentTerms',
  'referenceNumber',
  'taxEnabled',
  'taxLabel',
  'taxMode',
  'discountType',
  'discountValue',
  'invoiceTaxRate',
  'additionalCharges',
  'subtotal',
  'totalDiscounts',
  'totalTaxes',
  'grandTotal',
  'amountPaid',
  'outstandingBalance',
  'paymentInstructions',
  'notes',
  'terms',
  'signatureName',
  'customFields',
  'upiSnapshot',
  'businessSnapshot',
  'clientSnapshot',
  'createdAt',
  'updatedAt',
]);

const COLOR_THEME_REQUIRED_KEYS = [
  'name',
  'primary',
  'darkPrimary',
  'secondary',
  'lightBg',
  'surface',
  'tableHeader',
  'totalHighlight',
  'border',
  'textPrimary',
  'textInverse',
] as const;

const COLOR_THEME_ALLOWED_KEYS = new Set(['presetId', ...COLOR_THEME_REQUIRED_KEYS]);

const RULE_TEMPLATES = new Set([
  'bold-statement',
  'minimal-editorial',
  'modern-card',
  'editorial-split',
  'gradient-studio',
  'framed-qr',
  'creative-agency',
]);

const INVOICE_ITEM_REQUIRED_KEYS = [
  'ownerId',
  'invoiceId',
  'sortOrder',
  'description',
  'quantity',
  'unitPrice',
  'lineTotal',
  'createdAt',
  'updatedAt',
] as const;

const INVOICE_ITEM_ALLOWED_KEYS = new Set([
  'ownerId',
  'invoiceId',
  'sortOrder',
  'description',
  'quantity',
  'unit',
  'unitPrice',
  'discountType',
  'discountValue',
  'taxRate',
  'lineTotal',
  'createdAt',
  'updatedAt',
]);

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isFiniteNonNeg(val: unknown): boolean {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

export function validateInvoicePayloadForRules(
  data: Record<string, unknown>,
  expectedUid: string,
  options?: { includeTimestamps?: boolean }
): string[] {
  const issues: string[] = [];
  const checkTimestamps = options?.includeTimestamps ?? false;
  const required = checkTimestamps
    ? INVOICE_REQUIRED_KEYS
    : INVOICE_REQUIRED_KEYS.filter((k) => k !== 'createdAt' && k !== 'updatedAt');

  for (const key of required) {
    if (!(key in data)) issues.push(`missing required key "${key}"`);
  }
  for (const key of Object.keys(data)) {
    if (!INVOICE_ALLOWED_KEYS.has(key)) issues.push(`unexpected key "${key}"`);
  }
  if (typeof data.ownerId !== 'string' || data.ownerId !== expectedUid || !isValidFirestoreId(data.ownerId)) {
    issues.push('ownerId does not match authenticated user or invalid ID');
  }
  if (typeof data.clientId !== 'string' || !isValidFirestoreId(data.clientId)) {
    issues.push('clientId is invalid');
  }
  if ('projectId' in data && (typeof data.projectId !== 'string' || data.projectId.length > 128)) {
    issues.push('projectId invalid');
  }
  if ('documentType' in data && data.documentType !== 'invoice' && data.documentType !== 'quote') {
    issues.push('documentType invalid');
  }
  if (
    typeof data.invoiceNumber !== 'string' ||
    data.invoiceNumber.length < 1 ||
    data.invoiceNumber.length > 40
  ) {
    issues.push('invoiceNumber must be 1-40 characters');
  }
  if (typeof data.templateId !== 'string' || !RULE_TEMPLATES.has(data.templateId)) {
    issues.push(`templateId "${String(data.templateId)}" invalid`);
  }
  if ('accentColor' in data && (typeof data.accentColor !== 'string' || data.accentColor.length > 16)) {
    issues.push('accentColor exceeds 16 chars');
  }
  if ('colorTheme' in data) {
    const t = data.colorTheme;
    if (!isPlainRecord(t)) {
      issues.push('colorTheme must be a map');
    } else {
      for (const k of COLOR_THEME_REQUIRED_KEYS) {
        if (!(k in t)) issues.push(`colorTheme missing "${k}"`);
      }
      for (const k of Object.keys(t)) {
        if (!COLOR_THEME_ALLOWED_KEYS.has(k)) issues.push(`colorTheme extra key "${k}"`);
      }
      if ('presetId' in t && (typeof t.presetId !== 'string' || t.presetId.length > 48)) {
        issues.push('colorTheme.presetId invalid');
      }
      if (typeof t.name !== 'string' || t.name.length < 1 || t.name.length > 60) {
        issues.push('colorTheme.name must be 1-60 chars');
      }
      for (const k of COLOR_THEME_REQUIRED_KEYS.slice(1)) {
        if (typeof t[k] !== 'string' || (t[k] as string).length > 16) {
          issues.push(`colorTheme.${k} invalid`);
        }
      }
    }
  }
  if (typeof data.status !== 'string' || !VALID_INVOICE_STATUSES.has(data.status as InvoiceStatus)) {
    issues.push(`status "${String(data.status)}" invalid`);
  }
  if (typeof data.issueDate !== 'string' || data.issueDate.length > 20) {
    issues.push('issueDate invalid');
  }
  if (typeof data.dueDate !== 'string' || data.dueDate.length > 20) {
    issues.push('dueDate invalid');
  }
  if (typeof data.currency !== 'string' || !/^[A-Z]{3}$/.test(data.currency)) {
    issues.push('currency must be 3 uppercase letters');
  }
  if ('paymentTerms' in data && (typeof data.paymentTerms !== 'string' || data.paymentTerms.length > 160)) {
    issues.push('paymentTerms exceeds 160 chars');
  }
  if ('referenceNumber' in data && (typeof data.referenceNumber !== 'string' || data.referenceNumber.length > 80)) {
    issues.push('referenceNumber exceeds 80 chars');
  }
  if ('taxEnabled' in data && typeof data.taxEnabled !== 'boolean') {
    issues.push('taxEnabled must be boolean');
  }
  if ('taxLabel' in data && (typeof data.taxLabel !== 'string' || data.taxLabel.length > 40)) {
    issues.push('taxLabel exceeds 40 chars');
  }
  if ('taxMode' in data && data.taxMode !== 'exclusive' && data.taxMode !== 'inclusive') {
    issues.push('taxMode invalid');
  }
  if ('discountType' in data && data.discountType !== 'percentage' && data.discountType !== 'fixed') {
    issues.push('discountType invalid');
  }
  for (const numKey of [
    'discountValue',
    'additionalCharges',
    'subtotal',
    'totalDiscounts',
    'totalTaxes',
    'grandTotal',
    'amountPaid',
    'outstandingBalance',
  ] as const) {
    if (numKey in data && !isFiniteNonNeg(data[numKey])) {
      issues.push(`${numKey} must be a non-negative finite number`);
    }
  }
  if (
    'invoiceTaxRate' in data &&
    (typeof data.invoiceTaxRate !== 'number' ||
      !Number.isFinite(data.invoiceTaxRate) ||
      data.invoiceTaxRate < 0 ||
      data.invoiceTaxRate > 100)
  ) {
    issues.push('invoiceTaxRate must be 0-100');
  }
  if ('paymentInstructions' in data && (typeof data.paymentInstructions !== 'string' || data.paymentInstructions.length > 1000)) {
    issues.push('paymentInstructions exceeds 1000 chars');
  }
  if ('notes' in data && (typeof data.notes !== 'string' || data.notes.length > 2000)) {
    issues.push('notes exceeds 2000 chars');
  }
  if ('terms' in data && (typeof data.terms !== 'string' || data.terms.length > 2000)) {
    issues.push('terms exceeds 2000 chars');
  }
  if ('signatureName' in data && (typeof data.signatureName !== 'string' || data.signatureName.length > 120)) {
    issues.push('signatureName exceeds 120 chars');
  }
  if ('customFields' in data) {
    const fields = data.customFields;
    if (!Array.isArray(fields) || fields.length > 10) {
      issues.push('customFields must be a list of <= 10 items');
    } else {
      for (let i = 0; i < fields.length; i += 1) {
        const fi = fields[i];
        if (!isPlainRecord(fi)) {
          issues.push(`customFields[${i}] must be a map`);
          continue;
        }
        const fKeys = Object.keys(fi);
        if (!['id', 'label', 'value'].every((k) => k in fi) || fKeys.length !== 3) {
          issues.push(`customFields[${i}] must have exactly id, label, value`);
        }
        if (typeof fi.id !== 'string' || fi.id.length < 1 || fi.id.length > 128) {
          issues.push(`customFields[${i}].id invalid`);
        }
        if (typeof fi.label !== 'string' || fi.label.length > 80) {
          issues.push(`customFields[${i}].label exceeds 80 chars`);
        }
        if (typeof fi.value !== 'string' || fi.value.length > 240) {
          issues.push(`customFields[${i}].value exceeds 240 chars`);
        }
      }
    }
  }
  if ('upiSnapshot' in data) {
    const u = data.upiSnapshot;
    const allowedUpiKeys = new Set([
      'enabled',
      'upiId',
      'payeeName',
      'qrMode',
      'staticQrDataUrl',
      'instructions',
    ]);
    if (!isPlainRecord(u) || Object.keys(u).length > 8) {
      issues.push('upiSnapshot must be a map of <= 8 keys');
    } else {
      for (const k of Object.keys(u)) {
        if (!allowedUpiKeys.has(k)) issues.push(`upiSnapshot unexpected key "${k}"`);
      }
      if ('enabled' in u && typeof u.enabled !== 'boolean') {
        issues.push('upiSnapshot.enabled must be boolean');
      }
      if ('upiId' in u && (typeof u.upiId !== 'string' || u.upiId.length > 120)) {
        issues.push('upiSnapshot.upiId invalid');
      }
      if ('payeeName' in u && (typeof u.payeeName !== 'string' || u.payeeName.length > 120)) {
        issues.push('upiSnapshot.payeeName invalid');
      }
      if ('qrMode' in u && u.qrMode !== 'dynamic' && u.qrMode !== 'static') {
        issues.push('upiSnapshot.qrMode invalid');
      }
      if (
        'staticQrDataUrl' in u &&
        (typeof u.staticQrDataUrl !== 'string' || u.staticQrDataUrl.length > 200_000)
      ) {
        issues.push('upiSnapshot.staticQrDataUrl invalid');
      }
      if (
        'instructions' in u &&
        (typeof u.instructions !== 'string' || u.instructions.length > 300)
      ) {
        issues.push('upiSnapshot.instructions invalid');
      }
    }
  }
  if ('businessSnapshot' in data && (!isPlainRecord(data.businessSnapshot) || Object.keys(data.businessSnapshot).length > 12)) {
    issues.push('businessSnapshot must be a map of <= 12 keys');
  }
  if ('clientSnapshot' in data) {
    if (!isPlainRecord(data.clientSnapshot) || Object.keys(data.clientSnapshot).length > 12) {
      issues.push('clientSnapshot must be a map of <= 12 keys');
    } else if (
      'salutation' in data.clientSnapshot &&
      (typeof data.clientSnapshot.salutation !== 'string' ||
        !(CLIENT_SALUTATIONS as readonly string[]).includes(data.clientSnapshot.salutation))
    ) {
      issues.push('clientSnapshot.salutation invalid');
    }
  }
  return issues;
}

export function validateInvoiceItemPayloadForRules(
  data: Record<string, unknown>,
  expectedUid: string,
  expectedInvoiceId: string,
  options?: { includeTimestamps?: boolean }
): string[] {
  const issues: string[] = [];
  const checkTimestamps = options?.includeTimestamps ?? false;
  const required = checkTimestamps
    ? INVOICE_ITEM_REQUIRED_KEYS
    : INVOICE_ITEM_REQUIRED_KEYS.filter((k) => k !== 'createdAt' && k !== 'updatedAt');

  for (const key of required) {
    if (!(key in data)) issues.push(`missing required key "${key}"`);
  }
  for (const key of Object.keys(data)) {
    if (!INVOICE_ITEM_ALLOWED_KEYS.has(key)) issues.push(`unexpected key "${key}"`);
  }
  if (typeof data.ownerId !== 'string' || data.ownerId !== expectedUid || !isValidFirestoreId(data.ownerId)) {
    issues.push('ownerId mismatch');
  }
  if (typeof data.invoiceId !== 'string' || data.invoiceId !== expectedInvoiceId) {
    issues.push('invoiceId mismatch');
  }
  if (!isFiniteNonNeg(data.sortOrder)) issues.push('sortOrder invalid');
  if (typeof data.description !== 'string' || data.description.length < 1 || data.description.length > 400) {
    issues.push('description must be 1-400 chars');
  }
  if (typeof data.quantity !== 'number' || !Number.isFinite(data.quantity) || data.quantity <= 0) {
    issues.push('quantity must be > 0');
  }
  if ('unit' in data && (typeof data.unit !== 'string' || data.unit.length > 40)) {
    issues.push('unit exceeds 40 chars');
  }
  if (!isFiniteNonNeg(data.unitPrice)) issues.push('unitPrice invalid');
  if ('discountType' in data && data.discountType !== 'percentage' && data.discountType !== 'fixed') {
    issues.push('discountType invalid');
  }
  if ('discountValue' in data && !isFiniteNonNeg(data.discountValue)) {
    issues.push('discountValue invalid');
  }
  if (
    'taxRate' in data &&
    (typeof data.taxRate !== 'number' || !Number.isFinite(data.taxRate) || data.taxRate < 0 || data.taxRate > 100)
  ) {
    issues.push('taxRate must be 0-100');
  }
  if (!isFiniteNonNeg(data.lineTotal)) issues.push('lineTotal invalid');
  return issues;
}

export function buildSafeInvoiceRuleDiagnostics(
  uid: string,
  invoiceId: string,
  createData: Record<string, unknown>,
  itemCount: number,
  preflightIssues: string[]
): Record<string, unknown> {
  const approxBytes = (() => {
    try {
      return JSON.stringify(createData).length;
    } catch {
      return -1;
    }
  })();
  const upiRec = isPlainRecord(createData.upiSnapshot) ? createData.upiSnapshot : null;
  const bizRec = isPlainRecord(createData.businessSnapshot) ? createData.businessSnapshot : null;
  const cliRec = isPlainRecord(createData.clientSnapshot) ? createData.clientSnapshot : null;
  return {
    invoiceId,
    idMatchesRule: isValidFirestoreId(invoiceId),
    ownerMatchesUid: createData.ownerId === uid,
    clientIdValid: typeof createData.clientId === 'string' && isValidFirestoreId(createData.clientId),
    documentType: createData.documentType,
    templateId: createData.templateId,
    status: createData.status,
    currency: createData.currency,
    itemCount,
    keyCount: Object.keys(createData).length,
    hasColorTheme: 'colorTheme' in createData,
    hasUpiSnapshot: 'upiSnapshot' in createData,
    upiSnapshotEnabled: upiRec ? Boolean(upiRec.enabled) : false,
    upiSnapshotKeyCount: upiRec ? Object.keys(upiRec).length : 0,
    hasStaticQrDataUrl: Boolean(upiRec && upiRec.staticQrDataUrl),
    businessSnapshotKeyCount: bizRec ? Object.keys(bizRec).length : 0,
    hasLogoDataUrl: Boolean(bizRec && bizRec.logoDataUrl),
    clientSnapshotKeyCount: cliRec ? Object.keys(cliRec).length : 0,
    hasProjectId: 'projectId' in createData,
    customFieldCount: Array.isArray(createData.customFields) ? createData.customFields.length : 0,
    approxBytes,
    preflightIssues,
  };
}

export const INVOICE_ITEM_MUTABLE_KEYS = [
  'sortOrder',
  'description',
  'quantity',
  'unit',
  'unitPrice',
  'discountType',
  'discountValue',
  'taxRate',
  'lineTotal',
] as const;

export interface InvoiceItemRollbackPlan {
  restore: Record<string, unknown>;
  removeKeys: string[];
}

/**
 * Builds a rule-safe rollback patch for an existing invoice line item.
 * Only touches keys allowed by isValidInvoiceItemUpdate() and removes any
 * mutable optional key that was absent on the pre-edit snapshot.
 */
export function buildInvoiceItemRollbackSnapshot(
  prevData: Record<string, unknown>
): InvoiceItemRollbackPlan {
  const restore: Record<string, unknown> = {};
  const removeKeys: string[] = [];
  for (const key of INVOICE_ITEM_MUTABLE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(prevData, key) && prevData[key] !== undefined) {
      restore[key] = prevData[key];
    } else if (
      key === 'unit' ||
      key === 'discountType' ||
      key === 'discountValue' ||
      key === 'taxRate'
    ) {
      removeKeys.push(key);
    }
  }
  return { restore, removeKeys };
}

function stableShortHash(input: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(36);
}

/**
 * Derives deterministic Firestore document IDs for a UPI payment request so
 * retries converge on the same payment/transaction documents and can never
 * double-record the same UPI request.
 */
export function deriveDeterministicUpiPaymentIds(upiRequestId: string): {
  paymentId: string;
  transactionId: string;
} {
  const safeBase = sanitizeDocId(upiRequestId, 'upiqr');
  const maxBaseLen = 112; // 128 - 'pay_upi_'.length (8) with comfortable margin
  const normalizedBase =
    safeBase.length <= maxBaseLen
      ? safeBase
      : `${safeBase.slice(0, maxBaseLen - 9)}_${stableShortHash(safeBase)}`;
  return {
    paymentId: `pay_upi_${normalizedBase}`,
    transactionId: `tx_upi_${normalizedBase}`,
  };
}
