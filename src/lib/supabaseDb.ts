import type { User } from '@supabase/supabase-js';
import { INVOICE_THEME_PRESETS, normalizeTemplateId } from './invoiceColors';
import { createSeedWorkspace, type WorkspaceDataset } from './seedData';
import { formatSupabaseError, getSupabaseClient } from './supabase';
import type {
  ActivityLog,
  ApplicationSettings,
  BusinessProfile,
  Client,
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
  UpiQrMode,
  UpiSnapshot,
} from '../types/models';

export interface ProjectRecord {
  id: string;
  ownerId: string;
  clientId: string;
  clientName?: string;
  name: string;
  description?: string;
  category?: string;
  amount: number;
  currency: CurrencyCode;
  status: string;
  startDate?: string;
  deadline?: string;
  deliveryDate?: string;
  paymentTerms?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

function emptyToNull(val?: string | null): string | null {
  const trimmed = (val ?? '').trim();
  return trimmed ? trimmed : null;
}

function num(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function mapBusinessProfileRow(row: Record<string, unknown>): BusinessProfile {
  return {
    ownerId: String(row.owner_id || ''),
    businessName: String(row.business_name || 'My Freelance Studio'),
    logoDataUrl: row.logo_data_url ? String(row.logo_data_url) : '',
    email: row.email ? String(row.email) : '',
    phone: row.phone ? String(row.phone) : '',
    address: row.address ? String(row.address) : '',
    website: row.website ? String(row.website) : '',
    country: row.country ? String(row.country) : '',
    taxNumber: row.tax_number ? String(row.tax_number) : '',
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function toBusinessProfileRow(
  uid: string,
  profile: Partial<BusinessProfile>
): Record<string, unknown> {
  const out: Record<string, unknown> = { owner_id: uid };
  if (profile.businessName !== undefined) out.business_name = profile.businessName;
  if (profile.logoDataUrl !== undefined) out.logo_data_url = profile.logoDataUrl || '';
  if (profile.email !== undefined) out.email = profile.email || '';
  if (profile.phone !== undefined) out.phone = profile.phone || '';
  if (profile.address !== undefined) out.address = profile.address || '';
  if (profile.website !== undefined) out.website = profile.website || '';
  if (profile.country !== undefined) out.country = profile.country || '';
  if (profile.taxNumber !== undefined) out.tax_number = profile.taxNumber || '';
  return out;
}

export function mapSettingsRow(row: Record<string, unknown>): ApplicationSettings {
  return {
    ownerId: String(row.owner_id || ''),
    invoicePrefix: String(row.invoice_prefix || 'INV'),
    nextInvoiceNumber: num(row.next_invoice_number, 1001),
    quotePrefix: String(row.quote_prefix || 'QT'),
    nextQuoteNumber: num(row.next_quote_number, 1001),
    defaultCurrency: (row.default_currency as CurrencyCode) || 'INR',
    defaultTaxEnabled: Boolean(row.default_tax_enabled),
    defaultTaxLabel: row.default_tax_label ? String(row.default_tax_label) : 'GST',
    defaultTaxRate: num(row.default_tax_rate, 18),
    taxMode: (row.tax_mode as TaxMode) || 'exclusive',
    defaultPaymentTerms: String(row.default_payment_terms || 'Net 15'),
    defaultNotes: String(row.default_notes || 'Thank you for your business.'),
    defaultPaymentInstructions: String(row.default_payment_instructions || ''),
    bankDetails: String(row.bank_details || ''),
    upiEnabled: Boolean(row.upi_enabled),
    upiId: String(row.upi_id || ''),
    upiPayeeName: row.upi_payee_name ? String(row.upi_payee_name) : '',
    upiQrMode: (row.upi_qr_mode as UpiQrMode) || 'dynamic',
    upiStaticQrDataUrl: row.upi_static_qr_data_url ? String(row.upi_static_qr_data_url) : '',
    upiInstructions: row.upi_instructions ? String(row.upi_instructions) : '',
    paymentLink: String(row.payment_link || ''),
    defaultTemplate: normalizeTemplateId(row.default_template ? String(row.default_template) : undefined),
    defaultAccentColor: row.default_accent_color ? String(row.default_accent_color) : '',
    defaultColorTheme:
      (row.default_color_theme as InvoiceColorTheme | null) || INVOICE_THEME_PRESETS[0],
    customThemes: Array.isArray(row.custom_themes)
      ? (row.custom_themes as SavedInvoiceTheme[])
      : [],
    theme: row.theme === 'dark' ? 'dark' : 'light',
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function toSettingsRow(
  uid: string,
  patch: Partial<ApplicationSettings>
): Record<string, unknown> {
  const out: Record<string, unknown> = { owner_id: uid };
  if (patch.invoicePrefix !== undefined) out.invoice_prefix = patch.invoicePrefix;
  if (patch.nextInvoiceNumber !== undefined) out.next_invoice_number = patch.nextInvoiceNumber;
  if (patch.quotePrefix !== undefined) out.quote_prefix = patch.quotePrefix;
  if (patch.nextQuoteNumber !== undefined) out.next_quote_number = patch.nextQuoteNumber;
  if (patch.defaultCurrency !== undefined) out.default_currency = patch.defaultCurrency;
  if (patch.defaultTaxEnabled !== undefined) out.default_tax_enabled = patch.defaultTaxEnabled;
  if (patch.defaultTaxLabel !== undefined) out.default_tax_label = patch.defaultTaxLabel;
  if (patch.defaultTaxRate !== undefined) out.default_tax_rate = patch.defaultTaxRate;
  if (patch.taxMode !== undefined) out.tax_mode = patch.taxMode;
  if (patch.defaultPaymentTerms !== undefined) out.default_payment_terms = patch.defaultPaymentTerms;
  if (patch.defaultNotes !== undefined) out.default_notes = patch.defaultNotes;
  if (patch.defaultPaymentInstructions !== undefined) {
    out.default_payment_instructions = patch.defaultPaymentInstructions;
  }
  if (patch.bankDetails !== undefined) out.bank_details = patch.bankDetails;
  if (patch.upiEnabled !== undefined) out.upi_enabled = patch.upiEnabled;
  if (patch.upiId !== undefined) out.upi_id = patch.upiId;
  if (patch.upiPayeeName !== undefined) out.upi_payee_name = patch.upiPayeeName;
  if (patch.upiQrMode !== undefined) out.upi_qr_mode = patch.upiQrMode;
  if (patch.upiStaticQrDataUrl !== undefined) {
    out.upi_static_qr_data_url = patch.upiStaticQrDataUrl || '';
  }
  if (patch.upiInstructions !== undefined) out.upi_instructions = patch.upiInstructions;
  if (patch.paymentLink !== undefined) out.payment_link = patch.paymentLink;
  if (patch.defaultTemplate !== undefined) out.default_template = patch.defaultTemplate;
  if (patch.defaultAccentColor !== undefined) out.default_accent_color = patch.defaultAccentColor;
  if (patch.defaultColorTheme !== undefined) out.default_color_theme = patch.defaultColorTheme;
  if (patch.customThemes !== undefined) out.custom_themes = patch.customThemes;
  if (patch.theme !== undefined) out.theme = patch.theme;
  return out;
}

export function mapClientRow(row: Record<string, unknown>): Client {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    name: String(row.name),
    company: row.company ? String(row.company) : '',
    email: row.email ? String(row.email) : '',
    phone: row.phone ? String(row.phone) : '',
    billingAddress: row.billing_address ? String(row.billing_address) : '',
    country: row.country ? String(row.country) : '',
    taxNumber: row.tax_number ? String(row.tax_number) : '',
    notes: row.notes ? String(row.notes) : '',
    archived: Boolean(row.archived),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function toClientRow(uid: string, client: Client): Record<string, unknown> {
  return {
    id: client.id,
    owner_id: uid,
    name: client.name,
    company: client.company || '',
    email: client.email || '',
    phone: client.phone || '',
    billing_address: client.billingAddress || '',
    country: client.country || '',
    tax_number: client.taxNumber || '',
    notes: client.notes || '',
    archived: Boolean(client.archived),
  };
}

export function mapInvoiceItemRow(row: Record<string, unknown>): InvoiceItem {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    invoiceId: String(row.invoice_id),
    sortOrder: num(row.sort_order, 0),
    description: String(row.description),
    quantity: num(row.quantity, 1),
    unit: row.unit ? String(row.unit) : '',
    unitPrice: num(row.unit_price, 0),
    discountType: (row.discount_type as DiscountType) || 'fixed',
    discountValue: num(row.discount_value, 0),
    taxRate: num(row.tax_rate, 0),
    lineTotal: num(row.line_total, 0),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function toInvoiceItemRow(uid: string, item: InvoiceItem): Record<string, unknown> {
  return {
    id: item.id,
    owner_id: uid,
    invoice_id: item.invoiceId,
    sort_order: item.sortOrder,
    description: item.description,
    quantity: item.quantity,
    unit: item.unit || '',
    unit_price: item.unitPrice,
    discount_type: item.discountType || 'fixed',
    discount_value: item.discountValue ?? 0,
    tax_rate: item.taxRate ?? 0,
    line_total: item.lineTotal,
  };
}

export function mapInvoiceRow(
  row: Record<string, unknown>,
  items: InvoiceItem[] = []
): Invoice {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    clientId: String(row.client_id),
    documentType: row.document_type === 'quote' ? 'quote' : 'invoice',
    invoiceNumber: String(row.invoice_number),
    templateId: normalizeTemplateId(row.template_id ? String(row.template_id) : undefined),
    accentColor: row.accent_color ? String(row.accent_color) : '',
    colorTheme: (row.color_theme as InvoiceColorTheme | null) ?? undefined,
    status: row.status as InvoiceStatus,
    issueDate: String(row.issue_date),
    dueDate: String(row.due_date),
    currency: (row.currency as CurrencyCode) || 'INR',
    paymentTerms: row.payment_terms ? String(row.payment_terms) : '',
    referenceNumber: row.reference_number ? String(row.reference_number) : '',
    taxEnabled: Boolean(row.tax_enabled),
    taxLabel: row.tax_label ? String(row.tax_label) : '',
    taxMode: (row.tax_mode as TaxMode) || 'exclusive',
    discountType: (row.discount_type as DiscountType) || 'fixed',
    discountValue: num(row.discount_value, 0),
    invoiceTaxRate: num(row.invoice_tax_rate, 0),
    additionalCharges: num(row.additional_charges, 0),
    subtotal: num(row.subtotal, 0),
    totalDiscounts: num(row.total_discounts, 0),
    totalTaxes: num(row.total_taxes, 0),
    grandTotal: num(row.grand_total, 0),
    amountPaid: num(row.amount_paid, 0),
    outstandingBalance: num(row.outstanding_balance, 0),
    paymentInstructions: row.payment_instructions ? String(row.payment_instructions) : '',
    notes: row.notes ? String(row.notes) : '',
    terms: row.terms ? String(row.terms) : '',
    signatureName: row.signature_name ? String(row.signature_name) : '',
    customFields: Array.isArray(row.custom_fields)
      ? (row.custom_fields as InvoiceCustomField[])
      : [],
    upiSnapshot: (row.upi_snapshot as UpiSnapshot | null) ?? undefined,
    businessSnapshot: (row.business_snapshot as Invoice['businessSnapshot']) || {
      businessName: 'Business',
    },
    clientSnapshot: (row.client_snapshot as Invoice['clientSnapshot']) || { name: 'Client' },
    items,
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function toInvoiceRow(
  uid: string,
  invoice: Invoice & { projectId?: string }
): Record<string, unknown> {
  return {
    id: invoice.id,
    owner_id: uid,
    client_id: invoice.clientId,
    project_id: emptyToNull(invoice.projectId),
    document_type: invoice.documentType === 'quote' ? 'quote' : 'invoice',
    invoice_number: invoice.invoiceNumber,
    template_id: invoice.templateId,
    accent_color: invoice.accentColor || '',
    color_theme: invoice.colorTheme ?? null,
    status: invoice.status,
    issue_date: invoice.issueDate,
    due_date: invoice.dueDate,
    currency: invoice.currency,
    payment_terms: invoice.paymentTerms || '',
    reference_number: invoice.referenceNumber || '',
    tax_enabled: Boolean(invoice.taxEnabled),
    tax_label: invoice.taxLabel || '',
    tax_mode: invoice.taxMode || 'exclusive',
    discount_type: invoice.discountType || 'fixed',
    discount_value: invoice.discountValue ?? 0,
    invoice_tax_rate: invoice.invoiceTaxRate ?? 0,
    additional_charges: invoice.additionalCharges ?? 0,
    subtotal: invoice.subtotal,
    total_discounts: invoice.totalDiscounts,
    total_taxes: invoice.totalTaxes,
    grand_total: invoice.grandTotal,
    amount_paid: invoice.amountPaid,
    outstanding_balance: invoice.outstandingBalance,
    payment_instructions: invoice.paymentInstructions || '',
    notes: invoice.notes || '',
    terms: invoice.terms || '',
    signature_name: invoice.signatureName || '',
    custom_fields: invoice.customFields || [],
    upi_snapshot: invoice.upiSnapshot ?? null,
    business_snapshot: invoice.businessSnapshot || {},
    client_snapshot: invoice.clientSnapshot || {},
  };
}

export function mapPaymentRow(row: Record<string, unknown>): Payment {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    receiptNumber: row.receipt_number ? String(row.receipt_number) : '',
    invoiceId: row.invoice_id ? String(row.invoice_id) : '',
    invoiceNumber: row.invoice_number ? String(row.invoice_number) : '',
    clientId: String(row.client_id),
    clientName: row.client_name ? String(row.client_name) : '',
    amount: num(row.amount, 0),
    currency: (row.currency as CurrencyCode) || 'INR',
    paymentDate: String(row.payment_date),
    method: row.method as PaymentMethod,
    referenceNumber: row.reference_number ? String(row.reference_number) : '',
    notes: row.notes ? String(row.notes) : '',
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function toPaymentRow(uid: string, payment: Payment): Record<string, unknown> {
  return {
    id: payment.id,
    owner_id: uid,
    receipt_number: payment.receiptNumber || '',
    invoice_id: emptyToNull(payment.invoiceId),
    invoice_number: payment.invoiceNumber || '',
    client_id: payment.clientId,
    client_name: payment.clientName || '',
    amount: payment.amount,
    currency: payment.currency,
    payment_date: payment.paymentDate,
    method: payment.method,
    reference_number: payment.referenceNumber || '',
    notes: payment.notes || '',
  };
}

export function mapTransactionRow(row: Record<string, unknown>): Transaction {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    date: String(row.date),
    description: String(row.description),
    clientId: row.client_id ? String(row.client_id) : '',
    clientName: row.client_name ? String(row.client_name) : '',
    invoiceId: row.invoice_id ? String(row.invoice_id) : '',
    invoiceNumber: row.invoice_number ? String(row.invoice_number) : '',
    paymentId: row.payment_id ? String(row.payment_id) : '',
    type: row.type as TransactionType,
    amount: num(row.amount, 0),
    currency: (row.currency as CurrencyCode) || 'INR',
    method: row.method as PaymentMethod,
    notes: row.notes ? String(row.notes) : '',
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function toTransactionRow(uid: string, tx: Transaction): Record<string, unknown> {
  return {
    id: tx.id,
    owner_id: uid,
    date: tx.date,
    description: tx.description,
    client_id: emptyToNull(tx.clientId),
    client_name: tx.clientName || '',
    invoice_id: emptyToNull(tx.invoiceId),
    invoice_number: tx.invoiceNumber || '',
    payment_id: emptyToNull(tx.paymentId),
    type: tx.type,
    amount: tx.amount,
    currency: tx.currency,
    method: tx.method,
    notes: tx.notes || '',
  };
}

export function mapNotificationRow(row: Record<string, unknown>): NotificationItem {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    title: String(row.title),
    message: String(row.message || ''),
    type: (row.type as NotificationItem['type']) || 'info',
    read: Boolean(row.read),
    createdAt: row.created_at ? String(row.created_at) : undefined,
  };
}

export function mapActivityLogRow(row: Record<string, unknown>): ActivityLog {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    action: String(row.action),
    entityType: (row.entity_type === 'project' ? 'client' : row.entity_type) as ActivityLog['entityType'],
    entityId: String(row.entity_id),
    entityLabel: row.entity_label ? String(row.entity_label) : '',
    summary: String(row.summary),
    createdAt: row.created_at ? String(row.created_at) : undefined,
  };
}

function assertNoError(error: unknown, fallback: string): void {
  if (error) {
    throw new Error(formatSupabaseError(error, fallback));
  }
}

/**
 * Ensures public.users, business_profiles, and application_settings rows exist
 * for an authenticated Supabase Auth user (safe idempotent fallback if trigger missed).
 */
export async function ensureSupabaseUserBootstrap(user: User): Promise<void> {
  const client = getSupabaseClient();
  const uid = user.id;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const displayName =
    String(
      meta.full_name ||
        meta.name ||
        meta.display_name ||
        user.email?.split('@')[0] ||
        'Freelancer'
    )
      .trim()
      .slice(0, 120) || 'Freelancer';
  const email = (user.email || `${uid}@local.invalid`).slice(0, 200);
  const photoUrl = String(meta.avatar_url || meta.picture || '').slice(0, 1000);
  const businessName = `${displayName} Studio`.slice(0, 160);

  const { data: existingUser, error: userFetchErr } = await client
    .from('users')
    .select('id')
    .eq('id', uid)
    .maybeSingle();
  assertNoError(userFetchErr, 'Failed checking user profile.');

  if (!existingUser) {
    const { error } = await client.from('users').upsert(
      {
        id: uid,
        display_name: displayName,
        email,
        photo_url: photoUrl,
      },
      { onConflict: 'id' }
    );
    assertNoError(error, 'Failed creating user profile.');
  }

  const { data: existingBiz } = await client
    .from('business_profiles')
    .select('owner_id')
    .eq('owner_id', uid)
    .maybeSingle();

  if (!existingBiz) {
    const { error } = await client.from('business_profiles').upsert(
      {
        owner_id: uid,
        business_name: businessName,
        email,
        country: 'India',
      },
      { onConflict: 'owner_id' }
    );
    assertNoError(error, 'Failed creating business profile.');
  }

  const { data: existingSettings } = await client
    .from('application_settings')
    .select('owner_id')
    .eq('owner_id', uid)
    .maybeSingle();

  if (!existingSettings) {
    const { error } = await client.from('application_settings').upsert(
      {
        owner_id: uid,
        invoice_prefix: 'INV',
        next_invoice_number: 1001,
        quote_prefix: 'QT',
        next_quote_number: 1001,
        default_currency: 'INR',
        default_tax_enabled: false,
        default_tax_label: 'GST',
        default_tax_rate: 18,
        tax_mode: 'exclusive',
        default_payment_terms: 'Net 15',
        default_notes: 'Thank you for your business.',
        default_payment_instructions: 'Please remit payment by the due date.',
        upi_payee_name: businessName.slice(0, 120),
        default_template: 'minimal-editorial',
        default_color_theme: INVOICE_THEME_PRESETS[0],
        custom_themes: [],
        theme: 'light',
      },
      { onConflict: 'owner_id' }
    );
    assertNoError(error, 'Failed creating application settings.');
  }
}

export async function fetchWorkspaceDataset(uid: string): Promise<Partial<WorkspaceDataset>> {
  const client = getSupabaseClient();

  const [
    bizRes,
    setRes,
    clientsRes,
    invoicesRes,
    itemsRes,
    paymentsRes,
    txRes,
    notifRes,
    actRes,
  ] = await Promise.all([
    client.from('business_profiles').select('*').eq('owner_id', uid).maybeSingle(),
    client.from('application_settings').select('*').eq('owner_id', uid).maybeSingle(),
    client.from('clients').select('*').eq('owner_id', uid).order('created_at', { ascending: false }),
    client.from('invoices').select('*').eq('owner_id', uid).order('created_at', { ascending: false }),
    client
      .from('invoice_items')
      .select('*')
      .eq('owner_id', uid)
      .order('sort_order', { ascending: true }),
    client.from('payments').select('*').eq('owner_id', uid).order('created_at', { ascending: false }),
    client
      .from('transactions')
      .select('*')
      .eq('owner_id', uid)
      .order('created_at', { ascending: false }),
    client
      .from('notifications')
      .select('*')
      .eq('owner_id', uid)
      .order('created_at', { ascending: false }),
    client
      .from('activity_logs')
      .select('*')
      .eq('owner_id', uid)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  assertNoError(bizRes.error, 'Failed loading business profile.');
  assertNoError(setRes.error, 'Failed loading settings.');
  assertNoError(clientsRes.error, 'Failed loading clients.');
  assertNoError(invoicesRes.error, 'Failed loading invoices.');
  assertNoError(itemsRes.error, 'Failed loading invoice items.');
  assertNoError(paymentsRes.error, 'Failed loading payments.');
  assertNoError(txRes.error, 'Failed loading transactions.');
  assertNoError(notifRes.error, 'Failed loading notifications.');
  assertNoError(actRes.error, 'Failed loading activity logs.');

  const itemsByInvoice = new Map<string, InvoiceItem[]>();
  for (const raw of itemsRes.data || []) {
    const item = mapInvoiceItemRow(raw as Record<string, unknown>);
    const list = itemsByInvoice.get(item.invoiceId) || [];
    list.push(item);
    itemsByInvoice.set(item.invoiceId, list);
  }

  return {
    ...(bizRes.data ? { businessProfile: mapBusinessProfileRow(bizRes.data as Record<string, unknown>) } : {}),
    ...(setRes.data ? { settings: mapSettingsRow(setRes.data as Record<string, unknown>) } : {}),
    clients: (clientsRes.data || []).map((r) => mapClientRow(r as Record<string, unknown>)),
    invoices: (invoicesRes.data || []).map((r) => {
      const invId = String((r as Record<string, unknown>).id);
      return mapInvoiceRow(r as Record<string, unknown>, itemsByInvoice.get(invId) || []);
    }),
    payments: (paymentsRes.data || []).map((r) => mapPaymentRow(r as Record<string, unknown>)),
    transactions: (txRes.data || []).map((r) => mapTransactionRow(r as Record<string, unknown>)),
    notifications: (notifRes.data || []).map((r) => mapNotificationRow(r as Record<string, unknown>)),
    activityLogs: (actRes.data || []).map((r) => mapActivityLogRow(r as Record<string, unknown>)),
  };
}

export function subscribeWorkspaceRealtime(uid: string, onRemoteChange: () => void): () => void {
  const client = getSupabaseClient();
  const tables = [
    'business_profiles',
    'application_settings',
    'clients',
    'invoices',
    'invoice_items',
    'payments',
    'transactions',
    'notifications',
    'activity_logs',
  ];

  let timer: ReturnType<typeof setTimeout> | null = null;
  const triggerRefresh = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      onRemoteChange();
    }, 180);
  };

  let channel = client.channel(`workspace_${uid}`);
  for (const table of tables) {
    channel = channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table,
        filter: `owner_id=eq.${uid}`,
      },
      triggerRefresh
    );
  }
  channel.subscribe();

  return () => {
    if (timer) clearTimeout(timer);
    void client.removeChannel(channel);
  };
}

export async function upsertBusinessProfileDb(
  uid: string,
  patch: Partial<BusinessProfile>
): Promise<void> {
  const client = getSupabaseClient();
  const row = toBusinessProfileRow(uid, patch);
  const { error } = await client.from('business_profiles').upsert(row, { onConflict: 'owner_id' });
  assertNoError(error, 'Failed saving business profile.');
}

export async function upsertSettingsDb(
  uid: string,
  patch: Partial<ApplicationSettings>
): Promise<void> {
  const client = getSupabaseClient();
  const row = toSettingsRow(uid, patch);
  const { error } = await client
    .from('application_settings')
    .upsert(row, { onConflict: 'owner_id' });
  assertNoError(error, 'Failed saving application settings.');
}

export async function updateUserDisplayNameDb(uid: string, displayName: string): Promise<void> {
  const client = getSupabaseClient();
  const { error: authErr } = await client.auth.updateUser({
    data: { full_name: displayName, display_name: displayName },
  });
  assertNoError(authErr, 'Failed updating auth display name.');

  const { error: userErr } = await client
    .from('users')
    .update({ display_name: displayName })
    .eq('id', uid);
  assertNoError(userErr, 'Failed updating user profile name.');
}

export async function saveClientDb(uid: string, clientData: Client, isEdit: boolean): Promise<void> {
  const client = getSupabaseClient();
  const row = toClientRow(uid, clientData);
  if (isEdit) {
    const { id: _id, owner_id: _owner, ...patch } = row;
    const { error } = await client
      .from('clients')
      .update(patch)
      .eq('id', clientData.id)
      .eq('owner_id', uid);
    assertNoError(error, 'Failed updating client.');
  } else {
    const { error } = await client.from('clients').insert(row);
    assertNoError(error, 'Failed creating client.');
  }
}

export async function importClientsBatchDb(uid: string, clients: Client[]): Promise<void> {
  const client = getSupabaseClient();
  const rows = clients.map((c) => toClientRow(uid, c));
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await client.from('clients').insert(rows.slice(i, i + 200));
    assertNoError(error, 'Failed importing clients.');
  }
}

export async function archiveClientDb(
  uid: string,
  clientId: string,
  archived: boolean
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('clients')
    .update({ archived })
    .eq('id', clientId)
    .eq('owner_id', uid);
  assertNoError(error, 'Failed updating client archive state.');
}

export async function deleteClientDb(uid: string, clientId: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('clients')
    .delete()
    .eq('id', clientId)
    .eq('owner_id', uid);
  assertNoError(error, 'Failed deleting client.');
}

export async function saveInvoiceAtomicDb(
  uid: string,
  invoice: Invoice,
  items: InvoiceItem[]
): Promise<void> {
  const client = getSupabaseClient();
  const invoiceRow = toInvoiceRow(uid, invoice);
  const itemRows = items.map((it) => toInvoiceItemRow(uid, it));

  const { error } = await client.rpc('save_invoice_atomic', {
    p_invoice: invoiceRow,
    p_items: itemRows,
  });
  assertNoError(error, 'Failed saving invoice.');
}

export async function updateInvoiceStatusDb(
  uid: string,
  invoiceId: string,
  status: InvoiceStatus
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('invoices')
    .update({ status })
    .eq('id', invoiceId)
    .eq('owner_id', uid);
  assertNoError(error, 'Failed updating invoice status.');
}

export async function updateInvoiceAppearanceDb(
  uid: string,
  invoiceId: string,
  patch: { templateId?: InvoiceTemplateId; accentColor?: string; colorTheme?: InvoiceColorTheme }
): Promise<void> {
  const client = getSupabaseClient();
  const dbPatch: Record<string, unknown> = {};
  if (patch.templateId !== undefined) dbPatch.template_id = patch.templateId;
  if (patch.accentColor !== undefined) dbPatch.accent_color = patch.accentColor;
  if (patch.colorTheme !== undefined) {
    dbPatch.color_theme = patch.colorTheme;
    dbPatch.accent_color = patch.colorTheme.primary;
  }
  const { error } = await client
    .from('invoices')
    .update(dbPatch)
    .eq('id', invoiceId)
    .eq('owner_id', uid);
  assertNoError(error, 'Failed updating invoice appearance.');
}

export async function deleteDraftInvoiceAtomicDb(invoiceId: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('delete_draft_invoice_atomic', {
    p_invoice_id: invoiceId,
  });
  assertNoError(error, 'Failed deleting draft invoice.');
}

export async function importInvoicesBatchDb(
  uid: string,
  newClients: Client[],
  newInvoices: Invoice[]
): Promise<void> {
  const client = getSupabaseClient();
  if (newClients.length > 0) {
    await importClientsBatchDb(uid, newClients);
  }
  const invRows = newInvoices.map((inv) => toInvoiceRow(uid, inv));
  for (let i = 0; i < invRows.length; i += 100) {
    const { error } = await client.from('invoices').insert(invRows.slice(i, i + 100));
    assertNoError(error, 'Failed importing invoices.');
  }
  const allItems = newInvoices.flatMap((inv) =>
    (inv.items || []).map((it) => toInvoiceItemRow(uid, it))
  );
  for (let i = 0; i < allItems.length; i += 250) {
    const { error } = await client.from('invoice_items').insert(allItems.slice(i, i + 250));
    assertNoError(error, 'Failed importing invoice line items.');
  }
}

export async function recordPaymentAtomicDb(
  uid: string,
  payment: Payment,
  transaction: Transaction,
  invoiceUpdate?: { amountPaid: number; outstandingBalance: number; status: InvoiceStatus }
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('record_payment_atomic', {
    p_payment: toPaymentRow(uid, payment),
    p_transaction: toTransactionRow(uid, transaction),
    p_invoice_update: invoiceUpdate
      ? {
          amount_paid: invoiceUpdate.amountPaid,
          outstanding_balance: invoiceUpdate.outstandingBalance,
          status: invoiceUpdate.status,
        }
      : null,
  });
  assertNoError(error, 'Failed recording payment.');
}

export async function editPaymentAtomicDb(
  paymentId: string,
  patch: Partial<Pick<Payment, 'amount' | 'paymentDate' | 'method' | 'referenceNumber' | 'notes'>>,
  newStatus?: InvoiceStatus
): Promise<void> {
  const client = getSupabaseClient();
  const dbPatch: Record<string, unknown> = {};
  if (patch.amount !== undefined) dbPatch.amount = patch.amount;
  if (patch.paymentDate !== undefined) dbPatch.payment_date = patch.paymentDate;
  if (patch.method !== undefined) dbPatch.method = patch.method;
  if (patch.referenceNumber !== undefined) dbPatch.reference_number = patch.referenceNumber;
  if (patch.notes !== undefined) dbPatch.notes = patch.notes;

  const { error } = await client.rpc('edit_payment_atomic', {
    p_payment_id: paymentId,
    p_patch: dbPatch,
    p_new_status: newStatus || null,
  });
  assertNoError(error, 'Failed updating payment.');
}

export async function saveTransactionDb(
  uid: string,
  tx: Transaction,
  isEdit: boolean
): Promise<void> {
  const client = getSupabaseClient();
  const row = toTransactionRow(uid, tx);
  if (isEdit) {
    const { error } = await client
      .from('transactions')
      .update({
        date: row.date,
        description: row.description,
        type: row.type,
        amount: row.amount,
        currency: row.currency,
        method: row.method,
        notes: row.notes,
      })
      .eq('id', tx.id)
      .eq('owner_id', uid);
    assertNoError(error, 'Failed updating transaction.');
  } else {
    const { error } = await client.from('transactions').insert(row);
    assertNoError(error, 'Failed saving transaction.');
  }
}

export async function deleteTransactionDb(uid: string, txId: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('transactions')
    .delete()
    .eq('id', txId)
    .eq('owner_id', uid);
  assertNoError(error, 'Failed deleting transaction.');
}

export async function markNotificationReadDb(uid: string, id: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('notifications')
    .update({ read: true })
    .eq('id', id)
    .eq('owner_id', uid);
  assertNoError(error, 'Failed updating notification.');
}

export async function markAllNotificationsReadDb(uid: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('notifications')
    .update({ read: true })
    .eq('owner_id', uid)
    .eq('read', false);
  assertNoError(error, 'Failed marking notifications as read.');
}

export async function appendActivityLogDb(
  uid: string,
  entry: Omit<ActivityLog, 'ownerId' | 'createdAt'>
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('activity_logs').insert({
    id: entry.id,
    owner_id: uid,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId,
    entity_label: entry.entityLabel || '',
    summary: entry.summary,
  });
  if (error) {
    console.warn('Activity log skipped:', error.message);
  }
}

export async function deleteMyAccountDb(): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('delete_my_account');
  assertNoError(error, 'Failed deleting account.');
}

export async function loadSampleDataIntoSupabase(uid: string): Promise<void> {
  const client = getSupabaseClient();
  const seed = createSeedWorkspace(uid);
  const tag = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'user';
  const scopeId = (id?: string) => (id ? `${id}_${tag}` : '');

  const { error: bizErr } = await client
    .from('business_profiles')
    .upsert(toBusinessProfileRow(uid, seed.businessProfile), { onConflict: 'owner_id' });
  assertNoError(bizErr, 'Failed seeding business profile.');

  const { error: setErr } = await client
    .from('application_settings')
    .upsert(toSettingsRow(uid, seed.settings), { onConflict: 'owner_id' });
  assertNoError(setErr, 'Failed seeding settings.');

  const clientRows = seed.clients.map((c) =>
    toClientRow(uid, { ...c, id: scopeId(c.id) })
  );
  if (clientRows.length > 0) {
    const { error } = await client.from('clients').upsert(clientRows, { onConflict: 'id' });
    assertNoError(error, 'Failed seeding clients.');
  }

  const invRows = seed.invoices.map((inv) =>
    toInvoiceRow(uid, {
      ...inv,
      id: scopeId(inv.id),
      clientId: scopeId(inv.clientId),
    })
  );
  if (invRows.length > 0) {
    const { error } = await client.from('invoices').upsert(invRows, { onConflict: 'id' });
    assertNoError(error, 'Failed seeding invoices.');
  }

  const itemRows = seed.invoices.flatMap((inv) =>
    (inv.items || []).map((it) =>
      toInvoiceItemRow(uid, {
        ...it,
        id: scopeId(it.id),
        invoiceId: scopeId(inv.id),
      })
    )
  );
  if (itemRows.length > 0) {
    const { error } = await client.from('invoice_items').upsert(itemRows, { onConflict: 'id' });
    assertNoError(error, 'Failed seeding invoice items.');
  }

  const payRows = seed.payments.map((p) =>
    toPaymentRow(uid, {
      ...p,
      id: scopeId(p.id),
      clientId: scopeId(p.clientId),
      invoiceId: p.invoiceId ? scopeId(p.invoiceId) : '',
    })
  );
  if (payRows.length > 0) {
    const { error } = await client.from('payments').upsert(payRows, { onConflict: 'id' });
    assertNoError(error, 'Failed seeding payments.');
  }

  const txRows = seed.transactions.map((t) =>
    toTransactionRow(uid, {
      ...t,
      id: scopeId(t.id),
      clientId: t.clientId ? scopeId(t.clientId) : '',
      invoiceId: t.invoiceId ? scopeId(t.invoiceId) : '',
      paymentId: t.paymentId ? scopeId(t.paymentId) : '',
    })
  );
  if (txRows.length > 0) {
    const { error } = await client.from('transactions').upsert(txRows, { onConflict: 'id' });
    assertNoError(error, 'Failed seeding transactions.');
  }
}
