import { getSupabaseClient } from './supabase';
import { uploadBase64AssetIfNeeded } from './storage';
import {
  toBusinessProfileRow,
  toClientRow,
  toInvoiceItemRow,
  toInvoiceRow,
  toPaymentRow,
  toSettingsRow,
  toTransactionRow,
} from './supabaseDb';
import type {
  ActivityLog,
  ApplicationSettings,
  BusinessProfile,
  Client,
  Invoice,
  InvoiceItem,
  NotificationItem,
  Payment,
  Transaction,
} from '../types/models';

export interface EntityMigrationStats {
  total: number;
  imported: number;
  skipped: number;
  failed: number;
  errors: string[];
}

export interface MigrationReport {
  startedAt: string;
  completedAt: string;
  sourceFirebaseUid?: string;
  targetSupabaseUid: string;
  entities: Record<
    | 'businessProfile'
    | 'settings'
    | 'clients'
    | 'projects'
    | 'invoices'
    | 'invoiceItems'
    | 'payments'
    | 'transactions'
    | 'notifications'
    | 'activityLogs',
    EntityMigrationStats
  >;
}

export interface RawBackupPayload {
  businessProfile?: Partial<BusinessProfile> | null;
  settings?: Partial<ApplicationSettings> | null;
  clients?: Array<Record<string, unknown>>;
  projects?: Array<Record<string, unknown>>;
  invoices?: Array<Record<string, unknown>>;
  invoiceItems?: Array<Record<string, unknown>>;
  payments?: Array<Record<string, unknown>>;
  transactions?: Array<Record<string, unknown>>;
  notifications?: Array<Record<string, unknown>>;
  activityLogs?: Array<Record<string, unknown>>;
}

function emptyStats(): EntityMigrationStats {
  return { total: 0, imported: 0, skipped: 0, failed: 0, errors: [] };
}

function toIsoStringOrUndefined(val: unknown): string | undefined {
  if (!val) return undefined;
  if (typeof val === 'string') return val;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return undefined;
}

function withTimestamps(
  row: Record<string, unknown>,
  createdAt?: unknown,
  updatedAt?: unknown
): Record<string, unknown> {
  const c = toIsoStringOrUndefined(createdAt);
  const u = toIsoStringOrUndefined(updatedAt);
  return {
    ...row,
    ...(c ? { created_at: c } : {}),
    ...(u ? { updated_at: u } : {}),
  };
}

/**
 * Imports a workspace snapshot (from JSON backup or live Firestore read) into the
 * currently authenticated Supabase user's PostgreSQL tables + Storage bucket.
 * Non-destructive & idempotent: checks existing record IDs first to avoid duplicates
 * and preserves original IDs, relationships, and timestamps.
 */
export async function importWorkspacePayloadToSupabase(
  supabaseUid: string,
  payload: RawBackupPayload,
  options?: { firebaseUid?: string }
): Promise<MigrationReport> {
  const startedAt = new Date().toISOString();
  const client = getSupabaseClient();

  const report: MigrationReport = {
    startedAt,
    completedAt: startedAt,
    sourceFirebaseUid: options?.firebaseUid,
    targetSupabaseUid: supabaseUid,
    entities: {
      businessProfile: emptyStats(),
      settings: emptyStats(),
      clients: emptyStats(),
      projects: emptyStats(),
      invoices: emptyStats(),
      invoiceItems: emptyStats(),
      payments: emptyStats(),
      transactions: emptyStats(),
      notifications: emptyStats(),
      activityLogs: emptyStats(),
    },
  };

  if (options?.firebaseUid) {
    await client
      .from('users')
      .update({ firebase_uid: options.firebaseUid })
      .eq('id', supabaseUid)
      .is('firebase_uid', null);
  }

  // 1. Business Profile (migrating logo to Supabase Storage if base64)
  if (payload.businessProfile) {
    const stat = report.entities.businessProfile;
    stat.total = 1;
    try {
      const bp = { ...payload.businessProfile };
      if (bp.logoDataUrl?.startsWith('data:image/')) {
        bp.logoDataUrl = await uploadBase64AssetIfNeeded(bp.logoDataUrl, supabaseUid, 'logos');
      }
      const row = withTimestamps(
        toBusinessProfileRow(supabaseUid, bp),
        bp.createdAt,
        bp.updatedAt
      );
      const { error } = await client
        .from('business_profiles')
        .upsert(row, { onConflict: 'owner_id' });
      if (error) throw error;
      stat.imported = 1;
    } catch (err) {
      stat.failed = 1;
      stat.errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  // 2. Application Settings (migrating static UPI QR to Supabase Storage if base64)
  if (payload.settings) {
    const stat = report.entities.settings;
    stat.total = 1;
    try {
      const st = { ...payload.settings };
      if (st.upiStaticQrDataUrl?.startsWith('data:image/')) {
        st.upiStaticQrDataUrl = await uploadBase64AssetIfNeeded(
          st.upiStaticQrDataUrl,
          supabaseUid,
          'upi-qr'
        );
      }
      const row = withTimestamps(
        toSettingsRow(supabaseUid, st),
        st.createdAt,
        st.updatedAt
      );
      const { error } = await client
        .from('application_settings')
        .upsert(row, { onConflict: 'owner_id' });
      if (error) throw error;
      stat.imported = 1;
    } catch (err) {
      stat.failed = 1;
      stat.errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  // Helper to fetch existing IDs owned by user for duplicate prevention
  const fetchExistingIds = async (table: string): Promise<Set<string>> => {
    const { data } = await client.from(table).select('id').eq('owner_id', supabaseUid);
    return new Set((data || []).map((r) => String((r as { id: string }).id)));
  };

  // 3. Clients
  const clients = payload.clients || [];
  if (clients.length > 0) {
    const stat = report.entities.clients;
    stat.total = clients.length;
    const existingIds = await fetchExistingIds('clients');
    for (const raw of clients) {
      const id = String(raw.id || '');
      if (!id) {
        stat.failed++;
        stat.errors.push('Client missing id.');
        continue;
      }
      if (existingIds.has(id)) {
        stat.skipped++;
        continue;
      }
      try {
        const mapped = toClientRow(supabaseUid, { ...(raw as unknown as Client), id, ownerId: supabaseUid });
        const { error } = await client
          .from('clients')
          .insert(withTimestamps(mapped, raw.createdAt, raw.updatedAt));
        if (error) throw error;
        existingIds.add(id);
        stat.imported++;
      } catch (err) {
        stat.failed++;
        stat.errors.push(`Client ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // 4. Projects (preserve legacy projects collection if present)
  const projects = payload.projects || [];
  if (projects.length > 0) {
    const stat = report.entities.projects;
    stat.total = projects.length;
    const existingIds = await fetchExistingIds('projects');
    for (const raw of projects) {
      const id = String(raw.id || '');
      if (!id) {
        stat.failed++;
        stat.errors.push('Project missing id.');
        continue;
      }
      if (existingIds.has(id)) {
        stat.skipped++;
        continue;
      }
      try {
        const row = withTimestamps(
          {
            id,
            owner_id: supabaseUid,
            client_id: String(raw.clientId || ''),
            client_name: String(raw.clientName || ''),
            name: String(raw.name || 'Project'),
            description: String(raw.description || ''),
            category: String(raw.category || ''),
            amount: Number(raw.amount || 0),
            currency: String(raw.currency || 'INR'),
            status: String(raw.status || 'Not Started'),
            start_date: String(raw.startDate || ''),
            deadline: String(raw.deadline || ''),
            delivery_date: String(raw.deliveryDate || ''),
            payment_terms: String(raw.paymentTerms || ''),
            notes: String(raw.notes || ''),
          },
          raw.createdAt,
          raw.updatedAt
        );
        const { error } = await client.from('projects').insert(row);
        if (error) throw error;
        existingIds.add(id);
        stat.imported++;
      } catch (err) {
        stat.failed++;
        stat.errors.push(`Project ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // 5. Invoices + Nested/Flat Invoice Items
  const invoices = payload.invoices || [];
  const extractedNestedItems: Array<Record<string, unknown>> = [...(payload.invoiceItems || [])];
  if (invoices.length > 0) {
    const stat = report.entities.invoices;
    stat.total = invoices.length;
    const existingIds = await fetchExistingIds('invoices');

    for (const raw of invoices) {
      const id = String(raw.id || '');
      if (Array.isArray(raw.items)) {
        for (const item of raw.items as Array<Record<string, unknown>>) {
          extractedNestedItems.push({ ...item, invoiceId: item.invoiceId || id });
        }
      }
      if (!id) {
        stat.failed++;
        stat.errors.push('Invoice missing id.');
        continue;
      }
      if (existingIds.has(id)) {
        stat.skipped++;
        continue;
      }
      try {
        const mapped = toInvoiceRow(supabaseUid, { ...(raw as unknown as Invoice), id, ownerId: supabaseUid });
        const { error } = await client
          .from('invoices')
          .insert(withTimestamps(mapped, raw.createdAt, raw.updatedAt));
        if (error) throw error;
        existingIds.add(id);
        stat.imported++;
      } catch (err) {
        stat.failed++;
        stat.errors.push(`Invoice ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  if (extractedNestedItems.length > 0) {
    const stat = report.entities.invoiceItems;
    stat.total = extractedNestedItems.length;
    const existingItemIds = await fetchExistingIds('invoice_items');
    for (const raw of extractedNestedItems) {
      const id = String(raw.id || '');
      if (!id) {
        stat.failed++;
        stat.errors.push('Invoice item missing id.');
        continue;
      }
      if (existingItemIds.has(id)) {
        stat.skipped++;
        continue;
      }
      try {
        const mapped = toInvoiceItemRow(supabaseUid, {
          ...(raw as unknown as InvoiceItem),
          id,
          ownerId: supabaseUid,
        });
        const { error } = await client
          .from('invoice_items')
          .insert(withTimestamps(mapped, raw.createdAt, raw.updatedAt));
        if (error) throw error;
        existingItemIds.add(id);
        stat.imported++;
      } catch (err) {
        stat.failed++;
        stat.errors.push(`Item ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // 6. Payments
  const payments = payload.payments || [];
  if (payments.length > 0) {
    const stat = report.entities.payments;
    stat.total = payments.length;
    const existingIds = await fetchExistingIds('payments');
    for (const raw of payments) {
      const id = String(raw.id || '');
      if (!id) {
        stat.failed++;
        stat.errors.push('Payment missing id.');
        continue;
      }
      if (existingIds.has(id)) {
        stat.skipped++;
        continue;
      }
      try {
        const mapped = toPaymentRow(supabaseUid, {
          ...(raw as unknown as Payment),
          id,
          ownerId: supabaseUid,
        });
        const { error } = await client
          .from('payments')
          .insert(withTimestamps(mapped, raw.createdAt, raw.updatedAt));
        if (error) throw error;
        existingIds.add(id);
        stat.imported++;
      } catch (err) {
        stat.failed++;
        stat.errors.push(`Payment ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // 7. Transactions
  const transactions = payload.transactions || [];
  if (transactions.length > 0) {
    const stat = report.entities.transactions;
    stat.total = transactions.length;
    const existingIds = await fetchExistingIds('transactions');
    for (const raw of transactions) {
      const id = String(raw.id || '');
      if (!id) {
        stat.failed++;
        stat.errors.push('Transaction missing id.');
        continue;
      }
      if (existingIds.has(id)) {
        stat.skipped++;
        continue;
      }
      try {
        const mapped = toTransactionRow(supabaseUid, {
          ...(raw as unknown as Transaction),
          id,
          ownerId: supabaseUid,
        });
        const { error } = await client
          .from('transactions')
          .insert(withTimestamps(mapped, raw.createdAt, raw.updatedAt));
        if (error) throw error;
        existingIds.add(id);
        stat.imported++;
      } catch (err) {
        stat.failed++;
        stat.errors.push(`Transaction ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // 8. Notifications
  const notifications = payload.notifications || [];
  if (notifications.length > 0) {
    const stat = report.entities.notifications;
    stat.total = notifications.length;
    const existingIds = await fetchExistingIds('notifications');
    for (const raw of notifications) {
      const id = String(raw.id || '');
      if (!id) {
        stat.failed++;
        continue;
      }
      if (existingIds.has(id)) {
        stat.skipped++;
        continue;
      }
      try {
        const n = raw as unknown as NotificationItem;
        const created = toIsoStringOrUndefined(raw.createdAt);
        const { error } = await client.from('notifications').insert({
          id,
          owner_id: supabaseUid,
          title: String(n.title || 'Notification'),
          message: String(n.message || ''),
          type: n.type || 'info',
          read: Boolean(n.read),
          ...(created ? { created_at: created } : {}),
        });
        if (error) throw error;
        existingIds.add(id);
        stat.imported++;
      } catch (err) {
        stat.failed++;
        stat.errors.push(`Notification ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // 9. Activity Logs
  const activityLogs = payload.activityLogs || [];
  if (activityLogs.length > 0) {
    const stat = report.entities.activityLogs;
    stat.total = activityLogs.length;
    const existingIds = await fetchExistingIds('activity_logs');
    for (const raw of activityLogs) {
      const id = String(raw.id || '');
      if (!id) {
        stat.failed++;
        continue;
      }
      if (existingIds.has(id)) {
        stat.skipped++;
        continue;
      }
      try {
        const a = raw as unknown as ActivityLog;
        const created = toIsoStringOrUndefined(raw.createdAt);
        const { error } = await client.from('activity_logs').insert({
          id,
          owner_id: supabaseUid,
          action: String(a.action || 'EVENT'),
          entity_type: a.entityType || 'settings',
          entity_id: String(a.entityId || id),
          entity_label: String(a.entityLabel || ''),
          summary: String(a.summary || a.action || 'Activity event'),
          ...(created ? { created_at: created } : {}),
        });
        if (error) throw error;
        existingIds.add(id);
        stat.imported++;
      } catch (err) {
        stat.failed++;
        stat.errors.push(`ActivityLog ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  report.completedAt = new Date().toISOString();
  return report;
}

/**
 * Lazy, read-only Firebase-to-Supabase browser migration helper.
 * Loads Firebase SDK only when invoked so normal app runtime makes zero Firebase requests.
 * Never deletes or modifies Firebase source documents.
 */
export async function migrateSignedInFirebaseAccountToSupabase(
  supabaseUid: string
): Promise<MigrationReport> {
  const [{ signInWithPopup }, { collection, doc, getDoc, getDocs, query, where }, fb] =
    await Promise.all([
      import('firebase/auth'),
      import('firebase/firestore'),
      import('./firebase'),
    ]);

  const currentFbUser = fb.auth.currentUser || (await signInWithPopup(fb.auth, fb.googleProvider)).user;
  const fbUid = currentFbUser.uid;

  const readSingleDoc = async (col: string) => {
    const snap = await getDoc(doc(fb.db, col, fbUid));
    return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
  };

  const readOwnedCollection = async (colName: string) => {
    const snap = await getDocs(query(collection(fb.db, colName), where('ownerId', '==', fbUid)));
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  };

  const [biz, settings, clients, projects, invoices, payments, transactions, notifications, activityLogs] =
    await Promise.all([
      readSingleDoc('business_profiles'),
      readSingleDoc('application_settings'),
      readOwnedCollection('clients'),
      readOwnedCollection('projects'),
      readOwnedCollection('invoices'),
      readOwnedCollection('payments'),
      readOwnedCollection('transactions'),
      readOwnedCollection('notifications'),
      readOwnedCollection('activity_logs'),
    ]);

  const invoiceItems: Array<Record<string, unknown>> = [];
  for (const inv of invoices) {
    const invId = String(inv.id);
    const itemsSnap = await getDocs(collection(fb.db, 'invoices', invId, 'items'));
    itemsSnap.docs.forEach((d) => {
      invoiceItems.push({ ...d.data(), id: d.id, invoiceId: invId });
    });
  }

  return importWorkspacePayloadToSupabase(
    supabaseUid,
    {
      businessProfile: biz as Partial<BusinessProfile> | null,
      settings: settings as Partial<ApplicationSettings> | null,
      clients,
      projects,
      invoices,
      invoiceItems,
      payments,
      transactions,
      notifications,
      activityLogs,
    },
    { firebaseUid: fbUid }
  );
}

export function summarizeMigrationReport(report: MigrationReport): {
  imported: number;
  skipped: number;
  failed: number;
} {
  let imported = 0;
  let skipped = 0;
  let failed = 0;
  for (const s of Object.values(report.entities)) {
    imported += s.imported;
    skipped += s.skipped;
    failed += s.failed;
  }
  return { imported, skipped, failed };
}
