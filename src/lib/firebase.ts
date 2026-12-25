import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreDb() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreDb();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  code?: string;
  phase?: string;
  diagnostics?: Record<string, unknown>;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    isAuthenticated: boolean;
    hasEmail?: boolean | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
    }[];
  };
}

function getFirebaseErrorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code?: unknown }).code || '').trim();
    return code || undefined;
  }
  return undefined;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  meta?: { phase?: string; diagnostics?: Record<string, unknown> }
): never {
  const code = getFirebaseErrorCode(error);
  const currentUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    ...(code ? { code } : {}),
    ...(meta?.phase ? { phase: meta.phase } : {}),
    ...(meta?.diagnostics ? { diagnostics: meta.diagnostics } : {}),
    authInfo: {
      userId: currentUser?.uid ?? null,
      isAuthenticated: Boolean(currentUser?.uid),
      hasEmail: Boolean(currentUser?.email),
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function formatSafeDiagnostics(diagnostics?: Record<string, unknown>): string {
  if (!diagnostics || typeof diagnostics !== 'object') return '';
  const safeKeys = [
    'stage',
    'firstFailingStage',
    'workflowStage',
    'ownerId',
    'expectedOwnerId',
    'ownerMatchesUid',
    'clientId',
    'invoiceId',
    'paymentId',
    'transactionId',
    'upiRequestId',
    'linkedPaymentId',
    'previousStatus',
    'targetStatus',
    'invoiceStatus',
    'paymentStatus',
    'writeTargets',
    'chunkPaths',
    'referencedClientIds',
    'referencedInvoiceIds',
    'batchSize',
    'totalBatchOps',
    'checks',
    'partialSummary',
  ] as const;

  const parts: string[] = [];
  for (const key of safeKeys) {
    if (!(key in diagnostics)) continue;
    const value = diagnostics[key];
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      const preview = value.slice(0, 4).map(String).join(', ');
      parts.push(`${key}=[${preview}${value.length > 4 ? `, +${value.length - 4}` : ''}]`);
    } else if (typeof value === 'object') {
      const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined && v !== null)
        .slice(0, 8)
        .map(([k, v]) => `${k}=${String(v)}`);
      if (entries.length > 0) {
        parts.push(`${key}={${entries.join(', ')}}`);
      }
    } else {
      parts.push(`${key}=${String(value)}`);
    }
  }
  return parts.length > 0 ? ` Details: ${parts.join('; ')}.` : '';
}

export function extractReadableError(
  err: unknown,
  fallback = 'An unexpected error occurred. Please try again.'
): string {
  if (!(err instanceof Error)) {
    return typeof err === 'string' && err.trim() ? err : fallback;
  }
  const raw = err.message || '';
  try {
    const parsed = JSON.parse(raw) as {
      error?: string;
      code?: string;
      phase?: string;
      operationType?: string;
      path?: string;
      diagnostics?: Record<string, unknown>;
      authInfo?: { userId?: string | null; isAuthenticated?: boolean };
    };
    if (parsed?.error || parsed?.code) {
      const code = (parsed.code || '').toLowerCase();
      const lower = (parsed.error || '').toLowerCase();
      const opLabel = parsed.operationType || 'read';
      const pathLabel = parsed.path || 'record';
      const phaseSuffix = parsed.phase ? ` [${parsed.phase}]` : '';
      const codeSuffix = parsed.code ? ` (${parsed.code})` : '';
      const uidSuffix = parsed.authInfo?.userId ? ` [uid=${parsed.authInfo.userId}]` : '';
      const diagSuffix = formatSafeDiagnostics(parsed.diagnostics);

      if (code === 'unauthenticated' || lower.includes('unauthenticated')) {
        return 'Your session has expired. Please sign in again.';
      }
      if (code === 'permission-denied' || lower.includes('permission') || lower.includes('insufficient')) {
        if (parsed.authInfo?.isAuthenticated === false || !parsed.authInfo?.userId) {
          return 'Your session has expired. Please sign in again before saving.';
        }
        return `Permission denied${codeSuffix} while trying to ${opLabel} ${pathLabel}${phaseSuffix}${uidSuffix}.${diagSuffix || ' Verify ownership, referenced records, and deployed Firestore security rules.'}`;
      }
      if (code === 'invalid-argument' || lower.includes('invalid argument') || lower.includes('invalid-argument')) {
        return `Some details could not be saved${codeSuffix} (${opLabel} ${pathLabel}${phaseSuffix})${uidSuffix}.${diagSuffix || ' Please check required fields, dates, and numeric values and try again.'}`;
      }
      if (code === 'failed-precondition' || lower.includes('failed-precondition')) {
        return `Database precondition not met${codeSuffix} while trying to ${opLabel} ${pathLabel}${phaseSuffix}${uidSuffix}.${diagSuffix || ' Please refresh and try again.'}`;
      }
      if (code === 'unavailable' || lower.includes('unavailable') || lower.includes('offline')) {
        return 'Network connection interrupted while reaching Cloud Firestore. Please try again.';
      }
      if (code === 'deadline-exceeded' || lower.includes('deadline-exceeded')) {
        return 'The database request timed out. Please check your connection and try again.';
      }
      if (code === 'aborted' || lower.includes('aborted')) {
        return 'The save conflicted with another update. Please retry.';
      }
      if (code === 'resource-exhausted' || lower.includes('quota')) {
        return 'Database request limit temporarily reached. Please wait a moment and retry.';
      }
      if (code === 'not-found' || lower.includes('not-found')) {
        return `The requested record could not be found (${pathLabel})${phaseSuffix}.${diagSuffix}`;
      }
      return `${parsed.error || fallback}${diagSuffix}`;
    }
  } catch {
    // Plain error message
  }
  const lowerRaw = raw.toLowerCase();
  if (lowerRaw.includes('permission-denied') || lowerRaw.includes('insufficient permissions')) {
    return raw || 'Permission denied while updating your workspace. Please sign in again or refresh.';
  }
  if (lowerRaw.includes('unauthenticated')) {
    return 'Your session has expired. Please sign in again.';
  }
  return raw || fallback;
}

let connectionTestPromise: Promise<void> | null = null;

function hasValidFirebaseConfig(): boolean {
  const requiredFields = [
    firebaseConfig.projectId,
    firebaseConfig.apiKey,
    firebaseConfig.appId,
    firebaseConfig.firestoreDatabaseId,
  ];
  return requiredFields.every(
    (value) =>
      typeof value === 'string' &&
      value.trim().length > 0 &&
      !value.startsWith('YOUR_')
  );
}

export function testConnection(): Promise<void> {
  if (connectionTestPromise) {
    return connectionTestPromise;
  }

  connectionTestPromise = (async () => {
    if (!hasValidFirebaseConfig()) {
      console.error('Please check your Firebase configuration.');
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      console.warn(
        'Device appears offline during startup; Cloud Firestore will reconnect automatically when back online.'
      );
    }
  })();

  return connectionTestPromise;
}

export function generateId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
