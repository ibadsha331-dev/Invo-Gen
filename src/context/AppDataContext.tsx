import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  generateId,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import { clearSandboxState, loadSandboxState, saveSandboxState } from '../lib/sandboxDb';
import { createSeedWorkspace, type WorkspaceDataset } from '../lib/seedData';
import {
  calculateInvoiceTotals,
  computeInvoiceStatus,
  computeNextInvoiceNumber,
  computeNextQuoteNumber,
  computeNextReceiptNumber,
  isInvoiceTaxEnabled,
  isQuoteDocument,
  normalizeItemsWithTotals,
  roundCurrency,
} from '../lib/finance';
import { INVOICE_THEME_PRESETS, cleanColorThemeForStorage } from '../lib/invoiceColors';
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
} from '../types/models';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'error' | 'info' | 'warning';
}

export type AuthMode = 'guest' | 'firebase' | 'sandbox';

interface AppDataContextValue {
  authMode: AuthMode;
  authReady: boolean;
  loadingData: boolean;
  refreshingDashboard: boolean;
  refreshWorkspaceData: (options?: { showSkeleton?: boolean }) => Promise<void>;
  firebaseUser: User | null;
  activeUserName: string;
  activeUserEmail: string;
  activeUserPhoto: string;
  businessProfile: BusinessProfile;
  settings: ApplicationSettings;
  clients: Client[];
  invoices: Invoice[];
  payments: Payment[];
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
  changePassword: (newPassword: string) => Promise<void>;
  enterSandboxMode: () => Promise<void>;
  resetSandboxData: () => Promise<void>;
  loadSampleDataIntoFirebase: () => Promise<void>;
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
  ) => Promise<{ imported: number; skipped: number; clientsCreated: number }>;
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
  editPayment: (paymentId: string, patch: Partial<Pick<Payment, 'amount' | 'paymentDate' | 'method' | 'referenceNumber' | 'notes'>>) => Promise<void>;
  saveTransaction: (tx: Omit<Transaction, 'id' | 'ownerId'> & { id?: string }) => Promise<void>;
  deleteTransaction: (txId: string) => Promise<void>;

  // Notifications
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

function cleanObj<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function toIsoDate(ts: unknown): string | undefined {
  if (!ts) return undefined;
  if (typeof ts === 'string') return ts;
  if (typeof (ts as Timestamp).toDate === 'function') {
    return (ts as Timestamp).toDate().toISOString();
  }
  return undefined;
}

const DEFAULT_SEED = createSeedWorkspace('sandbox_user');

export const AppDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authMode, setAuthMode] = useState<AuthMode>('guest');
  const [authReady, setAuthReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [refreshingDashboard, setRefreshingDashboard] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);

  const [dataset, setDataset] = useState<WorkspaceDataset>(DEFAULT_SEED);
  const [invoiceItemsMap, setInvoiceItemsMap] = useState<Record<string, InvoiceItem[]>>({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const sandboxInitialized = useRef(false);
  const refreshTokenRef = useRef(0);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.filter((t) => t.title !== toast.title), { ...toast, id }].slice(-2));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Apply theme class to document root
  useEffect(() => {
    const html = document.documentElement;
    if (dataset.settings.theme === 'light') {
      html.classList.remove('dark');
    } else {
      html.classList.add('dark');
    }
  }, [dataset.settings.theme]);

  // Boot Firestore connection check
  useEffect(() => {
    void testConnection();
  }, []);

  // Persist Sandbox dataset in IndexedDB whenever mutated in sandbox mode
  const persistSandbox = useCallback((next: WorkspaceDataset) => {
    setDataset(next);
    void saveSandboxState(next);
  }, []);

  const updateSandboxDataset = useCallback(
    (updater: (prev: WorkspaceDataset) => WorkspaceDataset) => {
      setDataset((prev) => {
        const next = updater(prev);
        void saveSandboxState(next);
        return next;
      });
    },
    []
  );

  const enterSandboxMode = useCallback(async () => {
    setLoadingData(true);
    const stored = await loadSandboxState<WorkspaceDataset>();
    if (
      stored &&
      stored.businessProfile &&
      stored.settings &&
      stored.businessProfile.businessName !== 'Aarav Mehta Studio'
    ) {
      setDataset({
        ...stored,
        settings: {
          ...DEFAULT_SEED.settings,
          ...stored.settings,
          quotePrefix: stored.settings.quotePrefix || 'QT',
          nextQuoteNumber: stored.settings.nextQuoteNumber ?? 1001,
          theme: stored.settings.theme === 'dark' ? 'dark' : 'light',
          defaultTaxEnabled: stored.settings.defaultTaxEnabled ?? false,
          defaultTaxLabel: stored.settings.defaultTaxLabel || 'GST',
          upiQrMode: stored.settings.upiQrMode || 'dynamic',
          upiInstructions: stored.settings.upiInstructions || '',
          customThemes: stored.settings.customThemes || [],
        },
      });
    } else {
      const seed = createSeedWorkspace('sandbox_user');
      setDataset(seed);
      await saveSandboxState(seed);
    }
    try {
      window.localStorage.setItem('invogen_sandbox_active', '1');
    } catch {
      // Ignore storage restriction
    }
    setAuthMode('sandbox');
    setLoadingData(false);
  }, []);

  // Auth listener + ?autostart=1 or persisted local workspace session
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const autoStart = params.get('autostart') === '1';
    let hasActiveSandbox = false;
    try {
      hasActiveSandbox = window.localStorage.getItem('invogen_sandbox_active') === '1';
    } catch {
      hasActiveSandbox = false;
    }

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setAuthMode('firebase');
        setAuthReady(true);
      } else {
        if ((autoStart || hasActiveSandbox) && !sandboxInitialized.current) {
          sandboxInitialized.current = true;
          await enterSandboxMode();
        } else {
          setAuthMode((prev) => (prev === 'sandbox' ? 'sandbox' : 'guest'));
        }
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, [enterSandboxMode]);

  // Bootstrap new Firebase user profile & settings if absent
  const ensureFirebaseUserBootstrap = useCallback(async (user: User) => {
    if (!user.emailVerified) return;
    const uid = user.uid;
    try {
      const userRef = doc(db, 'users', uid);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) {
        await setDoc(userRef, {
          uid,
          displayName: user.displayName || user.email?.split('@')[0] || 'Freelancer',
          email: user.email || '',
          photoUrl: user.photoURL || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const bizRef = doc(db, 'business_profiles', uid);
      const bizSnap = await getDoc(bizRef);
      if (!bizSnap.exists()) {
        await setDoc(bizRef, {
          ownerId: uid,
          businessName: user.displayName ? `${user.displayName} Studio` : 'My Freelance Studio',
          email: user.email || '',
          phone: '',
          address: '',
          website: '',
          country: 'India',
          taxNumber: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const setRef = doc(db, 'application_settings', uid);
      const setSnap = await getDoc(setRef);
      if (!setSnap.exists()) {
        await setDoc(setRef, {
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
          bankDetails: '',
          upiEnabled: false,
          upiId: '',
          upiPayeeName: user.displayName ? `${user.displayName} Studio` : 'My Freelance Studio',
          upiQrMode: 'dynamic',
          upiStaticQrDataUrl: '',
          upiInstructions: '',
          paymentLink: '',
          defaultTemplate: 'minimal-editorial',
          defaultAccentColor: '',
          defaultColorTheme: INVOICE_THEME_PRESETS[0],
          customThemes: [],
          theme: 'light',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  }, []);

  // Firestore real-time subscriptions when authenticated
  useEffect(() => {
    if (authMode !== 'firebase' || !firebaseUser) return;
    const uid = firebaseUser.uid;
    setLoadingData(true);

    void ensureFirebaseUserBootstrap(firebaseUser);

    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'business_profiles', uid),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as BusinessProfile;
            setDataset((prev) => ({ ...prev, businessProfile: d }));
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `business_profiles/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'application_settings', uid),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as ApplicationSettings;
            setDataset((prev) => ({
              ...prev,
              settings: {
                ...DEFAULT_SEED.settings,
                ...d,
                quotePrefix: d.quotePrefix || 'QT',
                nextQuoteNumber: d.nextQuoteNumber ?? 1001,
                defaultTaxEnabled: d.defaultTaxEnabled ?? false,
                defaultTaxLabel: d.defaultTaxLabel || 'GST',
                upiQrMode: d.upiQrMode || 'dynamic',
                upiInstructions: d.upiInstructions || '',
                customThemes: Array.isArray(d.customThemes) ? d.customThemes : [],
                theme: d.theme === 'dark' ? 'dark' : 'light',
              },
            }));
          }
          setLoadingData(false);
        },
        (err) => handleFirestoreError(err, OperationType.GET, `application_settings/${uid}`)
      )
    );

    const watchCollection = <T extends { id: string }>(
      colName: string,
      key: keyof Pick<WorkspaceDataset, 'clients' | 'invoices' | 'payments' | 'transactions' | 'notifications' | 'activityLogs'>
    ) => {
      const q = query(collection(db, colName), where('ownerId', '==', uid));
      const u = onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              ...data,
              id: d.id,
              createdAt: toIsoDate(data.createdAt),
              updatedAt: toIsoDate(data.updatedAt),
            } as unknown as T;
          });
          setDataset((prev) => ({ ...prev, [key]: rows }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, colName)
      );
      unsubs.push(u);
    };

    watchCollection<Client>('clients', 'clients');
    watchCollection<Invoice>('invoices', 'invoices');
    watchCollection<Payment>('payments', 'payments');
    watchCollection<Transaction>('transactions', 'transactions');
    watchCollection<NotificationItem>('notifications', 'notifications');
    watchCollection<ActivityLog>('activity_logs', 'activityLogs');

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authMode, firebaseUser, ensureFirebaseUserBootstrap]);

  // Subscribe to line items per invoice subcollection (avoids needing Collection Group index exemptions)
  const invoiceIdsKey = useMemo(
    () => dataset.invoices.map((i) => i.id).sort().join(','),
    [dataset.invoices]
  );

  useEffect(() => {
    if (authMode !== 'firebase' || !firebaseUser || !invoiceIdsKey) {
      if (authMode === 'firebase') setInvoiceItemsMap({});
      return;
    }
    const ids = invoiceIdsKey.split(',').filter(Boolean);
    const itemUnsubs = ids.map((invId) =>
      onSnapshot(
        collection(db, 'invoices', invId, 'items'),
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ ...(d.data() as InvoiceItem), id: d.id }))
            .sort((a, b) => a.sortOrder - b.sortOrder);
          setInvoiceItemsMap((prev) => ({ ...prev, [invId]: rows }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `invoices/${invId}/items`)
      )
    );
    return () => {
      itemUnsubs.forEach((fn) => fn());
    };
  }, [authMode, firebaseUser, invoiceIdsKey]);

  // Merge Firestore invoice items into invoices seamlessly
  const mergedInvoices = useMemo(() => {
    if (authMode !== 'firebase') return dataset.invoices;
    return dataset.invoices.map((inv) => ({
      ...inv,
      items: invoiceItemsMap[inv.id] ?? inv.items ?? [],
    }));
  }, [authMode, dataset.invoices, invoiceItemsMap]);

  const activeOwnerId = authMode === 'firebase' && firebaseUser ? firebaseUser.uid : 'sandbox_user';

  const appendActivityLog = useCallback(
    async (entry: Omit<ActivityLog, 'id' | 'ownerId' | 'createdAt'>) => {
      const id = generateId('act');
      if (authMode === 'firebase' && firebaseUser) {
        try {
          await setDoc(doc(db, 'activity_logs', id), {
            ownerId: firebaseUser.uid,
            action: entry.action,
            entityType: entry.entityType,
            entityId: entry.entityId,
            entityLabel: entry.entityLabel || '',
            summary: entry.summary,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          console.warn('Activity log skipped:', err);
        }
      } else {
        setDataset((prev) => {
          const next = {
            ...prev,
            activityLogs: [
              { id, ownerId: 'sandbox_user', ...entry, createdAt: new Date().toISOString() },
              ...prev.activityLogs,
            ].slice(0, 60),
          };
          void saveSandboxState(next);
          return next;
        });
      }
    },
    [authMode, firebaseUser]
  );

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
          if (authMode === 'firebase' && firebaseUser) {
            const uid = firebaseUser.uid;
            const fetchList = async <T extends { id: string }>(colName: string): Promise<T[]> => {
              const snap = await getDocs(query(collection(db, colName), where('ownerId', '==', uid)));
              return snap.docs.map((d) => {
                const data = d.data() as Record<string, unknown>;
                return {
                  ...data,
                  id: d.id,
                  createdAt: toIsoDate(data.createdAt),
                  updatedAt: toIsoDate(data.updatedAt),
                } as unknown as T;
              });
            };

            const [
              bizSnap,
              setSnap,
              clientsRows,
              invoicesRows,
              paymentsRows,
              transactionsRows,
              notificationsRows,
              activityRows,
            ] = await Promise.all([
              getDoc(doc(db, 'business_profiles', uid)),
              getDoc(doc(db, 'application_settings', uid)),
              fetchList<Client>('clients'),
              fetchList<Invoice>('invoices'),
              fetchList<Payment>('payments'),
              fetchList<Transaction>('transactions'),
              fetchList<NotificationItem>('notifications'),
              fetchList<ActivityLog>('activity_logs'),
            ]);

            if (token !== refreshTokenRef.current) return;

            const itemPairs = await Promise.all(
              invoicesRows.map(async (inv) => {
                const itemSnap = await getDocs(collection(db, 'invoices', inv.id, 'items'));
                const items = itemSnap.docs
                  .map((d) => ({ ...(d.data() as InvoiceItem), id: d.id }))
                  .sort((a, b) => a.sortOrder - b.sortOrder);
                return [inv.id, items] as const;
              })
            );

            if (token !== refreshTokenRef.current) return;

            const nextItemsMap: Record<string, InvoiceItem[]> = {};
            for (const [id, items] of itemPairs) {
              nextItemsMap[id] = items;
            }
            setInvoiceItemsMap(nextItemsMap);

            setDataset((prev) => {
              const nextSettings = setSnap.exists()
                ? (() => {
                    const d = setSnap.data() as ApplicationSettings;
                    return {
                      ...DEFAULT_SEED.settings,
                      ...d,
                      quotePrefix: d.quotePrefix || 'QT',
                      nextQuoteNumber: d.nextQuoteNumber ?? 1001,
                      defaultTaxEnabled: d.defaultTaxEnabled ?? false,
                      defaultTaxLabel: d.defaultTaxLabel || 'GST',
                      upiQrMode: d.upiQrMode || 'dynamic',
                      upiInstructions: d.upiInstructions || '',
                      customThemes: Array.isArray(d.customThemes) ? d.customThemes : [],
                      theme: d.theme === 'dark' ? 'dark' : 'light',
                    } satisfies ApplicationSettings;
                  })()
                : prev.settings;

              return {
                businessProfile: bizSnap.exists()
                  ? (bizSnap.data() as BusinessProfile)
                  : prev.businessProfile,
                settings: nextSettings,
                clients: clientsRows,
                invoices: invoicesRows,
                payments: paymentsRows,
                transactions: transactionsRows,
                notifications: notificationsRows,
                activityLogs: activityRows,
              };
            });
          } else if (authMode === 'sandbox') {
            // Preserve latest in-memory mutations and flush safely to IndexedDB
            await new Promise<void>((resolve) => window.setTimeout(resolve, showSkeleton ? 170 : 0));
            if (token !== refreshTokenRef.current) return;
            setDataset((prev) => {
              void saveSandboxState(prev);
              return { ...prev };
            });
          }
        } catch (err) {
          console.warn('Workspace refresh failed:', err);
        } finally {
          if (token === refreshTokenRef.current && showSkeleton) {
            setRefreshingDashboard(false);
          }
          refreshInFlightRef.current = null;
        }
      })();

      refreshInFlightRef.current = run;
      return run;
    },
    [authMode, firebaseUser]
  );

  // --- AUTH ACTIONS ---
  const signInWithGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    await ensureFirebaseUserBootstrap(cred.user);
    setAuthMode('firebase');
    pushToast({ title: 'Signed in with Google', description: cred.user.email || undefined, variant: 'success' });
  }, [ensureFirebaseUserBootstrap, pushToast]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      if (!cred.user.emailVerified) {
        await sendEmailVerification(cred.user);
        pushToast({
          title: 'Email verification required',
          description: 'A verification link has been sent to your email address. Verify before writing data.',
          variant: 'warning',
        });
      } else {
        await ensureFirebaseUserBootstrap(cred.user);
        pushToast({ title: 'Welcome back', description: cred.user.email || undefined, variant: 'success' });
      }
      setAuthMode('firebase');
    },
    [ensureFirebaseUserBootstrap, pushToast]
  );

  const signUpWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: name });
      await sendEmailVerification(cred.user);
      setAuthMode('firebase');
      pushToast({
        title: 'Account created',
        description: 'Verification email sent. Please verify your email to unlock cloud writes.',
        variant: 'info',
      });
    },
    [pushToast]
  );

  const sendPasswordReset = useCallback(
    async (email: string) => {
      await sendPasswordResetEmail(auth, email);
      pushToast({ title: 'Reset link sent', description: `Check ${email} for instructions.`, variant: 'success' });
    },
    [pushToast]
  );

  const changePassword = useCallback(
    async (newPassword: string) => {
      if (!auth.currentUser) throw new Error('Password changes require an authenticated account.');
      await updatePassword(auth.currentUser, newPassword);
      pushToast({ title: 'Password updated', variant: 'success' });
    },
    [pushToast]
  );

  const logout = useCallback(async () => {
    if (authMode === 'firebase') {
      await signOut(auth);
    }
    try {
      window.localStorage.removeItem('invogen_sandbox_active');
    } catch {
      // Ignore storage restriction
    }
    setAuthMode('guest');
    pushToast({ title: 'Signed out', variant: 'info' });
  }, [authMode, pushToast]);

  const deleteAccount = useCallback(async () => {
    if (authMode === 'sandbox') {
      await clearSandboxState();
      try {
        window.localStorage.removeItem('invogen_sandbox_active');
      } catch {
        // Ignore storage restriction
      }
      setDataset(createSeedWorkspace('sandbox_user'));
      setAuthMode('guest');
      pushToast({ title: 'Sandbox workspace cleared', variant: 'info' });
      return;
    }
    if (auth.currentUser) {
      const uid = auth.currentUser.uid;
      await deleteDoc(doc(db, 'users', uid));
      await deleteDoc(doc(db, 'business_profiles', uid));
      await deleteDoc(doc(db, 'application_settings', uid));
      await deleteUser(auth.currentUser);
      setAuthMode('guest');
      pushToast({ title: 'Account deleted', variant: 'info' });
    }
  }, [authMode, pushToast]);

  const resetSandboxData = useCallback(async () => {
    const fresh = createSeedWorkspace('sandbox_user');
    persistSandbox(fresh);
    pushToast({ title: 'Sandbox workspace reset to defaults', variant: 'info' });
  }, [persistSandbox, pushToast]);

  const loadSampleDataIntoFirebase = useCallback(async () => {
    if (authMode !== 'firebase' || !firebaseUser) return;
    if (!firebaseUser.emailVerified) {
      pushToast({ title: 'Verify your email first', variant: 'warning' });
      return;
    }
    const uid = firebaseUser.uid;
    const seed = createSeedWorkspace(uid);
    const batch = writeBatch(db);

    batch.set(doc(db, 'business_profiles', uid), {
      ...cleanObj(seed.businessProfile as unknown as Record<string, unknown>),
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'application_settings', uid), {
      ...cleanObj(seed.settings as unknown as Record<string, unknown>),
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const c of seed.clients) {
      batch.set(doc(db, 'clients', c.id), {
        ownerId: uid,
        name: c.name,
        company: c.company || '',
        email: c.email || '',
        phone: c.phone || '',
        billingAddress: c.billingAddress || '',
        country: c.country || '',
        taxNumber: c.taxNumber || '',
        notes: c.notes || '',
        archived: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const inv of seed.invoices) {
      const { items, id, ...header } = inv;
      batch.set(doc(db, 'invoices', id), {
        ...cleanObj(header as unknown as Record<string, unknown>),
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      for (const item of items ?? []) {
        batch.set(doc(db, 'invoices', id, 'items', item.id), {
          ownerId: uid,
          invoiceId: id,
          sortOrder: item.sortOrder,
          description: item.description,
          quantity: item.quantity,
          unit: item.unit || '',
          unitPrice: item.unitPrice,
          discountType: item.discountType || 'fixed',
          discountValue: item.discountValue || 0,
          taxRate: item.taxRate || 0,
          lineTotal: item.lineTotal,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    for (const pay of seed.payments) {
      const { id, ...rest } = pay;
      batch.set(doc(db, 'payments', id), {
        ...cleanObj(rest as unknown as Record<string, unknown>),
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const tx of seed.transactions) {
      const { id, ...rest } = tx;
      batch.set(doc(db, 'transactions', id), {
        ...cleanObj(rest as unknown as Record<string, unknown>),
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      pushToast({ title: 'Sample studio data loaded into Firestore', variant: 'success' });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'batch_seed');
    }
  }, [authMode, firebaseUser, pushToast]);

  // --- BUSINESS & SETTINGS ---
  const updateBusinessProfile = useCallback(
    async (patch: Partial<BusinessProfile>) => {
      if (authMode === 'firebase' && firebaseUser) {
        const ref = doc(db, 'business_profiles', firebaseUser.uid);
        try {
          await updateDoc(ref, { ...cleanObj(patch as Record<string, unknown>), updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `business_profiles/${firebaseUser.uid}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          businessProfile: { ...prev.businessProfile, ...patch },
        }));
      }
      pushToast({ title: 'Business profile saved', variant: 'success' });
    },
    [authMode, firebaseUser, updateSandboxDataset, pushToast]
  );

  const updateSettings = useCallback(
    async (patch: Partial<ApplicationSettings>) => {
      if (authMode === 'firebase' && firebaseUser) {
        const ref = doc(db, 'application_settings', firebaseUser.uid);
        try {
          await updateDoc(ref, { ...cleanObj(patch as Record<string, unknown>), updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `application_settings/${firebaseUser.uid}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          settings: { ...prev.settings, ...patch },
        }));
      }
      pushToast({ title: 'Settings updated', variant: 'success' });
    },
    [authMode, firebaseUser, updateSandboxDataset, pushToast]
  );

  const updateUserDisplayName = useCallback(
    async (displayName: string) => {
      if (authMode === 'firebase' && auth.currentUser) {
        await updateProfile(auth.currentUser, { displayName });
        await updateDoc(doc(db, 'users', auth.currentUser.uid), {
          displayName,
          updatedAt: serverTimestamp(),
        });
        pushToast({ title: 'Profile updated', variant: 'success' });
      }
    },
    [authMode, pushToast]
  );

  // --- CLIENTS ---
  const saveClient = useCallback(
    async (input: Omit<Client, 'id' | 'ownerId'> & { id?: string }): Promise<Client> => {
      const id = input.id || generateId('cli');
      const isEdit = Boolean(input.id && dataset.clients.some((c) => c.id === input.id));
      const payload: Client = {
        id,
        ownerId: activeOwnerId,
        name: input.name.trim(),
        company: input.company?.trim() || '',
        email: input.email?.trim() || '',
        phone: input.phone?.trim() || '',
        billingAddress: input.billingAddress?.trim() || '',
        country: input.country?.trim() || '',
        taxNumber: input.taxNumber?.trim() || '',
        notes: input.notes?.trim() || '',
        archived: Boolean(input.archived),
      };

      if (authMode === 'firebase' && firebaseUser) {
        const ref = doc(db, 'clients', id);
        try {
          if (isEdit) {
            await updateDoc(ref, {
              name: payload.name,
              company: payload.company,
              email: payload.email,
              phone: payload.phone,
              billingAddress: payload.billingAddress,
              country: payload.country,
              taxNumber: payload.taxNumber,
              notes: payload.notes,
              archived: payload.archived,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              ...payload,
              ownerId: firebaseUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `clients/${id}`);
        }
      } else {
        const now = new Date().toISOString();
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: isEdit
            ? prev.clients.map((c) => (c.id === id ? { ...c, ...payload, updatedAt: now } : c))
            : [{ ...payload, createdAt: now, updatedAt: now }, ...prev.clients],
        }));
      }

      await appendActivityLog({
        action: isEdit ? 'CLIENT_UPDATED' : 'CLIENT_CREATED',
        entityType: 'client',
        entityId: id,
        entityLabel: payload.company || payload.name,
        summary: `${isEdit ? 'Updated' : 'Added'} client ${payload.company || payload.name}.`,
      });
      pushToast({ title: isEdit ? 'Client updated' : 'Client created', description: payload.company || payload.name, variant: 'success' });
      return payload;
    },
    [authMode, firebaseUser, activeOwnerId, dataset.clients, updateSandboxDataset, appendActivityLog, pushToast]
  );

  const archiveClient = useCallback(
    async (clientId: string, archived: boolean) => {
      if (authMode === 'firebase' && firebaseUser) {
        try {
          await updateDoc(doc(db, 'clients', clientId), { archived, updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `clients/${clientId}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: prev.clients.map((c) => (c.id === clientId ? { ...c, archived } : c)),
        }));
      }
      pushToast({ title: archived ? 'Client archived' : 'Client restored', variant: 'info' });
    },
    [authMode, firebaseUser, updateSandboxDataset, pushToast]
  );

  const deleteClient = useCallback(
    async (clientId: string) => {
      const hasInvoices = mergedInvoices.some((i) => i.clientId === clientId);
      const hasPayments = dataset.payments.some((p) => p.clientId === clientId);
      if (hasInvoices || hasPayments) {
        pushToast({
          title: 'Cannot delete client with records',
          description: 'Archive this client instead to preserve historical financial records.',
          variant: 'error',
        });
        throw new Error('Client has existing financial records.');
      }

      if (authMode === 'firebase' && firebaseUser) {
        try {
          await deleteDoc(doc(db, 'clients', clientId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `clients/${clientId}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: prev.clients.filter((c) => c.id !== clientId),
        }));
      }
      pushToast({ title: 'Client deleted', variant: 'info' });
    },
    [authMode, firebaseUser, dataset.payments, mergedInvoices, updateSandboxDataset, pushToast]
  );

  const importClients = useCallback(
    async (
      rows: ParsedClientImportRow[],
      options?: { skipDuplicates?: boolean }
    ): Promise<{ imported: number; skipped: number }> => {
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
          ownerId: activeOwnerId,
          name: r.name.trim(),
          company: r.company.trim(),
          email: r.email.trim(),
          phone: r.phone.trim(),
          billingAddress: r.billingAddress.trim(),
          country: r.country.trim(),
          taxNumber: r.taxNumber.trim(),
          notes: r.notes.trim(),
          archived: Boolean(r.archived),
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

      if (authMode === 'firebase' && firebaseUser) {
        const uid = firebaseUser.uid;
        try {
          for (let i = 0; i < toCreate.length; i += 400) {
            const batch = writeBatch(db);
            for (const c of toCreate.slice(i, i + 400)) {
              batch.set(doc(db, 'clients', c.id), {
                ownerId: uid,
                name: c.name,
                company: c.company || '',
                email: c.email || '',
                phone: c.phone || '',
                billingAddress: c.billingAddress || '',
                country: c.country || '',
                taxNumber: c.taxNumber || '',
                notes: c.notes || '',
                archived: c.archived,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'clients_csv_import');
        }
      } else {
        const now = new Date().toISOString();
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: [...toCreate.map((c) => ({ ...c, createdAt: now, updatedAt: now })), ...prev.clients],
        }));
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
        description: skipped > 0 ? `${skipped} duplicate ${skipped === 1 ? 'row' : 'rows'} skipped.` : undefined,
        variant: 'success',
      });
      return { imported: toCreate.length, skipped };
    },
    [authMode, firebaseUser, activeOwnerId, dataset.clients, updateSandboxDataset, appendActivityLog, pushToast]
  );

  // --- INVOICES & QUOTES ---
  const saveInvoice = useCallback(
    async (
      input: Omit<Invoice, 'id' | 'ownerId'> & { id?: string },
      rawItems: Omit<InvoiceItem, 'ownerId' | 'invoiceId'>[]
    ): Promise<Invoice> => {
      const documentType = input.documentType === 'quote' ? 'quote' : 'invoice';
      const isQuote = documentType === 'quote';
      const docLabel = isQuote ? 'Quote' : 'Invoice';
      const id = input.id || generateId(isQuote ? 'qt' : 'inv');
      const isEdit = Boolean(input.id && mergedInvoices.some((i) => i.id === input.id));

      // Enforce unique invoiceNumber / quoteNumber per business
      const duplicateNum = mergedInvoices.some(
        (i) => i.id !== id && i.invoiceNumber.trim().toLowerCase() === input.invoiceNumber.trim().toLowerCase()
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
          id: it.id || generateId('item'),
          ownerId: activeOwnerId,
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

      const invoiceRecord: Invoice = {
        ...input,
        id,
        ownerId: activeOwnerId,
        documentType,
        taxEnabled,
        taxLabel: taxEnabled ? (input.taxLabel || 'Tax') : '',
        invoiceTaxRate: effectiveInvoiceTaxRate,
        accentColor: cleanedTheme?.primary || input.accentColor || '',
        ...(cleanedTheme ? { colorTheme: cleanedTheme } : {}),
        customFields: (input.customFields || []).filter((cf) => cf.label.trim() || cf.value.trim()),
        status: computedStatus,
        subtotal: totals.subtotal,
        totalDiscounts: totals.totalDiscounts,
        totalTaxes: totals.totalTaxes,
        grandTotal: totals.grandTotal,
        amountPaid: totals.amountPaid,
        outstandingBalance: totals.outstandingBalance,
        items: normalizedItems,
      };

      if (authMode === 'firebase' && firebaseUser) {
        const uid = firebaseUser.uid;
        const batch = writeBatch(db);
        const invRef = doc(db, 'invoices', id);
        const { items: _ignored, id: _invId, createdAt: _c, updatedAt: _u, projectId: _legacyProjectId, ...headerFields } = invoiceRecord as Invoice & { projectId?: string };

        if (isEdit) {
          // Delete removed subcollection items
          const existingSnap = await getDocs(collection(db, 'invoices', id, 'items'));
          const keepIds = new Set(normalizedItems.map((it) => it.id));
          existingSnap.docs.forEach((d) => {
            if (!keepIds.has(d.id)) {
              batch.delete(d.ref);
            }
          });
          batch.update(invRef, {
            ...cleanObj(headerFields as unknown as Record<string, unknown>),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(invRef, {
            ...cleanObj(headerFields as unknown as Record<string, unknown>),
            ownerId: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          // Advance auto-numbering counter
          if (isQuote) {
            batch.update(doc(db, 'application_settings', uid), {
              quotePrefix: dataset.settings.quotePrefix || 'QT',
              nextQuoteNumber: (dataset.settings.nextQuoteNumber ?? 1001) + 1,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.update(doc(db, 'application_settings', uid), {
              nextInvoiceNumber: dataset.settings.nextInvoiceNumber + 1,
              updatedAt: serverTimestamp(),
            });
          }
        }

        for (const item of normalizedItems) {
          const itemRef = doc(db, 'invoices', id, 'items', item.id);
          const { id: _itId, createdAt: _ic, updatedAt: _iu, ...itemFields } = item;
          batch.set(itemRef, {
            ...cleanObj(itemFields as unknown as Record<string, unknown>),
            ownerId: uid,
            invoiceId: id,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `invoices/${id}`);
        }
      } else {
        const now = new Date().toISOString();
        updateSandboxDataset((prev) => ({
          ...prev,
          invoices: isEdit
            ? prev.invoices.map((i) => (i.id === id ? { ...invoiceRecord, updatedAt: now } : i))
            : [{ ...invoiceRecord, createdAt: now, updatedAt: now }, ...prev.invoices],
          settings: isEdit
            ? prev.settings
            : isQuote
              ? {
                  ...prev.settings,
                  quotePrefix: prev.settings.quotePrefix || 'QT',
                  nextQuoteNumber: (prev.settings.nextQuoteNumber ?? 1001) + 1,
                }
              : { ...prev.settings, nextInvoiceNumber: prev.settings.nextInvoiceNumber + 1 },
        }));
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
      firebaseUser,
      activeOwnerId,
      dataset.settings.nextInvoiceNumber,
      dataset.settings.nextQuoteNumber,
      dataset.settings.quotePrefix,
      mergedInvoices,
      updateSandboxDataset,
      appendActivityLog,
      pushToast,
    ]
  );

  const updateInvoiceStatus = useCallback(
    async (invoiceId: string, status: InvoiceStatus) => {
      const target = mergedInvoices.find((i) => i.id === invoiceId);
      if (!target) return;
      if (target.status === 'Cancelled') {
        pushToast({ title: 'Cancelled invoices cannot be reopened', variant: 'error' });
        return;
      }

      if (authMode === 'firebase' && firebaseUser) {
        try {
          await updateDoc(doc(db, 'invoices', invoiceId), { status, updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `invoices/${invoiceId}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.map((i) => (i.id === invoiceId ? { ...i, status } : i)),
        }));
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
    [authMode, firebaseUser, mergedInvoices, updateSandboxDataset, appendActivityLog, pushToast]
  );

  const updateInvoiceAppearance = useCallback(
    async (
      invoiceId: string,
      patch: { templateId?: InvoiceTemplateId; accentColor?: string; colorTheme?: InvoiceColorTheme }
    ) => {
      const cleanedTheme = patch.colorTheme ? cleanColorThemeForStorage(patch.colorTheme) : undefined;
      const nextPatch: Record<string, unknown> = {
        ...(patch.templateId ? { templateId: patch.templateId } : {}),
        ...(patch.accentColor !== undefined ? { accentColor: patch.accentColor } : {}),
        ...(cleanedTheme ? { colorTheme: cleanedTheme, accentColor: cleanedTheme.primary } : {}),
      };
      if (authMode === 'firebase' && firebaseUser) {
        try {
          await updateDoc(doc(db, 'invoices', invoiceId), {
            ...cleanObj(nextPatch),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `invoices/${invoiceId}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.map((i) =>
            i.id === invoiceId
              ? {
                  ...i,
                  ...(patch.templateId ? { templateId: patch.templateId } : {}),
                  ...(patch.accentColor !== undefined ? { accentColor: patch.accentColor } : {}),
                  ...(cleanedTheme ? { colorTheme: cleanedTheme, accentColor: cleanedTheme.primary } : {}),
                }
              : i
          ),
        }));
      }
      pushToast({ title: 'Invoice appearance updated', variant: 'info' });
    },
    [authMode, firebaseUser, updateSandboxDataset, pushToast]
  );

  const updateInvoiceTemplate = useCallback(
    async (invoiceId: string, templateId: InvoiceTemplateId) => {
      await updateInvoiceAppearance(invoiceId, { templateId });
    },
    [updateInvoiceAppearance]
  );

  const duplicateInvoice = useCallback(
    async (invoiceId: string): Promise<Invoice | null> => {
      const src = mergedInvoices.find((i) => i.id === invoiceId);
      if (!src) return null;
      const isQuote = isQuoteDocument(src);
      const nextNum = isQuote
        ? computeNextQuoteNumber(dataset.settings.quotePrefix || 'QT', dataset.settings.nextQuoteNumber ?? 1001)
        : computeNextInvoiceNumber(dataset.settings.invoicePrefix, dataset.settings.nextInvoiceNumber);
      const today = new Date().toISOString().slice(0, 10);
      const due = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);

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
    [mergedInvoices, dataset.settings, saveInvoice]
  );

  const convertQuoteToInvoice = useCallback(
    async (quoteId: string): Promise<Invoice | null> => {
      const quote = mergedInvoices.find((i) => i.id === quoteId);
      if (!quote || !isQuoteDocument(quote)) return null;

      const nextNum = computeNextInvoiceNumber(dataset.settings.invoicePrefix, dataset.settings.nextInvoiceNumber);
      const today = new Date().toISOString().slice(0, 10);
      const due = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);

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
    [mergedInvoices, dataset.settings, saveInvoice, updateInvoiceStatus, pushToast]
  );

  const deleteDraftInvoice = useCallback(
    async (invoiceId: string) => {
      const target = mergedInvoices.find((i) => i.id === invoiceId);
      if (!target) return;
      const canDelete =
        target.status === 'Draft' ||
        (isQuoteDocument(target) && (target.status === 'Declined' || target.status === 'Expired'));
      if (!canDelete) {
        pushToast({ title: 'Only Draft documents can be deleted', description: 'Cancel issued documents instead.', variant: 'error' });
        return;
      }

      if (authMode === 'firebase' && firebaseUser) {
        try {
          const itemsSnap = await getDocs(collection(db, 'invoices', invoiceId, 'items'));
          const batch = writeBatch(db);
          itemsSnap.docs.forEach((d) => batch.delete(d.ref));
          batch.delete(doc(db, 'invoices', invoiceId));
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `invoices/${invoiceId}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.filter((i) => i.id !== invoiceId),
        }));
      }
      pushToast({ title: `${target.invoiceNumber} deleted`, variant: 'info' });
    },
    [authMode, firebaseUser, mergedInvoices, updateSandboxDataset, pushToast]
  );

  const importInvoices = useCallback(
    async (
      rows: ParsedInvoiceImportRow[]
    ): Promise<{ imported: number; skipped: number; clientsCreated: number }> => {
      const seenNumbers = new Set(mergedInvoices.map((i) => i.invoiceNumber.trim().toLowerCase()));
      const knownClients = [...dataset.clients];
      const newClients: Client[] = [];
      const newInvoices: Invoice[] = [];
      let skipped = 0;

      const cleanedDefaultTheme = cleanColorThemeForStorage(dataset.settings.defaultColorTheme);

      for (const row of rows) {
        const numKey = row.invoiceNumber.trim().toLowerCase();
        if (!numKey || seenNumbers.has(numKey)) {
          skipped++;
          continue;
        }
        seenNumbers.add(numKey);

        // Match existing or newly queued client by email or company/name
        let matchedClient = knownClients.find((c) => {
          if (row.clientEmail && c.email?.trim().toLowerCase() === row.clientEmail.toLowerCase()) {
            return true;
          }
          const targetName = (row.clientCompany || row.clientName).trim().toLowerCase();
          return (
            c.name.trim().toLowerCase() === targetName ||
            (c.company || '').trim().toLowerCase() === targetName
          );
        });

        if (!matchedClient) {
          matchedClient = {
            id: generateId('cli'),
            ownerId: activeOwnerId,
            name: row.clientName.trim(),
            company: row.clientCompany.trim(),
            email: row.clientEmail.trim(),
            phone: '',
            billingAddress: '',
            country: '',
            taxNumber: '',
            notes: '',
            archived: false,
          };
          knownClients.push(matchedClient);
          newClients.push(matchedClient);
        }

        const isQuote = row.documentType === 'quote';
        const invId = generateId(isQuote ? 'qt' : 'inv');
        const normalizedItems = normalizeItemsWithTotals(
          row.items.map((it, idx) => ({
            id: generateId('item'),
            ownerId: activeOwnerId,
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

        newInvoices.push({
          id: invId,
          ownerId: activeOwnerId,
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
          taxLabel: row.taxEnabled ? (dataset.settings.defaultTaxLabel || 'GST') : '',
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
                  payeeName: dataset.settings.upiPayeeName || dataset.businessProfile.businessName,
                  qrMode: dataset.settings.upiQrMode || 'dynamic',
                  staticQrDataUrl: dataset.settings.upiStaticQrDataUrl || '',
                  instructions: dataset.settings.upiInstructions || '',
                }
              : undefined,
          businessSnapshot: { ...dataset.businessProfile },
          clientSnapshot: {
            name: matchedClient.name,
            company: matchedClient.company,
            email: matchedClient.email,
            phone: matchedClient.phone,
            billingAddress: matchedClient.billingAddress,
            country: matchedClient.country,
            taxNumber: matchedClient.taxNumber,
          },
          items: normalizedItems,
        });
      }

      if (newInvoices.length === 0) {
        pushToast({
          title: 'No new documents to import',
          description: skipped > 0 ? `${skipped} duplicate invoice numbers were skipped.` : undefined,
          variant: 'info',
        });
        return { imported: 0, skipped, clientsCreated: 0 };
      }

      if (authMode === 'firebase' && firebaseUser) {
        const uid = firebaseUser.uid;
        try {
          // Commit new clients first so invoice security rules can verify client existence
          for (let i = 0; i < newClients.length; i += 400) {
            const cBatch = writeBatch(db);
            for (const c of newClients.slice(i, i + 400)) {
              cBatch.set(doc(db, 'clients', c.id), {
                ownerId: uid,
                name: c.name,
                company: c.company || '',
                email: c.email || '',
                phone: '',
                billingAddress: '',
                country: '',
                taxNumber: '',
                notes: '',
                archived: false,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            await cBatch.commit();
          }

          // Commit invoices and their line items in batches <= 400 ops
          let opCount = 0;
          let invBatch = writeBatch(db);
          const flushBatch = async () => {
            if (opCount > 0) {
              await invBatch.commit();
              invBatch = writeBatch(db);
              opCount = 0;
            }
          };

          for (const inv of newInvoices) {
            const items = inv.items ?? [];
            if (opCount + 1 + items.length > 400) {
              await flushBatch();
            }
            const { items: _ignored, id: _invId, createdAt: _c, updatedAt: _u, ...headerFields } = inv;
            invBatch.set(doc(db, 'invoices', inv.id), {
              ...cleanObj(headerFields as unknown as Record<string, unknown>),
              ownerId: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            opCount++;
            for (const item of items) {
              const { id: _itId, createdAt: _ic, updatedAt: _iu, ...itemFields } = item;
              invBatch.set(doc(db, 'invoices', inv.id, 'items', item.id), {
                ...cleanObj(itemFields as unknown as Record<string, unknown>),
                ownerId: uid,
                invoiceId: inv.id,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              opCount++;
            }
          }
          await flushBatch();
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'invoices_csv_import');
        }
      } else {
        const now = new Date().toISOString();
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: [...newClients.map((c) => ({ ...c, createdAt: now, updatedAt: now })), ...prev.clients],
          invoices: [...newInvoices.map((inv) => ({ ...inv, createdAt: now, updatedAt: now })), ...prev.invoices],
        }));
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
        description: [
          newClients.length > 0 ? `${newClients.length} new ${newClients.length === 1 ? 'client' : 'clients'} created` : null,
          skipped > 0 ? `${skipped} duplicates skipped` : null,
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
        variant: 'success',
      });
      return { imported: newInvoices.length, skipped, clientsCreated: newClients.length };
    },
    [
      authMode,
      firebaseUser,
      activeOwnerId,
      mergedInvoices,
      dataset.clients,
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
      const amount = Number(input.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        pushToast({ title: 'Invalid payment amount', variant: 'error' });
        throw new Error('Payment amount must be greater than zero.');
      }

      const invoiceId = (input.invoiceId || '').trim();
      const invoice = invoiceId ? mergedInvoices.find((i) => i.id === invoiceId) : undefined;
      if (invoiceId && !invoice) throw new Error('Invoice not found.');
      if (invoice) {
        if (isQuoteDocument(invoice)) {
          pushToast({ title: 'Convert quote to an invoice before recording payment', variant: 'error' });
          throw new Error('Cannot record payment against a quote.');
        }
        if (invoice.status === 'Cancelled' || invoice.status === 'Draft') {
          pushToast({ title: `Cannot record payment on ${invoice.status} invoice`, variant: 'error' });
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

      // Duplicate payment guard on non-empty referenceNumber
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
        invoice?.clientSnapshot.company ||
        invoice?.clientSnapshot.name ||
        client?.company ||
        client?.name ||
        'Client';
      const roundedAmount = roundCurrency(amount, currency);

      const createdPayment: Payment = {
        id: paymentId,
        ownerId: activeOwnerId,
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
        createdAt: new Date().toISOString(),
      };

      if (authMode === 'firebase' && firebaseUser) {
        const uid = firebaseUser.uid;
        try {
          await runTransaction(db, async (trx) => {
            if (invoice) {
              const invRef = doc(db, 'invoices', invoice.id);
              const invSnap = await trx.get(invRef);
              if (!invSnap.exists()) throw new Error('Invoice does not exist.');
              const invData = invSnap.data() as Invoice;
              const newPaid = roundCurrency((invData.amountPaid || 0) + roundedAmount, invData.currency);
              const newOutstanding = roundCurrency(Math.max(0, invData.grandTotal - newPaid), invData.currency);
              const newStatus = computeInvoiceStatus({
                currentStatus: invData.status === 'Draft' ? 'Sent' : invData.status,
                grandTotal: invData.grandTotal,
                amountPaid: newPaid,
                dueDate: invData.dueDate,
                currency: invData.currency,
              });

              trx.update(invRef, {
                amountPaid: newPaid,
                outstandingBalance: newOutstanding,
                status: newStatus,
                updatedAt: serverTimestamp(),
              });
            }

            trx.set(doc(db, 'payments', paymentId), {
              ownerId: uid,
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
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            trx.set(doc(db, 'transactions', txId), {
              ownerId: uid,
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
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `payments/${paymentId}`);
        }
      } else {
        const newTx: Transaction = {
          id: txId,
          ownerId: activeOwnerId,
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
          createdAt: new Date().toISOString(),
        };

        updateSandboxDataset((prev) => ({
          ...prev,
          payments: [createdPayment, ...prev.payments],
          transactions: [newTx, ...prev.transactions],
          invoices: invoice
            ? prev.invoices.map((i) => {
                if (i.id !== invoice.id) return i;
                const newPaid = roundCurrency(i.amountPaid + roundedAmount, i.currency);
                const newOutstanding = roundCurrency(Math.max(0, i.grandTotal - newPaid), i.currency);
                const newStatus = computeInvoiceStatus({
                  currentStatus: i.status,
                  grandTotal: i.grandTotal,
                  amountPaid: newPaid,
                  dueDate: i.dueDate,
                  currency: i.currency,
                });
                return { ...i, amountPaid: newPaid, outstandingBalance: newOutstanding, status: newStatus };
              })
            : prev.invoices,
        }));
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
    [authMode, firebaseUser, activeOwnerId, dataset.clients, dataset.payments, mergedInvoices, updateSandboxDataset, appendActivityLog, pushToast]
  );

  const editPayment = useCallback(
    async (
      paymentId: string,
      patch: Partial<Pick<Payment, 'amount' | 'paymentDate' | 'method' | 'referenceNumber' | 'notes'>>
    ) => {
      const existingPay = dataset.payments.find((p) => p.id === paymentId);
      if (!existingPay) return;
      const invoice = existingPay.invoiceId
        ? mergedInvoices.find((i) => i.id === existingPay.invoiceId)
        : undefined;
      if (existingPay.invoiceId && !invoice) return;

      const updatedAmount = patch.amount !== undefined ? Number(patch.amount) : existingPay.amount;
      if (!Number.isFinite(updatedAmount) || updatedAmount <= 0) {
        pushToast({ title: 'Amount must be greater than zero', variant: 'error' });
        return;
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
          return;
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

      if (authMode === 'firebase' && firebaseUser) {
        try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'payments', paymentId), {
            ...cleanObj(patch as Record<string, unknown>),
            amount: updatedAmount,
            updatedAt: serverTimestamp(),
          });
          if (invoice) {
            batch.update(doc(db, 'invoices', invoice.id), {
              amountPaid: newPaid,
              outstandingBalance: newOutstanding,
              status: newStatus,
              updatedAt: serverTimestamp(),
            });
          }
          const linkedTx = dataset.transactions.find((t) => t.paymentId === paymentId);
          if (linkedTx) {
            batch.update(doc(db, 'transactions', linkedTx.id), {
              amount: updatedAmount,
              date: patch.paymentDate || linkedTx.date,
              method: patch.method || linkedTx.method,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `payments/${paymentId}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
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
                }
              : t
          ),
          invoices: invoice
            ? prev.invoices.map((i) =>
                i.id === invoice.id
                  ? { ...i, amountPaid: newPaid, outstandingBalance: newOutstanding, status: newStatus }
                  : i
              )
            : prev.invoices,
        }));
      }
      pushToast({ title: 'Payment updated', variant: 'success' });
    },
    [authMode, firebaseUser, dataset.payments, dataset.transactions, mergedInvoices, updateSandboxDataset, pushToast]
  );

  const saveTransaction = useCallback(
    async (input: Omit<Transaction, 'id' | 'ownerId'> & { id?: string }) => {
      const id = input.id || generateId('tx');
      const isEdit = Boolean(input.id && dataset.transactions.some((t) => t.id === input.id));
      const payload: Transaction = {
        ...input,
        id,
        ownerId: activeOwnerId,
        amount: roundCurrency(Number(input.amount) || 0, input.currency),
      };

      if (authMode === 'firebase' && firebaseUser) {
        try {
          if (isEdit) {
            await updateDoc(doc(db, 'transactions', id), {
              date: payload.date,
              description: payload.description,
              type: payload.type,
              amount: payload.amount,
              currency: payload.currency,
              method: payload.method,
              notes: payload.notes || '',
              updatedAt: serverTimestamp(),
            });
          } else {
            const { id: _id, ...rest } = payload;
            await setDoc(doc(db, 'transactions', id), {
              ...cleanObj(rest as unknown as Record<string, unknown>),
              ownerId: firebaseUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `transactions/${id}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          transactions: isEdit
            ? prev.transactions.map((t) => (t.id === id ? payload : t))
            : [{ ...payload, createdAt: new Date().toISOString() }, ...prev.transactions],
        }));
      }
      pushToast({ title: isEdit ? 'Transaction updated' : 'Transaction added', variant: 'success' });
    },
    [authMode, firebaseUser, activeOwnerId, dataset.transactions, updateSandboxDataset, pushToast]
  );

  const deleteTransaction = useCallback(
    async (txId: string) => {
      const target = dataset.transactions.find((t) => t.id === txId);
      if (target?.paymentId) {
        pushToast({
          title: 'Linked payment transaction',
          description: 'Edit the payment record instead to keep invoice balances synchronized.',
          variant: 'warning',
        });
        return;
      }
      if (authMode === 'firebase' && firebaseUser) {
        try {
          await deleteDoc(doc(db, 'transactions', txId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `transactions/${txId}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          transactions: prev.transactions.filter((t) => t.id !== txId),
        }));
      }
      pushToast({ title: 'Transaction removed', variant: 'info' });
    },
    [authMode, firebaseUser, dataset.transactions, updateSandboxDataset, pushToast]
  );

  // --- NOTIFICATIONS ---
  const markNotificationRead = useCallback(
    async (id: string) => {
      if (authMode === 'firebase' && firebaseUser) {
        try {
          await updateDoc(doc(db, 'notifications', id), { read: true });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
        }
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        }));
      }
    },
    [authMode, firebaseUser, updateSandboxDataset]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (authMode === 'firebase' && firebaseUser) {
      const batch = writeBatch(db);
      dataset.notifications.filter((n) => !n.read).forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), { read: true });
      });
      await batch.commit();
    } else {
      updateSandboxDataset((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => ({ ...n, read: true })),
      }));
    }
  }, [authMode, firebaseUser, dataset.notifications, updateSandboxDataset]);

  const activeUserName =
    authMode === 'firebase'
      ? firebaseUser?.displayName || firebaseUser?.email?.split('@')[0] || 'Account'
      : dataset.businessProfile.businessName || 'Beyond Motion Creative Studios Pvt. Ltd.';
  const activeUserEmail =
    authMode === 'firebase' ? firebaseUser?.email || '' : dataset.businessProfile.email || 'hello@beyondmotion.studio';
  const activeUserPhoto =
    authMode === 'firebase' && firebaseUser?.photoURL ? firebaseUser.photoURL : '';

  return (
    <AppDataContext.Provider
      value={{
        authMode,
        authReady,
        loadingData,
        refreshingDashboard,
        refreshWorkspaceData,
        firebaseUser,
        activeUserName,
        activeUserEmail,
        activeUserPhoto,
        businessProfile: dataset.businessProfile,
        settings: dataset.settings,
        clients: dataset.clients,
        invoices: mergedInvoices,
        payments: dataset.payments,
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
        changePassword,
        enterSandboxMode,
        resetSandboxData,
        loadSampleDataIntoFirebase,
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
