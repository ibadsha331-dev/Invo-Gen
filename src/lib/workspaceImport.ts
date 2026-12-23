import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  MAX_INVOICE_CREATE_BATCH_OPS,
  MAX_ITEM_MUTATION_BATCH_OPS,
  MAX_PAYMENT_CREATE_BATCH_OPS,
  upsertBusinessProfileFirestore,
  upsertSettingsFirestore,
} from './firestoreDb';
import {
  sanitizeDocId,
  toActivityLogCreateDoc,
  toClientCreateDoc,
  toInvoiceCreateDoc,
  toInvoiceItemCreateDoc,
  toNotificationCreateDoc,
  toPaymentCreateDoc,
  toTransactionCreateDoc,
} from './firestoreMappers';
import { normalizeAssetDataUrlIfNeeded } from './storage';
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

export interface EntityImportStats {
  total: number;
  imported: number;
  skipped: number;
  failed: number;
  errors: string[];
}

export interface WorkspaceImportReport {
  startedAt: string;
  completedAt: string;
  targetUid: string;
  entities: Record<
    | 'businessProfile'
    | 'settings'
    | 'clients'
    | 'invoices'
    | 'invoiceItems'
    | 'payments'
    | 'transactions'
    | 'notifications'
    | 'activityLogs',
    EntityImportStats
  >;
}

export interface RawBackupPayload {
  businessProfile?: Partial<BusinessProfile> | null;
  settings?: Partial<ApplicationSettings> | null;
  clients?: Array<Record<string, unknown>>;
  invoices?: Array<Record<string, unknown>>;
  invoiceItems?: Array<Record<string, unknown>>;
  payments?: Array<Record<string, unknown>>;
  transactions?: Array<Record<string, unknown>>;
  notifications?: Array<Record<string, unknown>>;
  activityLogs?: Array<Record<string, unknown>>;
}

function emptyStats(): EntityImportStats {
  return { total: 0, imported: 0, skipped: 0, failed: 0, errors: [] };
}

async function fetchOwnedDocIds(colName: string, uid: string): Promise<Set<string>> {
  try {
    const snap = await getDocs(
      query(collection(db, colName), where('ownerId', '==', uid), limit(1000))
    );
    return new Set(snap.docs.map((d) => d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

async function commitSetOps(
  items: Array<{ ref: DocumentReference; data: Record<string, unknown>; label: string }>,
  stat: EntityImportStats,
  chunkSize = 400
): Promise<Set<string>> {
  const failedIds = new Set<string>();
  const safeChunk = Math.max(1, Math.min(400, chunkSize));
  for (let i = 0; i < items.length; i += safeChunk) {
    const chunk = items.slice(i, i + safeChunk);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.set(item.ref, item.data);
    }
    try {
      await batch.commit();
      stat.imported += chunk.length;
    } catch (err) {
      stat.failed += chunk.length;
      for (const item of chunk) {
        failedIds.add(item.ref.id);
      }
      stat.errors.push(
        `${chunk[0]?.label || 'Batch'}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  return failedIds;
}

/**
 * Imports a JSON workspace backup into the signed-in user's Firestore collections.
 * Non-destructive & idempotent: skips existing IDs, compresses oversized inline assets,
 * and respects parent-child creation ordering (`clients` -> `invoices` -> `items` -> `payments`).
 */
export async function importWorkspacePayloadToFirestore(
  uid: string,
  payload: RawBackupPayload
): Promise<WorkspaceImportReport> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Backup file must contain a valid JSON object.');
  }
  const startedAt = new Date().toISOString();

  const report: WorkspaceImportReport = {
    startedAt,
    completedAt: startedAt,
    targetUid: uid,
    entities: {
      businessProfile: emptyStats(),
      settings: emptyStats(),
      clients: emptyStats(),
      invoices: emptyStats(),
      invoiceItems: emptyStats(),
      payments: emptyStats(),
      transactions: emptyStats(),
      notifications: emptyStats(),
      activityLogs: emptyStats(),
    },
  };

  if (payload.businessProfile) {
    const stat = report.entities.businessProfile;
    stat.total = 1;
    try {
      const bp = { ...payload.businessProfile };
      if (bp.logoDataUrl) {
        bp.logoDataUrl = await normalizeAssetDataUrlIfNeeded(bp.logoDataUrl, 'logos');
      }
      await upsertBusinessProfileFirestore(uid, bp);
      stat.imported = 1;
    } catch (err) {
      stat.failed = 1;
      stat.errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (payload.settings) {
    const stat = report.entities.settings;
    stat.total = 1;
    try {
      const st = { ...payload.settings };
      if (st.upiStaticQrDataUrl) {
        st.upiStaticQrDataUrl = await normalizeAssetDataUrlIfNeeded(st.upiStaticQrDataUrl, 'upi-qr');
      }
      await upsertSettingsFirestore(uid, st);
      stat.imported = 1;
    } catch (err) {
      stat.failed = 1;
      stat.errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  const clientIdMap = new Map<string, string>();
  const clients = payload.clients || [];
  if (clients.length > 0) {
    const stat = report.entities.clients;
    stat.total = clients.length;
    const existingIds = await fetchOwnedDocIds('clients', uid);
    const ops: Array<{ ref: DocumentReference; data: Record<string, unknown>; label: string }> = [];

    for (const raw of clients) {
      const rawId = String(raw.id || '').trim();
      if (!rawId) {
        stat.failed++;
        stat.errors.push('Client missing id.');
        continue;
      }
      const id = sanitizeDocId(rawId, 'cli');
      clientIdMap.set(rawId, id);
      if (existingIds.has(id)) {
        stat.skipped++;
        continue;
      }
      existingIds.add(id);
      ops.push({
        ref: doc(db, 'clients', id),
        data: {
          ...toClientCreateDoc(uid, { ...(raw as unknown as Client), id, ownerId: uid }),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        label: `Client ${id}`,
      });
    }
    if (ops.length > 0) {
      await commitSetOps(ops, stat);
    }
  }

  const invoiceIdMap = new Map<string, string>();
  const skippedInvoiceIds = new Set<string>();
  let failedInvoiceIds = new Set<string>();
  const extractedNestedItems: Array<Record<string, unknown>> = [
    ...(Array.isArray(payload.invoiceItems) ? payload.invoiceItems : []),
  ];
  const invoices = Array.isArray(payload.invoices) ? payload.invoices : [];
  const stagedCancelledInvoiceRefs: DocumentReference[] = [];
  if (invoices.length > 0) {
    const stat = report.entities.invoices;
    stat.total = invoices.length;
    const existingIds = await fetchOwnedDocIds('invoices', uid);
    const ops: Array<{ ref: DocumentReference; data: Record<string, unknown>; label: string }> = [];

    for (const raw of invoices) {
      const rawId = String(raw.id || '').trim();
      if (!rawId) {
        stat.failed++;
        stat.errors.push('Invoice missing id.');
        continue;
      }
      const invId = sanitizeDocId(rawId, 'inv');
      invoiceIdMap.set(rawId, invId);

      if (existingIds.has(invId)) {
        skippedInvoiceIds.add(invId);
        stat.skipped++;
        continue;
      }
      existingIds.add(invId);

      if (Array.isArray(raw.items)) {
        for (const item of raw.items as Array<Record<string, unknown>>) {
          extractedNestedItems.push({ ...item, invoiceId: invId });
        }
      }

      const mappedClientId = clientIdMap.get(String(raw.clientId || '')) || sanitizeDocId(raw.clientId, 'cli');
      const docPayload = toInvoiceCreateDoc(uid, {
        ...(raw as unknown as Invoice),
        id: invId,
        clientId: mappedClientId,
        ownerId: uid,
      });
      const invRef = doc(db, 'invoices', invId);
      if (docPayload.status === 'Cancelled') {
        docPayload.status = 'Draft';
        stagedCancelledInvoiceRefs.push(invRef);
      }
      ops.push({
        ref: invRef,
        data: {
          ...docPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        label: `Invoice ${invId}`,
      });
    }
    if (ops.length > 0) {
      failedInvoiceIds = await commitSetOps(ops, stat, MAX_INVOICE_CREATE_BATCH_OPS);
    }
  }

  if (extractedNestedItems.length > 0) {
    const stat = report.entities.invoiceItems;
    stat.total = extractedNestedItems.length;
    const seenItemKeys = new Set<string>();
    const ops: Array<{ ref: DocumentReference; data: Record<string, unknown>; label: string }> = [];
    extractedNestedItems.forEach((raw, idx) => {
      const itemId = sanitizeDocId(raw.id, `item_${idx}`);
      const rawInvId = String(raw.invoiceId || '').trim();
      const invId = invoiceIdMap.get(rawInvId) || (rawInvId ? sanitizeDocId(rawInvId, 'inv') : '');
      if (!invId) {
        stat.failed++;
        stat.errors.push(`Item ${itemId} missing parent invoiceId.`);
        return;
      }
      if (skippedInvoiceIds.has(invId)) {
        stat.skipped++;
        return;
      }
      if (failedInvoiceIds.has(invId)) {
        stat.failed++;
        stat.errors.push(`Item ${itemId} skipped because parent invoice ${invId} failed to import.`);
        return;
      }
      const itemKey = `${invId}::${itemId}`;
      if (seenItemKeys.has(itemKey)) {
        stat.skipped++;
        return;
      }
      seenItemKeys.add(itemKey);
      ops.push({
        ref: doc(db, 'invoices', invId, 'items', itemId),
        data: {
          ...toInvoiceItemCreateDoc(
            uid,
            invId,
            { ...(raw as unknown as InvoiceItem), id: itemId, invoiceId: invId, ownerId: uid },
            idx
          ),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        label: `Item ${itemId}`,
      });
    });
    if (ops.length > 0) {
      await commitSetOps(ops, stat, MAX_ITEM_MUTATION_BATCH_OPS);
    }
  }

  const cancelledRefsToRestore = stagedCancelledInvoiceRefs.filter(
    (ref) => !failedInvoiceIds.has(ref.id)
  );
  if (cancelledRefsToRestore.length > 0) {
    for (let i = 0; i < cancelledRefsToRestore.length; i += 400) {
      const chunk = cancelledRefsToRestore.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.update(ref, { status: 'Cancelled', updatedAt: serverTimestamp() });
      }
      await batch.commit().catch((err) => {
        report.entities.invoices.failed += chunk.length;
        report.entities.invoices.errors.push(
          `Cancelled status restore failed for ${chunk.length} invoice${chunk.length === 1 ? '' : 's'} (left as Draft): ${err instanceof Error ? err.message : String(err)}`
        );
      });
    }
  }

  const payments = payload.payments || [];
  if (payments.length > 0) {
    const stat = report.entities.payments;
    stat.total = payments.length;
    const existingIds = await fetchOwnedDocIds('payments', uid);
    const ops: Array<{ ref: DocumentReference; data: Record<string, unknown>; label: string }> = [];

    for (const raw of payments) {
      const rawId = String(raw.id || '').trim();
      if (!rawId) {
        stat.failed++;
        stat.errors.push('Payment missing id.');
        continue;
      }
      const payId = sanitizeDocId(rawId, 'pay');
      if (existingIds.has(payId)) {
        stat.skipped++;
        continue;
      }
      existingIds.add(payId);
      const rawClientId = String(raw.clientId || '').trim();
      const rawInvId = String(raw.invoiceId || '').trim();
      ops.push({
        ref: doc(db, 'payments', payId),
        data: {
          ...toPaymentCreateDoc(uid, {
            ...(raw as unknown as Payment),
            id: payId,
            clientId: clientIdMap.get(rawClientId) || sanitizeDocId(rawClientId, 'cli'),
            invoiceId: rawInvId ? invoiceIdMap.get(rawInvId) || sanitizeDocId(rawInvId, 'inv') : '',
            ownerId: uid,
          }),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        label: `Payment ${payId}`,
      });
    }
    if (ops.length > 0) {
      await commitSetOps(ops, stat, MAX_PAYMENT_CREATE_BATCH_OPS);
    }
  }

  const transactions = payload.transactions || [];
  if (transactions.length > 0) {
    const stat = report.entities.transactions;
    stat.total = transactions.length;
    const existingIds = await fetchOwnedDocIds('transactions', uid);
    const ops: Array<{ ref: DocumentReference; data: Record<string, unknown>; label: string }> = [];

    for (const raw of transactions) {
      const rawId = String(raw.id || '').trim();
      if (!rawId) {
        stat.failed++;
        stat.errors.push('Transaction missing id.');
        continue;
      }
      const txId = sanitizeDocId(rawId, 'tx');
      if (existingIds.has(txId)) {
        stat.skipped++;
        continue;
      }
      existingIds.add(txId);
      ops.push({
        ref: doc(db, 'transactions', txId),
        data: {
          ...toTransactionCreateDoc(uid, { ...(raw as unknown as Transaction), id: txId, ownerId: uid }),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        label: `Transaction ${txId}`,
      });
    }
    if (ops.length > 0) {
      await commitSetOps(ops, stat);
    }
  }

  const notifications = payload.notifications || [];
  if (notifications.length > 0) {
    const stat = report.entities.notifications;
    stat.total = notifications.length;
    const existingIds = await fetchOwnedDocIds('notifications', uid);
    const ops: Array<{ ref: DocumentReference; data: Record<string, unknown>; label: string }> = [];

    for (const raw of notifications) {
      const rawId = String(raw.id || '').trim();
      if (!rawId) {
        stat.failed++;
        continue;
      }
      const nId = sanitizeDocId(rawId, 'notif');
      if (existingIds.has(nId)) {
        stat.skipped++;
        continue;
      }
      existingIds.add(nId);
      const n = raw as unknown as NotificationItem;
      ops.push({
        ref: doc(db, 'notifications', nId),
        data: {
          ...toNotificationCreateDoc(uid, { ...n, id: nId }),
          createdAt: serverTimestamp(),
        },
        label: `Notification ${nId}`,
      });
    }
    if (ops.length > 0) {
      await commitSetOps(ops, stat);
    }
  }

  const activityLogs = payload.activityLogs || [];
  if (activityLogs.length > 0) {
    const stat = report.entities.activityLogs;
    stat.total = activityLogs.length;
    const existingIds = await fetchOwnedDocIds('activity_logs', uid);
    const ops: Array<{ ref: DocumentReference; data: Record<string, unknown>; label: string }> = [];

    for (const raw of activityLogs) {
      const rawId = String(raw.id || '').trim();
      if (!rawId) {
        stat.failed++;
        continue;
      }
      const logId = sanitizeDocId(rawId, 'log');
      if (existingIds.has(logId)) {
        stat.skipped++;
        continue;
      }
      existingIds.add(logId);
      const a = raw as unknown as ActivityLog;
      ops.push({
        ref: doc(db, 'activity_logs', logId),
        data: {
          ...toActivityLogCreateDoc(uid, { ...a, id: logId }),
          createdAt: serverTimestamp(),
        },
        label: `ActivityLog ${logId}`,
      });
    }
    if (ops.length > 0) {
      await commitSetOps(ops, stat);
    }
  }

  report.completedAt = new Date().toISOString();
  return report;
}

export function summarizeWorkspaceImportReport(report: WorkspaceImportReport): {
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
