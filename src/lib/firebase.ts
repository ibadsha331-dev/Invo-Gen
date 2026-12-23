import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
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
      authInfo?: { userId?: string | null; isAuthenticated?: boolean };
    };
    if (parsed?.error || parsed?.code) {
      const code = (parsed.code || '').toLowerCase();
      const lower = (parsed.error || '').toLowerCase();
      const opLabel = parsed.operationType || 'read';
      const pathLabel = parsed.path || 'record';
      const phaseSuffix = parsed.phase ? ` [${parsed.phase}]` : '';
      const codeSuffix = parsed.code ? ` (${parsed.code})` : '';

      if (code === 'unauthenticated' || lower.includes('unauthenticated')) {
        return 'Your session has expired. Please sign in again.';
      }
      if (code === 'permission-denied' || lower.includes('permission') || lower.includes('insufficient')) {
        if (parsed.authInfo?.isAuthenticated === false || !parsed.authInfo?.userId) {
          return 'Your session has expired. Please sign in again before saving.';
        }
        return `Permission denied${codeSuffix} while trying to ${opLabel} ${pathLabel}${phaseSuffix}. Confirm you are signed in with the owning account and that any referenced client exists, then refresh and try again.`;
      }
      if (code === 'invalid-argument' || lower.includes('invalid argument') || lower.includes('invalid-argument')) {
        return `Some details could not be saved${codeSuffix} (${opLabel} ${pathLabel}${phaseSuffix}). Please check required fields, dates, and numeric values and try again.`;
      }
      if (code === 'failed-precondition' || lower.includes('failed-precondition')) {
        return `Database precondition not met${codeSuffix} while trying to ${opLabel} ${pathLabel}${phaseSuffix}. Please refresh and try again.`;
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
        return `The requested record could not be found (${pathLabel}). It may have been deleted.`;
      }
      return parsed.error || fallback;
    }
  } catch {
    // Plain error message
  }
  const lowerRaw = raw.toLowerCase();
  if (lowerRaw.includes('permission-denied') || lowerRaw.includes('insufficient permissions')) {
    return 'Permission denied while updating your workspace. Please sign in again or refresh.';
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
      return;
    }

    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : '';
      const message =
        error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();

      // Default-deny rules reject test/connection, confirming the backend is reachable.
      if (code === 'permission-denied' || message.includes('permission')) {
        return;
      }

      if (
        code === 'unavailable' ||
        message.includes('the client is offline') ||
        message.includes('could not reach cloud firestore')
      ) {
        console.warn(
          'Cloud Firestore is temporarily unreachable during startup check; the client will reconnect automatically.'
        );
      }
    }
  })();

  return connectionTestPromise;
}

export function generateId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
