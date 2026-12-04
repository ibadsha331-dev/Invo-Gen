/**
 * Server-side bulk migration CLI: Firebase Auth + Firestore -> Supabase Auth + PostgreSQL + Storage.
 *
 * Non-destructive: only READS from Firebase Identity Toolkit & Firestore REST APIs.
 * Never places secret keys in client code; reads server-only env vars:
 *   - SUPABASE_URL (or VITE_SUPABASE_URL)
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - FIREBASE_SERVICE_ACCOUNT_JSON (JSON string or path to service account file)
 *   - FIREBASE_DATABASE_ID (defaults to ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2)
 *
 * Usage:
 *   npx tsx scripts/migrate-firebase-to-supabase.ts
 */

import 'dotenv/config';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

interface Counter {
  total: number;
  imported: number;
  skipped: number;
  failed: number;
  errors: string[];
}

function makeCounter(): Counter {
  return { total: 0, imported: 0, skipped: 0, failed: 0, errors: [] };
}

function loadServiceAccount(): ServiceAccount {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!raw) {
    throw new Error(
      'Missing FIREBASE_SERVICE_ACCOUNT_JSON (inline JSON or file path) or GOOGLE_APPLICATION_CREDENTIALS.'
    );
  }
  const content = raw.trim().startsWith('{') ? raw : fs.readFileSync(raw.trim(), 'utf8');
  return JSON.parse(content) as ServiceAccount;
}

async function getGoogleAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: [
        'https://www.googleapis.com/auth/datastore',
        'https://www.googleapis.com/auth/identitytoolkit',
        'https://www.googleapis.com/auth/cloud-platform',
      ].join(' '),
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = signer.sign(sa.private_key, 'base64url');
  const jwt = `${header}.${claim}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    throw new Error(`Google OAuth token exchange failed: ${await res.text()}`);
  }
  const json = (await res.json()) as { access_token: string };
  return json.access_token;
}

function decodeFirestoreValue(v: Record<string, unknown>): unknown {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return String(v.timestampValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: Array<Record<string, unknown>> })?.values || [];
    return arr.map(decodeFirestoreValue);
  }
  if ('mapValue' in v) {
    const fields =
      (v.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(val);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDoc(doc: {
  name: string;
  fields?: Record<string, Record<string, unknown>>;
}): Record<string, unknown> {
  const parts = doc.name.split('/');
  const id = parts[parts.length - 1];
  const out: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

async function listFirestoreCollection(
  token: string,
  projectId: string,
  databaseId: string,
  path: string
): Promise<Array<Record<string, unknown>>> {
  const docs: Array<Record<string, unknown>> = [];
  let pageToken = '';
  do {
    const qs = new URLSearchParams({ pageSize: '300' });
    if (pageToken) qs.set('pageToken', pageToken);
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/${path}?${qs.toString()}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 404) break;
    if (!res.ok) throw new Error(`Firestore read failed on ${path}: ${await res.text()}`);
    const body = (await res.json()) as {
      documents?: Array<{ name: string; fields?: Record<string, Record<string, unknown>> }>;
      nextPageToken?: string;
    };
    for (const d of body.documents || []) {
      docs.push(decodeFirestoreDoc(d));
    }
    pageToken = body.nextPageToken || '';
  } while (pageToken);
  return docs;
}

async function listFirebaseUsers(
  token: string,
  projectId: string
): Promise<
  Array<{
    localId: string;
    email?: string;
    emailVerified?: boolean;
    displayName?: string;
    photoUrl?: string;
  }>
> {
  const users: Array<{
    localId: string;
    email?: string;
    emailVerified?: boolean;
    displayName?: string;
    photoUrl?: string;
  }> = [];
  let nextPageToken = '';
  do {
    const qs = new URLSearchParams({ maxResults: '1000' });
    if (nextPageToken) qs.set('nextPageToken', nextPageToken);
    const url = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:batchGet?${qs.toString()}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Firebase Auth list failed: ${await res.text()}`);
    const body = (await res.json()) as {
      users?: typeof users;
      nextPageToken?: string;
    };
    users.push(...(body.users || []));
    nextPageToken = body.nextPageToken || '';
  } while (nextPageToken);
  return users;
}

async function uploadBase64IfNeededServer(
  supabase: SupabaseClient,
  value: unknown,
  supabaseUid: string,
  folder: 'logos' | 'upi-qr'
): Promise<string> {
  if (typeof value !== 'string' || !value) return '';
  if (!value.startsWith('data:image/')) return value;
  const match = value.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return '';
  const mime = match[1].toLowerCase();
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const buf = Buffer.from(match[2], 'base64');
  const path = `${supabaseUid}/${folder}/migrated_${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('workspace-assets').upload(path, buf, {
    contentType: mime,
    upsert: true,
  });
  if (error) throw error;
  return `sb-storage://workspace-assets/${path}`;
}

function emptyToNull(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s : null;
}

async function run() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const databaseId =
    process.env.FIREBASE_DATABASE_ID || 'ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2';

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY are required.');
  }

  const sa = loadServiceAccount();
  const googleToken = await getGoogleAccessToken(sa);
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const report: Record<string, Counter> = {
    users: makeCounter(),
    business_profiles: makeCounter(),
    application_settings: makeCounter(),
    clients: makeCounter(),
    projects: makeCounter(),
    invoices: makeCounter(),
    invoice_items: makeCounter(),
    payments: makeCounter(),
    transactions: makeCounter(),
    notifications: makeCounter(),
    activity_logs: makeCounter(),
  };

  // 1. Migrate Firebase Auth Users & build Firebase UID -> Supabase UUID map
  const uidMap = new Map<string, string>();
  const { data: existingPubUsers } = await supabase.from('users').select('id, email, firebase_uid');
  const byFirebaseUid = new Map<string, string>();
  const byEmail = new Map<string, string>();
  for (const row of existingPubUsers || []) {
    if (row.firebase_uid) byFirebaseUid.set(String(row.firebase_uid), String(row.id));
    if (row.email) byEmail.set(String(row.email).toLowerCase(), String(row.id));
  }

  const fbUsers = await listFirebaseUsers(googleToken, sa.project_id);
  report.users.total = fbUsers.length;

  for (const fbUser of fbUsers) {
    try {
      const existingByFb = byFirebaseUid.get(fbUser.localId);
      if (existingByFb) {
        uidMap.set(fbUser.localId, existingByFb);
        report.users.skipped++;
        continue;
      }

      const email = (fbUser.email || `${fbUser.localId}@migrated.local`).toLowerCase();
      let supabaseUid = byEmail.get(email);

      if (!supabaseUid) {
        const { data: created, error } = await supabase.auth.admin.createUser({
          email,
          email_confirm: Boolean(fbUser.emailVerified),
          user_metadata: {
            full_name: fbUser.displayName || email.split('@')[0],
            avatar_url: fbUser.photoUrl || '',
            firebase_uid: fbUser.localId,
          },
        });
        if (error || !created.user) throw error || new Error('Failed creating Supabase Auth user');
        supabaseUid = created.user.id;
        report.users.imported++;
      } else {
        await supabase
          .from('users')
          .update({ firebase_uid: fbUser.localId })
          .eq('id', supabaseUid);
        report.users.skipped++;
      }

      uidMap.set(fbUser.localId, supabaseUid);
    } catch (err) {
      report.users.failed++;
      report.users.errors.push(
        `User ${fbUser.localId}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const resolveOwner = (rawOwner: unknown): string | null => {
    const key = String(rawOwner || '');
    return uidMap.get(key) || null;
  };

  // 2. Business Profiles
  const bizDocs = await listFirestoreCollection(googleToken, sa.project_id, databaseId, 'business_profiles');
  report.business_profiles.total = bizDocs.length;
  for (const d of bizDocs) {
    const ownerUuid = resolveOwner(d.ownerId || d.id);
    if (!ownerUuid) {
      report.business_profiles.failed++;
      report.business_profiles.errors.push(`business_profiles/${d.id}: missing owner mapping`);
      continue;
    }
    try {
      const logoRef = await uploadBase64IfNeededServer(supabase, d.logoDataUrl, ownerUuid, 'logos');
      const { error } = await supabase.from('business_profiles').upsert(
        {
          owner_id: ownerUuid,
          business_name: d.businessName || 'My Freelance Studio',
          logo_data_url: logoRef,
          email: d.email || '',
          phone: d.phone || '',
          address: d.address || '',
          website: d.website || '',
          country: d.country || '',
          tax_number: d.taxNumber || '',
          ...(d.createdAt ? { created_at: d.createdAt } : {}),
          ...(d.updatedAt ? { updated_at: d.updatedAt } : {}),
        },
        { onConflict: 'owner_id' }
      );
      if (error) throw error;
      report.business_profiles.imported++;
    } catch (err) {
      report.business_profiles.failed++;
      report.business_profiles.errors.push(
        `business_profiles/${d.id}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // 3. Application Settings
  const setDocs = await listFirestoreCollection(googleToken, sa.project_id, databaseId, 'application_settings');
  report.application_settings.total = setDocs.length;
  for (const d of setDocs) {
    const ownerUuid = resolveOwner(d.ownerId || d.id);
    if (!ownerUuid) {
      report.application_settings.failed++;
      continue;
    }
    try {
      const qrRef = await uploadBase64IfNeededServer(
        supabase,
        d.upiStaticQrDataUrl,
        ownerUuid,
        'upi-qr'
      );
      const { error } = await supabase.from('application_settings').upsert(
        {
          owner_id: ownerUuid,
          invoice_prefix: d.invoicePrefix || 'INV',
          next_invoice_number: Number(d.nextInvoiceNumber || 1001),
          quote_prefix: d.quotePrefix || 'QT',
          next_quote_number: Number(d.nextQuoteNumber || 1001),
          default_currency: d.defaultCurrency || 'INR',
          default_tax_enabled: Boolean(d.defaultTaxEnabled),
          default_tax_label: d.defaultTaxLabel || 'GST',
          default_tax_rate: Number(d.defaultTaxRate ?? 18),
          tax_mode: d.taxMode || 'exclusive',
          default_payment_terms: d.defaultPaymentTerms || 'Net 15',
          default_notes: d.defaultNotes || '',
          default_payment_instructions: d.defaultPaymentInstructions || '',
          bank_details: d.bankDetails || '',
          upi_enabled: Boolean(d.upiEnabled),
          upi_id: d.upiId || '',
          upi_payee_name: d.upiPayeeName || '',
          upi_qr_mode: d.upiQrMode || 'dynamic',
          upi_static_qr_data_url: qrRef,
          upi_instructions: d.upiInstructions || '',
          payment_link: d.paymentLink || '',
          default_template: d.defaultTemplate || 'minimal-editorial',
          default_accent_color: d.defaultAccentColor || '',
          default_color_theme: d.defaultColorTheme ?? null,
          custom_themes: Array.isArray(d.customThemes) ? d.customThemes : [],
          theme: d.theme === 'dark' ? 'dark' : 'light',
          ...(d.createdAt ? { created_at: d.createdAt } : {}),
          ...(d.updatedAt ? { updated_at: d.updatedAt } : {}),
        },
        { onConflict: 'owner_id' }
      );
      if (error) throw error;
      report.application_settings.imported++;
    } catch (err) {
      report.application_settings.failed++;
      report.application_settings.errors.push(
        `application_settings/${d.id}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // Helper for idempotent insert-if-not-exists on ID-keyed tables
  const migrateCollection = async (
    name: keyof typeof report,
    docs: Array<Record<string, unknown>>,
    mapRow: (d: Record<string, unknown>, ownerUuid: string) => Record<string, unknown>
  ) => {
    const stat = report[name];
    stat.total = docs.length;
    const { data: existingRows } = await supabase.from(name).select('id');
    const existingIds = new Set((existingRows || []).map((r) => String((r as { id: string }).id)));

    for (const d of docs) {
      const id = String(d.id || '');
      if (existingIds.has(id)) {
        stat.skipped++;
        continue;
      }
      const ownerUuid = resolveOwner(d.ownerId);
      if (!ownerUuid) {
        stat.failed++;
        stat.errors.push(`${name}/${id}: missing owner mapping`);
        continue;
      }
      try {
        const { error } = await supabase.from(name).insert(mapRow(d, ownerUuid));
        if (error) throw error;
        existingIds.add(id);
        stat.imported++;
      } catch (err) {
        stat.failed++;
        stat.errors.push(`${name}/${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };

  // 4. Clients -> Projects -> Invoices -> Invoice Items -> Payments -> Transactions -> Notifications -> Activity Logs
  const clients = await listFirestoreCollection(googleToken, sa.project_id, databaseId, 'clients');
  await migrateCollection('clients', clients, (d, ownerUuid) => ({
    id: d.id,
    owner_id: ownerUuid,
    name: d.name || 'Client',
    company: d.company || '',
    email: d.email || '',
    phone: d.phone || '',
    billing_address: d.billingAddress || '',
    country: d.country || '',
    tax_number: d.taxNumber || '',
    notes: d.notes || '',
    archived: Boolean(d.archived),
    ...(d.createdAt ? { created_at: d.createdAt } : {}),
    ...(d.updatedAt ? { updated_at: d.updatedAt } : {}),
  }));

  const projects = await listFirestoreCollection(googleToken, sa.project_id, databaseId, 'projects');
  await migrateCollection('projects', projects, (d, ownerUuid) => ({
    id: d.id,
    owner_id: ownerUuid,
    client_id: d.clientId,
    client_name: d.clientName || '',
    name: d.name || 'Project',
    description: d.description || '',
    category: d.category || '',
    amount: Number(d.amount || 0),
    currency: d.currency || 'INR',
    status: d.status || 'Not Started',
    start_date: d.startDate || '',
    deadline: d.deadline || '',
    delivery_date: d.deliveryDate || '',
    payment_terms: d.paymentTerms || '',
    notes: d.notes || '',
    ...(d.createdAt ? { created_at: d.createdAt } : {}),
    ...(d.updatedAt ? { updated_at: d.updatedAt } : {}),
  }));

  const invoices = await listFirestoreCollection(googleToken, sa.project_id, databaseId, 'invoices');
  await migrateCollection('invoices', invoices, (d, ownerUuid) => ({
    id: d.id,
    owner_id: ownerUuid,
    client_id: d.clientId,
    project_id: emptyToNull(d.projectId),
    document_type: d.documentType === 'quote' ? 'quote' : 'invoice',
    invoice_number: d.invoiceNumber,
    template_id: d.templateId || 'minimal-editorial',
    accent_color: d.accentColor || '',
    color_theme: d.colorTheme ?? null,
    status: d.status,
    issue_date: d.issueDate,
    due_date: d.dueDate,
    currency: d.currency || 'INR',
    payment_terms: d.paymentTerms || '',
    reference_number: d.referenceNumber || '',
    tax_enabled: Boolean(d.taxEnabled),
    tax_label: d.taxLabel || '',
    tax_mode: d.taxMode || 'exclusive',
    discount_type: d.discountType || 'fixed',
    discount_value: Number(d.discountValue || 0),
    invoice_tax_rate: Number(d.invoiceTaxRate || 0),
    additional_charges: Number(d.additionalCharges || 0),
    subtotal: Number(d.subtotal || 0),
    total_discounts: Number(d.totalDiscounts || 0),
    total_taxes: Number(d.totalTaxes || 0),
    grand_total: Number(d.grandTotal || 0),
    amount_paid: Number(d.amountPaid || 0),
    outstanding_balance: Number(d.outstandingBalance || 0),
    payment_instructions: d.paymentInstructions || '',
    notes: d.notes || '',
    terms: d.terms || '',
    signature_name: d.signatureName || '',
    custom_fields: Array.isArray(d.customFields) ? d.customFields : [],
    upi_snapshot: d.upiSnapshot ?? null,
    business_snapshot: d.businessSnapshot || {},
    client_snapshot: d.clientSnapshot || {},
    ...(d.createdAt ? { created_at: d.createdAt } : {}),
    ...(d.updatedAt ? { updated_at: d.updatedAt } : {}),
  }));

  const allItems: Array<Record<string, unknown>> = [];
  for (const inv of invoices) {
    const items = await listFirestoreCollection(
      googleToken,
      sa.project_id,
      databaseId,
      `invoices/${String(inv.id)}/items`
    );
    for (const it of items) {
      allItems.push({ ...it, invoiceId: it.invoiceId || inv.id, ownerId: it.ownerId || inv.ownerId });
    }
  }
  await migrateCollection('invoice_items', allItems, (d, ownerUuid) => ({
    id: d.id,
    owner_id: ownerUuid,
    invoice_id: d.invoiceId,
    sort_order: Number(d.sortOrder || 0),
    description: d.description || 'Item',
    quantity: Number(d.quantity || 1),
    unit: d.unit || '',
    unit_price: Number(d.unitPrice || 0),
    discount_type: d.discountType || 'fixed',
    discount_value: Number(d.discountValue || 0),
    tax_rate: Number(d.taxRate || 0),
    line_total: Number(d.lineTotal || 0),
    ...(d.createdAt ? { created_at: d.createdAt } : {}),
    ...(d.updatedAt ? { updated_at: d.updatedAt } : {}),
  }));

  const payments = await listFirestoreCollection(googleToken, sa.project_id, databaseId, 'payments');
  await migrateCollection('payments', payments, (d, ownerUuid) => ({
    id: d.id,
    owner_id: ownerUuid,
    receipt_number: d.receiptNumber || '',
    invoice_id: emptyToNull(d.invoiceId),
    invoice_number: d.invoiceNumber || '',
    client_id: d.clientId,
    client_name: d.clientName || '',
    amount: Number(d.amount || 0),
    currency: d.currency || 'INR',
    payment_date: d.paymentDate,
    method: d.method || 'Other',
    reference_number: d.referenceNumber || '',
    notes: d.notes || '',
    ...(d.createdAt ? { created_at: d.createdAt } : {}),
    ...(d.updatedAt ? { updated_at: d.updatedAt } : {}),
  }));

  const transactions = await listFirestoreCollection(googleToken, sa.project_id, databaseId, 'transactions');
  await migrateCollection('transactions', transactions, (d, ownerUuid) => ({
    id: d.id,
    owner_id: ownerUuid,
    date: d.date,
    description: d.description || 'Transaction',
    client_id: emptyToNull(d.clientId),
    client_name: d.clientName || '',
    invoice_id: emptyToNull(d.invoiceId),
    invoice_number: d.invoiceNumber || '',
    payment_id: emptyToNull(d.paymentId),
    type: d.type || 'Income',
    amount: Number(d.amount || 0),
    currency: d.currency || 'INR',
    method: d.method || 'Other',
    notes: d.notes || '',
    ...(d.createdAt ? { created_at: d.createdAt } : {}),
    ...(d.updatedAt ? { updated_at: d.updatedAt } : {}),
  }));

  const notifications = await listFirestoreCollection(googleToken, sa.project_id, databaseId, 'notifications');
  await migrateCollection('notifications', notifications, (d, ownerUuid) => ({
    id: d.id,
    owner_id: ownerUuid,
    title: d.title || 'Notification',
    message: d.message || '',
    type: d.type || 'info',
    read: Boolean(d.read),
    ...(d.createdAt ? { created_at: d.createdAt } : {}),
  }));

  const logs = await listFirestoreCollection(googleToken, sa.project_id, databaseId, 'activity_logs');
  await migrateCollection('activity_logs', logs, (d, ownerUuid) => ({
    id: d.id,
    owner_id: ownerUuid,
    action: d.action || 'EVENT',
    entity_type: d.entityType || 'settings',
    entity_id: d.entityId || d.id,
    entity_label: d.entityLabel || '',
    summary: d.summary || 'Activity event',
    ...(d.createdAt ? { created_at: d.createdAt } : {}),
  }));

  console.log(JSON.stringify({ migratedAt: new Date().toISOString(), report }, null, 2));
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
