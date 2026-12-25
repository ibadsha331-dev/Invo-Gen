import { deleteUser, type User } from 'firebase/auth';
import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { computeInvoiceStatus, roundCurrency, toLocalIsoDate } from './finance';
import {
  isValidFirestoreId,
  MAX_ATOMIC_INVOICE_ITEMS,
  MAX_INVOICE_CREATE_BATCH_OPS,
  MAX_ITEM_MUTATION_BATCH_OPS,
  MAX_PAYMENT_CREATE_BATCH_OPS,
  MAX_PLAIN_BATCH_OPS,
  mapActivityLogDoc,
  mapBusinessProfileDoc,
  mapClientDoc,
  mapInvoiceDoc,
  mapInvoiceItemDoc,
  mapNotificationDoc,
  mapPaymentDoc,
  mapSettingsDoc,
  mapTransactionDoc,
  mapUpiPaymentRequestDoc,
  needsBusinessProfileSchemaRepair,
  needsSettingsSchemaRepair,
  sanitizeColorTheme,
  sanitizeCurrency,
  sanitizeDateStr,
  sanitizeDocId,
  sanitizeInvoiceStatus,
  sanitizePaymentMethod,
  toActivityLogCreateDoc,
  toBusinessProfileCreateDoc,
  toBusinessProfileUpdateDoc,
  toClientCreateDoc,
  toClientUpdateDoc,
  toInvoiceCreateDoc,
  toInvoiceItemCreateDoc,
  toInvoiceItemUpdateDoc,
  toInvoiceUpdateDoc,
  toPaymentCreateDoc,
  toPaymentUpdateDoc,
  toSettingsCreateDoc,
  toSettingsUpdateDoc,
  toTransactionCreateDoc,
  toTransactionUpdateDoc,
  toUpiPaymentRequestCreateDoc,
  toUserCreateDoc,
  buildInvoiceItemRollbackSnapshot,
  buildSafeInvoiceRuleDiagnostics,
  deriveDeterministicUpiPaymentIds,
  validateInvoiceItemPayloadForRules,
  validateInvoicePayloadForRules,
} from './firestoreMappers';
import { INVOICE_THEME_PRESETS, normalizeTemplateId } from './invoiceColors';
import type { WorkspaceDataset } from './seedData';
import type {
  ActivityLog,
  ApplicationSettings,
  BusinessProfile,
  Client,
  Invoice,
  InvoiceColorTheme,
  InvoiceItem,
  InvoiceStatus,
  InvoiceTemplateId,
  NotificationItem,
  Payment,
  Transaction,
  UpiPaymentRequest,
} from '../types/models';

export {
  MAX_ATOMIC_INVOICE_ITEMS,
  MAX_INVOICE_CREATE_BATCH_OPS,
  MAX_ITEM_MUTATION_BATCH_OPS,
  MAX_PAYMENT_CREATE_BATCH_OPS,
  MAX_PLAIN_BATCH_OPS,
  needsBusinessProfileSchemaRepair,
  needsSettingsSchemaRepair,
};

type BatchOp =
  | { type: 'set'; ref: DocumentReference; data: Record<string, unknown> }
  | { type: 'update'; ref: DocumentReference; data: Record<string, unknown> }
  | { type: 'delete'; ref: DocumentReference };

export const MAX_INVOICE_PROMOTE_BATCH_OPS = 5;

async function commitBatchOps(
  ops: BatchOp[],
  opType: OperationType,
  path: string,
  chunkSize = MAX_PLAIN_BATCH_OPS,
  meta?: { phase?: string; diagnostics?: Record<string, unknown> }
): Promise<void> {
  const safeChunkSize = Math.max(1, Math.min(MAX_PLAIN_BATCH_OPS, chunkSize));
  for (let i = 0; i < ops.length; i += safeChunkSize) {
    const chunk = ops.slice(i, i + safeChunkSize);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'set') {
        batch.set(op.ref, op.data);
      } else if (op.type === 'update') {
        batch.update(op.ref, op.data);
      } else {
        batch.delete(op.ref);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, opType, path, {
        phase: meta?.phase,
        diagnostics: {
          ...(meta?.diagnostics ?? {}),
          batchSize: chunk.length,
          totalBatchOps: ops.length,
        },
      });
    }
  }
}

async function commitTrackedBatchOps(
  ops: BatchOp[],
  committedSetRefs: DocumentReference[],
  opType: OperationType,
  path: string,
  chunkSize = MAX_PLAIN_BATCH_OPS,
  meta?: { phase?: string; diagnostics?: Record<string, unknown> }
): Promise<void> {
  const safeChunkSize = Math.max(1, Math.min(MAX_PLAIN_BATCH_OPS, chunkSize));
  for (let i = 0; i < ops.length; i += safeChunkSize) {
    const chunk = ops.slice(i, i + safeChunkSize);
    const chunkPaths = chunk.map((op) => op.ref.path);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'set') {
        batch.set(op.ref, op.data);
      } else if (op.type === 'update') {
        batch.update(op.ref, op.data);
      } else {
        batch.delete(op.ref);
      }
    }
    try {
      await batch.commit();
      for (const op of chunk) {
        if (op.type === 'set') {
          committedSetRefs.push(op.ref);
        }
      }
    } catch (error) {
      const targetPath = chunkPaths.length === 1 ? chunkPaths[0] : path;
      handleFirestoreError(error, opType, targetPath, {
        phase: meta?.phase,
        diagnostics: {
          ...(meta?.diagnostics ?? {}),
          batchSize: chunk.length,
          totalBatchOps: ops.length,
          chunkPaths,
        },
      });
    }
  }
}

function isFirestoreSdkError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string' &&
    Boolean((error as { code: string }).code.trim())
  );
}

function isStructuredFirestoreError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  try {
    const parsed = JSON.parse(error.message) as { operationType?: unknown; authInfo?: unknown };
    return Boolean(parsed && typeof parsed === 'object' && 'operationType' in parsed && 'authInfo' in parsed);
  } catch {
    return false;
  }
}

async function deleteRefsBestEffort(refs: DocumentReference[], chunkSize = MAX_PLAIN_BATCH_OPS): Promise<void> {
  if (refs.length === 0) return;
  const safeChunkSize = Math.max(1, Math.min(MAX_PLAIN_BATCH_OPS, chunkSize));
  for (let i = 0; i < refs.length; i += safeChunkSize) {
    const chunk = refs.slice(i, i + safeChunkSize);
    const batch = writeBatch(db);
    chunk.forEach((ref) => batch.delete(ref));
    try {
      await batch.commit();
    } catch (rollbackErr) {
      console.warn(
        'Best-effort rollback delete failed:',
        chunk.map((r) => r.path),
        rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)
      );
    }
  }
}

const MAX_TRANSACTION_CREATE_BATCH_OPS = 4;


const recentlyMutatedInvoiceIds = new Map<string, number>();
const inFlightInvoiceMutations = new Set<string>();

function beginLocalInvoiceMutation(invoiceId?: string | null): void {
  if (!invoiceId) return;
  inFlightInvoiceMutations.add(invoiceId);
  markLocalInvoiceMutation(invoiceId);
}

function endLocalInvoiceMutation(invoiceId?: string | null): void {
  if (!invoiceId) return;
  inFlightInvoiceMutations.delete(invoiceId);
  markLocalInvoiceMutation(invoiceId);
}

function markLocalInvoiceMutation(invoiceId?: string | null): void {
  if (!invoiceId) return;
  recentlyMutatedInvoiceIds.set(invoiceId, Date.now());
  if (recentlyMutatedInvoiceIds.size > 100) {
    const cutoff = Date.now() - 10_000;
    for (const [k, ts] of recentlyMutatedInvoiceIds.entries()) {
      if (ts < cutoff) recentlyMutatedInvoiceIds.delete(k);
    }
  }
}

function isRecentLocalInvoiceMutation(invoiceId: string): boolean {
  const ts = recentlyMutatedInvoiceIds.get(invoiceId);
  return Boolean(ts && Date.now() - ts < 4000);
}

function assertActiveCloudSession(): User {
  if (!auth.currentUser) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return auth.currentUser;
}

function assertActiveCloudUid(uid: string): void {
  const currentUser = assertActiveCloudSession();
  if (currentUser.uid !== uid) {
    throw new Error('Account session mismatch. Please refresh and try again.');
  }
}

async function assertOwnedClientExists(uid: string, rawClientId: string): Promise<string> {
  const safeClientId = sanitizeDocId(rawClientId, 'cli');
  let clientSnap;
  try {
    clientSnap = await getDoc(doc(db, 'clients', safeClientId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `clients/${safeClientId}`, {
      phase: 'client-ownership-check',
    });
  }
  if (!clientSnap.exists()) {
    throw new Error(
      'Selected client record was not found in your cloud account. Please reselect or recreate the client.'
    );
  }
  const data = clientSnap.data() as Record<string, unknown>;
  if (data.ownerId !== uid) {
    throw new Error('Selected client belongs to a different account.');
  }
  return safeClientId;
}

function sortByCreatedDesc<T extends { createdAt?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

const bootstrapInFlightByUid = new Map<string, Promise<{ isNewUser: boolean }>>();

export async function ensureFirestoreUserBootstrap(
  user: User,
  displayNameOverride?: string
): Promise<{ isNewUser: boolean }> {
  const uid = user.uid;
  const existing = bootstrapInFlightByUid.get(uid);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<{ isNewUser: boolean }> => {
    const displayName =
      (displayNameOverride || user.displayName || user.email?.split('@')[0] || 'Freelancer')
        .trim()
        .slice(0, 120) || 'Freelancer';
    const email = (user.email || `${uid}@user.local`).slice(0, 200);
    const photoUrl = (user.photoURL || '').slice(0, 1000);
    const businessName = `${displayName} Studio`.slice(0, 160);

    const userRef = doc(db, 'users', uid);
    const bizRef = doc(db, 'business_profiles', uid);
    const settingsRef = doc(db, 'application_settings', uid);

    const readBootstrapDoc = async (ref: DocumentReference, path: string) => {
      try {
        return await getDoc(ref);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, path, { phase: 'bootstrap-read' });
      }
    };

    const [userSnap, bizSnap, settingsSnap] = await Promise.all([
      readBootstrapDoc(userRef, `users/${uid}`),
      readBootstrapDoc(bizRef, `business_profiles/${uid}`),
      readBootstrapDoc(settingsRef, `application_settings/${uid}`),
    ]);

    const batch = writeBatch(db);
    const writtenPaths: string[] = [];
    let hasWrites = false;

    if (!userSnap.exists()) {
      hasWrites = true;
      writtenPaths.push(`users/${uid}`);
      batch.set(userRef, {
        ...toUserCreateDoc({ uid, displayName, email, photoUrl }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = userSnap.data() as Record<string, unknown>;
      const syncPatch: Record<string, unknown> = {};
      if (email && existingData.email !== email) {
        syncPatch.email = email;
      }
      if (photoUrl && existingData.photoUrl !== photoUrl) {
        syncPatch.photoUrl = photoUrl;
      }
      if (
        Object.keys(syncPatch).length > 0 &&
        typeof existingData.displayName === 'string' &&
        existingData.displayName.trim().length > 0 &&
        Boolean(existingData.createdAt)
      ) {
        hasWrites = true;
        writtenPaths.push(`users/${uid}`);
        batch.update(userRef, {
          ...syncPatch,
          updatedAt: serverTimestamp(),
        });
      }
    }

    let rebuildBizDoc: Record<string, unknown> | null = null;
    if (!bizSnap.exists()) {
      hasWrites = true;
      writtenPaths.push(`business_profiles/${uid}`);
      batch.set(bizRef, {
        ...toBusinessProfileCreateDoc(uid, {
          ownerId: uid,
          businessName,
          email,
          country: 'India',
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const bizData = bizSnap.data() as Record<string, unknown>;
      if (needsBusinessProfileSchemaRepair(bizData, uid)) {
        const mappedBiz = mapBusinessProfileDoc(uid, bizData);
        rebuildBizDoc = {
          ...toBusinessProfileCreateDoc(uid, mappedBiz),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
      }
    }

    let rebuildSettingsDoc: Record<string, unknown> | null = null;
    if (!settingsSnap.exists()) {
      hasWrites = true;
      writtenPaths.push(`application_settings/${uid}`);
      batch.set(settingsRef, {
        ...toSettingsCreateDoc(uid, {
          ownerId: uid,
          invoicePrefix: 'INV',
          nextInvoiceNumber: 1001,
          quotePrefix: 'QT',
          nextQuoteNumber: 1001,
          defaultCurrency: 'INR',
          defaultTaxEnabled: false,
          defaultTaxLabel: 'GST',
          defaultTaxRate: 18,
          taxMode: 'exclusive',
          defaultPaymentTerms: 'Net 15',
          defaultNotes: 'Thank you for your business.',
          defaultPaymentInstructions: 'Please remit payment by the due date.',
          upiPayeeName: businessName.slice(0, 120),
          defaultTemplate: 'minimal-editorial',
          defaultColorTheme: INVOICE_THEME_PRESETS[0],
          customThemes: [],
          theme: 'light',
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const settingsData = settingsSnap.data() as Record<string, unknown>;
      if (needsSettingsSchemaRepair(settingsData, uid)) {
        const mappedSettings = mapSettingsDoc(uid, settingsData);
        rebuildSettingsDoc = {
          ...toSettingsCreateDoc(uid, mappedSettings),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
      }
    }

    if (hasWrites) {
      try {
        await batch.commit();
      } catch (error) {
        const targetPath =
          writtenPaths.length === 1 ? writtenPaths[0] : writtenPaths.join(', ');
        handleFirestoreError(error, OperationType.WRITE, targetPath || `users/${uid}`, {
          phase: 'bootstrap-write',
          diagnostics: { writtenPaths },
        });
      }
    }

    if (rebuildBizDoc) {
      try {
        const repairBatch = writeBatch(db);
        repairBatch.delete(bizRef);
        repairBatch.set(bizRef, rebuildBizDoc);
        await repairBatch.commit();
      } catch (error) {
        console.warn('Non-destructive business profile schema repair skipped:', error);
      }
    }

    if (rebuildSettingsDoc) {
      try {
        const repairBatch = writeBatch(db);
        repairBatch.delete(settingsRef);
        repairBatch.set(settingsRef, rebuildSettingsDoc);
        await repairBatch.commit();
      } catch (error) {
        console.warn('Non-destructive settings schema repair skipped:', error);
      }
    }

    return { isNewUser: !userSnap.exists() };
  })();

  bootstrapInFlightByUid.set(uid, run);
  try {
    return await run;
  } finally {
    if (bootstrapInFlightByUid.get(uid) === run) {
      bootstrapInFlightByUid.delete(uid);
    }
  }
}

export interface DatasetCollectionError {
  collection: string;
  path: string;
  code?: string;
  message: string;
  isPermissionDenied: boolean;
}

export interface FetchWorkspaceDatasetResult {
  data: Partial<WorkspaceDataset>;
  errors: DatasetCollectionError[];
  failedCollections: string[];
}

function toCollectionError(
  collectionName: string,
  path: string,
  error: unknown
): DatasetCollectionError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').trim() || undefined
      : undefined;
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lowerCode = (code || '').toLowerCase();
  const lowerMsg = rawMessage.toLowerCase();
  const isPermissionDenied =
    lowerCode === 'permission-denied' ||
    lowerMsg.includes('permission-denied') ||
    lowerMsg.includes('insufficient permissions');
  return {
    collection: collectionName,
    path,
    ...(code ? { code } : {}),
    message: rawMessage,
    isPermissionDenied,
  };
}

export async function fetchWorkspaceDatasetDetailed(
  uid: string
): Promise<FetchWorkspaceDatasetResult> {
  const errors: DatasetCollectionError[] = [];
  const failedCollections = new Set<string>();

  const safeFetch = async <T,>(
    collectionName: string,
    path: string,
    fn: () => Promise<T>
  ): Promise<{ ok: true; value: T } | { ok: false }> => {
    try {
      const value = await fn();
      return { ok: true, value };
    } catch (error) {
      const entry = toCollectionError(collectionName, path, error);
      errors.push(entry);
      failedCollections.add(collectionName);
      console.error('Firestore collection fetch error:', JSON.stringify(entry));
      return { ok: false };
    }
  };

  const [
    bizRes,
    setRes,
    clientsRes,
    invoicesRes,
    paymentsRes,
    txRes,
    notifRes,
    actRes,
    upiReqRes,
  ] = await Promise.all([
    safeFetch('businessProfile', `business_profiles/${uid}`, () =>
      getDoc(doc(db, 'business_profiles', uid))
    ),
    safeFetch('settings', `application_settings/${uid}`, () =>
      getDoc(doc(db, 'application_settings', uid))
    ),
    safeFetch('clients', 'clients', () =>
      getDocs(query(collection(db, 'clients'), where('ownerId', '==', uid), limit(500)))
    ),
    safeFetch('invoices', 'invoices', () =>
      getDocs(query(collection(db, 'invoices'), where('ownerId', '==', uid), limit(500)))
    ),
    safeFetch('payments', 'payments', () =>
      getDocs(query(collection(db, 'payments'), where('ownerId', '==', uid), limit(500)))
    ),
    safeFetch('transactions', 'transactions', () =>
      getDocs(query(collection(db, 'transactions'), where('ownerId', '==', uid), limit(500)))
    ),
    safeFetch('notifications', 'notifications', () =>
      getDocs(query(collection(db, 'notifications'), where('ownerId', '==', uid), limit(200)))
    ),
    safeFetch('activityLogs', 'activity_logs', () =>
      getDocs(query(collection(db, 'activity_logs'), where('ownerId', '==', uid), limit(100)))
    ),
    safeFetch('upiPaymentRequests', 'upi_payment_requests', () =>
      getDocs(
        query(collection(db, 'upi_payment_requests'), where('userId', '==', uid), limit(200))
      )
    ),
  ]);

  const itemsByInvoice = new Map<string, InvoiceItem[]>();
  const invoiceDocs = invoicesRes.ok ? invoicesRes.value.docs : [];
  if (invoiceDocs.length > 0) {
    let loadedViaGroup = false;
    try {
      const groupSnap = await getDocs(
        query(collectionGroup(db, 'items'), where('ownerId', '==', uid), limit(1500))
      );
      for (const itemDoc of groupSnap.docs) {
        const data = itemDoc.data() as Record<string, unknown>;
        const parentInvoiceId = itemDoc.ref.parent.parent?.id || String(data.invoiceId || '');
        if (!parentInvoiceId) continue;
        const mapped = mapInvoiceItemDoc(itemDoc.id, parentInvoiceId, data);
        const list = itemsByInvoice.get(parentInvoiceId) || [];
        list.push(mapped);
        itemsByInvoice.set(parentInvoiceId, list);
      }
      loadedViaGroup = true;
    } catch {
      loadedViaGroup = false;
    }

    if (!loadedViaGroup) {
      await Promise.all(
        invoiceDocs.map(async (invDoc) => {
          try {
            const subSnap = await getDocs(
              query(collection(db, 'invoices', invDoc.id, 'items'), limit(200))
            );
            const list = subSnap.docs.map((itemDoc) =>
              mapInvoiceItemDoc(itemDoc.id, invDoc.id, itemDoc.data() as Record<string, unknown>)
            );
            itemsByInvoice.set(invDoc.id, list);
          } catch (e) {
            const entry = toCollectionError(
              'invoiceItems',
              `invoices/${invDoc.id}/items`,
              e
            );
            errors.push(entry);
            failedCollections.add('invoiceItems');
            console.error('Firestore invoice items fetch error:', JSON.stringify(entry));
          }
        })
      );
    }
  }

  for (const [invId, list] of itemsByInvoice.entries()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder);
    itemsByInvoice.set(invId, list);
  }

  const data: Partial<WorkspaceDataset> = {
    ...(bizRes.ok && bizRes.value.exists()
      ? { businessProfile: mapBusinessProfileDoc(uid, bizRes.value.data() as Record<string, unknown>) }
      : {}),
    ...(setRes.ok && setRes.value.exists()
      ? { settings: mapSettingsDoc(uid, setRes.value.data() as Record<string, unknown>) }
      : {}),
    ...(clientsRes.ok
      ? {
          clients: sortByCreatedDesc(
            clientsRes.value.docs.map((d) => mapClientDoc(d.id, d.data() as Record<string, unknown>))
          ),
        }
      : {}),
    ...(invoicesRes.ok
      ? {
          invoices: sortByCreatedDesc(
            invoicesRes.value.docs.map((d) =>
              mapInvoiceDoc(d.id, d.data() as Record<string, unknown>, itemsByInvoice.get(d.id) || [])
            )
          ),
        }
      : {}),
    ...(paymentsRes.ok
      ? {
          payments: sortByCreatedDesc(
            paymentsRes.value.docs.map((d) =>
              mapPaymentDoc(d.id, d.data() as Record<string, unknown>)
            )
          ),
        }
      : {}),
    ...(upiReqRes.ok
      ? {
          upiPaymentRequests: sortByCreatedDesc(
            upiReqRes.value.docs.map((d) =>
              mapUpiPaymentRequestDoc(d.id, d.data() as Record<string, unknown>)
            )
          ),
        }
      : {}),
    ...(txRes.ok
      ? {
          transactions: sortByCreatedDesc(
            txRes.value.docs.map((d) =>
              mapTransactionDoc(d.id, d.data() as Record<string, unknown>)
            )
          ),
        }
      : {}),
    ...(notifRes.ok
      ? {
          notifications: sortByCreatedDesc(
            notifRes.value.docs.map((d) =>
              mapNotificationDoc(d.id, d.data() as Record<string, unknown>)
            )
          ),
        }
      : {}),
    ...(actRes.ok
      ? {
          activityLogs: sortByCreatedDesc(
            actRes.value.docs.map((d) =>
              mapActivityLogDoc(d.id, d.data() as Record<string, unknown>)
            )
          ).slice(0, 100),
        }
      : {}),
  };

  return {
    data,
    errors,
    failedCollections: Array.from(failedCollections),
  };
}

export async function fetchWorkspaceDataset(uid: string): Promise<Partial<WorkspaceDataset>> {
  const result = await fetchWorkspaceDatasetDetailed(uid);
  return result.data;
}

export interface WorkspaceSnapshotPatch {
  businessProfile?: BusinessProfile;
  settings?: ApplicationSettings;
  clients?: Client[];
  invoices?: Invoice[];
  payments?: Payment[];
  upiPaymentRequests?: UpiPaymentRequest[];
  transactions?: Transaction[];
  notifications?: NotificationItem[];
  activityLogs?: ActivityLog[];
}

export function subscribeWorkspaceRealtime(
  uid: string,
  callbacks: {
    onPatch: (patch: WorkspaceSnapshotPatch) => void;
    getExistingInvoices: () => Invoice[];
    onError?: (err: Error) => void;
  }
): () => void {
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return () => {};
  }

  let disposed = false;

  const reportErr = (path: string) => (err: unknown) => {
    if (disposed || !auth.currentUser || auth.currentUser.uid !== uid) return;
    try {
      handleFirestoreError(err, OperationType.LIST, path);
    } catch (wrapped) {
      if (callbacks.onError && wrapped instanceof Error) {
        callbacks.onError(wrapped);
      }
    }
  };

  let initBiz = true;
  let initSettings = true;
  let initClients = true;
  let initInvoices = true;
  let initPayments = true;
  let initTx = true;
  let initNotifs = true;
  let initActs = true;
  let initUpiReqs = true;

  const unsubscribers: Unsubscribe[] = [
    onSnapshot(
      doc(db, 'business_profiles', uid),
      (snap) => {
        if (initBiz) {
          initBiz = false;
          return;
        }
        if (snap.metadata.hasPendingWrites || !snap.exists()) return;
        callbacks.onPatch({
          businessProfile: mapBusinessProfileDoc(uid, snap.data() as Record<string, unknown>),
        });
      },
      reportErr(`business_profiles/${uid}`)
    ),
    onSnapshot(
      doc(db, 'application_settings', uid),
      (snap) => {
        if (initSettings) {
          initSettings = false;
          return;
        }
        if (snap.metadata.hasPendingWrites || !snap.exists()) return;
        callbacks.onPatch({
          settings: mapSettingsDoc(uid, snap.data() as Record<string, unknown>),
        });
      },
      reportErr(`application_settings/${uid}`)
    ),
    onSnapshot(
      query(collection(db, 'clients'), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        if (initClients) {
          initClients = false;
          return;
        }
        if (snap.metadata.hasPendingWrites) return;
        callbacks.onPatch({
          clients: sortByCreatedDesc(
            snap.docs.map((d) => mapClientDoc(d.id, d.data() as Record<string, unknown>))
          ),
        });
      },
      reportErr('clients')
    ),
    onSnapshot(
      query(collection(db, 'invoices'), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        if (initInvoices) {
          initInvoices = false;
          return;
        }
        if (snap.metadata.hasPendingWrites) return;

        void (async () => {
          const existingMap = new Map(
            callbacks.getExistingInvoices().map((inv) => [inv.id, inv])
          );
          const changedIds = new Set<string>();
          for (const change of snap.docChanges()) {
            if (change.type === 'added' || change.type === 'modified') {
              const id = change.doc.id;
              if (inFlightInvoiceMutations.has(id)) continue;
              const prev = existingMap.get(id);
              if (!isRecentLocalInvoiceMutation(id) || !prev) {
                changedIds.add(id);
              }
            }
          }

          const refreshedItems = new Map<string, InvoiceItem[]>();
          if (changedIds.size > 0) {
            await Promise.all(
              Array.from(changedIds).map(async (invId) => {
                try {
                  const subSnap = await getDocs(
                    query(collection(db, 'invoices', invId, 'items'), limit(200))
                  );
                  const list = subSnap.docs
                    .map((itemDoc) =>
                      mapInvoiceItemDoc(
                        itemDoc.id,
                        invId,
                        itemDoc.data() as Record<string, unknown>
                      )
                    )
                    .sort((a, b) => a.sortOrder - b.sortOrder);
                  refreshedItems.set(invId, list);
                } catch (err) {
                  reportErr(`invoices/${invId}/items`)(err);
                }
              })
            );
          }

          if (disposed) return;

          const latestExisting = new Map(
            callbacks.getExistingInvoices().map((inv) => [inv.id, inv])
          );
          callbacks.onPatch({
            invoices: sortByCreatedDesc(
              snap.docs
                .filter((d) => !(inFlightInvoiceMutations.has(d.id) && !latestExisting.has(d.id)))
                .map((d) => {
                  const existingInv = latestExisting.get(d.id);
                  if (inFlightInvoiceMutations.has(d.id) && existingInv) {
                    return existingInv;
                  }
                  const items = refreshedItems.get(d.id) ?? existingInv?.items ?? [];
                  return mapInvoiceDoc(d.id, d.data() as Record<string, unknown>, items);
                })
            ),
          });
        })();
      },
      reportErr('invoices')
    ),
    onSnapshot(
      query(collection(db, 'payments'), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        if (initPayments) {
          initPayments = false;
          return;
        }
        if (snap.metadata.hasPendingWrites) return;
        callbacks.onPatch({
          payments: sortByCreatedDesc(
            snap.docs.map((d) => mapPaymentDoc(d.id, d.data() as Record<string, unknown>))
          ),
        });
      },
      reportErr('payments')
    ),
    onSnapshot(
      query(collection(db, 'transactions'), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        if (initTx) {
          initTx = false;
          return;
        }
        if (snap.metadata.hasPendingWrites) return;
        callbacks.onPatch({
          transactions: sortByCreatedDesc(
            snap.docs.map((d) => mapTransactionDoc(d.id, d.data() as Record<string, unknown>))
          ),
        });
      },
      reportErr('transactions')
    ),
    onSnapshot(
      query(collection(db, 'notifications'), where('ownerId', '==', uid), limit(200)),
      (snap) => {
        if (initNotifs) {
          initNotifs = false;
          return;
        }
        if (snap.metadata.hasPendingWrites) return;
        callbacks.onPatch({
          notifications: sortByCreatedDesc(
            snap.docs.map((d) => mapNotificationDoc(d.id, d.data() as Record<string, unknown>))
          ),
        });
      },
      reportErr('notifications')
    ),
    onSnapshot(
      query(collection(db, 'activity_logs'), where('ownerId', '==', uid), limit(100)),
      (snap) => {
        if (initActs) {
          initActs = false;
          return;
        }
        if (snap.metadata.hasPendingWrites) return;
        callbacks.onPatch({
          activityLogs: sortByCreatedDesc(
            snap.docs.map((d) => mapActivityLogDoc(d.id, d.data() as Record<string, unknown>))
          ).slice(0, 100),
        });
      },
      reportErr('activity_logs')
    ),
    onSnapshot(
      query(collection(db, 'upi_payment_requests'), where('userId', '==', uid), limit(200)),
      (snap) => {
        if (initUpiReqs) {
          initUpiReqs = false;
          return;
        }
        if (snap.metadata.hasPendingWrites) return;
        callbacks.onPatch({
          upiPaymentRequests: sortByCreatedDesc(
            snap.docs.map((d) =>
              mapUpiPaymentRequestDoc(d.id, d.data() as Record<string, unknown>)
            )
          ),
        });
      },
      (err) => {
        if (disposed || !auth.currentUser || auth.currentUser.uid !== uid) return;
        console.warn('UPI payment requests listener warning:', err);
      }
    ),
  ];

  return () => {
    disposed = true;
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

export async function upsertBusinessProfileFirestore(
  uid: string,
  patch: Partial<BusinessProfile>
): Promise<void> {
  const ref = doc(db, 'business_profiles', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existingData = snap.data() as Record<string, unknown>;
      if (needsBusinessProfileSchemaRepair(existingData, uid)) {
        const merged = { ...mapBusinessProfileDoc(uid, existingData), ...patch };
        const repairBatch = writeBatch(db);
        repairBatch.delete(ref);
        repairBatch.set(ref, {
          ...toBusinessProfileCreateDoc(uid, merged),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await repairBatch.commit();
        return;
      }
      const updateBody = toBusinessProfileUpdateDoc(patch);
      if (Object.keys(updateBody).length > 0) {
        await updateDoc(ref, {
          ...updateBody,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await setDoc(ref, {
        ...toBusinessProfileCreateDoc(uid, patch),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `business_profiles/${uid}`);
  }
}

export async function upsertSettingsFirestore(
  uid: string,
  patch: Partial<ApplicationSettings>
): Promise<void> {
  const ref = doc(db, 'application_settings', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existingData = snap.data() as Record<string, unknown>;
      if (needsSettingsSchemaRepair(existingData, uid)) {
        const merged = { ...mapSettingsDoc(uid, existingData), ...patch };
        const repairBatch = writeBatch(db);
        repairBatch.delete(ref);
        repairBatch.set(ref, {
          ...toSettingsCreateDoc(uid, merged),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await repairBatch.commit();
        return;
      }
      const updateBody = toSettingsUpdateDoc(patch);
      if (Object.keys(updateBody).length > 0) {
        await updateDoc(ref, {
          ...updateBody,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await setDoc(ref, {
        ...toSettingsCreateDoc(uid, patch),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `application_settings/${uid}`);
  }
}

export async function updateUserDisplayNameFirestore(uid: string, displayName: string): Promise<void> {
  const ref = doc(db, 'users', uid);
  const cleanName = displayName.trim().slice(0, 120);
  if (!cleanName) return;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
    } else if (auth.currentUser) {
      await setDoc(ref, {
        ...toUserCreateDoc({
          uid,
          displayName: cleanName,
          email: auth.currentUser.email || `${uid}@user.local`,
          photoUrl: auth.currentUser.photoURL || undefined,
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function saveClientFirestore(
  uid: string,
  clientData: Client,
  isEdit: boolean
): Promise<void> {
  assertActiveCloudUid(uid);
  const clientId = sanitizeDocId(clientData.id, 'cli');
  const ref = doc(db, 'clients', clientId);
  try {
    if (isEdit) {
      await updateDoc(ref, {
        ...toClientUpdateDoc(clientData),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...toClientCreateDoc(uid, clientData),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `clients/${clientId}`
    );
  }
}

export async function importClientsBatchFirestore(uid: string, clients: Client[]): Promise<void> {
  assertActiveCloudUid(uid);
  const ops: BatchOp[] = clients.map((c) => ({
    type: 'set',
    ref: doc(db, 'clients', sanitizeDocId(c.id, 'cli')),
    data: {
      ...toClientCreateDoc(uid, c),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  }));
  await commitBatchOps(ops, OperationType.CREATE, 'clients');
}

export async function archiveClientFirestore(clientId: string, archived: boolean): Promise<void> {
  assertActiveCloudSession();
  const safeId = sanitizeDocId(clientId, 'cli');
  try {
    await updateDoc(doc(db, 'clients', safeId), {
      archived: Boolean(archived),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `clients/${safeId}`);
  }
}

export async function deleteClientFirestore(clientId: string): Promise<void> {
  assertActiveCloudSession();
  const safeId = sanitizeDocId(clientId, 'cli');
  try {
    await deleteDoc(doc(db, 'clients', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `clients/${safeId}`);
  }
}

async function incrementSettingsCounterSafe(
  uid: string,
  patch: Partial<Pick<ApplicationSettings, 'nextInvoiceNumber' | 'nextQuoteNumber'>>
): Promise<void> {
  if (!patch || Object.keys(patch).length === 0) return;
  const settingsRef = doc(db, 'application_settings', uid);
  const safeInv = patch.nextInvoiceNumber !== undefined ? Math.max(1, Math.round(patch.nextInvoiceNumber)) : undefined;
  const safeQt = patch.nextQuoteNumber !== undefined ? Math.max(1, Math.round(patch.nextQuoteNumber)) : undefined;

  try {
    const snap = await getDoc(settingsRef);
    if (!snap.exists()) {
      await setDoc(settingsRef, {
        ...toSettingsCreateDoc(uid, {
          ownerId: uid,
          ...(safeInv !== undefined ? { nextInvoiceNumber: safeInv } : {}),
          ...(safeQt !== undefined ? { nextQuoteNumber: safeQt } : {}),
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const data = snap.data() as Record<string, unknown>;
    const nextPatch: Partial<ApplicationSettings> = {};
    if (safeInv !== undefined) {
      const current = Number(data.nextInvoiceNumber ?? 1001);
      nextPatch.nextInvoiceNumber = Math.max(Math.max(1, Math.round(current)), safeInv);
    }
    if (safeQt !== undefined) {
      const current = Number(data.nextQuoteNumber ?? 1001);
      nextPatch.nextQuoteNumber = Math.max(Math.max(1, Math.round(current)), safeQt);
    }

    if (needsSettingsSchemaRepair(data, uid)) {
      const repaired = mapSettingsDoc(uid, data);
      const repairBatch = writeBatch(db);
      repairBatch.delete(settingsRef);
      repairBatch.set(settingsRef, {
        ...toSettingsCreateDoc(uid, { ...repaired, ...nextPatch }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await repairBatch.commit();
      return;
    }

    await updateDoc(settingsRef, {
      ...toSettingsUpdateDoc(nextPatch),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn(
      'Application settings counter update skipped:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

export async function saveInvoiceAtomicFirestore(
  uid: string,
  invoice: Invoice & { projectId?: string },
  items: InvoiceItem[],
  isEdit: boolean,
  counterUpdate?: { isQuote: boolean; nextValue: number }
): Promise<void> {
  assertActiveCloudUid(uid);
  const invId = sanitizeDocId(invoice.id, 'inv');
  const safeClientId = await assertOwnedClientExists(uid, invoice.clientId);
  const normalizedInvoice: Invoice & { projectId?: string } = {
    ...invoice,
    id: invId,
    clientId: safeClientId,
  };
  const invRef = doc(db, 'invoices', invId);

  beginLocalInvoiceMutation(invId);
  try {
    const existingItemIds = new Set<string>();
    const prevItemsById = new Map<string, Record<string, unknown>>();
    let prevInvoiceData: Record<string, unknown> | null = null;
    if (isEdit) {
      try {
        const [prevInvSnap, existingSnap] = await Promise.all([
          getDoc(invRef),
          getDocs(query(collection(db, 'invoices', invId, 'items'), limit(500))),
        ]);
        if (!prevInvSnap.exists()) {
          throw new Error('Invoice record no longer exists.');
        }
        prevInvoiceData = prevInvSnap.data() as Record<string, unknown>;
        if (prevInvoiceData.ownerId !== uid) {
          throw new Error('You do not have permission to edit this invoice.');
        }
        if (prevInvoiceData.status === 'Cancelled') {
          throw new Error('Cancelled invoices are locked and cannot be edited.');
        }
        existingSnap.docs.forEach((d) => {
          existingItemIds.add(d.id);
          prevItemsById.set(d.id, d.data() as Record<string, unknown>);
        });
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message.includes('no longer exists') ||
            error.message.includes('do not have permission') ||
            error.message.includes('Cancelled invoices'))
        ) {
          throw error;
        }
        handleFirestoreError(error, OperationType.LIST, `invoices/${invId}/items`);
      }
    }

    const nextItemIds = new Set<string>();
    const itemOps: BatchOp[] = [];
    const itemUpsertMeta: Array<{
      op: BatchOp;
      kind: 'set' | 'update';
      itemId: string;
    }> = [];
    const itemDeleteOps: Array<{ op: BatchOp; itemId: string }> = [];

    items.forEach((item, idx) => {
      const itemId = sanitizeDocId(item.id, 'item');
      nextItemIds.add(itemId);
      const itemRef = doc(db, 'invoices', invId, 'items', itemId);
      if (existingItemIds.has(itemId)) {
        const op: BatchOp = {
          type: 'update',
          ref: itemRef,
          data: {
            ...toInvoiceItemUpdateDoc(item, idx),
            updatedAt: serverTimestamp(),
          },
        };
        itemOps.push(op);
        itemUpsertMeta.push({ op, kind: 'update', itemId });
      } else {
        const op: BatchOp = {
          type: 'set',
          ref: itemRef,
          data: {
            ...toInvoiceItemCreateDoc(uid, invId, item, idx),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        };
        itemOps.push(op);
        itemUpsertMeta.push({ op, kind: 'set', itemId });
      }
    });

    for (const oldId of existingItemIds) {
      if (!nextItemIds.has(oldId)) {
        const op: BatchOp = {
          type: 'delete',
          ref: doc(db, 'invoices', invId, 'items', oldId),
        };
        itemOps.push(op);
        itemDeleteOps.push({ op, itemId: oldId });
      }
    }

    if (isEdit) {
      // Preflight validate parent + every item upsert BEFORE committing any write.
      const editCandidateForPreflight = toInvoiceCreateDoc(uid, normalizedInvoice);
      const editInvoiceIssues = validateInvoicePayloadForRules(editCandidateForPreflight, uid);
      if (prevInvoiceData) {
        const prevDocType = prevInvoiceData.documentType;
        if (
          typeof prevDocType === 'string' &&
          prevDocType !== editCandidateForPreflight.documentType
        ) {
          editInvoiceIssues.push('documentType cannot be changed on an existing record');
        }
      }
      const nextGrandTotal = Number(editCandidateForPreflight.grandTotal) || 0;
      const nextAmountPaid = Number(editCandidateForPreflight.amountPaid) || 0;
      const nextOutstanding = Number(editCandidateForPreflight.outstandingBalance) || 0;
      if (Math.abs(nextAmountPaid + nextOutstanding - nextGrandTotal) > 0.02) {
        editInvoiceIssues.push('amountPaid + outstandingBalance must match grandTotal');
      }
      const editItemIssues: string[] = [];
      for (const entry of itemUpsertMeta) {
        if (entry.op.type === 'set') {
          const itemPayload = { ...entry.op.data };
          delete itemPayload.createdAt;
          delete itemPayload.updatedAt;
          validateInvoiceItemPayloadForRules(itemPayload, uid, invId).forEach((e) =>
            editItemIssues.push(`${entry.itemId}: ${e}`)
          );
        } else if (entry.op.type === 'update') {
          const itemPayload = { ...entry.op.data };
          delete itemPayload.updatedAt;
          const base = prevItemsById.get(entry.itemId) || {};
          const mergedItem: Record<string, unknown> = {
            ...base,
            ...itemPayload,
            ownerId: uid,
            invoiceId: invId,
          };
          delete mergedItem.createdAt;
          delete mergedItem.updatedAt;
          validateInvoiceItemPayloadForRules(mergedItem, uid, invId).forEach((e) =>
            editItemIssues.push(`${entry.itemId}: ${e}`)
          );
        }
      }
      const allEditPreflightIssues = [...editInvoiceIssues, ...editItemIssues];
      if (allEditPreflightIssues.length > 0) {
        console.error(
          'Invoice edit preflight validation failed:',
          JSON.stringify(
            buildSafeInvoiceRuleDiagnostics(
              uid,
              invId,
              editCandidateForPreflight,
              itemOps.length,
              allEditPreflightIssues
            )
          )
        );
        throw new Error(`Invalid invoice details: ${allEditPreflightIssues[0]}`);
      }

      const updateBody = toInvoiceUpdateDoc(uid, normalizedInvoice);
      if (!normalizedInvoice.projectId) updateBody.projectId = deleteField();
      if (!normalizedInvoice.colorTheme) updateBody.colorTheme = deleteField();
      if (!normalizedInvoice.upiSnapshot) updateBody.upiSnapshot = deleteField();

      const parentUpdateOp: BatchOp = {
        type: 'update',
        ref: invRef,
        data: {
          ...updateBody,
          updatedAt: serverTimestamp(),
        },
      };

      if (itemOps.length <= MAX_ATOMIC_INVOICE_ITEMS) {
        // Atomic single-batch edit: parent update + item mutations succeed or fail together.
        await commitBatchOps(
          [parentUpdateOp, ...itemOps],
          OperationType.UPDATE,
          `invoices/${invId}`,
          1 + itemOps.length,
          { phase: 'atomic-edit' }
        );
      } else {
        // Large invoice edit (> MAX_ATOMIC_INVOICE_ITEMS line item ops):
        // Phase A: Apply ONLY upserts (set + update) in rule-safe chunks, tracking every committed op.
        // Phase B: Update parent invoice doc.
        // If Phase A or Phase B fails, roll back all committed Phase A upserts from pre-edit snapshots.
        // Phase C: Delete removed obsolete items LAST so parent never references missing items.
        const createdItemRefs: DocumentReference[] = [];
        const updatedItemIds: string[] = [];

        const rollbackCommittedUpserts = async (): Promise<string[]> => {
          const failedPaths: string[] = [];
          const rollbackOps: BatchOp[] = [];
          for (const ref of createdItemRefs) {
            rollbackOps.push({ type: 'delete', ref });
          }
          for (const itemId of updatedItemIds) {
            const prevData = prevItemsById.get(itemId);
            if (!prevData) continue;
            const plan = buildInvoiceItemRollbackSnapshot(prevData);
            const patch: Record<string, unknown> = {
              ...plan.restore,
              updatedAt: serverTimestamp(),
            };
            for (const key of plan.removeKeys) {
              patch[key] = deleteField();
            }
            rollbackOps.push({
              type: 'update',
              ref: doc(db, 'invoices', invId, 'items', itemId),
              data: patch,
            });
          }

          for (let i = 0; i < rollbackOps.length; i += MAX_ITEM_MUTATION_BATCH_OPS) {
            const chunk = rollbackOps.slice(i, i + MAX_ITEM_MUTATION_BATCH_OPS);
            const batch = writeBatch(db);
            for (const op of chunk) {
              if (op.type === 'delete') batch.delete(op.ref);
              else if (op.type === 'update') batch.update(op.ref, op.data);
            }
            try {
              await batch.commit();
            } catch (rbErr) {
              console.error(
                'Large invoice edit rollback chunk failed:',
                chunk.map((c) => c.ref.path),
                rbErr instanceof Error ? rbErr.message : String(rbErr)
              );
              chunk.forEach((c) => failedPaths.push(c.ref.path));
            }
          }
          return failedPaths;
        };

        try {
          for (let i = 0; i < itemUpsertMeta.length; i += MAX_ITEM_MUTATION_BATCH_OPS) {
            const chunk = itemUpsertMeta.slice(i, i + MAX_ITEM_MUTATION_BATCH_OPS);
            const batch = writeBatch(db);
            for (const entry of chunk) {
              if (entry.op.type === 'set') batch.set(entry.op.ref, entry.op.data);
              else if (entry.op.type === 'update') batch.update(entry.op.ref, entry.op.data);
            }
            try {
              await batch.commit();
              for (const entry of chunk) {
                if (entry.kind === 'set') createdItemRefs.push(entry.op.ref);
                else updatedItemIds.push(entry.itemId);
              }
            } catch (error) {
              handleFirestoreError(error, OperationType.WRITE, `invoices/${invId}/items`, {
                phase: 'invoice-items-upsert',
                diagnostics: { committedCount: createdItemRefs.length + updatedItemIds.length },
              });
            }
          }

          await commitBatchOps(
            [parentUpdateOp],
            OperationType.UPDATE,
            `invoices/${invId}`,
            1,
            { phase: 'invoice-parent-edit' }
          );
        } catch (phaseErr) {
          const origMsg = phaseErr instanceof Error ? phaseErr.message : String(phaseErr);
          const hasCommitted = createdItemRefs.length > 0 || updatedItemIds.length > 0;
          if (hasCommitted) {
            const failedRollbackPaths = await rollbackCommittedUpserts();
            if (failedRollbackPaths.length > 0) {
              throw new Error(
                `Invoice edit was interrupted and partial changes could not be fully rolled back (${failedRollbackPaths.join(', ')}). Retry saving the invoice to restore consistency. Original error: ${origMsg}`
              );
            }
            throw new Error(
              `Invoice edit failed and all staged line-item changes were rolled back. Existing invoice data was preserved; you can safely retry. Original error: ${origMsg}`
            );
          }
          throw phaseErr;
        }

        if (itemDeleteOps.length > 0) {
          const remainingIds: string[] = [];
          for (let i = 0; i < itemDeleteOps.length; i += MAX_ITEM_MUTATION_BATCH_OPS) {
            const chunk = itemDeleteOps.slice(i, i + MAX_ITEM_MUTATION_BATCH_OPS);
            const batch = writeBatch(db);
            for (const entry of chunk) {
              batch.delete(entry.op.ref);
            }
            try {
              await batch.commit();
            } catch (delErr) {
              for (let j = i; j < itemDeleteOps.length; j += 1) {
                remainingIds.push(itemDeleteOps[j].itemId);
              }
              const reason = delErr instanceof Error ? delErr.message : String(delErr);
              throw new Error(
                `Invoice was updated, but ${remainingIds.length} removed line item(s) could not be deleted (${remainingIds.join(', ')}). Save the invoice again to finish cleanup. (${reason})`
              );
            }
          }
        }
      }
    } else {
      const createData = toInvoiceCreateDoc(uid, normalizedInvoice);
      const finalStatus = sanitizeInvoiceStatus(createData.status, 'Draft');
      const invoiceIssues = validateInvoicePayloadForRules(createData, uid);
      const itemIssues: string[] = [];
      for (const op of itemOps) {
        if (op.type === 'set') {
          const itemPayload = { ...op.data };
          delete itemPayload.createdAt;
          delete itemPayload.updatedAt;
          const errs = validateInvoiceItemPayloadForRules(itemPayload, uid, invId);
          errs.forEach((e) => itemIssues.push(`${op.ref.id}: ${e}`));
        }
      }
      const allPreflightIssues = [...invoiceIssues, ...itemIssues];
      if (allPreflightIssues.length > 0) {
        console.error(
          'Invoice preflight rule validation failed:',
          JSON.stringify(
            buildSafeInvoiceRuleDiagnostics(uid, invId, createData, itemOps.length, allPreflightIssues)
          )
        );
        throw new Error(`Invalid invoice details: ${allPreflightIssues[0]}`);
      }

      const diagnostics = buildSafeInvoiceRuleDiagnostics(
        uid,
        invId,
        createData,
        itemOps.length,
        allPreflightIssues
      );

      const runStagedCreate = async (): Promise<void> => {
        const needsPromotion = itemOps.length > 0 && finalStatus !== 'Draft';

        await commitBatchOps(
          [
            {
              type: 'set',
              ref: invRef,
              data: {
                ...createData,
                status: needsPromotion ? 'Draft' : finalStatus,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
            },
          ],
          OperationType.CREATE,
          `invoices/${invId}`,
          1,
          { phase: 'invoice-parent', diagnostics }
        );

        try {
          if (itemOps.length > 0) {
            await commitBatchOps(
              itemOps,
              OperationType.CREATE,
              `invoices/${invId}/items`,
              MAX_ITEM_MUTATION_BATCH_OPS,
              { phase: 'invoice-items', diagnostics }
            );
          }
          if (needsPromotion) {
            try {
              await updateDoc(invRef, {
                status: finalStatus,
                updatedAt: serverTimestamp(),
              });
            } catch (promoteErr) {
              handleFirestoreError(promoteErr, OperationType.UPDATE, `invoices/${invId}`, {
                phase: 'invoice-status-promote',
                diagnostics,
              });
            }
          }
        } catch (subErr) {
          // Best-effort cleanup of uncommitted items + staged Draft invoice so failed creates leave zero orphans.
          try {
            const createdItemsSnap = await getDocs(
              query(collection(db, 'invoices', invId, 'items'), limit(500))
            );
            if (!createdItemsSnap.empty) {
              const cleanupItemOps: BatchOp[] = createdItemsSnap.docs.map((d) => ({
                type: 'delete',
                ref: d.ref,
              }));
              await commitBatchOps(
                cleanupItemOps,
                OperationType.DELETE,
                `invoices/${invId}/items`,
                MAX_ITEM_MUTATION_BATCH_OPS
              );
            }
            await deleteDoc(invRef);
          } catch {
            // Best-effort rollback only
          }
          throw subErr;
        }
      };

      const canCommitAtomically =
        itemOps.length <= MAX_ATOMIC_INVOICE_ITEMS && finalStatus !== 'Cancelled';

      if (canCommitAtomically) {
        // Atomic single-batch write: parent invoice + all line items succeed or fail together.
        // Rules verify parent via ownsClient() and items via existsAfter/getAfter in canCreateInvoiceItem().
        const atomicOps: BatchOp[] = [
          {
            type: 'set',
            ref: invRef,
            data: {
              ...createData,
              status: finalStatus,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          },
          ...itemOps,
        ];
        try {
          await commitBatchOps(
            atomicOps,
            OperationType.CREATE,
            `invoices/${invId}`,
            atomicOps.length,
            { phase: 'atomic-create', diagnostics }
          );
        } catch (atomicErr) {
          const msg = atomicErr instanceof Error ? atomicErr.message.toLowerCase() : '';
          const isPermissionDenied =
            msg.includes('permission-denied') || msg.includes('insufficient');
          if (itemOps.length > 0 && isPermissionDenied) {
            // Fall back to rollback-protected staged create so a same-batch existsAfter/getAfter quirk
            // still succeeds cleanly, OR if denied, pinpoints parent vs items vs status-promote phase.
            await runStagedCreate();
          } else {
            throw atomicErr;
          }
        }
      } else {
        // Larger invoices (> MAX_ATOMIC_INVOICE_ITEMS) or Cancelled imports stage as Draft first
        // so subsequent chunks stay within Firestore's 20 cross-doc rule call budget and rollback can delete Draft.
        await runStagedCreate();
      }
    }

    if (counterUpdate) {
      await incrementSettingsCounterSafe(
        uid,
        counterUpdate.isQuote
          ? { nextQuoteNumber: counterUpdate.nextValue }
          : { nextInvoiceNumber: counterUpdate.nextValue }
      );
    }
  } finally {
    endLocalInvoiceMutation(invId);
  }
}

export async function updateInvoiceStatusFirestore(
  invoiceId: string,
  status: InvoiceStatus,
  meta?: { previousStatus?: InvoiceStatus; ownerId?: string }
): Promise<void> {
  const currentUser = assertActiveCloudSession();
  const safeId = sanitizeDocId(invoiceId, 'inv');
  const stage = status === 'Cancelled' ? 'invoice-cancel' : 'invoice-status-update';
  const expectedOwnerId = meta?.ownerId || '';
  markLocalInvoiceMutation(safeId);
  try {
    await updateDoc(doc(db, 'invoices', safeId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invoices/${safeId}`, {
      phase: stage,
      diagnostics: {
        workflowStage: stage,
        invoiceId: safeId,
        previousStatus: meta?.previousStatus,
        targetStatus: status,
        expectedOwnerId: expectedOwnerId || undefined,
        ownerMatchesUid: expectedOwnerId ? expectedOwnerId === currentUser.uid : undefined,
        checks: {
          hasAuthUid: Boolean(currentUser.uid),
          notAlreadyCancelled: meta?.previousStatus ? meta.previousStatus !== 'Cancelled' : 'unknown',
          updatedKeys: 'status,updatedAt',
        },
      },
    });
  } finally {
    endLocalInvoiceMutation(safeId);
  }
}

export async function updateInvoiceAppearanceFirestore(
  invoiceId: string,
  patch: { templateId?: InvoiceTemplateId; accentColor?: string; colorTheme?: InvoiceColorTheme }
): Promise<void> {
  assertActiveCloudSession();
  const safeId = sanitizeDocId(invoiceId, 'inv');
  markLocalInvoiceMutation(safeId);
  const dbPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.templateId !== undefined) {
    dbPatch.templateId = normalizeTemplateId(patch.templateId);
  }
  if (patch.accentColor !== undefined) {
    dbPatch.accentColor = patch.accentColor.slice(0, 16);
  }
  if (patch.colorTheme !== undefined) {
    const cleaned = sanitizeColorTheme(patch.colorTheme);
    if (cleaned) {
      dbPatch.colorTheme = cleaned;
      dbPatch.accentColor = cleaned.primary.slice(0, 16);
    }
  }
  try {
    await updateDoc(doc(db, 'invoices', safeId), dbPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invoices/${safeId}`);
  }
}

export async function deleteDraftInvoiceAtomicFirestore(invoiceId: string): Promise<void> {
  assertActiveCloudSession();
  const safeId = sanitizeDocId(invoiceId, 'inv');
  try {
    const itemsSnap = await getDocs(
      query(collection(db, 'invoices', safeId, 'items'), limit(500))
    );
    const itemOps: BatchOp[] = itemsSnap.docs.map((itemDoc) => ({
      type: 'delete',
      ref: itemDoc.ref,
    }));
    if (itemOps.length > 0) {
      await commitBatchOps(
        itemOps,
        OperationType.DELETE,
        `invoices/${safeId}/items`,
        MAX_ITEM_MUTATION_BATCH_OPS
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `invoices/${safeId}/items`);
  }
  await commitBatchOps(
    [{ type: 'delete', ref: doc(db, 'invoices', safeId) }],
    OperationType.DELETE,
    `invoices/${safeId}`,
    1
  );
}

export async function importInvoicesBatchFirestore(
  uid: string,
  newClients: Client[],
  newInvoices: Invoice[],
  newPayments: Payment[] = [],
  newTransactions: Transaction[] = [],
  settingsPatch?: Partial<Pick<ApplicationSettings, 'nextInvoiceNumber' | 'nextQuoteNumber'>>
): Promise<void> {
  assertActiveCloudUid(uid);

  const normalizedClientIds = new Set<string>(
    newClients.map((c) => sanitizeDocId(c.id, 'cli'))
  );
  const invIds = newInvoices.map((inv) => sanitizeDocId(inv.id, 'inv'));
  invIds.forEach((invId) => beginLocalInvoiceMutation(invId));

  const committedClientRefs: DocumentReference[] = [];
  const committedInvoiceRefs: DocumentReference[] = [];
  const committedItemRefs: DocumentReference[] = [];
  const committedPaymentRefs: DocumentReference[] = [];
  const committedTxRefs: DocumentReference[] = [];
  const promotedInvoiceIds = new Set<string>();
  const stagedPromotionIds = new Set<string>();
  const invoiceClientById = new Map<string, string>();
  const paymentInvoiceById = new Map<string, string>();
  const txInvoiceById = new Map<string, string>();
  let currentStage = 'csv-existing-client-lookup';

  newInvoices.forEach((inv, idx) => {
    invoiceClientById.set(invIds[idx], sanitizeDocId(inv.clientId, 'cli'));
  });
  newPayments.forEach((pay) => {
    paymentInvoiceById.set(sanitizeDocId(pay.id, 'pay'), pay.invoiceId ? sanitizeDocId(pay.invoiceId, 'inv') : '');
  });
  newTransactions.forEach((tx) => {
    txInvoiceById.set(sanitizeDocId(tx.id, 'tx'), tx.invoiceId ? sanitizeDocId(tx.invoiceId, 'inv') : '');
  });

  try {
    // Stage 1: Verify existing referenced clients BEFORE creating any new clients or drafts.
    currentStage = 'csv-existing-client-lookup';
    const existingReferencedClientIds = Array.from(
      new Set(
        newInvoices
          .map((inv) => sanitizeDocId(inv.clientId, 'cli'))
          .filter((cid) => !normalizedClientIds.has(cid))
      )
    );
    if (existingReferencedClientIds.length > 0) {
      await Promise.all(
        existingReferencedClientIds.map((cid) => assertOwnedClientExists(uid, cid))
      );
    }

    // Stage 2: Create new clients required by this import.
    if (newClients.length > 0) {
      currentStage = 'csv-client-create';
      const clientOps: BatchOp[] = newClients.map((c) => ({
        type: 'set',
        ref: doc(db, 'clients', sanitizeDocId(c.id, 'cli')),
        data: {
          ...toClientCreateDoc(uid, c),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitTrackedBatchOps(
        clientOps,
        committedClientRefs,
        OperationType.CREATE,
        'clients',
        MAX_PLAIN_BATCH_OPS,
        {
          phase: currentStage,
          diagnostics: {
            stage: currentStage,
            ownerId: uid,
            referencedClientIds: newClients.map((c) => sanitizeDocId(c.id, 'cli')),
          },
        }
      );
    }

    // Stage 3: Stage ALL non-Draft invoices as 'Draft' initially so both item creation and failure rollback
    // (which can only delete Draft invoices under firestore.rules) succeed cleanly.
    currentStage = 'csv-draft-invoice-create';
    const stagedPromotions: Array<{ ref: DocumentReference; status: InvoiceStatus }> = [];
    const invoiceOps: BatchOp[] = newInvoices.map((inv, idx) => {
      const invId = invIds[idx];
      const invRef = doc(db, 'invoices', invId);
      const payload = toInvoiceCreateDoc(uid, inv);
      const finalStatus = sanitizeInvoiceStatus(payload.status, 'Draft');
      if (finalStatus !== 'Draft') {
        payload.status = 'Draft';
        stagedPromotions.push({ ref: invRef, status: finalStatus });
        stagedPromotionIds.add(invId);
      }
      return {
        type: 'set',
        ref: invRef,
        data: {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      };
    });
    if (invoiceOps.length > 0) {
      assertActiveCloudUid(uid);
      await commitTrackedBatchOps(
        invoiceOps,
        committedInvoiceRefs,
        OperationType.CREATE,
        invIds.length === 1 ? `invoices/${invIds[0]}` : 'invoices',
        MAX_INVOICE_CREATE_BATCH_OPS,
        {
          phase: currentStage,
          diagnostics: {
            stage: currentStage,
            ownerId: uid,
            referencedInvoiceIds: invIds,
            referencedClientIds: Array.from(new Set(invoiceClientById.values())),
          },
        }
      );
    }

    // Stage 4: Create invoice line items.
    currentStage = 'csv-invoice-item-create';
    const itemOps: BatchOp[] = [];
    newInvoices.forEach((inv, invIdx) => {
      const invId = invIds[invIdx];
      (inv.items || []).forEach((item, idx) => {
        const itemId = sanitizeDocId(item.id, `item_${idx}`);
        itemOps.push({
          type: 'set',
          ref: doc(db, 'invoices', invId, 'items', itemId),
          data: {
            ...toInvoiceItemCreateDoc(uid, invId, item, idx),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      });
    });
    if (itemOps.length > 0) {
      await commitTrackedBatchOps(
        itemOps,
        committedItemRefs,
        OperationType.CREATE,
        'invoices/items',
        MAX_ITEM_MUTATION_BATCH_OPS,
        {
          phase: currentStage,
          diagnostics: {
            stage: currentStage,
            ownerId: uid,
            referencedInvoiceIds: invIds,
          },
        }
      );
    }

    // Stage 5: Create payments linked to imported invoices.
    if (newPayments.length > 0) {
      currentStage = 'csv-payment-create';
      const paymentOps: BatchOp[] = newPayments.map((pay) => ({
        type: 'set',
        ref: doc(db, 'payments', sanitizeDocId(pay.id, 'pay')),
        data: {
          ...toPaymentCreateDoc(uid, pay),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitTrackedBatchOps(
        paymentOps,
        committedPaymentRefs,
        OperationType.CREATE,
        'payments',
        MAX_PAYMENT_CREATE_BATCH_OPS,
        {
          phase: currentStage,
          diagnostics: {
            stage: currentStage,
            ownerId: uid,
            referencedClientIds: Array.from(new Set(newPayments.map((p) => sanitizeDocId(p.clientId, 'cli')))),
            referencedInvoiceIds: Array.from(
              new Set(newPayments.map((p) => (p.invoiceId ? sanitizeDocId(p.invoiceId, 'inv') : '')).filter(Boolean))
            ),
          },
        }
      );
    }

    // Stage 6: Create linked transactions.
    if (newTransactions.length > 0) {
      currentStage = 'csv-transaction-create';
      const txOps: BatchOp[] = newTransactions.map((tx) => ({
        type: 'set',
        ref: doc(db, 'transactions', sanitizeDocId(tx.id, 'tx')),
        data: {
          ...toTransactionCreateDoc(uid, tx),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitTrackedBatchOps(
        txOps,
        committedTxRefs,
        OperationType.CREATE,
        'transactions',
        MAX_TRANSACTION_CREATE_BATCH_OPS,
        {
          phase: currentStage,
          diagnostics: {
            stage: currentStage,
            ownerId: uid,
            referencedInvoiceIds: Array.from(
              new Set(newTransactions.map((t) => (t.invoiceId ? sanitizeDocId(t.invoiceId, 'inv') : '')).filter(Boolean))
            ),
          },
        }
      );
    }

    // Stage 7: Promote staged Draft invoices to their final status in small batches (5 ops/batch)
    // so even legacy Firestore rules with cross-document get() calls stay safely under the 20-call batch limit.
    if (stagedPromotions.length > 0) {
      currentStage = 'csv-invoice-status-promote';
      for (let i = 0; i < stagedPromotions.length; i += MAX_INVOICE_PROMOTE_BATCH_OPS) {
        const chunk = stagedPromotions.slice(i, i + MAX_INVOICE_PROMOTE_BATCH_OPS);
        const promoteOps: BatchOp[] = chunk.map((entry) => ({
          type: 'update',
          ref: entry.ref,
          data: {
            status: entry.status,
            updatedAt: serverTimestamp(),
          },
        }));
        const chunkPaths = chunk.map((entry) => entry.ref.path);
        await commitBatchOps(
          promoteOps,
          OperationType.UPDATE,
          chunkPaths.length === 1 ? chunkPaths[0] : 'invoices',
          MAX_INVOICE_PROMOTE_BATCH_OPS,
          {
            phase: currentStage,
            diagnostics: {
              stage: currentStage,
              ownerId: uid,
              batchSize: chunk.length,
              totalBatchOps: stagedPromotions.length,
              chunkPaths,
              referencedInvoiceIds: chunk.map((entry) => entry.ref.id),
            },
          }
        );
        chunk.forEach((entry) => promotedInvoiceIds.add(entry.ref.id));
      }
    }

    if (settingsPatch && Object.keys(settingsPatch).length > 0) {
      await incrementSettingsCounterSafe(uid, settingsPatch);
    }
  } catch (importErr) {
    // Only roll back records that have not yet been promoted to non-Draft statuses
    // (and preserve intentionally Draft invoices when some non-Draft invoices already promoted).
    if (promotedInvoiceIds.size === 0) {
      await deleteRefsBestEffort(committedTxRefs);
      await deleteRefsBestEffort(committedPaymentRefs);
      await deleteRefsBestEffort(committedItemRefs, MAX_ITEM_MUTATION_BATCH_OPS);
      await deleteRefsBestEffort(committedInvoiceRefs);
      await deleteRefsBestEffort(committedClientRefs);
      if (isStructuredFirestoreError(importErr)) {
        throw importErr;
      }
      if (isFirestoreSdkError(importErr)) {
        handleFirestoreError(importErr, OperationType.WRITE, 'invoices', {
          phase: currentStage,
          diagnostics: {
            firstFailingStage: currentStage,
            ownerId: uid,
            referencedInvoiceIds: invIds,
          },
        });
      }
      throw importErr;
    }

    const keptInvoiceIds = new Set<string>(promotedInvoiceIds);
    committedInvoiceRefs.forEach((ref) => {
      if (!stagedPromotionIds.has(ref.id)) {
        keptInvoiceIds.add(ref.id);
      }
    });
    const unpromotedInvoiceRefs = committedInvoiceRefs.filter(
      (ref) => !keptInvoiceIds.has(ref.id)
    );
    const unpromotedIds = new Set(unpromotedInvoiceRefs.map((ref) => ref.id));
    const keptClientIds = new Set(
      Array.from(keptInvoiceIds)
        .map((invId) => invoiceClientById.get(invId))
        .filter((cid): cid is string => Boolean(cid))
    );
    const unpromotedItemRefs = committedItemRefs.filter((ref) => {
      const parentId = ref.parent?.parent?.id;
      return parentId ? unpromotedIds.has(parentId) : false;
    });
    const unpromotedPaymentRefs = committedPaymentRefs.filter((ref) => {
      const invId = paymentInvoiceById.get(ref.id);
      return invId ? unpromotedIds.has(invId) : false;
    });
    const unpromotedTxRefs = committedTxRefs.filter((ref) => {
      const invId = txInvoiceById.get(ref.id);
      return invId ? unpromotedIds.has(invId) : false;
    });
    const unusedClientRefs = committedClientRefs.filter(
      (ref) => !keptClientIds.has(ref.id)
    );
    await deleteRefsBestEffort(unpromotedTxRefs);
    await deleteRefsBestEffort(unpromotedPaymentRefs);
    await deleteRefsBestEffort(unpromotedItemRefs, MAX_ITEM_MUTATION_BATCH_OPS);
    await deleteRefsBestEffort(unpromotedInvoiceRefs);
    await deleteRefsBestEffort(unusedClientRefs);

    const partialSummary = `${promotedInvoiceIds.size} invoice(s) finalized before failure at ${currentStage}; remaining staged drafts (${unpromotedInvoiceRefs.length}), linked records, and unused clients (${unusedClientRefs.length}) rolled back`;
    if (isStructuredFirestoreError(importErr)) {
      const parsed = JSON.parse((importErr as Error).message) as Record<string, unknown>;
      const prevDiag =
        parsed.diagnostics && typeof parsed.diagnostics === 'object'
          ? (parsed.diagnostics as Record<string, unknown>)
          : {};
      throw new Error(
        JSON.stringify({
          ...parsed,
          diagnostics: {
            ...prevDiag,
            firstFailingStage: prevDiag.firstFailingStage || currentStage,
            partialSummary,
          },
        })
      );
    }
    const baseMsg = importErr instanceof Error ? importErr.message : String(importErr);
    throw new Error(`Import partially completed (${partialSummary}). Details: ${baseMsg}`);
  } finally {
    invIds.forEach((invId) => endLocalInvoiceMutation(invId));
  }
}

export interface InvoiceBalanceUpdateResult {
  invoiceId: string;
  amountPaid: number;
  outstandingBalance: number;
  status: InvoiceStatus;
}

export async function recordPaymentAtomicFirestore(
  uid: string,
  payment: Payment,
  transaction: Transaction
): Promise<InvoiceBalanceUpdateResult | undefined> {
  assertActiveCloudUid(uid);
  const payId = sanitizeDocId(payment.id, 'pay');
  const txId = sanitizeDocId(transaction.id, 'tx');
  const payRef = doc(db, 'payments', payId);
  const txRef = doc(db, 'transactions', txId);
  const linkedInvoiceId =
    payment.invoiceId && isValidFirestoreId(payment.invoiceId) ? payment.invoiceId : null;
  const invRef = linkedInvoiceId ? doc(db, 'invoices', linkedInvoiceId) : null;
  const safeClientId = sanitizeDocId(payment.clientId, 'cli');

  let currentPhase = linkedInvoiceId ? 'record-payment-read-invoice' : 'record-payment-atomic-commit';
  let currentOp: OperationType = linkedInvoiceId ? OperationType.GET : OperationType.WRITE;
  let currentPath = linkedInvoiceId ? `invoices/${linkedInvoiceId}` : `payments/${payId}`;
  const writeTargets: string[] = [];
  let invoiceStatus: string | undefined;
  let invoiceOwnerMatchesUid: boolean | undefined;

  if (linkedInvoiceId) {
    markLocalInvoiceMutation(linkedInvoiceId);
  }

  try {
    return await runTransaction(db, async (tx) => {
      let result: InvoiceBalanceUpdateResult | undefined;
      writeTargets.length = 0;

      if (invRef && linkedInvoiceId) {
        currentPhase = 'record-payment-read-invoice';
        currentOp = OperationType.GET;
        currentPath = `invoices/${linkedInvoiceId}`;
        const invSnap = await tx.get(invRef);
        if (!invSnap.exists()) {
          throw new Error('Linked invoice no longer exists.');
        }
        const invData = invSnap.data() as Record<string, unknown>;
        invoiceOwnerMatchesUid = invData.ownerId === uid;
        invoiceStatus = String(invData.status || '');
        if (!invoiceOwnerMatchesUid) {
          throw new Error('Linked invoice belongs to a different account.');
        }
        if (invData.documentType === 'quote') {
          throw new Error('Cannot record payment against a quote.');
        }
        const currentStatus = sanitizeInvoiceStatus(invData.status, 'Sent');
        if (currentStatus === 'Cancelled' || currentStatus === 'Draft') {
          throw new Error(`Cannot record payment on a ${currentStatus} invoice.`);
        }

        const currency = sanitizeCurrency(invData.currency, payment.currency);
        const grandTotal = Math.max(0, Number(invData.grandTotal) || 0);
        const prevPaid = Math.max(0, Number(invData.amountPaid) || 0);
        const addedAmount = roundCurrency(Math.max(0.01, Number(payment.amount) || 0), currency);
        const newPaid = roundCurrency(prevPaid + addedAmount, currency);

        if (newPaid > grandTotal + 0.009) {
          throw new Error('Payment exceeds outstanding invoice balance.');
        }

        const newOutstanding = roundCurrency(Math.max(0, grandTotal - newPaid), currency);
        const newStatus = computeInvoiceStatus({
          currentStatus,
          grandTotal,
          amountPaid: newPaid,
          dueDate: String(invData.dueDate || ''),
          currency,
        });

        writeTargets.push(`UPDATE invoices/${linkedInvoiceId}`);
        tx.update(invRef, {
          amountPaid: Math.max(0, newPaid),
          outstandingBalance: Math.max(0, newOutstanding),
          status: newStatus,
          updatedAt: serverTimestamp(),
        });

        result = {
          invoiceId: linkedInvoiceId,
          amountPaid: newPaid,
          outstandingBalance: newOutstanding,
          status: newStatus,
        };
      }

      currentPhase = 'record-payment-atomic-commit';
      currentOp = OperationType.WRITE;
      currentPath = `payments/${payId}`;

      writeTargets.push(`CREATE payments/${payId}`);
      tx.set(payRef, {
        ...toPaymentCreateDoc(uid, payment),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      writeTargets.push(`CREATE transactions/${txId}`);
      tx.set(txRef, {
        ...toTransactionCreateDoc(uid, transaction),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return result;
    });
  } catch (error) {
    if (!isFirestoreSdkError(error) && !isStructuredFirestoreError(error)) {
      throw error;
    }
    handleFirestoreError(error, currentOp, currentPath, {
      phase: currentPhase,
      diagnostics: {
        workflowStage: currentPhase,
        ownerId: uid,
        ownerMatchesUid: payment.ownerId === uid,
        paymentId: payId,
        transactionId: txId,
        clientId: safeClientId,
        invoiceId: linkedInvoiceId || '',
        invoiceStatus,
        writeTargets,
        checks: {
          hasValidClientId: isValidFirestoreId(safeClientId),
          hasLinkedInvoice: Boolean(linkedInvoiceId),
          invoiceOwnerMatchesUid,
          paymentOwnerMatchesUid: payment.ownerId === uid,
          txOwnerMatchesUid: transaction.ownerId === uid,
        },
      },
    });
  } finally {
    if (linkedInvoiceId) {
      endLocalInvoiceMutation(linkedInvoiceId);
    }
  }
}

export async function editPaymentAtomicFirestore(params: {
  paymentId: string;
  patch: Partial<Pick<Payment, 'amount' | 'paymentDate' | 'method' | 'referenceNumber' | 'notes'>>;
  linkedTransactions: Transaction[];
}): Promise<InvoiceBalanceUpdateResult | undefined> {
  const currentUser = assertActiveCloudSession();
  const uid = currentUser.uid;
  const safePayId = sanitizeDocId(params.paymentId, 'pay');
  const payRef = doc(db, 'payments', safePayId);
  const safeLinkedTxIds = params.linkedTransactions.map((linked) => sanitizeDocId(linked.id, 'tx'));

  let currentPhase = 'edit-payment-read-payment';
  let currentOp: OperationType = OperationType.GET;
  let currentPath = `payments/${safePayId}`;
  const writeTargets: string[] = [];
  let trackedInvoiceId = '';
  let invoiceStatus: string | undefined;
  let paymentOwnerMatchesUid: boolean | undefined;
  let invoiceOwnerMatchesUid: boolean | undefined;

  try {
    return await runTransaction(db, async (tx) => {
      writeTargets.length = 0;
      currentPhase = 'edit-payment-read-payment';
      currentOp = OperationType.GET;
      currentPath = `payments/${safePayId}`;
      const paySnap = await tx.get(payRef);
      if (!paySnap.exists()) {
        throw new Error('Payment record no longer exists.');
      }
      const payData = paySnap.data() as Record<string, unknown>;
      paymentOwnerMatchesUid = payData.ownerId === uid;
      if (!paymentOwnerMatchesUid) {
        throw new Error('Payment record belongs to a different account.');
      }
      const invoiceId = String(payData.invoiceId || '');
      const hasLinkedInvoice = Boolean(invoiceId && isValidFirestoreId(invoiceId));
      trackedInvoiceId = hasLinkedInvoice ? invoiceId : '';
      const invRef = hasLinkedInvoice ? doc(db, 'invoices', invoiceId) : null;

      let invSnap = null;
      if (invRef) {
        currentPhase = 'edit-payment-read-invoice';
        currentPath = `invoices/${invoiceId}`;
        invSnap = await tx.get(invRef);
      }

      currentPhase = 'edit-payment-read-transactions';
      currentPath = safeLinkedTxIds.length === 1 ? `transactions/${safeLinkedTxIds[0]}` : 'transactions';
      const txSnaps = await Promise.all(
        safeLinkedTxIds.map((txId) => tx.get(doc(db, 'transactions', txId)))
      );

      let result: InvoiceBalanceUpdateResult | undefined;

      if (invRef && invSnap) {
        if (!invSnap.exists()) {
          throw new Error('Linked invoice no longer exists.');
        }
        const invData = invSnap.data() as Record<string, unknown>;
        invoiceOwnerMatchesUid = invData.ownerId === uid;
        invoiceStatus = String(invData.status || '');
        if (!invoiceOwnerMatchesUid) {
          throw new Error('Linked invoice belongs to a different account.');
        }
        const currentStatus = sanitizeInvoiceStatus(invData.status, 'Sent');
        if (currentStatus === 'Cancelled') {
          throw new Error('Payments linked to a cancelled invoice cannot be edited.');
        }

        const currency = sanitizeCurrency(invData.currency, sanitizeCurrency(payData.currency, 'INR'));
        const oldPayAmount = Math.max(0, Number(payData.amount) || 0);
        const updatedAmount =
          params.patch.amount !== undefined
            ? roundCurrency(Math.max(0.01, Number(params.patch.amount) || 0), currency)
            : oldPayAmount;
        const delta = updatedAmount - oldPayAmount;
        const prevPaid = Math.max(0, Number(invData.amountPaid) || 0);
        const grandTotal = Math.max(0, Number(invData.grandTotal) || 0);
        const newPaid = roundCurrency(Math.max(0, prevPaid + delta), currency);

        if (newPaid > grandTotal + 0.009) {
          throw new Error('Total payments cannot exceed invoice total.');
        }

        const newOutstanding = roundCurrency(Math.max(0, grandTotal - newPaid), currency);
        const newStatus =
          currentStatus === 'Draft'
            ? 'Draft'
            : computeInvoiceStatus({
                currentStatus: 'Sent',
                grandTotal,
                amountPaid: newPaid,
                dueDate: String(invData.dueDate || ''),
                currency,
              });

        markLocalInvoiceMutation(invoiceId);
        writeTargets.push(`UPDATE invoices/${invoiceId}`);
        tx.update(invRef, {
          amountPaid: Math.max(0, newPaid),
          outstandingBalance: Math.max(0, newOutstanding),
          status: newStatus,
          updatedAt: serverTimestamp(),
        });

        result = {
          invoiceId,
          amountPaid: newPaid,
          outstandingBalance: newOutstanding,
          status: newStatus,
        };
      }

      currentPhase = 'edit-payment-atomic-commit';
      currentOp = OperationType.UPDATE;
      currentPath = `payments/${safePayId}`;

      const payPatch = toPaymentUpdateDoc(params.patch);
      if (Object.keys(payPatch).length > 0) {
        writeTargets.push(`UPDATE payments/${safePayId}`);
        tx.update(payRef, {
          ...payPatch,
          updatedAt: serverTimestamp(),
        });
      }

      params.linkedTransactions.forEach((linked, idx) => {
        if (!txSnaps[idx]?.exists()) return;
        const safeTxId = safeLinkedTxIds[idx];
        const txCurrency = sanitizeCurrency(linked.currency, sanitizeCurrency(payData.currency, 'INR'));
        const nextTxAmount = roundCurrency(
          Math.max(0.01, Number(params.patch.amount ?? linked.amount) || 0.01),
          txCurrency
        );
        const nextTxDate = sanitizeDateStr(
          params.patch.paymentDate ?? linked.date,
          toLocalIsoDate()
        );
        const nextTxMethod = sanitizePaymentMethod(
          params.patch.method ?? linked.method,
          'Bank Transfer'
        );
        const nextTxNotes = String(params.patch.notes ?? linked.notes ?? '').slice(0, 1000);
        writeTargets.push(`UPDATE transactions/${safeTxId}`);
        tx.update(doc(db, 'transactions', safeTxId), {
          amount: nextTxAmount,
          date: nextTxDate,
          method: nextTxMethod,
          notes: nextTxNotes,
          updatedAt: serverTimestamp(),
        });
      });

      return result;
    });
  } catch (error) {
    if (!isFirestoreSdkError(error) && !isStructuredFirestoreError(error)) {
      throw error;
    }
    handleFirestoreError(error, currentOp, currentPath, {
      phase: currentPhase,
      diagnostics: {
        workflowStage: currentPhase,
        ownerId: uid,
        paymentId: safePayId,
        invoiceId: trackedInvoiceId || undefined,
        invoiceStatus,
        writeTargets,
        checks: {
          paymentOwnerMatchesUid,
          invoiceOwnerMatchesUid,
          linkedTxCount: safeLinkedTxIds.length,
        },
      },
    });
  } finally {
    if (trackedInvoiceId) {
      endLocalInvoiceMutation(trackedInvoiceId);
    }
  }
}

export async function deletePaymentAtomicFirestore(params: {
  paymentId: string;
  linkedTransactionIds: string[];
}): Promise<InvoiceBalanceUpdateResult | undefined> {
  assertActiveCloudSession();
  const safePayId = sanitizeDocId(params.paymentId, 'pay');
  const payRef = doc(db, 'payments', safePayId);

  try {
    return await runTransaction(db, async (tx) => {
      const paySnap = await tx.get(payRef);
      if (!paySnap.exists()) {
        return undefined;
      }
      const payData = paySnap.data() as Record<string, unknown>;
      const invoiceId = String(payData.invoiceId || '');
      const hasLinkedInvoice = Boolean(invoiceId && isValidFirestoreId(invoiceId));
      const invRef = hasLinkedInvoice ? doc(db, 'invoices', invoiceId) : null;
      const invSnap = invRef ? await tx.get(invRef) : null;

      const txSnaps = await Promise.all(
        params.linkedTransactionIds.map((id) => tx.get(doc(db, 'transactions', id)))
      );

      let result: InvoiceBalanceUpdateResult | undefined;

      if (invRef && invSnap && invSnap.exists()) {
        const invData = invSnap.data() as Record<string, unknown>;
        const currentStatus = sanitizeInvoiceStatus(invData.status, 'Sent');
        if (currentStatus === 'Cancelled') {
          throw new Error('Payments linked to a cancelled invoice cannot be deleted.');
        }

        const currency = sanitizeCurrency(invData.currency, sanitizeCurrency(payData.currency, 'INR'));
        const payAmount = Math.max(0, Number(payData.amount) || 0);
        const prevPaid = Math.max(0, Number(invData.amountPaid) || 0);
        const grandTotal = Math.max(0, Number(invData.grandTotal) || 0);
        const newPaid = roundCurrency(Math.max(0, prevPaid - payAmount), currency);
        const newOutstanding = roundCurrency(Math.max(0, grandTotal - newPaid), currency);
        const newStatus =
          currentStatus === 'Draft'
            ? 'Draft'
            : computeInvoiceStatus({
                currentStatus: 'Sent',
                grandTotal,
                amountPaid: newPaid,
                dueDate: String(invData.dueDate || ''),
                currency,
              });

        markLocalInvoiceMutation(invoiceId);
        tx.update(invRef, {
          amountPaid: Math.max(0, newPaid),
          outstandingBalance: Math.max(0, newOutstanding),
          status: newStatus,
          updatedAt: serverTimestamp(),
        });

        result = {
          invoiceId,
          amountPaid: newPaid,
          outstandingBalance: newOutstanding,
          status: newStatus,
        };
      }

      tx.delete(payRef);
      params.linkedTransactionIds.forEach((id, idx) => {
        if (txSnaps[idx]?.exists()) {
          tx.delete(doc(db, 'transactions', id));
        }
      });

      return result;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `payments/${params.paymentId}`);
  }
}

export async function saveTransactionFirestore(
  uid: string,
  tx: Transaction,
  isEdit: boolean
): Promise<void> {
  assertActiveCloudUid(uid);
  const safeTxId = sanitizeDocId(tx.id, 'tx');
  const ref = doc(db, 'transactions', safeTxId);
  try {
    if (isEdit) {
      await updateDoc(ref, {
        ...toTransactionUpdateDoc(tx),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...toTransactionCreateDoc(uid, tx),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `transactions/${safeTxId}`
    );
  }
}

export async function deleteTransactionFirestore(txId: string): Promise<void> {
  assertActiveCloudSession();
  const safeId = sanitizeDocId(txId, 'tx');
  try {
    await deleteDoc(doc(db, 'transactions', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `transactions/${safeId}`);
  }
}

export async function markNotificationReadFirestore(id: string): Promise<void> {
  assertActiveCloudSession();
  const safeId = sanitizeDocId(id, 'notif');
  try {
    await updateDoc(doc(db, 'notifications', safeId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${safeId}`);
  }
}

export async function markAllNotificationsReadFirestore(ids: string[]): Promise<void> {
  assertActiveCloudSession();
  const ops: BatchOp[] = ids.map((id) => ({
    type: 'update',
    ref: doc(db, 'notifications', sanitizeDocId(id, 'notif')),
    data: { read: true },
  }));
  if (ops.length > 0) {
    await commitBatchOps(ops, OperationType.UPDATE, 'notifications');
  }
}

export interface ActivityLogWriteResult {
  ok: boolean;
  error?: string;
}

export async function appendActivityLogFirestore(
  uid: string,
  entry: Omit<ActivityLog, 'ownerId' | 'createdAt'>
): Promise<ActivityLogWriteResult> {
  const safeLogId = sanitizeDocId(entry.id, 'log');
  try {
    assertActiveCloudUid(uid);
    await setDoc(doc(db, 'activity_logs', safeLogId), {
      ...toActivityLogCreateDoc(uid, entry),
      createdAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    const detail = {
      code: code || undefined,
      operationType: OperationType.CREATE,
      path: `activity_logs/${safeLogId}`,
      phase: 'activity-log-create',
      uid,
      entityType: entry.entityType,
      entityId: sanitizeDocId(entry.entityId, 'ent'),
      error: error instanceof Error ? error.message : String(error),
    };
    const message = JSON.stringify(detail);
    console.warn('Activity log write failed (primary operation preserved):', message);
    return { ok: false, error: message };
  }
}

export async function createUpiPaymentRequestFirestore(
  uid: string,
  req: Omit<
    UpiPaymentRequest,
    'createdAt' | 'updatedAt' | 'paymentStatus' | 'transactionReference' | 'linkedPaymentId'
  >
): Promise<UpiPaymentRequest> {
  assertActiveCloudUid(uid);
  const paymentId = sanitizeDocId(req.paymentId, 'upiqr');
  const payload = toUpiPaymentRequestCreateDoc(uid, { ...req, paymentId });
  try {
    await setDoc(doc(db, 'upi_payment_requests', paymentId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `upi_payment_requests/${paymentId}`);
  }
  const now = new Date().toISOString();
  return {
    paymentId,
    userId: uid,
    invoiceId: String(payload.invoiceId || ''),
    invoiceNumber: String(payload.invoiceNumber || ''),
    customerName: String(payload.customerName || ''),
    upiId: String(payload.upiId || ''),
    payeeName: String(payload.payeeName || ''),
    amount: Number(payload.amount || 0),
    currency: 'INR',
    paymentDescription: String(payload.paymentDescription || ''),
    paymentStatus: 'Awaiting payment',
    transactionReference: '',
    linkedPaymentId: '',
    createdAt: now,
    updatedAt: now,
  };
}

export interface MarkUpiPaymentPaidAtomicResult {
  payment: Payment;
  transaction: Transaction | null;
  invoiceUpdate?: InvoiceBalanceUpdateResult;
  paymentId: string;
  transactionId: string;
  alreadyPaid: boolean;
  recoveredExistingPayment: boolean;
}

/**
 * Atomically records a verified UPI payment (payment doc + transaction doc +
 * linked invoice balance update) and marks the UPI payment request Paid in a
 * single Firestore transaction using deterministic IDs derived from the UPI
 * request ID. Retrying after any transient failure converges safely and can
 * never record the same payment twice.
 */
export async function markUpiPaymentRequestPaidAtomicFirestore(params: {
  uid: string;
  upiRequestId: string;
  transactionReference: string;
  payment: Payment;
  transaction: Transaction;
}): Promise<MarkUpiPaymentPaidAtomicResult> {
  assertActiveCloudUid(params.uid);
  const safeReqId = sanitizeDocId(params.upiRequestId, 'upiqr');
  const safeRef = params.transactionReference.trim().slice(0, 120);
  if (safeRef.length < 4) {
    throw new Error('Please enter a valid UPI transaction reference (at least 4 characters).');
  }

  const { paymentId: deterministicPayId, transactionId: deterministicTxId } =
    deriveDeterministicUpiPaymentIds(safeReqId);
  const normalizedPayment: Payment = {
    ...params.payment,
    id: deterministicPayId,
    ownerId: params.uid,
    referenceNumber: safeRef,
  };
  const normalizedTx: Transaction = {
    ...params.transaction,
    id: deterministicTxId,
    ownerId: params.uid,
    paymentId: deterministicPayId,
  };

  const upiReqRef = doc(db, 'upi_payment_requests', safeReqId);
  const payRef = doc(db, 'payments', deterministicPayId);
  const txRef = doc(db, 'transactions', deterministicTxId);
  const linkedInvoiceId =
    normalizedPayment.invoiceId && isValidFirestoreId(normalizedPayment.invoiceId)
      ? normalizedPayment.invoiceId
      : null;
  const invRef = linkedInvoiceId ? doc(db, 'invoices', linkedInvoiceId) : null;

  let currentPhase = 'upi-verify-read';
  let currentOp: OperationType = OperationType.GET;
  let currentPath = `upi_payment_requests/${safeReqId}`;
  const writeTargets: string[] = [];
  let upiUserMatchesUid: boolean | undefined;
  let upiPaymentStatus: string | undefined;
  let invoiceOwnerMatchesUid: boolean | undefined;
  let invoiceStatus: string | undefined;

  if (linkedInvoiceId) {
    markLocalInvoiceMutation(linkedInvoiceId);
  }

  try {
    return await runTransaction(db, async (tx) => {
      writeTargets.length = 0;
      currentPhase = 'upi-verify-read';
      currentOp = OperationType.GET;
      currentPath = `upi_payment_requests/${safeReqId}`;
      const [upiReqSnap, paySnap, txSnap, invSnap] = await Promise.all([
        tx.get(upiReqRef),
        tx.get(payRef),
        tx.get(txRef),
        invRef ? tx.get(invRef) : Promise.resolve(null),
      ]);

      if (!upiReqSnap.exists()) {
        throw new Error('UPI payment request could not be found.');
      }
      const upiData = upiReqSnap.data() as Record<string, unknown>;
      upiUserMatchesUid = upiData.userId === params.uid;
      upiPaymentStatus = String(upiData.paymentStatus || '');
      if (!upiUserMatchesUid) {
        throw new Error('UPI payment request belongs to a different account.');
      }
      const reqInvoiceId = String(upiData.invoiceId || '');
      if (reqInvoiceId !== String(normalizedPayment.invoiceId || '')) {
        throw new Error('Linked invoice does not match the UPI payment request.');
      }

      if (upiData.paymentStatus === 'Paid') {
        const linkedId = String(upiData.linkedPaymentId || deterministicPayId);
        const existingPayment = paySnap.exists()
          ? mapPaymentDoc(paySnap.id, paySnap.data() as Record<string, unknown>)
          : { ...normalizedPayment, id: linkedId };
        return {
          payment: existingPayment,
          transaction: null,
          paymentId: linkedId,
          transactionId: deterministicTxId,
          alreadyPaid: true,
          recoveredExistingPayment: false,
        };
      }

      if (upiData.paymentStatus === 'Cancelled') {
        throw new Error('This UPI payment request has already been cancelled.');
      }

      if (paySnap.exists()) {
        const payData = paySnap.data() as Record<string, unknown>;
        if (payData.ownerId !== params.uid) {
          throw new Error('Existing payment record belongs to a different account.');
        }
        currentPhase = 'upi-verify-atomic-commit';
        currentOp = OperationType.UPDATE;
        currentPath = `upi_payment_requests/${safeReqId}`;
        writeTargets.push(`UPDATE upi_payment_requests/${safeReqId}`);
        // Recovery path: payment was already recorded under the deterministic ID;
        // do NOT duplicate it or deduct the invoice balance a second time.
        tx.update(upiReqRef, {
          paymentStatus: 'Paid',
          transactionReference: safeRef,
          linkedPaymentId: deterministicPayId,
          updatedAt: serverTimestamp(),
        });
        return {
          payment: mapPaymentDoc(paySnap.id, payData),
          transaction: null,
          paymentId: deterministicPayId,
          transactionId: deterministicTxId,
          alreadyPaid: false,
          recoveredExistingPayment: true,
        };
      }

      let invoiceUpdate: InvoiceBalanceUpdateResult | undefined;
      if (invRef && linkedInvoiceId && invSnap) {
        if (!invSnap.exists()) {
          throw new Error('Linked invoice no longer exists.');
        }
        const invData = invSnap.data() as Record<string, unknown>;
        invoiceOwnerMatchesUid = invData.ownerId === params.uid;
        invoiceStatus = String(invData.status || '');
        if (!invoiceOwnerMatchesUid) {
          throw new Error('Linked invoice belongs to a different account.');
        }
        if (invData.documentType === 'quote') {
          throw new Error('Cannot record payment against a quote.');
        }
        const currentStatus = sanitizeInvoiceStatus(invData.status, 'Sent');
        if (currentStatus === 'Cancelled' || currentStatus === 'Draft') {
          throw new Error(`Cannot record payment on a ${currentStatus} invoice.`);
        }

        const currency = sanitizeCurrency(invData.currency, normalizedPayment.currency);
        const grandTotal = Math.max(0, Number(invData.grandTotal) || 0);
        const prevPaid = Math.max(0, Number(invData.amountPaid) || 0);
        const addedAmount = roundCurrency(
          Math.max(0.01, Number(normalizedPayment.amount) || 0),
          currency
        );
        const newPaid = roundCurrency(prevPaid + addedAmount, currency);

        if (newPaid > grandTotal + 0.009) {
          throw new Error('Payment exceeds outstanding invoice balance.');
        }

        const newOutstanding = roundCurrency(Math.max(0, grandTotal - newPaid), currency);
        const newStatus = computeInvoiceStatus({
          currentStatus,
          grandTotal,
          amountPaid: newPaid,
          dueDate: String(invData.dueDate || ''),
          currency,
        });

        writeTargets.push(`UPDATE invoices/${linkedInvoiceId}`);
        tx.update(invRef, {
          amountPaid: Math.max(0, newPaid),
          outstandingBalance: Math.max(0, newOutstanding),
          status: newStatus,
          updatedAt: serverTimestamp(),
        });

        invoiceUpdate = {
          invoiceId: linkedInvoiceId,
          amountPaid: newPaid,
          outstandingBalance: newOutstanding,
          status: newStatus,
        };
      }

      currentPhase = 'upi-verify-atomic-commit';
      currentOp = OperationType.WRITE;
      currentPath = `upi_payment_requests/${safeReqId}`;

      writeTargets.push(`CREATE payments/${deterministicPayId}`);
      tx.set(payRef, {
        ...toPaymentCreateDoc(params.uid, normalizedPayment),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!txSnap.exists()) {
        writeTargets.push(`CREATE transactions/${deterministicTxId}`);
        tx.set(txRef, {
          ...toTransactionCreateDoc(params.uid, normalizedTx),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      writeTargets.push(`UPDATE upi_payment_requests/${safeReqId}`);
      tx.update(upiReqRef, {
        paymentStatus: 'Paid',
        transactionReference: safeRef,
        linkedPaymentId: deterministicPayId,
        updatedAt: serverTimestamp(),
      });

      return {
        payment: normalizedPayment,
        transaction: txSnap.exists() ? null : normalizedTx,
        invoiceUpdate,
        paymentId: deterministicPayId,
        transactionId: deterministicTxId,
        alreadyPaid: false,
        recoveredExistingPayment: false,
      };
    });
  } catch (error) {
    if (!isFirestoreSdkError(error) && !isStructuredFirestoreError(error)) {
      throw error;
    }
    handleFirestoreError(error, currentOp, currentPath, {
      phase: currentPhase,
      diagnostics: {
        workflowStage: currentPhase,
        ownerId: params.uid,
        upiRequestId: safeReqId,
        linkedPaymentId: deterministicPayId,
        transactionId: deterministicTxId,
        clientId: sanitizeDocId(normalizedPayment.clientId, 'cli'),
        invoiceId: linkedInvoiceId || '',
        paymentStatus: upiPaymentStatus,
        invoiceStatus,
        writeTargets,
        checks: {
          upiUserMatchesUid,
          invoiceOwnerMatchesUid,
          refLengthValid: safeRef.length >= 4,
        },
      },
    });
  } finally {
    if (linkedInvoiceId) {
      endLocalInvoiceMutation(linkedInvoiceId);
    }
  }
}

export async function markUpiPaymentRequestPaidFirestore(
  uid: string,
  paymentId: string,
  transactionReference: string,
  linkedPaymentId: string
): Promise<void> {
  assertActiveCloudUid(uid);
  const safeId = sanitizeDocId(paymentId, 'upiqr');
  const safeRef = transactionReference.trim().slice(0, 120);
  const safeLinkedId = sanitizeDocId(linkedPaymentId, 'pay');
  if (safeRef.length < 4) {
    throw new Error('Please enter a valid UPI transaction reference (at least 4 characters).');
  }
  try {
    await updateDoc(doc(db, 'upi_payment_requests', safeId), {
      paymentStatus: 'Paid',
      transactionReference: safeRef,
      linkedPaymentId: safeLinkedId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `upi_payment_requests/${safeId}`);
  }
}

export async function cancelUpiPaymentRequestFirestore(
  uid: string,
  paymentId: string
): Promise<void> {
  assertActiveCloudUid(uid);
  const safeId = sanitizeDocId(paymentId, 'upiqr');
  try {
    await updateDoc(doc(db, 'upi_payment_requests', safeId), {
      paymentStatus: 'Cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `upi_payment_requests/${safeId}`);
  }
}

export async function deleteUpiPaymentRequestFirestore(
  uid: string,
  paymentId: string
): Promise<void> {
  assertActiveCloudUid(uid);
  const safeId = sanitizeDocId(paymentId, 'upiqr');
  try {
    await deleteDoc(doc(db, 'upi_payment_requests', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `upi_payment_requests/${safeId}`);
  }
}

async function purgeAllUserFirestoreData(uid: string): Promise<void> {
  recentlyMutatedInvoiceIds.clear();

  while (true) {
    const [
      clientsSnap,
      projectsSnap,
      invoicesSnap,
      paymentsSnap,
      txSnap,
      notifSnap,
      actSnap,
      upiReqSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, 'clients'), where('ownerId', '==', uid), limit(500))).catch((e) =>
        handleFirestoreError(e, OperationType.LIST, 'clients')
      ),
      getDocs(query(collection(db, 'projects'), where('ownerId', '==', uid), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'invoices'), where('ownerId', '==', uid), limit(500))).catch((e) =>
        handleFirestoreError(e, OperationType.LIST, 'invoices')
      ),
      getDocs(query(collection(db, 'payments'), where('ownerId', '==', uid), limit(500))).catch((e) =>
        handleFirestoreError(e, OperationType.LIST, 'payments')
      ),
      getDocs(query(collection(db, 'transactions'), where('ownerId', '==', uid), limit(500))).catch((e) =>
        handleFirestoreError(e, OperationType.LIST, 'transactions')
      ),
      getDocs(query(collection(db, 'notifications'), where('ownerId', '==', uid), limit(500))).catch((e) =>
        handleFirestoreError(e, OperationType.LIST, 'notifications')
      ),
      getDocs(query(collection(db, 'activity_logs'), where('ownerId', '==', uid), limit(500))).catch((e) =>
        handleFirestoreError(e, OperationType.LIST, 'activity_logs')
      ),
      getDocs(
        query(collection(db, 'upi_payment_requests'), where('userId', '==', uid), limit(500))
      ).catch(() => null),
    ]);

    // Delete non-Cancelled subcollection items first; defer Cancelled invoice items into final atomic batch
    const cancelledItemRefs: DocumentReference[] = [];
    for (const invDoc of invoicesSnap.docs) {
      const invStatus = String((invDoc.data() as Record<string, unknown>).status || '');
      while (true) {
        let subSnap;
        try {
          subSnap = await getDocs(query(collection(db, 'invoices', invDoc.id, 'items'), limit(500)));
        } catch (e) {
          handleFirestoreError(e, OperationType.LIST, `invoices/${invDoc.id}/items`);
        }
        if (subSnap.empty) break;
        if (invStatus === 'Cancelled') {
          subSnap.docs.forEach((d) => cancelledItemRefs.push(d.ref));
          break;
        }
        const ops: BatchOp[] = subSnap.docs.map((d) => ({ type: 'delete', ref: d.ref }));
        await commitBatchOps(ops, OperationType.DELETE, `invoices/${invDoc.id}/items`, MAX_ITEM_MUTATION_BATCH_OPS);
        if (subSnap.size < 500) break;
      }
    }

    // Delete clients, projects, payments, transactions, notifications, activity_logs, and deletable drafts/declined quotes
    const primaryOps: BatchOp[] = [];
    clientsSnap.docs.forEach((d) => primaryOps.push({ type: 'delete', ref: d.ref }));
    projectsSnap?.docs.forEach((d) => primaryOps.push({ type: 'delete', ref: d.ref }));
    paymentsSnap.docs.forEach((d) => primaryOps.push({ type: 'delete', ref: d.ref }));
    upiReqSnap?.docs.forEach((d) => primaryOps.push({ type: 'delete', ref: d.ref }));
    txSnap.docs.forEach((d) => primaryOps.push({ type: 'delete', ref: d.ref }));
    notifSnap.docs.forEach((d) => primaryOps.push({ type: 'delete', ref: d.ref }));
    actSnap.docs.forEach((d) => primaryOps.push({ type: 'delete', ref: d.ref }));

    const protectedInvoiceRefs: DocumentReference[] = [];
    for (const invDoc of invoicesSnap.docs) {
      const invData = invDoc.data() as Record<string, unknown>;
      const status = String(invData.status || '');
      const docType = String(invData.documentType || 'invoice');
      if (
        status === 'Draft' ||
        (docType === 'quote' && (status === 'Declined' || status === 'Expired'))
      ) {
        primaryOps.push({ type: 'delete', ref: invDoc.ref });
      } else {
        protectedInvoiceRefs.push(invDoc.ref);
      }
    }
    await commitBatchOps(primaryOps, OperationType.DELETE, `users/${uid}`);

    const remainingProtectedRefs = [...cancelledItemRefs, ...protectedInvoiceRefs];
    const hasMoreOtherDocs =
      clientsSnap.size === 500 ||
      (projectsSnap?.size ?? 0) === 500 ||
      invoicesSnap.size === 500 ||
      paymentsSnap.size === 500 ||
      (upiReqSnap?.size ?? 0) === 500 ||
      txSnap.size === 500 ||
      notifSnap.size === 500 ||
      actSnap.size === 500;

    if (remainingProtectedRefs.length === 0 && hasMoreOtherDocs) {
      continue;
    }

    const userRef = doc(db, 'users', uid);
    if (remainingProtectedRefs.length > 0) {
      // Keep each protected deletion batch within Firestore's 20 cross-doc rule call limit (5 * <=3 = 15 <= 20)
      const PROTECTED_CHUNK = 5;
      for (let i = 0; i < remainingProtectedRefs.length; i += PROTECTED_CHUNK) {
        const chunk = remainingProtectedRefs.slice(i, i + PROTECTED_CHUNK);
        const isFinalChunk = !hasMoreOtherDocs && i + PROTECTED_CHUNK >= remainingProtectedRefs.length;

        const userSnap = await getDoc(userRef).catch((e) =>
          handleFirestoreError(e, OperationType.GET, `users/${uid}`)
        );
        if (!userSnap.exists()) {
          const email = (auth.currentUser?.email || `${uid}@user.local`).slice(0, 200);
          const displayName =
            (auth.currentUser?.displayName || email.split('@')[0] || 'Freelancer')
              .trim()
              .slice(0, 120) || 'Freelancer';
          const photoUrl = (auth.currentUser?.photoURL || '').slice(0, 1000);
          await setDoc(userRef, {
            ...toUserCreateDoc({ uid, displayName, email, photoUrl }),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch((e) => handleFirestoreError(e, OperationType.CREATE, `users/${uid}`));
        }

        const batch = writeBatch(db);
        chunk.forEach((ref) => batch.delete(ref));
        if (isFinalChunk) {
          batch.delete(doc(db, 'business_profiles', uid));
          batch.delete(doc(db, 'application_settings', uid));
        }
        batch.delete(userRef);

        try {
          await batch.commit();
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
        }
      }
    } else {
      const finalBatch = writeBatch(db);
      finalBatch.delete(doc(db, 'business_profiles', uid));
      finalBatch.delete(doc(db, 'application_settings', uid));
      finalBatch.delete(userRef);

      try {
        await finalBatch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
      }
    }

    if (!hasMoreOtherDocs) break;
  }
}

export async function resetCloudWorkspaceFirestore(
  user: User,
  displayNameOverride?: string
): Promise<void> {
  await purgeAllUserFirestoreData(user.uid);
  await ensureFirestoreUserBootstrap(user, displayNameOverride);
}

export async function deleteMyAccountFirestore(uid: string): Promise<void> {
  await purgeAllUserFirestoreData(uid);

  if (auth.currentUser && auth.currentUser.uid === uid) {
    try {
      await deleteUser(auth.currentUser);
    } catch {
      // If `auth/requires-recent-login`, caller signs out gracefully; Firestore data is already purged.
    }
  }
}
