import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  addLocalDaysIso,
  calculateInvoiceTotals,
  computeInvoiceStatus,
  computeNextAvailableDocNumber,
  computeNextReceiptNumber,
  getEffectiveInvoiceStatus,
  isInvoiceTaxEnabled,
  isQuoteDocument,
  normalizeItemsWithTotals,
  roundCurrency,
  shouldAdvanceDocumentCounter,
  toLocalIsoDate,
} from '../lib/finance';
import { auth, extractReadableError, googleProvider, testConnection } from '../lib/firebase';
import {
  appendActivityLogFirestore,
  archiveClientFirestore,
  cancelUpiPaymentRequestFirestore,
  createUpiPaymentRequestFirestore,
  deleteClientFirestore,
  deleteDraftInvoiceAtomicFirestore,
  deleteMyAccountFirestore,
  deletePaymentAtomicFirestore,
  deleteTransactionFirestore,
  deleteUpiPaymentRequestFirestore,
  editPaymentAtomicFirestore,
  ensureFirestoreUserBootstrap,
  fetchWorkspaceDatasetDetailed,
  importClientsBatchFirestore,
  importInvoicesBatchFirestore,
  markAllNotificationsReadFirestore,
  markNotificationReadFirestore,
  markUpiPaymentRequestPaidAtomicFirestore,
  recordPaymentAtomicFirestore,
  resetCloudWorkspaceFirestore,
  saveClientFirestore,
  saveInvoiceAtomicFirestore,
  saveTransactionFirestore,
  subscribeWorkspaceRealtime,
  updateInvoiceAppearanceFirestore,
  updateInvoiceStatusFirestore,
  updateUserDisplayNameFirestore,
  upsertBusinessProfileFirestore,
  upsertSettingsFirestore,
} from '../lib/firestoreDb';
import { deriveDeterministicUpiPaymentIds, sanitizeDocId } from '../lib/firestoreMappers';
import { generateId } from '../lib/ids';
import { cleanColorThemeForStorage, normalizeTemplateId } from '../lib/invoiceColors';
import {
  WORKSPACE_PAGE_PATHS,
  normalizePathname,
  parseWorkspacePageFromPath,
  replaceBrowserPath,
} from '../lib/routing';
import {
  formatClientPrimaryLabel,
  normalizeSalutation,
  stripLeadingSalutation,
} from '../lib/salutation';
import { clearSandboxState } from '../lib/sandboxDb';
import {
  createEmptyCloudWorkspace,
  createSeedWorkspace,
  type WorkspaceDataset,
} from '../lib/seedData';
import { normalizeAssetDataUrlIfNeeded } from '../lib/storage';
import type { ParsedClientImportRow, ParsedInvoiceImportRow } from '../lib/csv';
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

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'error' | 'info' | 'warning';
}

export type AuthMode = 'guest' | 'cloud' | 'sandbox';

interface AppDataContextValue {
  authMode: AuthMode;
  authReady: boolean;
  loadingData: boolean;
  refreshingDashboard: boolean;
  refreshWorkspaceData: (options?: { showSkeleton?: boolean }) => Promise<void>;
  cloudUser: User | null;
  isNewUserSession: boolean;
  showLandingForSignedIn: boolean;
  setShowLandingForSignedIn: (show: boolean) => void;
  activeUserName: string;
  activeUserEmail: string;
  activeUserPhoto: string;
  businessProfile: BusinessProfile;
  settings: ApplicationSettings;
  clients: Client[];
  invoices: Invoice[];
  payments: Payment[];
  upiPaymentRequests: UpiPaymentRequest[];
  transactions: Transaction[];
  notifications: NotificationItem[];
  activityLogs: ActivityLog[];
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;

  // Auth Actions
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  enterSandboxMode: () => Promise<void>;
  resetSandboxData: () => Promise<void>;
  resetAllData: () => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;

  // Business & Settings
  updateBusinessProfile: (patch: Partial<BusinessProfile>) => Promise<void>;
  updateSettings: (patch: Partial<ApplicationSettings>) => Promise<void>;
  updateUserDisplayName: (displayName: string) => Promise<void>;

  // Clients
  saveClient: (client: Omit<Client, 'id' | 'ownerId'> & { id?: string }) => Promise<Client>;
  importClients: (
    rows: ParsedClientImportRow[],
    options?: { skipDuplicates?: boolean }
  ) => Promise<{ imported: number; skipped: number }>;
  archiveClient: (clientId: string, archived: boolean) => Promise<void>;
  deleteClient: (clientId: string) => Promise<void>;

  // Invoices
  saveInvoice: (
    invoice: Omit<Invoice, 'id' | 'ownerId'> & { id?: string },
    items: Omit<InvoiceItem, 'ownerId' | 'invoiceId'>[]
  ) => Promise<Invoice>;
  importInvoices: (
    rows: ParsedInvoiceImportRow[]
  ) => Promise<{
    imported: number;
    skipped: number;
    clientsCreated: number;
    failed: number;
    failureReasons: string[];
  }>;
  updateInvoiceStatus: (invoiceId: string, status: InvoiceStatus) => Promise<void>;
  updateInvoiceTemplate: (invoiceId: string, templateId: InvoiceTemplateId) => Promise<void>;
  updateInvoiceAppearance: (
    invoiceId: string,
    patch: { templateId?: InvoiceTemplateId; accentColor?: string; colorTheme?: InvoiceColorTheme }
  ) => Promise<void>;
  duplicateInvoice: (invoiceId: string) => Promise<Invoice | null>;
  convertQuoteToInvoice: (quoteId: string) => Promise<Invoice | null>;
  deleteDraftInvoice: (invoiceId: string) => Promise<void>;

  // Payments & Transactions
  recordPayment: (payment: Omit<Payment, 'id' | 'ownerId'>) => Promise<Payment>;
  editPayment: (
    paymentId: string,
    patch: Partial<Pick<Payment, 'amount' | 'paymentDate' | 'method' | 'referenceNumber' | 'notes'>>
  ) => Promise<void>;
  deletePayment: (paymentId: string) => Promise<void>;
  createUpiPaymentRequest: (
    input: Omit<
      UpiPaymentRequest,
      | 'paymentId'
      | 'userId'
      | 'createdAt'
      | 'updatedAt'
      | 'paymentStatus'
      | 'transactionReference'
      | 'linkedPaymentId'
    >
  ) => Promise<{ request: UpiPaymentRequest; duplicate: boolean }>;
  verifyAndRecordUpiPaymentRequest: (
    paymentId: string,
    confirmation: { transactionReference: string; paymentDate: string; notes?: string }
  ) => Promise<Payment>;
  cancelUpiPaymentRequest: (paymentId: string) => Promise<void>;
  deleteUpiPaymentRequest: (paymentId: string) => Promise<void>;
  saveTransaction: (tx: Omit<Transaction, 'id' | 'ownerId'> & { id?: string }) => Promise<void>;
  deleteTransaction: (txId: string) => Promise<void>;

  // Notifications
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

const EMPTY_GUEST_WORKSPACE = createEmptyCloudWorkspace('guest');

function normalizeSettingsRecord(
  ownerId: string,
  incoming?: Partial<ApplicationSettings> | null,
  fallbackTheme: 'light' | 'dark' = 'light'
): ApplicationSettings {
  const base = createEmptyCloudWorkspace(ownerId).settings;
  if (!incoming) {
    return { ...base, theme: fallbackTheme };
  }
  return {
    ...base,
    ...incoming,
    ownerId,
    defaultTemplate: normalizeTemplateId(incoming.defaultTemplate),
    quotePrefix: incoming.quotePrefix || 'QT',
    nextQuoteNumber: incoming.nextQuoteNumber ?? 1001,
    defaultTaxEnabled: incoming.defaultTaxEnabled ?? false,
    defaultTaxLabel: incoming.defaultTaxLabel || 'GST',
    upiQrMode: incoming.upiQrMode || 'dynamic',
    upiInstructions: incoming.upiInstructions || '',
    customThemes: Array.isArray(incoming.customThemes) ? incoming.customThemes : [],
    theme: incoming.theme === 'dark' ? 'dark' : 'light',
  };
}

function mapFirebaseAuthError(err: unknown, fallback: string): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site.';
    case 'auth/unauthorized-domain':
      return `Add "${window.location.hostname}" to Authentication -> Settings -> Authorized domains in your Firebase Console.`;
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email under another sign-in provider.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 6 characters with a mix of letters and numbers.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact support for assistance.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password).';
    case 'auth/network-request-failed':
      return 'Network error during authentication. Check your connection and try again.';
    default:
      return err instanceof Error ? err.message : fallback;
  }
}

export const AppDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authMode, setAuthMode] = useState<AuthMode>('guest');
  const [authReady, setAuthReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [refreshingDashboard, setRefreshingDashboard] = useState(false);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudDisplayNameOverride, setCloudDisplayNameOverride] = useState<string | null>(null);
  const [isNewUserSession, setIsNewUserSession] = useState(false);
  const [showLandingForSignedIn, setShowLandingForSignedIn] = useState<boolean>(false);

  const [dataset, setDataset] = useState<WorkspaceDataset>(EMPTY_GUEST_WORKSPACE);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const sandboxActiveRef = useRef(false);
  const sandboxSessionEpochRef = useRef(0);
  const pendingDisplayNameRef = useRef<string | undefined>(undefined);
  const signupInProgressRef = useRef(false);
  const refreshTokenRef = useRef(0);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const syncWarnedRef = useRef(false);
  const latestInvoicesRef = useRef<Invoice[]>(dataset.invoices);

  useEffect(() => {
    latestInvoicesRef.current = dataset.invoices;
  }, [dataset.invoices]);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = generateId('toast');
    setToasts((prev) =>
      [...prev.filter((t) => t.title !== toast.title), { ...toast, id }].slice(-2)
    );
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Apply theme class to document root (and follow OS scheme when 'ig-theme-mode' === 'system' outside Demo Mode)
  useEffect(() => {
    const html = document.documentElement;
    const mql = window.matchMedia?.('(prefers-color-scheme: dark)');

    const applyResolved = () => {
      let mode: string | null = null;
      if (authMode !== 'sandbox') {
        try {
          mode = window.localStorage.getItem('ig-theme-mode');
        } catch {
          mode = null;
        }
      }
      const effectiveTheme =
        authMode !== 'sandbox' && mode === 'system'
          ? mql?.matches
            ? 'dark'
            : 'light'
          : dataset.settings.theme === 'dark'
            ? 'dark'
            : 'light';

      if (effectiveTheme === 'light') {
        html.classList.remove('dark');
      } else {
        html.classList.add('dark');
      }
      if (authMode !== 'sandbox') {
        try {
          window.localStorage.setItem('ig-theme', effectiveTheme);
        } catch {
          // Ignore storage restriction
        }
      }
    };

    applyResolved();
    const handleOsChange = () => applyResolved();
    mql?.addEventListener?.('change', handleOsChange);
    return () => {
      mql?.removeEventListener?.('change', handleOsChange);
    };
  }, [authMode, dataset.settings.theme]);

  // Boot Firestore connectivity check once
  useEffect(() => {
    void testConnection();
  }, []);

  // Demo sessions stay strictly ephemeral in memory and never persist visitor changes across sessions
  const persistSandbox = useCallback((next: WorkspaceDataset, expectedEpoch?: number): boolean => {
    if (!sandboxActiveRef.current) return false;
    if (expectedEpoch !== undefined && sandboxSessionEpochRef.current !== expectedEpoch) {
      return false;
    }
    setDataset(next);
    return true;
  }, []);

  const updateSandboxDataset = useCallback(
    (updater: (prev: WorkspaceDataset) => WorkspaceDataset, expectedEpoch?: number): boolean => {
      if (!sandboxActiveRef.current) return false;
      if (expectedEpoch !== undefined && sandboxSessionEpochRef.current !== expectedEpoch) {
        return false;
      }
      setDataset((prev) => {
        if (!sandboxActiveRef.current) return prev;
        if (expectedEpoch !== undefined && sandboxSessionEpochRef.current !== expectedEpoch) {
          return prev;
        }
        return updater(prev);
      });
      return true;
    },
    []
  );

  const enterSandboxMode = useCallback(async () => {
    refreshTokenRef.current += 1;
    refreshInFlightRef.current = null;
    const epoch = ++sandboxSessionEpochRef.current;
    sandboxActiveRef.current = true;
    setLoadingData(true);
    if (auth.currentUser) {
      await signOut(auth).catch(() => {});
      setCloudUser(null);
      setCloudDisplayNameOverride(null);
    }
    await clearSandboxState().catch(() => {});
    if (!sandboxActiveRef.current || sandboxSessionEpochRef.current !== epoch) {
      setLoadingData(false);
      return;
    }
    const freshSeed = createSeedWorkspace('sandbox_user');
    try {
      window.localStorage.removeItem('invogen_sandbox_active');
    } catch {
      // Ignore storage restriction
    }
    replaceBrowserPath('/');
    setIsNewUserSession(false);
    setShowLandingForSignedIn(false);
    setDataset(freshSeed);
    setAuthMode('sandbox');
    setLoadingData(false);
  }, []);

  // Smart Firebase Auth routing listener (demo sessions are never treated as permanently authenticated)
  useEffect(() => {
    try {
      window.localStorage.removeItem('invogen_sandbox_active');
    } catch {
      // Ignore storage restriction
    }

    let mounted = true;
    const unsubscribe = onAuthStateChanged(
      auth,
      (user) => {
        if (!mounted) return;
        if (signupInProgressRef.current) return;
        if (user) {
          syncWarnedRef.current = false;
          if (sandboxActiveRef.current) {
            sandboxSessionEpochRef.current += 1;
          }
          sandboxActiveRef.current = false;
          void clearSandboxState().catch(() => {});
          const requestedPage = parseWorkspacePageFromPath(window.location.pathname);
          if (!requestedPage) {
            replaceBrowserPath(WORKSPACE_PAGE_PATHS.dashboard);
          }
          setShowLandingForSignedIn(false);
          setLoadingData(true);
          setDataset((prev) =>
            prev.businessProfile.ownerId === user.uid
              ? prev
              : createEmptyCloudWorkspace(user.uid, user.displayName || '', user.email || '')
          );
          setCloudUser(user);
          setAuthMode('cloud');
          setAuthReady(true);
        } else {
          setCloudUser(null);
          setCloudDisplayNameOverride(null);
          if (!sandboxActiveRef.current) {
            setShowLandingForSignedIn(false);
            setDataset(createEmptyCloudWorkspace('guest'));
            setAuthMode('guest');
            if (normalizePathname(window.location.pathname) !== '/') {
              replaceBrowserPath('/');
            }
          }
          setAuthReady(true);
        }
      },
      (err) => {
        if (!mounted) return;
        console.warn('Auth state listener warning:', err);
        setAuthReady(true);
      }
    );

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const refreshWorkspaceData = useCallback(
    async (options?: { showSkeleton?: boolean }) => {
      if (refreshInFlightRef.current) {
        return refreshInFlightRef.current;
      }

      const token = ++refreshTokenRef.current;
      const showSkeleton = options?.showSkeleton ?? false;
      if (showSkeleton) setRefreshingDashboard(true);

      const run = (async () => {
        try {
          if (authMode === 'cloud' && cloudUser) {
            const { data: loaded, errors: loadErrors, failedCollections } =
              await fetchWorkspaceDatasetDetailed(cloudUser.uid);
            if (token !== refreshTokenRef.current) return;

            const emptyBase = createEmptyCloudWorkspace(
              cloudUser.uid,
              cloudUser.displayName || '',
              cloudUser.email || ''
            );

            setDataset((prev) => {
              const sameOwner = prev.businessProfile.ownerId === cloudUser.uid;
              const failedSet = new Set(failedCollections);
              return {
                businessProfile:
                  loaded.businessProfile ??
                  (sameOwner ? prev.businessProfile : emptyBase.businessProfile),
                settings: loaded.settings
                  ? normalizeSettingsRecord(cloudUser.uid, loaded.settings)
                  : sameOwner
                    ? prev.settings
                    : emptyBase.settings,
                clients: failedSet.has('clients')
                  ? sameOwner ? prev.clients : []
                  : (loaded.clients ?? []),
                invoices: failedSet.has('invoices')
                  ? sameOwner ? prev.invoices : []
                  : (loaded.invoices ?? []),
                payments: failedSet.has('payments')
                  ? sameOwner ? prev.payments : []
                  : (loaded.payments ?? []),
                upiPaymentRequests: failedSet.has('upiPaymentRequests')
                  ? sameOwner ? prev.upiPaymentRequests : []
                  : (loaded.upiPaymentRequests ?? []),
                transactions: failedSet.has('transactions')
                  ? sameOwner ? prev.transactions : []
                  : (loaded.transactions ?? []),
                notifications: failedSet.has('notifications')
                  ? sameOwner ? prev.notifications : []
                  : (loaded.notifications ?? []),
                activityLogs: failedSet.has('activityLogs')
                  ? sameOwner ? prev.activityLogs : []
                  : (loaded.activityLogs ?? []),
              };
            });

            if (loadErrors.length > 0) {
              const summary = loadErrors
                .slice(0, 3)
                .map((e) => `${e.path}${e.code ? ` (${e.code})` : ''}`)
                .join(', ');
              const extra = loadErrors.length > 3 ? ` +${loadErrors.length - 3} more` : '';
              const hasPermissionDenied = loadErrors.some((e) => e.isPermissionDenied);
              if (!syncWarnedRef.current) {
                syncWarnedRef.current = true;
                pushToast({
                  title: hasPermissionDenied
                    ? 'Some workspace data could not be loaded (permission denied)'
                    : 'Partial workspace sync warning',
                  description: `Loaded available data, but failed to read: ${summary}${extra}.`,
                  variant: 'warning',
                });
              }
            } else {
              syncWarnedRef.current = false;
            }
          } else if (authMode === 'sandbox') {
            const epoch = sandboxSessionEpochRef.current;
            await new Promise<void>((resolve) =>
              window.setTimeout(resolve, showSkeleton ? 170 : 0)
            );
            if (
              token !== refreshTokenRef.current ||
              !sandboxActiveRef.current ||
              sandboxSessionEpochRef.current !== epoch
            ) {
              return;
            }
            setDataset((prev) => ({ ...prev }));
          }
        } catch (err) {
          if (token !== refreshTokenRef.current) return;
          const msg = extractReadableError(err, 'Workspace refresh failed.');
          console.warn('Workspace refresh failed:', msg);
          if (!syncWarnedRef.current) {
            syncWarnedRef.current = true;
            pushToast({
              title: 'Cloud workspace sync warning',
              description: msg,
              variant: 'warning',
            });
          }
        } finally {
          if (token === refreshTokenRef.current) {
            if (showSkeleton) setRefreshingDashboard(false);
            refreshInFlightRef.current = null;
          }
        }
      })();

      refreshInFlightRef.current = run;
      return run;
    },
    [authMode, cloudUser, pushToast]
  );

  // Hydrate cloud workspace & subscribe to Firestore Realtime updates strictly after bootstrap + initial fetch
  useEffect(() => {
    if (authMode !== 'cloud' || !cloudUser) return;
    let active = true;
    let unsubscribeRealtime: (() => void) | null = null;
    setLoadingData(true);

    const emptyBase = createEmptyCloudWorkspace(
      cloudUser.uid,
      cloudUser.displayName || '',
      cloudUser.email || ''
    );

    const bootCloudWorkspace = async () => {
      try {
        const displayNameOverride = pendingDisplayNameRef.current;
        pendingDisplayNameRef.current = undefined;
        const { isNewUser } = await ensureFirestoreUserBootstrap(cloudUser, displayNameOverride);
        if (!active) return;
        if (isNewUser) {
          setIsNewUserSession(true);
        }
        const { data: loaded, errors: loadErrors } = await fetchWorkspaceDatasetDetailed(cloudUser.uid);
        if (!active) return;

        setDataset({
          businessProfile: loaded.businessProfile ?? emptyBase.businessProfile,
          settings: normalizeSettingsRecord(cloudUser.uid, loaded.settings),
          clients: loaded.clients ?? [],
          invoices: loaded.invoices ?? [],
          payments: loaded.payments ?? [],
          upiPaymentRequests: loaded.upiPaymentRequests ?? [],
          transactions: loaded.transactions ?? [],
          notifications: loaded.notifications ?? [],
          activityLogs: loaded.activityLogs ?? [],
        });

        if (loadErrors.length > 0) {
          const summary = loadErrors
            .slice(0, 3)
            .map((e) => `${e.path}${e.code ? ` (${e.code})` : ''}`)
            .join(', ');
          const extra = loadErrors.length > 3 ? ` +${loadErrors.length - 3} more` : '';
          const hasPermissionDenied = loadErrors.some((e) => e.isPermissionDenied);
          if (!syncWarnedRef.current) {
            syncWarnedRef.current = true;
            pushToast({
              title: hasPermissionDenied
                ? 'Some workspace data could not be loaded (permission denied)'
                : 'Partial workspace load warning',
              description: `Available records are loaded, but failed to read: ${summary}${extra}.`,
              variant: 'warning',
            });
          }
        } else {
          syncWarnedRef.current = false;
        }

        unsubscribeRealtime = subscribeWorkspaceRealtime(cloudUser.uid, {
          onPatch: (patch) => {
            if (!active) return;
            setDataset((prev) => ({
              ...prev,
              ...(patch.businessProfile ? { businessProfile: patch.businessProfile } : {}),
              ...(patch.settings
                ? { settings: normalizeSettingsRecord(cloudUser.uid, patch.settings) }
                : {}),
              ...(patch.clients ? { clients: patch.clients } : {}),
              ...(patch.invoices ? { invoices: patch.invoices } : {}),
              ...(patch.payments ? { payments: patch.payments } : {}),
              ...(patch.upiPaymentRequests
                ? { upiPaymentRequests: patch.upiPaymentRequests }
                : {}),
              ...(patch.transactions ? { transactions: patch.transactions } : {}),
              ...(patch.notifications ? { notifications: patch.notifications } : {}),
              ...(patch.activityLogs ? { activityLogs: patch.activityLogs } : {}),
            }));
          },
          getExistingInvoices: () => latestInvoicesRef.current,
          onError: (err) => {
            if (!active) return;
            if (!syncWarnedRef.current) {
              syncWarnedRef.current = true;
              pushToast({
                title: 'Cloud sync interrupted',
                description: extractReadableError(err, 'Firestore listener error.'),
                variant: 'warning',
              });
            }
          },
        });
      } catch (err) {
        const msg = extractReadableError(err, 'Failed loading cloud workspace.');
        if (!syncWarnedRef.current) {
          syncWarnedRef.current = true;
          pushToast({
            title: 'Cloud workspace sync warning',
            description: msg,
            variant: 'warning',
          });
        }
      } finally {
        if (active) setLoadingData(false);
      }
    };

    void bootCloudWorkspace();

    return () => {
      active = false;
      unsubscribeRealtime?.();
      unsubscribeRealtime = null;
    };
  }, [authMode, cloudUser, pushToast]);

  const activeOwnerId = authMode === 'cloud' && cloudUser ? cloudUser.uid : 'sandbox_user';

  const requireCloudUid = useCallback((): string => {
    const current = auth.currentUser;
    if (!current) {
      throw new Error('Your session has expired. Please sign in again.');
    }
    if (cloudUser && current.uid !== cloudUser.uid) {
      throw new Error('Account session changed. Please refresh the page and try again.');
    }
    return current.uid;
  }, [cloudUser]);

  const appendActivityLog = useCallback(
    async (entry: Omit<ActivityLog, 'id' | 'ownerId' | 'createdAt'>): Promise<void> => {
      const id = generateId('act');
      const now = new Date().toISOString();
      if (authMode === 'cloud' && cloudUser) {
        const result = await appendActivityLogFirestore(cloudUser.uid, { id, ...entry });
        if (result.ok) {
          setDataset((prev) => ({
            ...prev,
            activityLogs: [
              { id, ownerId: cloudUser.uid, ...entry, createdAt: now },
              ...prev.activityLogs,
            ].slice(0, 100),
          }));
        } else {
          console.warn(
            `Activity log could not be saved for ${entry.action} (primary action succeeded):`,
            result.error
          );
        }
      } else if (authMode === 'sandbox' && sandboxActiveRef.current) {
        updateSandboxDataset((prev) => ({
          ...prev,
          activityLogs: [
            { id, ownerId: 'sandbox_user', ...entry, createdAt: now },
            ...prev.activityLogs,
          ].slice(0, 60),
        }));
      }
    },
    [authMode, cloudUser, updateSandboxDataset]
  );

  // --- AUTH ACTIONS ---
  const activateCloudSession = useCallback((user: User, options?: { isNew?: boolean }) => {
    refreshTokenRef.current += 1;
    refreshInFlightRef.current = null;
    if (sandboxActiveRef.current) {
      sandboxSessionEpochRef.current += 1;
    }
    sandboxActiveRef.current = false;
    syncWarnedRef.current = false;
    try {
      window.localStorage.removeItem('invogen_sandbox_active');
    } catch {
      // Ignore storage restriction
    }
    void clearSandboxState().catch(() => {});
    if (!parseWorkspacePageFromPath(window.location.pathname)) {
      replaceBrowserPath(WORKSPACE_PAGE_PATHS.dashboard);
    }
    setLoadingData(true);
    setIsNewUserSession(Boolean(options?.isNew));
    setShowLandingForSignedIn(false);
    setDataset(
      createEmptyCloudWorkspace(
        user.uid,
        user.displayName || pendingDisplayNameRef.current || '',
        user.email || ''
      )
    );
    setCloudUser(user);
    setAuthMode('cloud');
  }, []);

  const signInWithGoogle = useCallback(async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user) {
        setCloudDisplayNameOverride(null);
        activateCloudSession(cred.user);
        pushToast({
          title: 'Signed in',
          description: cred.user.email || undefined,
          variant: 'success',
        });
      }
    } catch (err: unknown) {
      throw new Error(mapFirebaseAuthError(err, 'Google sign-in failed.'));
    }
  }, [activateCloudSession, pushToast]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const cleanEmail = email.trim();
      if (!cleanEmail || !password) {
        throw new Error('Please enter both your email address and password.');
      }
      try {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        if (cred.user) {
          setCloudDisplayNameOverride(null);
          activateCloudSession(cred.user, { isNew: false });
          pushToast({
            title: 'Signed in',
            description: cred.user.email || undefined,
            variant: 'success',
          });
        }
      } catch (err: unknown) {
        throw new Error(mapFirebaseAuthError(err, 'Email sign-in failed.'));
      }
    },
    [activateCloudSession, pushToast]
  );

  const signUpWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      const cleanName = name.trim();
      const cleanEmail = email.trim();
      if (!cleanName) {
        throw new Error('Please enter your name or studio name.');
      }
      if (!cleanEmail) {
        throw new Error('Please enter a valid email address.');
      }
      if (password.length < 6) {
        throw new Error('Password must be at least 6 characters long.');
      }
      try {
        signupInProgressRef.current = true;
        pendingDisplayNameRef.current = cleanName;
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (cred.user) {
          setCloudDisplayNameOverride(cleanName);
          await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
          await ensureFirestoreUserBootstrap(cred.user, cleanName);
          activateCloudSession(cred.user, { isNew: true });
          pushToast({
            title: 'Account created',
            description: 'Your clean cloud workspace is ready.',
            variant: 'success',
          });
        }
      } catch (err: unknown) {
        pendingDisplayNameRef.current = undefined;
        setCloudDisplayNameOverride(null);
        throw new Error(mapFirebaseAuthError(err, 'Account registration failed.'));
      } finally {
        signupInProgressRef.current = false;
      }
    },
    [activateCloudSession, pushToast]
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      throw new Error('Please enter the email address associated with your account.');
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (err: unknown) {
      throw new Error(mapFirebaseAuthError(err, 'Unable to send password reset email.'));
    }
  }, []);

  const logout = useCallback(async () => {
    refreshTokenRef.current += 1;
    refreshInFlightRef.current = null;
    const wasSandbox = authMode === 'sandbox' || sandboxActiveRef.current;
    if (wasSandbox) {
      sandboxSessionEpochRef.current += 1;
    }
    sandboxActiveRef.current = false;
    setShowLandingForSignedIn(false);
    replaceBrowserPath('/');
    if (authMode === 'cloud') {
      await signOut(auth);
      setCloudUser(null);
    }
    setCloudDisplayNameOverride(null);
    setIsNewUserSession(false);
    try {
      window.localStorage.removeItem('invogen_sandbox_active');
    } catch {
      // Ignore storage restriction
    }
    await clearSandboxState().catch(() => {});
    setDataset(createEmptyCloudWorkspace('guest'));
    setAuthMode('guest');
    pushToast({ title: 'Signed out', variant: 'info' });
  }, [authMode, pushToast]);

  const deleteAccount = useCallback(async () => {
    if (authMode === 'sandbox') {
      refreshTokenRef.current += 1;
      refreshInFlightRef.current = null;
      sandboxSessionEpochRef.current += 1;
      sandboxActiveRef.current = false;
      setShowLandingForSignedIn(false);
      replaceBrowserPath('/');
      await clearSandboxState().catch(() => {});
      try {
        window.localStorage.removeItem('invogen_sandbox_active');
      } catch {
        // Ignore storage restriction
      }
      setIsNewUserSession(false);
      setDataset(createEmptyCloudWorkspace('guest'));
      setAuthMode('guest');
      pushToast({ title: 'Sandbox workspace cleared', variant: 'info' });
      return;
    }

    if (authMode === 'cloud' && cloudUser) {
      try {
        await deleteMyAccountFirestore(cloudUser.uid);
      } catch (err) {
        pushToast({
          title: 'Account deletion failed',
          description: extractReadableError(err, 'Unable to delete cloud account data.'),
          variant: 'error',
        });
        throw err;
      }
      refreshTokenRef.current += 1;
      refreshInFlightRef.current = null;
      sandboxActiveRef.current = false;
      setShowLandingForSignedIn(false);
      replaceBrowserPath('/');
      await signOut(auth).catch(() => {});
      try {
        window.localStorage.removeItem('invogen_sandbox_active');
      } catch {
        // Ignore storage restriction
      }
      await clearSandboxState().catch(() => {});
      setCloudUser(null);
      setDataset(createEmptyCloudWorkspace('guest'));
      setAuthMode('guest');
      pushToast({ title: 'Account deleted', variant: 'info' });
    }
  }, [authMode, cloudUser, pushToast]);

  const resetSandboxData = useCallback(async () => {
    if (!sandboxActiveRef.current) return;
    const fresh = createSeedWorkspace('sandbox_user');
    await clearSandboxState().catch(() => {});
    if (!persistSandbox(fresh)) return;
    pushToast({ title: 'Starter studio data loaded', variant: 'info' });
  }, [persistSandbox, pushToast]);

  const resetAllData = useCallback(async () => {
    if (authMode === 'sandbox') {
      if (!sandboxActiveRef.current) return;
      const empty = createEmptyCloudWorkspace('sandbox_user', 'Demo User', 'demo@invogen.app');
      setIsNewUserSession(true);
      await clearSandboxState().catch(() => {});
      if (!persistSandbox(empty)) return;
      pushToast({
        title: 'All workspace data reset',
        description: 'Demo workspace cleared to a fresh starting state.',
        variant: 'info',
      });
      return;
    }

    if (authMode !== 'cloud' || !cloudUser) return;
    try {
      await resetCloudWorkspaceFirestore(cloudUser, cloudDisplayNameOverride ?? undefined);
      try {
        window.localStorage.removeItem('ig-theme-mode');
      } catch {
        // Ignore storage restriction
      }
      const freshWorkspace = createEmptyCloudWorkspace(
        cloudUser.uid,
        cloudDisplayNameOverride || cloudUser.displayName || '',
        cloudUser.email || ''
      );
      setIsNewUserSession(true);
      setDataset(freshWorkspace);
      await refreshWorkspaceData();
      pushToast({
        title: 'All workspace data reset',
        description: 'Your account is back to a clean starting state.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Could not reset workspace data',
        description: extractReadableError(err, 'Unable to reset workspace data.'),
        variant: 'error',
      });
      throw err;
    }
  }, [
    authMode,
    cloudDisplayNameOverride,
    cloudUser,
    persistSandbox,
    pushToast,
    refreshWorkspaceData,
  ]);

  // --- BUSINESS & SETTINGS ---
  const updateBusinessProfile = useCallback(
    async (patch: Partial<BusinessProfile>) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      if (authMode === 'cloud' && cloudUser) {
        const nextPatch = { ...patch };
        if (nextPatch.logoDataUrl !== undefined) {
          nextPatch.logoDataUrl = await normalizeAssetDataUrlIfNeeded(nextPatch.logoDataUrl, 'logos');
        }
        await upsertBusinessProfileFirestore(cloudUser.uid, nextPatch);
        setDataset((prev) => ({
          ...prev,
          businessProfile: { ...prev.businessProfile, ...nextPatch },
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          businessProfile: { ...prev.businessProfile, ...patch },
        }));
        if (!applied) return;
      }
      pushToast({ title: 'Business profile saved', variant: 'success' });
    },
    [authMode, cloudUser, updateSandboxDataset, pushToast]
  );

  const updateSettings = useCallback(
    async (patch: Partial<ApplicationSettings>) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      if (authMode === 'cloud' && cloudUser) {
        const nextPatch = { ...patch };
        if (nextPatch.upiStaticQrDataUrl !== undefined) {
          nextPatch.upiStaticQrDataUrl = await normalizeAssetDataUrlIfNeeded(
            nextPatch.upiStaticQrDataUrl,
            'upi-qr'
          );
        }
        await upsertSettingsFirestore(cloudUser.uid, nextPatch);
        setDataset((prev) => ({
          ...prev,
          settings: { ...prev.settings, ...nextPatch },
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          settings: { ...prev.settings, ...patch },
        }));
        if (!applied) return;
      }
      pushToast({ title: 'Settings updated', variant: 'success' });
    },
    [authMode, cloudUser, updateSandboxDataset, pushToast]
  );

  const updateUserDisplayName = useCallback(
    async (displayName: string) => {
      const clean = displayName.trim();
      if (!clean) {
        throw new Error('Display name cannot be empty.');
      }
      if (authMode === 'cloud' && cloudUser) {
        await updateUserDisplayNameFirestore(cloudUser.uid, clean);
        setCloudDisplayNameOverride(clean);
        if (auth.currentUser) {
          await updateProfile(auth.currentUser, { displayName: clean }).catch(() => {});
          setCloudUser(auth.currentUser);
        }
        pushToast({ title: 'Profile updated', variant: 'success' });
      }
    },
    [authMode, cloudUser, pushToast]
  );

  // --- CLIENTS ---
  const saveClient = useCallback(
    async (input: Omit<Client, 'id' | 'ownerId'> & { id?: string }): Promise<Client> => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      const targetOwnerId = authMode === 'cloud' ? requireCloudUid() : 'sandbox_user';
      const id = sanitizeDocId(input.id || generateId('cli'), 'cli');
      const isEdit = Boolean(input.id && dataset.clients.some((c) => c.id === id));
      const now = new Date().toISOString();
      const payload: Client = {
        id,
        ownerId: targetOwnerId,
        salutation: normalizeSalutation(input.salutation),
        name: input.name.trim(),
        company: input.company?.trim() || '',
        email: input.email?.trim() || '',
        phone: input.phone?.trim() || '',
        billingAddress: input.billingAddress?.trim() || '',
        country: input.country?.trim() || '',
        taxNumber: input.taxNumber?.trim() || '',
        notes: input.notes?.trim() || '',
        archived: Boolean(input.archived),
        updatedAt: now,
        ...(isEdit ? {} : { createdAt: now }),
      };

      if (authMode === 'cloud') {
        await saveClientFirestore(targetOwnerId, payload, isEdit);
        setDataset((prev) => ({
          ...prev,
          clients: isEdit
            ? prev.clients.map((c) => (c.id === id ? { ...c, ...payload } : c))
            : [payload, ...prev.clients],
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          clients: isEdit
            ? prev.clients.map((c) => (c.id === id ? { ...c, ...payload } : c))
            : [payload, ...prev.clients],
        }));
        if (!applied) return payload;
      }

      const displayLabel = formatClientPrimaryLabel(payload);
      await appendActivityLog({
        action: isEdit ? 'CLIENT_UPDATED' : 'CLIENT_CREATED',
        entityType: 'client',
        entityId: id,
        entityLabel: displayLabel,
        summary: `${isEdit ? 'Updated' : 'Added'} client ${displayLabel}.`,
      });
      pushToast({
        title: isEdit ? 'Client updated' : 'Client created',
        description: displayLabel,
        variant: 'success',
      });
      return payload;
    },
    [authMode, requireCloudUid, dataset.clients, updateSandboxDataset, appendActivityLog, pushToast]
  );

  const archiveClient = useCallback(
    async (clientId: string, archived: boolean) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      if (authMode === 'cloud') {
        requireCloudUid();
        await archiveClientFirestore(clientId, archived);
        setDataset((prev) => ({
          ...prev,
          clients: prev.clients.map((c) => (c.id === clientId ? { ...c, archived } : c)),
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          clients: prev.clients.map((c) => (c.id === clientId ? { ...c, archived } : c)),
        }));
        if (!applied) return;
      }
      pushToast({ title: archived ? 'Client archived' : 'Client restored', variant: 'info' });
    },
    [authMode, requireCloudUid, updateSandboxDataset, pushToast]
  );

  const deleteClient = useCallback(
    async (clientId: string) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      const hasInvoices = dataset.invoices.some((i) => i.clientId === clientId);
      const hasPayments = dataset.payments.some((p) => p.clientId === clientId);
      if (hasInvoices || hasPayments) {
        pushToast({
          title: 'Cannot delete client with records',
          description: 'Archive this client instead to preserve historical financial records.',
          variant: 'error',
        });
        throw new Error('Client has existing financial records.');
      }

      if (authMode === 'cloud') {
        requireCloudUid();
        await deleteClientFirestore(clientId);
        setDataset((prev) => ({
          ...prev,
          clients: prev.clients.filter((c) => c.id !== clientId),
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          clients: prev.clients.filter((c) => c.id !== clientId),
        }));
        if (!applied) return;
      }
      pushToast({ title: 'Client deleted', variant: 'info' });
    },
    [authMode, requireCloudUid, dataset.payments, dataset.invoices, updateSandboxDataset, pushToast]
  );

  const importClients = useCallback(
    async (
      rows: ParsedClientImportRow[],
      options?: { skipDuplicates?: boolean }
    ): Promise<{ imported: number; skipped: number }> => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to import clients.');
      }
      const targetOwnerId = authMode === 'cloud' ? requireCloudUid() : 'sandbox_user';
      const skipDuplicates = options?.skipDuplicates ?? true;
      const seenKeys = new Set<string>();
      if (skipDuplicates) {
        dataset.clients.forEach((c) => {
          if (c.email?.trim()) seenKeys.add(`email:${c.email.trim().toLowerCase()}`);
          seenKeys.add(`name:${(c.company || c.name).trim().toLowerCase()}`);
        });
      }

      const toCreate: Client[] = [];
      let skipped = 0;
      const now = new Date().toISOString();

      for (const r of rows) {
        const emailKey = r.email.trim() ? `email:${r.email.trim().toLowerCase()}` : '';
        const nameKey = `name:${(r.company || r.name).trim().toLowerCase()}`;
        if (skipDuplicates && ((emailKey && seenKeys.has(emailKey)) || seenKeys.has(nameKey))) {
          skipped++;
          continue;
        }
        if (emailKey) seenKeys.add(emailKey);
        seenKeys.add(nameKey);

        toCreate.push({
          id: generateId('cli'),
          ownerId: targetOwnerId,
          salutation: normalizeSalutation(r.salutation),
          name: r.name.trim(),
          company: r.company.trim(),
          email: r.email.trim(),
          phone: r.phone.trim(),
          billingAddress: r.billingAddress.trim(),
          country: r.country.trim(),
          taxNumber: r.taxNumber.trim(),
          notes: r.notes.trim(),
          archived: Boolean(r.archived),
          createdAt: now,
          updatedAt: now,
        });
      }

      if (toCreate.length === 0) {
        pushToast({
          title: 'No new clients to import',
          description: skipped > 0 ? `${skipped} duplicate rows were skipped.` : undefined,
          variant: 'info',
        });
        return { imported: 0, skipped };
      }

      if (authMode === 'cloud') {
        await importClientsBatchFirestore(targetOwnerId, toCreate);
        setDataset((prev) => ({
          ...prev,
          clients: [...toCreate, ...prev.clients],
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          clients: [...toCreate, ...prev.clients],
        }));
        if (!applied) return { imported: 0, skipped };
      }

      await appendActivityLog({
        action: 'CLIENTS_IMPORTED',
        entityType: 'client',
        entityId: toCreate[0].id,
        entityLabel: `${toCreate.length} clients`,
        summary: `Imported ${toCreate.length} ${toCreate.length === 1 ? 'client' : 'clients'} from CSV.`,
      });
      pushToast({
        title: `Imported ${toCreate.length} ${toCreate.length === 1 ? 'client' : 'clients'}`,
        description:
          skipped > 0
            ? `${skipped} duplicate ${skipped === 1 ? 'row' : 'rows'} skipped.`
            : undefined,
        variant: 'success',
      });
      return { imported: toCreate.length, skipped };
    },
    [authMode, requireCloudUid, dataset.clients, updateSandboxDataset, appendActivityLog, pushToast]
  );

  // --- INVOICES & QUOTES ---
  const saveInvoice = useCallback(
    async (
      input: Omit<Invoice, 'id' | 'ownerId'> & { id?: string },
      rawItems: Omit<InvoiceItem, 'ownerId' | 'invoiceId'>[]
    ): Promise<Invoice> => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      const targetOwnerId = authMode === 'cloud' ? requireCloudUid() : 'sandbox_user';
      if (authMode === 'cloud') {
        const matchedClient = dataset.clients.find((c) => c.id === input.clientId);
        if (matchedClient && matchedClient.ownerId && matchedClient.ownerId !== targetOwnerId) {
          throw new Error('Selected client belongs to a different account.');
        }
      }
      const documentType = input.documentType === 'quote' ? 'quote' : 'invoice';
      const isQuote = documentType === 'quote';
      const docLabel = isQuote ? 'Quote' : 'Invoice';
      const id = sanitizeDocId(
        input.id || generateId(isQuote ? 'qt' : 'inv'),
        isQuote ? 'qt' : 'inv'
      );
      const existingInv = input.id
        ? dataset.invoices.find((i) => i.id === input.id || i.id === id)
        : undefined;
      const isEdit = Boolean(existingInv);

      if (existingInv?.status === 'Cancelled') {
        pushToast({ title: 'Cancelled invoices cannot be edited', variant: 'error' });
        throw new Error('Cancelled invoices cannot be edited.');
      }

      const duplicateNum = dataset.invoices.some(
        (i) =>
          i.id !== id &&
          i.invoiceNumber.trim().toLowerCase() === input.invoiceNumber.trim().toLowerCase()
      );
      if (duplicateNum) {
        pushToast({
          title: `Duplicate ${docLabel.toLowerCase()} number`,
          description: `${docLabel} number ${input.invoiceNumber} already exists.`,
          variant: 'error',
        });
        throw new Error(`Duplicate ${docLabel.toLowerCase()} number: ${input.invoiceNumber}`);
      }

      const taxEnabled = isInvoiceTaxEnabled(input);
      const effectiveInvoiceTaxRate = taxEnabled ? input.invoiceTaxRate : 0;

      const normalizedItems: InvoiceItem[] = normalizeItemsWithTotals(
        rawItems.map((it, idx) => ({
          ...it,
          id: sanitizeDocId(it.id || generateId('item'), 'item'),
          ownerId: targetOwnerId,
          invoiceId: id,
          sortOrder: idx,
          taxRate: taxEnabled ? it.taxRate : 0,
        })),
        input.currency,
        effectiveInvoiceTaxRate,
        input.taxMode,
        taxEnabled
      );

      const totals = calculateInvoiceTotals({
        items: normalizedItems,
        currency: input.currency,
        taxEnabled,
        taxMode: input.taxMode,
        discountType: input.discountType,
        discountValue: input.discountValue,
        invoiceTaxRate: effectiveInvoiceTaxRate,
        additionalCharges: input.additionalCharges,
        amountPaid: isQuote ? 0 : input.amountPaid,
      });

      const computedStatus = computeInvoiceStatus({
        currentStatus: input.status,
        grandTotal: totals.grandTotal,
        amountPaid: totals.amountPaid,
        dueDate: input.dueDate,
        currency: input.currency,
        documentType,
      });

      const cleanedTheme = cleanColorThemeForStorage(input.colorTheme);
      const now = new Date().toISOString();

      const invoiceRecord: Invoice = {
        ...input,
        id,
        ownerId: targetOwnerId,
        documentType,
        taxEnabled,
        taxLabel: taxEnabled ? input.taxLabel || 'Tax' : '',
        invoiceTaxRate: effectiveInvoiceTaxRate,
        accentColor: cleanedTheme?.primary || input.accentColor || '',
        ...(cleanedTheme ? { colorTheme: cleanedTheme } : {}),
        customFields: (input.customFields || [])
          .filter((cf) => cf.label.trim() || cf.value.trim())
          .slice(0, 10),
        status: computedStatus,
        subtotal: totals.subtotal,
        totalDiscounts: totals.totalDiscounts,
        totalTaxes: totals.totalTaxes,
        grandTotal: totals.grandTotal,
        amountPaid: totals.amountPaid,
        outstandingBalance: totals.outstandingBalance,
        items: normalizedItems,
        updatedAt: now,
        ...(isEdit ? {} : { createdAt: now }),
      };

      const currentSeq = isQuote
        ? (dataset.settings.nextQuoteNumber ?? 1001)
        : dataset.settings.nextInvoiceNumber;
      const prefixToUse = isQuote
        ? dataset.settings.quotePrefix || 'QT'
        : dataset.settings.invoicePrefix || 'INV';
      const bumpedCounter = isEdit
        ? null
        : shouldAdvanceDocumentCounter(
            invoiceRecord.invoiceNumber,
            prefixToUse,
            currentSeq,
            isQuote ? 'QT' : 'INV'
          );

      if (authMode === 'cloud') {
        await saveInvoiceAtomicFirestore(
          targetOwnerId,
          invoiceRecord,
          normalizedItems,
          isEdit,
          bumpedCounter !== null ? { isQuote, nextValue: bumpedCounter } : undefined
        );
        setDataset((prev) => ({
          ...prev,
          invoices: isEdit
            ? prev.invoices.map((i) => (i.id === id ? invoiceRecord : i))
            : [invoiceRecord, ...prev.invoices],
          settings:
            bumpedCounter === null
              ? prev.settings
              : isQuote
                ? {
                    ...prev.settings,
                    quotePrefix: prev.settings.quotePrefix || 'QT',
                    nextQuoteNumber: bumpedCounter,
                  }
                : { ...prev.settings, nextInvoiceNumber: bumpedCounter },
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          invoices: isEdit
            ? prev.invoices.map((i) => (i.id === id ? invoiceRecord : i))
            : [invoiceRecord, ...prev.invoices],
          settings:
            bumpedCounter === null
              ? prev.settings
              : isQuote
                ? {
                    ...prev.settings,
                    quotePrefix: prev.settings.quotePrefix || 'QT',
                    nextQuoteNumber: bumpedCounter,
                  }
                : { ...prev.settings, nextInvoiceNumber: bumpedCounter },
        }));
        if (!applied) return invoiceRecord;
      }

      await appendActivityLog({
        action: isEdit
          ? isQuote
            ? 'QUOTE_UPDATED'
            : 'INVOICE_UPDATED'
          : isQuote
            ? 'QUOTE_CREATED'
            : 'INVOICE_CREATED',
        entityType: 'invoice',
        entityId: id,
        entityLabel: invoiceRecord.invoiceNumber,
        summary: `${isEdit ? 'Updated' : 'Created'} ${docLabel.toLowerCase()} ${invoiceRecord.invoiceNumber} (${invoiceRecord.status}).`,
      });
      pushToast({
        title: isEdit ? `${docLabel} updated` : `${docLabel} saved`,
        description: `${invoiceRecord.invoiceNumber} · ${invoiceRecord.status}`,
        variant: 'success',
      });
      return invoiceRecord;
    },
    [
      authMode,
      requireCloudUid,
      dataset.clients,
      dataset.invoices,
      dataset.settings.invoicePrefix,
      dataset.settings.quotePrefix,
      dataset.settings.nextInvoiceNumber,
      dataset.settings.nextQuoteNumber,
      updateSandboxDataset,
      appendActivityLog,
      pushToast,
    ]
  );

  const updateInvoiceStatus = useCallback(
    async (invoiceId: string, status: InvoiceStatus) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      const target = dataset.invoices.find((i) => i.id === invoiceId);
      if (!target) {
        throw new Error('Document could not be found.');
      }
      if (target.status === 'Cancelled') {
        pushToast({ title: 'Cancelled invoices cannot be reopened', variant: 'error' });
        throw new Error('Cancelled invoices cannot be reopened.');
      }
      if (!isQuoteDocument(target) && status === 'Paid' && target.outstandingBalance > 0.009) {
        const msg = 'Record a payment for the remaining balance instead of marking Paid manually.';
        pushToast({ title: 'Payment required', description: msg, variant: 'warning' });
        throw new Error(msg);
      }

      if (authMode === 'cloud') {
        requireCloudUid();
        await updateInvoiceStatusFirestore(invoiceId, status, {
          previousStatus: target.status,
          ownerId: target.ownerId,
        });
        setDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.map((i) => (i.id === invoiceId ? { ...i, status } : i)),
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.map((i) => (i.id === invoiceId ? { ...i, status } : i)),
        }));
        if (!applied) return;
      }
      await appendActivityLog({
        action: 'INVOICE_STATUS',
        entityType: 'invoice',
        entityId: invoiceId,
        entityLabel: target.invoiceNumber,
        summary: `Changed ${target.invoiceNumber} status to ${status}.`,
      });
      pushToast({ title: `Invoice marked ${status}`, variant: 'success' });
    },
    [authMode, requireCloudUid, dataset.invoices, updateSandboxDataset, appendActivityLog, pushToast]
  );

  const updateInvoiceAppearance = useCallback(
    async (
      invoiceId: string,
      patch: { templateId?: InvoiceTemplateId; accentColor?: string; colorTheme?: InvoiceColorTheme }
    ) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      const target = dataset.invoices.find((i) => i.id === invoiceId);
      if (!target) {
        throw new Error('Document could not be found.');
      }
      if (target.status === 'Cancelled') {
        pushToast({ title: 'Cancelled invoices cannot be modified', variant: 'error' });
        throw new Error('Cancelled invoices cannot be modified.');
      }
      const cleanedTheme = patch.colorTheme ? cleanColorThemeForStorage(patch.colorTheme) : undefined;
      if (authMode === 'cloud') {
        requireCloudUid();
        await updateInvoiceAppearanceFirestore(invoiceId, {
          templateId: patch.templateId,
          accentColor: patch.accentColor,
          colorTheme: cleanedTheme,
        });
        setDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.map((i) =>
            i.id === invoiceId
              ? {
                  ...i,
                  ...(patch.templateId ? { templateId: patch.templateId } : {}),
                  ...(patch.accentColor !== undefined ? { accentColor: patch.accentColor } : {}),
                  ...(cleanedTheme
                    ? { colorTheme: cleanedTheme, accentColor: cleanedTheme.primary }
                    : {}),
                }
              : i
          ),
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.map((i) =>
            i.id === invoiceId
              ? {
                  ...i,
                  ...(patch.templateId ? { templateId: patch.templateId } : {}),
                  ...(patch.accentColor !== undefined ? { accentColor: patch.accentColor } : {}),
                  ...(cleanedTheme
                    ? { colorTheme: cleanedTheme, accentColor: cleanedTheme.primary }
                    : {}),
                }
              : i
          ),
        }));
        if (!applied) return;
      }
      pushToast({ title: 'Invoice appearance updated', variant: 'info' });
    },
    [authMode, requireCloudUid, dataset.invoices, updateSandboxDataset, pushToast]
  );

  const updateInvoiceTemplate = useCallback(
    async (invoiceId: string, templateId: InvoiceTemplateId) => {
      await updateInvoiceAppearance(invoiceId, { templateId });
    },
    [updateInvoiceAppearance]
  );

  const duplicateInvoice = useCallback(
    async (invoiceId: string): Promise<Invoice | null> => {
      const src = dataset.invoices.find((i) => i.id === invoiceId);
      if (!src) return null;
      const clientExists = dataset.clients.some((c) => c.id === src.clientId);
      if (!clientExists) {
        pushToast({
          title: 'Client missing for this document',
          description: 'Please edit the document and reassign an active client before duplicating.',
          variant: 'error',
        });
        throw new Error('The client referenced by this document no longer exists.');
      }
      const isQuote = isQuoteDocument(src);
      const { number: nextNum } = computeNextAvailableDocNumber(
        isQuote ? dataset.settings.quotePrefix || 'QT' : dataset.settings.invoicePrefix,
        isQuote ? (dataset.settings.nextQuoteNumber ?? 1001) : dataset.settings.nextInvoiceNumber,
        dataset.invoices.map((i) => i.invoiceNumber),
        isQuote ? 'QT' : 'INV'
      );
      const today = toLocalIsoDate();
      const due = addLocalDaysIso(15);

      const copy = await saveInvoice(
        {
          ...src,
          id: undefined,
          documentType: isQuote ? 'quote' : 'invoice',
          invoiceNumber: nextNum,
          status: 'Draft',
          issueDate: today,
          dueDate: due,
          amountPaid: 0,
          outstandingBalance: src.grandTotal,
        },
        (src.items ?? []).map((it) => ({ ...it, id: generateId('item') }))
      );
      return copy;
    },
    [dataset.clients, dataset.invoices, dataset.settings, saveInvoice, pushToast]
  );

  const convertQuoteToInvoice = useCallback(
    async (quoteId: string): Promise<Invoice | null> => {
      const quote = dataset.invoices.find((i) => i.id === quoteId);
      if (!quote || !isQuoteDocument(quote)) return null;
      const clientExists = dataset.clients.some((c) => c.id === quote.clientId);
      if (!clientExists) {
        pushToast({
          title: 'Client missing for this quote',
          description: 'Please edit the quote and reassign an active client before converting.',
          variant: 'error',
        });
        throw new Error('The client referenced by this quote no longer exists.');
      }

      const { number: nextNum } = computeNextAvailableDocNumber(
        dataset.settings.invoicePrefix,
        dataset.settings.nextInvoiceNumber,
        dataset.invoices.map((i) => i.invoiceNumber),
        'INV'
      );
      const today = toLocalIsoDate();
      const due = addLocalDaysIso(15);

      const newInvoice = await saveInvoice(
        {
          ...quote,
          id: undefined,
          documentType: 'invoice',
          invoiceNumber: nextNum,
          status: 'Draft',
          issueDate: today,
          dueDate: due,
          paymentTerms: dataset.settings.defaultPaymentTerms || 'Net 15',
          referenceNumber: quote.referenceNumber || quote.invoiceNumber,
          amountPaid: 0,
          outstandingBalance: quote.grandTotal,
        },
        (quote.items ?? []).map((it) => ({ ...it, id: generateId('item') }))
      );

      if (quote.status !== 'Accepted' && quote.status !== 'Cancelled') {
        await updateInvoiceStatus(quote.id, 'Accepted');
      }

      pushToast({
        title: `Converted ${quote.invoiceNumber} to invoice`,
        description: `Created draft ${newInvoice.invoiceNumber}.`,
        variant: 'success',
      });
      return newInvoice;
    },
    [dataset.clients, dataset.invoices, dataset.settings, saveInvoice, updateInvoiceStatus, pushToast]
  );

  const deleteDraftInvoice = useCallback(
    async (invoiceId: string) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      const target = dataset.invoices.find((i) => i.id === invoiceId);
      if (!target) {
        throw new Error('Document could not be found.');
      }
      const effectiveStatus = getEffectiveInvoiceStatus(target);
      const canDelete =
        target.status === 'Draft' ||
        (isQuoteDocument(target) &&
          (effectiveStatus === 'Declined' || effectiveStatus === 'Expired'));
      if (!canDelete) {
        pushToast({
          title: 'Only Draft documents can be deleted',
          description: 'Cancel issued documents instead.',
          variant: 'error',
        });
        throw new Error('Only Draft invoices or Declined/Expired quotes can be deleted.');
      }

      if (authMode === 'cloud') {
        requireCloudUid();
        if (
          isQuoteDocument(target) &&
          effectiveStatus === 'Expired' &&
          target.status !== 'Expired'
        ) {
          await updateInvoiceStatusFirestore(invoiceId, 'Expired');
        }
        await deleteDraftInvoiceAtomicFirestore(invoiceId);
        setDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.filter((i) => i.id !== invoiceId),
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.filter((i) => i.id !== invoiceId),
        }));
        if (!applied) return;
      }
      pushToast({ title: `${target.invoiceNumber} deleted`, variant: 'info' });
    },
    [authMode, requireCloudUid, dataset.invoices, updateSandboxDataset, pushToast]
  );

  const importInvoices = useCallback(
    async (
      rows: ParsedInvoiceImportRow[]
    ): Promise<{
      imported: number;
      skipped: number;
      clientsCreated: number;
      failed: number;
      failureReasons: string[];
    }> => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to import documents.');
      }
      const targetOwnerId = authMode === 'cloud' ? requireCloudUid() : 'sandbox_user';
      const seenNumbers = new Set(
        dataset.invoices.map((i) => i.invoiceNumber.trim().toLowerCase())
      );
      const knownClients = [...dataset.clients];
      const newClients: Client[] = [];
      const newInvoices: Invoice[] = [];
      const newPayments: Payment[] = [];
      const newTransactions: Transaction[] = [];
      const runningPayments = [...dataset.payments];
      let nextInvNum = dataset.settings.nextInvoiceNumber;
      let nextQtNum = dataset.settings.nextQuoteNumber ?? 1001;
      let skipped = 0;
      const now = new Date().toISOString();

      const cleanedDefaultTheme = cleanColorThemeForStorage(dataset.settings.defaultColorTheme);

      for (const row of rows) {
        const numKey = row.invoiceNumber.trim().toLowerCase();
        if (!numKey || seenNumbers.has(numKey)) {
          skipped++;
          continue;
        }
        seenNumbers.add(numKey);

        const rowNameKeys = new Set(
          [
            row.clientCompany.trim().toLowerCase(),
            row.clientName.trim().toLowerCase(),
            stripLeadingSalutation(row.clientName).toLowerCase(),
          ].filter(Boolean)
        );
        let matchedClient = knownClients.find((c) => {
          if (row.clientEmail && c.email?.trim().toLowerCase() === row.clientEmail.toLowerCase()) {
            return true;
          }
          const cName = c.name.trim().toLowerCase();
          const cNameBare = stripLeadingSalutation(c.name).toLowerCase();
          const cCompany = (c.company || '').trim().toLowerCase();
          return (
            (cName && rowNameKeys.has(cName)) ||
            (cNameBare && rowNameKeys.has(cNameBare)) ||
            (cCompany && rowNameKeys.has(cCompany))
          );
        });

        if (!matchedClient) {
          matchedClient = {
            id: sanitizeDocId(generateId('cli'), 'cli'),
            ownerId: targetOwnerId,
            salutation: normalizeSalutation(row.clientSalutation),
            name: row.clientName.trim(),
            company: row.clientCompany.trim(),
            email: row.clientEmail.trim(),
            phone: '',
            billingAddress: '',
            country: '',
            taxNumber: '',
            notes: '',
            archived: false,
            createdAt: now,
            updatedAt: now,
          };
          knownClients.push(matchedClient);
          newClients.push(matchedClient);
        }

        const isQuote = row.documentType === 'quote';
        const invId = sanitizeDocId(generateId(isQuote ? 'qt' : 'inv'), isQuote ? 'qt' : 'inv');
        const normalizedItems = normalizeItemsWithTotals(
          row.items.map((it, idx) => ({
            id: sanitizeDocId(generateId('item'), `item_${idx}`),
            ownerId: targetOwnerId,
            invoiceId: invId,
            sortOrder: idx,
            description: it.description,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            discountType: 'fixed',
            discountValue: 0,
            taxRate: row.taxEnabled ? it.taxRate : 0,
            lineTotal: 0,
          })),
          row.currency,
          row.invoiceTaxRate,
          row.taxMode,
          row.taxEnabled
        );

        const provisionalTotals = calculateInvoiceTotals({
          items: normalizedItems,
          currency: row.currency,
          taxEnabled: row.taxEnabled,
          taxMode: row.taxMode,
          discountType: 'fixed',
          discountValue: 0,
          invoiceTaxRate: row.invoiceTaxRate,
          additionalCharges: 0,
          amountPaid: 0,
        });

        const initialPaid = !isQuote && row.status === 'Paid' ? provisionalTotals.grandTotal : 0;
        const totals = calculateInvoiceTotals({
          items: normalizedItems,
          currency: row.currency,
          taxEnabled: row.taxEnabled,
          taxMode: row.taxMode,
          discountType: 'fixed',
          discountValue: 0,
          invoiceTaxRate: row.invoiceTaxRate,
          additionalCharges: 0,
          amountPaid: initialPaid,
        });

        const computedStatus = computeInvoiceStatus({
          currentStatus: row.status,
          grandTotal: totals.grandTotal,
          amountPaid: totals.amountPaid,
          dueDate: row.dueDate,
          currency: row.currency,
          documentType: row.documentType,
        });

        const clientDisplayName = formatClientPrimaryLabel(matchedClient, 'Client');
        const invoiceRecord: Invoice = {
          id: invId,
          ownerId: targetOwnerId,
          clientId: matchedClient.id,
          documentType: row.documentType,
          invoiceNumber: row.invoiceNumber,
          templateId: dataset.settings.defaultTemplate,
          accentColor: cleanedDefaultTheme?.primary || dataset.settings.defaultAccentColor || '',
          ...(cleanedDefaultTheme ? { colorTheme: cleanedDefaultTheme } : {}),
          status: computedStatus,
          issueDate: row.issueDate,
          dueDate: row.dueDate,
          currency: row.currency,
          paymentTerms: row.paymentTerms || dataset.settings.defaultPaymentTerms,
          referenceNumber: '',
          taxEnabled: row.taxEnabled,
          taxLabel: row.taxEnabled ? dataset.settings.defaultTaxLabel || 'GST' : '',
          taxMode: row.taxMode,
          discountType: 'fixed',
          discountValue: 0,
          invoiceTaxRate: row.invoiceTaxRate,
          additionalCharges: 0,
          subtotal: totals.subtotal,
          totalDiscounts: totals.totalDiscounts,
          totalTaxes: totals.totalTaxes,
          grandTotal: totals.grandTotal,
          amountPaid: totals.amountPaid,
          outstandingBalance: totals.outstandingBalance,
          paymentInstructions: dataset.settings.defaultPaymentInstructions,
          notes: row.notes || dataset.settings.defaultNotes,
          terms: '',
          signatureName: '',
          customFields: [],
          upiSnapshot:
            !isQuote && dataset.settings.upiEnabled
              ? {
                  enabled: true,
                  upiId: dataset.settings.upiId || '',
                  payeeName:
                    dataset.settings.upiPayeeName || dataset.businessProfile.businessName,
                  qrMode: dataset.settings.upiQrMode || 'dynamic',
                  staticQrDataUrl: dataset.settings.upiStaticQrDataUrl || '',
                  instructions: dataset.settings.upiInstructions || '',
                }
              : undefined,
          businessSnapshot: { ...dataset.businessProfile },
          clientSnapshot: {
            salutation: normalizeSalutation(matchedClient.salutation),
            name: matchedClient.name,
            company: matchedClient.company,
            email: matchedClient.email,
            phone: matchedClient.phone,
            billingAddress: matchedClient.billingAddress,
            country: matchedClient.country,
            taxNumber: matchedClient.taxNumber,
          },
          items: normalizedItems,
          createdAt: now,
          updatedAt: now,
        };
        newInvoices.push(invoiceRecord);

        const suffixMatch = row.invoiceNumber.trim().match(/(\d+)$/);
        if (suffixMatch) {
          const parsedSuffix = Number(suffixMatch[1]);
          if (Number.isFinite(parsedSuffix) && parsedSuffix > 0) {
            if (isQuote && parsedSuffix >= nextQtNum) {
              nextQtNum = parsedSuffix + 1;
            } else if (!isQuote && parsedSuffix >= nextInvNum) {
              nextInvNum = parsedSuffix + 1;
            }
          }
        }

        if (!isQuote && totals.amountPaid > 0) {
          const payId = generateId('pay');
          const txId = generateId('tx');
          const receiptNumber = computeNextReceiptNumber(runningPayments);
          const payRecord: Payment = {
            id: payId,
            ownerId: targetOwnerId,
            receiptNumber,
            invoiceId: invId,
            invoiceNumber: row.invoiceNumber,
            clientId: matchedClient.id,
            clientName: clientDisplayName,
            amount: totals.amountPaid,
            currency: row.currency,
            paymentDate: row.issueDate,
            method: 'Bank Transfer',
            referenceNumber: '',
            notes: `Imported paid invoice ${row.invoiceNumber}`,
            createdAt: now,
          };
          const txRecord: Transaction = {
            id: txId,
            ownerId: targetOwnerId,
            date: row.issueDate,
            description: `Payment for ${row.invoiceNumber} (${clientDisplayName})`,
            clientId: matchedClient.id,
            clientName: clientDisplayName,
            invoiceId: invId,
            invoiceNumber: row.invoiceNumber,
            paymentId: payId,
            type: 'Income',
            amount: totals.amountPaid,
            currency: row.currency,
            method: 'Bank Transfer',
            notes: receiptNumber,
            createdAt: now,
          };
          runningPayments.push(payRecord);
          newPayments.push(payRecord);
          newTransactions.push(txRecord);
        }
      }

      if (newInvoices.length === 0) {
        pushToast({
          title: 'No new documents to import',
          description:
            skipped > 0 ? `${skipped} duplicate invoice numbers were skipped.` : undefined,
          variant: 'info',
        });
        return { imported: 0, skipped, clientsCreated: 0, failed: 0, failureReasons: [] };
      }

      const settingsPatch: Partial<Pick<ApplicationSettings, 'nextInvoiceNumber' | 'nextQuoteNumber'>> = {};
      if (nextInvNum > dataset.settings.nextInvoiceNumber) {
        settingsPatch.nextInvoiceNumber = nextInvNum;
      }
      if (nextQtNum > (dataset.settings.nextQuoteNumber ?? 1001)) {
        settingsPatch.nextQuoteNumber = nextQtNum;
      }

      if (authMode === 'cloud') {
        await importInvoicesBatchFirestore(
          targetOwnerId,
          newClients,
          newInvoices,
          newPayments,
          newTransactions,
          settingsPatch
        );
        setDataset((prev) => ({
          ...prev,
          clients: [...newClients, ...prev.clients],
          invoices: [...newInvoices, ...prev.invoices],
          payments: [...newPayments, ...prev.payments],
          transactions: [...newTransactions, ...prev.transactions],
          settings:
            Object.keys(settingsPatch).length > 0
              ? { ...prev.settings, ...settingsPatch }
              : prev.settings,
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          clients: [...newClients, ...prev.clients],
          invoices: [...newInvoices, ...prev.invoices],
          payments: [...newPayments, ...prev.payments],
          transactions: [...newTransactions, ...prev.transactions],
          settings:
            Object.keys(settingsPatch).length > 0
              ? { ...prev.settings, ...settingsPatch }
              : prev.settings,
        }));
        if (!applied) {
          return {
            imported: 0,
            skipped,
            clientsCreated: 0,
            failed: newInvoices.length,
            failureReasons: ['Sandbox session changed before import could finish.'],
          };
        }
      }

      await appendActivityLog({
        action: 'INVOICES_IMPORTED',
        entityType: 'invoice',
        entityId: newInvoices[0].id,
        entityLabel: `${newInvoices.length} documents`,
        summary: `Imported ${newInvoices.length} ${newInvoices.length === 1 ? 'document' : 'documents'} from CSV.`,
      });
      pushToast({
        title: `Imported ${newInvoices.length} ${newInvoices.length === 1 ? 'document' : 'documents'}`,
        description:
          [
            newClients.length > 0
              ? `${newClients.length} new ${newClients.length === 1 ? 'client' : 'clients'} created`
              : null,
            newPayments.length > 0
              ? `${newPayments.length} ${newPayments.length === 1 ? 'payment' : 'payments'} recorded`
              : null,
            skipped > 0 ? `${skipped} duplicates skipped` : null,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
        variant: 'success',
      });
      return {
        imported: newInvoices.length,
        skipped,
        clientsCreated: newClients.length,
        failed: 0,
        failureReasons: [],
      };
    },
    [
      authMode,
      requireCloudUid,
      dataset.invoices,
      dataset.clients,
      dataset.payments,
      dataset.settings,
      dataset.businessProfile,
      updateSandboxDataset,
      appendActivityLog,
      pushToast,
    ]
  );

  // --- PAYMENTS, RECEIPTS & TRANSACTIONS ---
  const recordPayment = useCallback(
    async (input: Omit<Payment, 'id' | 'ownerId'>): Promise<Payment> => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to record payments.');
      }
      const targetOwnerId = authMode === 'cloud' ? requireCloudUid() : 'sandbox_user';
      const amount = Number(input.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        pushToast({ title: 'Invalid payment amount', variant: 'error' });
        throw new Error('Payment amount must be greater than zero.');
      }

      const invoiceId = (input.invoiceId || '').trim();
      const invoice = invoiceId ? dataset.invoices.find((i) => i.id === invoiceId) : undefined;
      if (invoiceId && !invoice) throw new Error('Invoice not found.');
      if (invoice) {
        if (isQuoteDocument(invoice)) {
          pushToast({
            title: 'Convert quote to an invoice before recording payment',
            variant: 'error',
          });
          throw new Error('Cannot record payment against a quote.');
        }
        if (invoice.status === 'Cancelled' || invoice.status === 'Draft') {
          pushToast({
            title: `Cannot record payment on ${invoice.status} invoice`,
            variant: 'error',
          });
          throw new Error(`Cannot record payment on ${invoice.status} invoice.`);
        }
        if (amount > invoice.outstandingBalance + 0.009) {
          pushToast({
            title: 'Payment exceeds balance due',
            description: `Maximum collectible amount is ${invoice.outstandingBalance}.`,
            variant: 'error',
          });
          throw new Error('Payment exceeds outstanding balance.');
        }
      }

      const client = dataset.clients.find((c) => c.id === (invoice?.clientId || input.clientId));
      if (!client && !invoice) {
        pushToast({ title: 'Please select a client for this receipt', variant: 'error' });
        throw new Error('Client is required.');
      }
      if (authMode === 'cloud' && invoice && !client) {
        pushToast({
          title: 'Linked client missing',
          description: 'Restore or recreate the client referenced by this invoice before recording payment.',
          variant: 'error',
        });
        throw new Error('The client referenced by this invoice could not be found in your account.');
      }

      if (input.referenceNumber?.trim() && invoice) {
        const dupRef = dataset.payments.some(
          (p) =>
            p.invoiceId === invoice.id &&
            p.referenceNumber?.trim().toLowerCase() === input.referenceNumber?.trim().toLowerCase()
        );
        if (dupRef) {
          pushToast({ title: 'Duplicate payment reference detected', variant: 'error' });
          throw new Error('Duplicate payment reference for this invoice.');
        }
      }

      const paymentId = generateId('pay');
      const txId = generateId('tx');
      const receiptNumber =
        (input.receiptNumber || '').trim() || computeNextReceiptNumber(dataset.payments);
      const currency = invoice?.currency || input.currency;
      const clientId = invoice?.clientId || input.clientId;
      const clientName =
        input.clientName ||
        (invoice ? formatClientPrimaryLabel(invoice.clientSnapshot, '') : '') ||
        (client ? formatClientPrimaryLabel(client, '') : '') ||
        'Client';
      const roundedAmount = roundCurrency(amount, currency);
      const now = new Date().toISOString();

      const createdPayment: Payment = {
        id: paymentId,
        ownerId: targetOwnerId,
        receiptNumber,
        invoiceId: invoice ? invoice.id : '',
        invoiceNumber: invoice ? invoice.invoiceNumber : '',
        clientId,
        clientName,
        amount: roundedAmount,
        currency,
        paymentDate: input.paymentDate,
        method: input.method,
        referenceNumber: input.referenceNumber || '',
        notes: input.notes || '',
        createdAt: now,
      };

      const newTx: Transaction = {
        id: txId,
        ownerId: targetOwnerId,
        date: input.paymentDate,
        description: invoice
          ? `Payment for ${invoice.invoiceNumber} (${clientName})`
          : `Payment receipt ${receiptNumber} (${clientName})`,
        clientId,
        clientName,
        invoiceId: invoice ? invoice.id : '',
        invoiceNumber: invoice ? invoice.invoiceNumber : '',
        paymentId,
        type: 'Income',
        amount: roundedAmount,
        currency,
        method: input.method,
        notes: input.referenceNumber || input.notes || receiptNumber,
        createdAt: now,
      };

      const invoiceUpdate = invoice
        ? (() => {
            const newPaid = roundCurrency(invoice.amountPaid + roundedAmount, invoice.currency);
            const newOutstanding = roundCurrency(
              Math.max(0, invoice.grandTotal - newPaid),
              invoice.currency
            );
            const newStatus = computeInvoiceStatus({
              currentStatus: invoice.status === 'Draft' ? 'Sent' : invoice.status,
              grandTotal: invoice.grandTotal,
              amountPaid: newPaid,
              dueDate: invoice.dueDate,
              currency: invoice.currency,
            });
            return {
              amountPaid: newPaid,
              outstandingBalance: newOutstanding,
              status: newStatus,
            };
          })()
        : undefined;

      if (authMode === 'cloud') {
        const syncedInvoice = await recordPaymentAtomicFirestore(targetOwnerId, createdPayment, newTx);
        const appliedUpdate = syncedInvoice ?? (invoice && invoiceUpdate ? { invoiceId: invoice.id, ...invoiceUpdate } : undefined);
        setDataset((prev) => ({
          ...prev,
          payments: [createdPayment, ...prev.payments],
          transactions: [newTx, ...prev.transactions],
          invoices: appliedUpdate
            ? prev.invoices.map((i) =>
                i.id === appliedUpdate.invoiceId
                  ? {
                      ...i,
                      amountPaid: appliedUpdate.amountPaid,
                      outstandingBalance: appliedUpdate.outstandingBalance,
                      status: appliedUpdate.status,
                    }
                  : i
              )
            : prev.invoices,
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          payments: [createdPayment, ...prev.payments],
          transactions: [newTx, ...prev.transactions],
          invoices:
            invoice && invoiceUpdate
              ? prev.invoices.map((i) =>
                  i.id === invoice.id ? { ...i, ...invoiceUpdate } : i
                )
              : prev.invoices,
        }));
        if (!applied) return createdPayment;
      }

      await appendActivityLog({
        action: 'PAYMENT_RECORDED',
        entityType: 'payment',
        entityId: paymentId,
        entityLabel: invoice ? invoice.invoiceNumber : receiptNumber,
        summary: invoice
          ? `Recorded payment ${receiptNumber} of ${roundedAmount} ${currency} on ${invoice.invoiceNumber}.`
          : `Issued standalone payment receipt ${receiptNumber} of ${roundedAmount} ${currency} for ${clientName}.`,
      });
      pushToast({
        title: invoice ? 'Payment recorded' : 'Payment receipt created',
        description: `${receiptNumber}${invoice ? ` · ${invoice.invoiceNumber} updated` : ''}`,
        variant: 'success',
      });
      return createdPayment;
    },
    [
      authMode,
      requireCloudUid,
      dataset.clients,
      dataset.payments,
      dataset.invoices,
      updateSandboxDataset,
      appendActivityLog,
      pushToast,
    ]
  );

  const editPayment = useCallback(
    async (
      paymentId: string,
      patch: Partial<Pick<Payment, 'amount' | 'paymentDate' | 'method' | 'referenceNumber' | 'notes'>>
    ) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to edit payments.');
      }
      const existingPay = dataset.payments.find((p) => p.id === paymentId);
      if (!existingPay) {
        throw new Error('Payment record could not be found.');
      }
      const invoice = existingPay.invoiceId
        ? dataset.invoices.find((i) => i.id === existingPay.invoiceId)
        : undefined;
      if (existingPay.invoiceId && !invoice) {
        throw new Error('The linked invoice could not be found.');
      }
      if (invoice?.status === 'Cancelled') {
        pushToast({ title: 'Cancelled invoice payments cannot be edited', variant: 'error' });
        throw new Error('Payments linked to a cancelled invoice cannot be edited.');
      }

      const updatedAmount = patch.amount !== undefined ? Number(patch.amount) : existingPay.amount;
      if (!Number.isFinite(updatedAmount) || updatedAmount <= 0) {
        pushToast({ title: 'Amount must be greater than zero', variant: 'error' });
        throw new Error('Amount must be greater than zero.');
      }

      let newPaid = 0;
      let newOutstanding = 0;
      let newStatus: InvoiceStatus = 'Sent';
      if (invoice) {
        const otherPaid = roundCurrency(
          dataset.payments
            .filter((p) => p.invoiceId === invoice.id && p.id !== paymentId)
            .reduce((acc, p) => acc + p.amount, 0),
          invoice.currency
        );
        newPaid = roundCurrency(otherPaid + updatedAmount, invoice.currency);
        if (newPaid > invoice.grandTotal + 0.009) {
          pushToast({ title: 'Total payments cannot exceed invoice total', variant: 'error' });
          throw new Error('Total payments cannot exceed invoice total.');
        }
        newOutstanding = roundCurrency(Math.max(0, invoice.grandTotal - newPaid), invoice.currency);
        newStatus = computeInvoiceStatus({
          currentStatus: 'Sent',
          grandTotal: invoice.grandTotal,
          amountPaid: newPaid,
          dueDate: invoice.dueDate,
          currency: invoice.currency,
        });
      }

      const linkedTransactions = dataset.transactions.filter((t) => t.paymentId === paymentId);

      if (authMode === 'cloud') {
        requireCloudUid();
        const syncedInvoice = await editPaymentAtomicFirestore({
          paymentId,
          patch: { ...patch, amount: updatedAmount },
          linkedTransactions,
        });
        const appliedUpdate =
          syncedInvoice ??
          (invoice
            ? {
                invoiceId: invoice.id,
                amountPaid: newPaid,
                outstandingBalance: newOutstanding,
                status: newStatus,
              }
            : undefined);
        setDataset((prev) => ({
          ...prev,
          payments: prev.payments.map((p) =>
            p.id === paymentId ? { ...p, ...patch, amount: updatedAmount } : p
          ),
          transactions: prev.transactions.map((t) =>
            t.paymentId === paymentId
              ? {
                  ...t,
                  amount: updatedAmount,
                  date: patch.paymentDate || t.date,
                  method: patch.method || t.method,
                  notes: patch.notes ?? t.notes,
                }
              : t
          ),
          invoices: appliedUpdate
            ? prev.invoices.map((i) =>
                i.id === appliedUpdate.invoiceId
                  ? {
                      ...i,
                      amountPaid: appliedUpdate.amountPaid,
                      outstandingBalance: appliedUpdate.outstandingBalance,
                      status: appliedUpdate.status,
                    }
                  : i
              )
            : prev.invoices,
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          payments: prev.payments.map((p) =>
            p.id === paymentId ? { ...p, ...patch, amount: updatedAmount } : p
          ),
          transactions: prev.transactions.map((t) =>
            t.paymentId === paymentId
              ? {
                  ...t,
                  amount: updatedAmount,
                  date: patch.paymentDate || t.date,
                  method: patch.method || t.method,
                  notes: patch.notes ?? t.notes,
                }
              : t
          ),
          invoices: invoice
            ? prev.invoices.map((i) =>
                i.id === invoice.id
                  ? {
                      ...i,
                      amountPaid: newPaid,
                      outstandingBalance: newOutstanding,
                      status: newStatus,
                    }
                  : i
              )
            : prev.invoices,
        }));
        if (!applied) return;
      }
      pushToast({ title: 'Payment updated', variant: 'success' });
    },
    [
      authMode,
      requireCloudUid,
      dataset.payments,
      dataset.invoices,
      dataset.transactions,
      updateSandboxDataset,
      pushToast,
    ]
  );

  const deletePayment = useCallback(
    async (paymentId: string) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to delete payments.');
      }
      const existingPay = dataset.payments.find((p) => p.id === paymentId);
      if (!existingPay) {
        throw new Error('Payment record could not be found.');
      }
      const invoice = existingPay.invoiceId
        ? dataset.invoices.find((i) => i.id === existingPay.invoiceId)
        : undefined;
      if (invoice?.status === 'Cancelled') {
        pushToast({
          title: 'Cannot delete payment on cancelled invoice',
          description: 'Payments attached to cancelled invoices are locked.',
          variant: 'error',
        });
        throw new Error('Payments linked to a cancelled invoice cannot be deleted.');
      }

      const linkedTransactionIds = dataset.transactions
        .filter((t) => t.paymentId === paymentId)
        .map((t) => t.id);

      let fallbackInvoiceUpdate:
        | {
            invoiceId: string;
            amountPaid: number;
            outstandingBalance: number;
            status: InvoiceStatus;
          }
        | undefined;

      if (invoice) {
        const remainingPaid = roundCurrency(
          Math.max(
            0,
            dataset.payments
              .filter((p) => p.invoiceId === invoice.id && p.id !== paymentId)
              .reduce((acc, p) => acc + p.amount, 0)
          ),
          invoice.currency
        );
        const remainingOutstanding = roundCurrency(
          Math.max(0, invoice.grandTotal - remainingPaid),
          invoice.currency
        );
        const revertedStatus: InvoiceStatus =
          invoice.status === 'Draft'
            ? 'Draft'
            : computeInvoiceStatus({
                currentStatus: 'Sent',
                grandTotal: invoice.grandTotal,
                amountPaid: remainingPaid,
                dueDate: invoice.dueDate,
                currency: invoice.currency,
              });
        fallbackInvoiceUpdate = {
          invoiceId: invoice.id,
          amountPaid: remainingPaid,
          outstandingBalance: remainingOutstanding,
          status: revertedStatus,
        };
      }

      if (authMode === 'cloud') {
        requireCloudUid();
        const syncedInvoice = await deletePaymentAtomicFirestore({
          paymentId,
          linkedTransactionIds,
        });
        const appliedUpdate = syncedInvoice ?? fallbackInvoiceUpdate;
        setDataset((prev) => ({
          ...prev,
          payments: prev.payments.filter((p) => p.id !== paymentId),
          transactions: prev.transactions.filter((t) => t.paymentId !== paymentId),
          invoices: appliedUpdate
            ? prev.invoices.map((i) =>
                i.id === appliedUpdate.invoiceId
                  ? {
                      ...i,
                      amountPaid: appliedUpdate.amountPaid,
                      outstandingBalance: appliedUpdate.outstandingBalance,
                      status: appliedUpdate.status,
                    }
                  : i
              )
            : prev.invoices,
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          payments: prev.payments.filter((p) => p.id !== paymentId),
          transactions: prev.transactions.filter((t) => t.paymentId !== paymentId),
          invoices: fallbackInvoiceUpdate
            ? prev.invoices.map((i) =>
                i.id === fallbackInvoiceUpdate.invoiceId
                  ? {
                      ...i,
                      amountPaid: fallbackInvoiceUpdate.amountPaid,
                      outstandingBalance: fallbackInvoiceUpdate.outstandingBalance,
                      status: fallbackInvoiceUpdate.status,
                    }
                  : i
              )
            : prev.invoices,
        }));
        if (!applied) return;
      }

      await appendActivityLog({
        action: 'PAYMENT_DELETED',
        entityType: 'payment',
        entityId: paymentId,
        entityLabel: existingPay.receiptNumber || existingPay.invoiceNumber || 'Payment',
        summary: existingPay.invoiceNumber
          ? `Deleted payment ${existingPay.receiptNumber || paymentId} (${existingPay.amount} ${existingPay.currency}) from ${existingPay.invoiceNumber}.`
          : `Deleted standalone receipt ${existingPay.receiptNumber || paymentId} (${existingPay.amount} ${existingPay.currency}).`,
      });
      pushToast({
        title: 'Payment deleted',
        description: existingPay.invoiceNumber
          ? `${existingPay.invoiceNumber} balance updated`
          : undefined,
        variant: 'info',
      });
    },
    [
      authMode,
      requireCloudUid,
      dataset.payments,
      dataset.invoices,
      dataset.transactions,
      updateSandboxDataset,
      appendActivityLog,
      pushToast,
    ]
  );

  // --- UPI PAYMENT QR REQUESTS ---
  const createUpiPaymentRequest = useCallback(
    async (
      input: Omit<
        UpiPaymentRequest,
        | 'paymentId'
        | 'userId'
        | 'createdAt'
        | 'updatedAt'
        | 'paymentStatus'
        | 'transactionReference'
        | 'linkedPaymentId'
      >
    ): Promise<{ request: UpiPaymentRequest; duplicate: boolean }> => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save UPI payment requests.');
      }
      const cleanUpiId = input.upiId.trim();
      const cleanAmount = Math.round(Number(input.amount) * 100) / 100;
      const cleanInvoiceId = input.invoiceId || '';

      const existing = (dataset.upiPaymentRequests ?? []).find(
        (r) =>
          r.paymentStatus === 'Awaiting payment' &&
          r.invoiceId === cleanInvoiceId &&
          r.upiId.toLowerCase() === cleanUpiId.toLowerCase() &&
          Math.abs(r.amount - cleanAmount) < 0.009
      );
      if (existing) {
        return { request: existing, duplicate: true };
      }

      const paymentId = sanitizeDocId(generateId('upiqr'), 'upiqr');
      const now = new Date().toISOString();

      if (authMode === 'cloud') {
        const targetUid = requireCloudUid();
        const created = await createUpiPaymentRequestFirestore(targetUid, {
          ...input,
          paymentId,
          userId: targetUid,
          invoiceId: cleanInvoiceId,
          upiId: cleanUpiId,
          amount: cleanAmount,
          currency: 'INR',
        });
        setDataset((prev) => ({
          ...prev,
          upiPaymentRequests: [
            created,
            ...(prev.upiPaymentRequests ?? []).filter((r) => r.paymentId !== created.paymentId),
          ],
        }));
        pushToast({
          title: 'QR payment request saved',
          description: `Status: Awaiting payment · ${created.invoiceNumber || `₹${created.amount}`}`,
          variant: 'success',
        });
        return { request: created, duplicate: false };
      }

      const sandboxReq: UpiPaymentRequest = {
        paymentId,
        userId: activeOwnerId,
        invoiceId: cleanInvoiceId,
        invoiceNumber: input.invoiceNumber || '',
        customerName: input.customerName || '',
        upiId: cleanUpiId,
        payeeName: input.payeeName.trim(),
        amount: cleanAmount,
        currency: 'INR',
        paymentDescription: (input.paymentDescription || '').trim().slice(0, 120),
        paymentStatus: 'Awaiting payment',
        transactionReference: '',
        linkedPaymentId: '',
        createdAt: now,
        updatedAt: now,
      };
      updateSandboxDataset((prev) => ({
        ...prev,
        upiPaymentRequests: [sandboxReq, ...(prev.upiPaymentRequests ?? [])],
      }));
      pushToast({
        title: 'QR payment request saved',
        description: `Status: Awaiting payment · ${sandboxReq.invoiceNumber || `₹${sandboxReq.amount}`}`,
        variant: 'success',
      });
      return { request: sandboxReq, duplicate: false };
    },
    [authMode, requireCloudUid, activeOwnerId, dataset.upiPaymentRequests, updateSandboxDataset, pushToast]
  );

  const verifyAndRecordUpiPaymentRequest = useCallback(
    async (
      paymentId: string,
      confirmation: { transactionReference: string; paymentDate: string; notes?: string }
    ): Promise<Payment> => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to verify payments.');
      }
      const req = (dataset.upiPaymentRequests ?? []).find((r) => r.paymentId === paymentId);
      if (!req) {
        throw new Error('UPI payment request could not be found.');
      }
      if (req.paymentStatus !== 'Awaiting payment') {
        throw new Error(`This request is already marked as ${req.paymentStatus}.`);
      }
      const safeRef = confirmation.transactionReference.trim().slice(0, 120);
      if (safeRef.length < 4) {
        throw new Error('Enter a valid UPI transaction reference (UTR/RRN, at least 4 characters).');
      }

      const linkedInv = req.invoiceId
        ? dataset.invoices.find((i) => i.id === req.invoiceId)
        : undefined;
      if (req.invoiceId && !linkedInv) {
        throw new Error('The linked invoice could not be found.');
      }
      const fallbackClient =
        linkedInv
          ? dataset.clients.find((c) => c.id === linkedInv.clientId)
          : dataset.clients.find(
              (c) =>
                c.company?.toLowerCase() === req.customerName.toLowerCase() ||
                c.name.toLowerCase() === req.customerName.toLowerCase()
            ) || dataset.clients[0];

      if (!linkedInv && !fallbackClient) {
        throw new Error('Add a client before recording a standalone verified UPI payment.');
      }

      const { paymentId: deterministicPayId, transactionId: deterministicTxId } =
        deriveDeterministicUpiPaymentIds(paymentId);
      const existingByDeterministicId = dataset.payments.find(
        (p) => p.id === deterministicPayId
      );

      if (linkedInv && !existingByDeterministicId) {
        if (linkedInv.status === 'Cancelled' || linkedInv.status === 'Draft') {
          throw new Error(`Cannot record payment on ${linkedInv.status} invoice.`);
        }
        if (req.amount > linkedInv.outstandingBalance + 0.009) {
          throw new Error('Payment exceeds outstanding balance.');
        }
        const dupRef = dataset.payments.some(
          (p) =>
            p.id !== deterministicPayId &&
            p.invoiceId === linkedInv.id &&
            p.referenceNumber?.trim().toLowerCase() === safeRef.toLowerCase()
        );
        if (dupRef) {
          throw new Error('Duplicate payment reference for this invoice.');
        }
      }

      const now = new Date().toISOString();
      const targetOwnerId = authMode === 'cloud' ? requireCloudUid() : 'sandbox';
      const currency = linkedInv?.currency || 'INR';
      const clientId = linkedInv ? linkedInv.clientId : fallbackClient!.id;
      const clientName = linkedInv
        ? formatClientPrimaryLabel(linkedInv.clientSnapshot)
        : req.customerName || formatClientPrimaryLabel(fallbackClient!);
      const roundedAmount = roundCurrency(req.amount, currency);
      const receiptNumber =
        existingByDeterministicId?.receiptNumber || computeNextReceiptNumber(dataset.payments);
      const paymentDate = confirmation.paymentDate || toLocalIsoDate();
      const paymentNotes =
        confirmation.notes?.trim() ||
        `Verified UPI QR payment (${req.upiId})${req.paymentDescription ? ` · ${req.paymentDescription}` : ''}`;

      const candidatePayment: Payment = existingByDeterministicId ?? {
        id: deterministicPayId,
        ownerId: targetOwnerId,
        receiptNumber,
        invoiceId: linkedInv ? linkedInv.id : '',
        invoiceNumber: linkedInv ? linkedInv.invoiceNumber : '',
        clientId,
        clientName,
        amount: roundedAmount,
        currency,
        paymentDate,
        method: 'UPI',
        referenceNumber: safeRef,
        notes: paymentNotes,
        createdAt: now,
      };

      const candidateTx: Transaction = {
        id: deterministicTxId,
        ownerId: targetOwnerId,
        date: paymentDate,
        description: linkedInv
          ? `Payment for ${linkedInv.invoiceNumber} (${clientName})`
          : `Payment receipt ${receiptNumber} (${clientName})`,
        clientId,
        clientName,
        invoiceId: linkedInv ? linkedInv.id : '',
        invoiceNumber: linkedInv ? linkedInv.invoiceNumber : '',
        paymentId: deterministicPayId,
        type: 'Income',
        amount: roundedAmount,
        currency,
        method: 'UPI',
        notes: safeRef || paymentNotes || receiptNumber,
        createdAt: now,
      };

      if (authMode === 'cloud') {
        // Atomic single-transaction commit: payment + transaction + invoice balance + UPI request status
        // succeed or fail together, and retrying after any transient error converges without duplicates.
        const result = await markUpiPaymentRequestPaidAtomicFirestore({
          uid: targetOwnerId,
          upiRequestId: paymentId,
          transactionReference: safeRef,
          payment: candidatePayment,
          transaction: candidateTx,
        });

        setDataset((prev) => ({
          ...prev,
          payments: prev.payments.some((p) => p.id === result.payment.id)
            ? prev.payments
            : [result.payment, ...prev.payments],
          transactions:
            result.transaction && !prev.transactions.some((t) => t.id === result.transaction!.id)
              ? [result.transaction, ...prev.transactions]
              : prev.transactions,
          invoices: result.invoiceUpdate
            ? prev.invoices.map((i) =>
                i.id === result.invoiceUpdate!.invoiceId
                  ? {
                      ...i,
                      amountPaid: result.invoiceUpdate!.amountPaid,
                      outstandingBalance: result.invoiceUpdate!.outstandingBalance,
                      status: result.invoiceUpdate!.status,
                    }
                  : i
              )
            : prev.invoices,
          upiPaymentRequests: (prev.upiPaymentRequests ?? []).map((r) =>
            r.paymentId === paymentId
              ? {
                  ...r,
                  paymentStatus: 'Paid',
                  transactionReference: safeRef,
                  linkedPaymentId: result.paymentId,
                  updatedAt: now,
                }
              : r
          ),
        }));

        if (result.alreadyPaid) {
          pushToast({
            title: 'Already verified',
            description: `Payment ${result.payment.receiptNumber || result.paymentId} was already recorded for this request.`,
            variant: 'info',
          });
        } else if (result.recoveredExistingPayment) {
          pushToast({
            title: 'UPI request reconciled',
            description: `Linked existing payment ${result.payment.receiptNumber || result.paymentId} without creating a duplicate.`,
            variant: 'success',
          });
        } else {
          await appendActivityLog({
            action: 'PAYMENT_RECORDED',
            entityType: 'payment',
            entityId: result.payment.id,
            entityLabel: linkedInv ? linkedInv.invoiceNumber : receiptNumber,
            summary: linkedInv
              ? `Verified UPI payment ${receiptNumber} of ${roundedAmount} ${currency} on ${linkedInv.invoiceNumber}.`
              : `Verified standalone UPI payment ${receiptNumber} of ${roundedAmount} ${currency} for ${clientName}.`,
          });
          pushToast({
            title: linkedInv ? 'Payment recorded' : 'Payment receipt created',
            description: `${receiptNumber}${linkedInv ? ` · ${linkedInv.invoiceNumber} updated` : ''}`,
            variant: 'success',
          });
        }

        return result.payment;
      }

      // Sandbox mode: deterministic IDs guarantee retries never double-record.
      const invoiceUpdate =
        linkedInv && !existingByDeterministicId
          ? (() => {
              const newPaid = roundCurrency(linkedInv.amountPaid + roundedAmount, linkedInv.currency);
              const newOutstanding = roundCurrency(
                Math.max(0, linkedInv.grandTotal - newPaid),
                linkedInv.currency
              );
              const newStatus = computeInvoiceStatus({
                currentStatus: linkedInv.status === 'Draft' ? 'Sent' : linkedInv.status,
                grandTotal: linkedInv.grandTotal,
                amountPaid: newPaid,
                dueDate: linkedInv.dueDate,
                currency: linkedInv.currency,
              });
              return {
                amountPaid: newPaid,
                outstandingBalance: newOutstanding,
                status: newStatus,
              };
            })()
          : undefined;

      updateSandboxDataset((prev) => {
        const alreadyHasPayment = prev.payments.some((p) => p.id === deterministicPayId);
        return {
          ...prev,
          payments: alreadyHasPayment ? prev.payments : [candidatePayment, ...prev.payments],
          transactions:
            alreadyHasPayment || prev.transactions.some((t) => t.id === deterministicTxId)
              ? prev.transactions
              : [candidateTx, ...prev.transactions],
          invoices:
            !alreadyHasPayment && linkedInv && invoiceUpdate
              ? prev.invoices.map((i) =>
                  i.id === linkedInv.id ? { ...i, ...invoiceUpdate } : i
                )
              : prev.invoices,
          upiPaymentRequests: (prev.upiPaymentRequests ?? []).map((r) =>
            r.paymentId === paymentId
              ? {
                  ...r,
                  paymentStatus: 'Paid',
                  transactionReference: safeRef,
                  linkedPaymentId: deterministicPayId,
                  updatedAt: now,
                }
              : r
          ),
        };
      });

      pushToast({
        title: existingByDeterministicId ? 'UPI request reconciled' : 'Payment recorded',
        description: `${candidatePayment.receiptNumber}${linkedInv ? ` · ${linkedInv.invoiceNumber} updated` : ''}`,
        variant: 'success',
      });
      return candidatePayment;
    },
    [
      authMode,
      requireCloudUid,
      dataset.upiPaymentRequests,
      dataset.invoices,
      dataset.clients,
      dataset.payments,
      appendActivityLog,
      pushToast,
      updateSandboxDataset,
    ]
  );

  const cancelUpiPaymentRequest = useCallback(
    async (paymentId: string) => {
      if (authMode === 'guest') return;
      const now = new Date().toISOString();
      if (authMode === 'cloud') {
        const targetUid = requireCloudUid();
        await cancelUpiPaymentRequestFirestore(targetUid, paymentId);
        setDataset((prev) => ({
          ...prev,
          upiPaymentRequests: (prev.upiPaymentRequests ?? []).map((r) =>
            r.paymentId === paymentId ? { ...r, paymentStatus: 'Cancelled', updatedAt: now } : r
          ),
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          upiPaymentRequests: (prev.upiPaymentRequests ?? []).map((r) =>
            r.paymentId === paymentId ? { ...r, paymentStatus: 'Cancelled', updatedAt: now } : r
          ),
        }));
      }
      pushToast({ title: 'QR request cancelled', variant: 'info' });
    },
    [authMode, requireCloudUid, updateSandboxDataset, pushToast]
  );

  const deleteUpiPaymentRequest = useCallback(
    async (paymentId: string) => {
      if (authMode === 'guest') return;
      if (authMode === 'cloud') {
        const targetUid = requireCloudUid();
        await deleteUpiPaymentRequestFirestore(targetUid, paymentId);
        setDataset((prev) => ({
          ...prev,
          upiPaymentRequests: (prev.upiPaymentRequests ?? []).filter(
            (r) => r.paymentId !== paymentId
          ),
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          upiPaymentRequests: (prev.upiPaymentRequests ?? []).filter(
            (r) => r.paymentId !== paymentId
          ),
        }));
      }
      pushToast({ title: 'QR request deleted', variant: 'info' });
    },
    [authMode, requireCloudUid, updateSandboxDataset, pushToast]
  );

  const saveTransaction = useCallback(
    async (input: Omit<Transaction, 'id' | 'ownerId'> & { id?: string }) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to save changes.');
      }
      const targetOwnerId = authMode === 'cloud' ? requireCloudUid() : 'sandbox_user';
      const id = sanitizeDocId(input.id || generateId('tx'), 'tx');
      const isEdit = Boolean(
        input.id && dataset.transactions.some((t) => t.id === input.id || t.id === id)
      );
      const now = new Date().toISOString();
      const payload: Transaction = {
        ...input,
        id,
        ownerId: targetOwnerId,
        amount: roundCurrency(Number(input.amount) || 0, input.currency),
        updatedAt: now,
        ...(isEdit ? {} : { createdAt: now }),
      };

      if (authMode === 'cloud') {
        await saveTransactionFirestore(targetOwnerId, payload, isEdit);
        setDataset((prev) => ({
          ...prev,
          transactions: isEdit
            ? prev.transactions.map((t) => (t.id === id ? payload : t))
            : [payload, ...prev.transactions],
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          transactions: isEdit
            ? prev.transactions.map((t) => (t.id === id ? payload : t))
            : [payload, ...prev.transactions],
        }));
        if (!applied) return;
      }
      pushToast({
        title: isEdit ? 'Transaction updated' : 'Transaction added',
        variant: 'success',
      });
    },
    [authMode, requireCloudUid, dataset.transactions, updateSandboxDataset, pushToast]
  );

  const deleteTransaction = useCallback(
    async (txId: string) => {
      if (authMode === 'guest') {
        throw new Error('Sign in or start Demo Mode to delete transactions.');
      }
      const target = dataset.transactions.find((t) => t.id === txId);
      if (!target) {
        throw new Error('Transaction record could not be found.');
      }
      if (target.paymentId) {
        pushToast({
          title: 'Linked payment transaction',
          description: 'Edit the payment record instead to keep invoice balances synchronized.',
          variant: 'warning',
        });
        throw new Error('Edit the linked payment record instead to keep balances synchronized.');
      }
      if (authMode === 'cloud') {
        requireCloudUid();
        await deleteTransactionFirestore(txId);
        setDataset((prev) => ({
          ...prev,
          transactions: prev.transactions.filter((t) => t.id !== txId),
        }));
      } else {
        const applied = updateSandboxDataset((prev) => ({
          ...prev,
          transactions: prev.transactions.filter((t) => t.id !== txId),
        }));
        if (!applied) return;
      }
      pushToast({ title: 'Transaction removed', variant: 'info' });
    },
    [authMode, requireCloudUid, dataset.transactions, updateSandboxDataset, pushToast]
  );

  // --- NOTIFICATIONS ---
  const markNotificationRead = useCallback(
    async (id: string) => {
      if (authMode === 'cloud' && cloudUser) {
        await markNotificationReadFirestore(id);
        setDataset((prev) => ({
          ...prev,
          notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        }));
      }
    },
    [authMode, cloudUser, updateSandboxDataset]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (authMode === 'cloud' && cloudUser) {
      const unreadIds = dataset.notifications.filter((n) => !n.read).map((n) => n.id);
      await markAllNotificationsReadFirestore(unreadIds);
      setDataset((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => ({ ...n, read: true })),
      }));
    } else {
      updateSandboxDataset((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => ({ ...n, read: true })),
      }));
    }
  }, [authMode, cloudUser, dataset.notifications, updateSandboxDataset]);

  const activeUserName =
    authMode === 'cloud'
      ? cloudDisplayNameOverride || cloudUser?.displayName || cloudUser?.email?.split('@')[0] || 'Account'
      : dataset.businessProfile.businessName || 'My Studio';
  const activeUserEmail =
    authMode === 'cloud'
      ? cloudUser?.email || ''
      : dataset.businessProfile.email || '';
  const activeUserPhoto = authMode === 'cloud' ? cloudUser?.photoURL || '' : '';

  return (
    <AppDataContext.Provider
      value={{
        authMode,
        authReady,
        loadingData,
        refreshingDashboard,
        refreshWorkspaceData,
        cloudUser,
        isNewUserSession,
        showLandingForSignedIn,
        setShowLandingForSignedIn,
        activeUserName,
        activeUserEmail,
        activeUserPhoto,
        businessProfile: dataset.businessProfile,
        settings: dataset.settings,
        clients: dataset.clients,
        invoices: dataset.invoices,
        payments: dataset.payments,
        upiPaymentRequests: dataset.upiPaymentRequests ?? [],
        transactions: dataset.transactions,
        notifications: dataset.notifications,
        activityLogs: dataset.activityLogs,
        toasts,
        dismissToast,
        pushToast,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        enterSandboxMode,
        resetSandboxData,
        resetAllData,
        logout,
        deleteAccount,
        updateBusinessProfile,
        updateSettings,
        updateUserDisplayName,
        saveClient,
        importClients,
        archiveClient,
        deleteClient,
        saveInvoice,
        importInvoices,
        updateInvoiceStatus,
        updateInvoiceTemplate,
        updateInvoiceAppearance,
        duplicateInvoice,
        convertQuoteToInvoice,
        deleteDraftInvoice,
        recordPayment,
        editPayment,
        deletePayment,
        createUpiPaymentRequest,
        verifyAndRecordUpiPaymentRequest,
        cancelUpiPaymentRequest,
        deleteUpiPaymentRequest,
        saveTransaction,
        deleteTransaction,
        markNotificationRead,
        markAllNotificationsRead,
      }}
    >
      {children}
    </AppDataContext.Provider>
  );
};

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used within AppDataProvider');
  return ctx;
}
