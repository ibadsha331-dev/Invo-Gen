import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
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
import { generateId } from '../lib/ids';
import { cleanColorThemeForStorage, normalizeTemplateId } from '../lib/invoiceColors';
import { clearSandboxState, loadSandboxState, saveSandboxState } from '../lib/sandboxDb';
import { createSeedWorkspace, type WorkspaceDataset } from '../lib/seedData';
import { uploadBase64AssetIfNeeded } from '../lib/storage';
import {
  formatSupabaseError,
  getSupabaseClient,
  isSupabaseConfigured,
  supabase,
  testSupabaseConnection,
} from '../lib/supabase';
import {
  appendActivityLogDb,
  archiveClientDb,
  deleteClientDb,
  deleteDraftInvoiceAtomicDb,
  deleteMyAccountDb,
  deleteTransactionDb,
  editPaymentAtomicDb,
  ensureSupabaseUserBootstrap,
  fetchWorkspaceDataset,
  importClientsBatchDb,
  importInvoicesBatchDb,
  loadSampleDataIntoSupabase,
  markAllNotificationsReadDb,
  markNotificationReadDb,
  recordPaymentAtomicDb,
  saveClientDb,
  saveInvoiceAtomicDb,
  saveTransactionDb,
  subscribeWorkspaceRealtime,
  updateInvoiceAppearanceDb,
  updateInvoiceStatusDb,
  updateUserDisplayNameDb,
  upsertBusinessProfileDb,
  upsertSettingsDb,
} from '../lib/supabaseDb';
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

export type AuthMode = 'guest' | 'cloud' | 'sandbox';

interface AppDataContextValue {
  authMode: AuthMode;
  authReady: boolean;
  loadingData: boolean;
  refreshingDashboard: boolean;
  passwordRecoveryActive: boolean;
  clearPasswordRecovery: () => void;
  refreshWorkspaceData: (options?: { showSkeleton?: boolean }) => Promise<void>;
  cloudUser: User | null;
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
  signUpWithEmail: (
    name: string,
    email: string,
    password: string
  ) => Promise<{ requiresEmailVerification: boolean }>;
  sendPasswordReset: (email: string) => Promise<void>;
  changePassword: (newPassword: string) => Promise<void>;
  enterSandboxMode: () => Promise<void>;
  resetSandboxData: () => Promise<void>;
  loadSampleDataIntoCloud: () => Promise<void>;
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
  editPayment: (
    paymentId: string,
    patch: Partial<Pick<Payment, 'amount' | 'paymentDate' | 'method' | 'referenceNumber' | 'notes'>>
  ) => Promise<void>;
  saveTransaction: (tx: Omit<Transaction, 'id' | 'ownerId'> & { id?: string }) => Promise<void>;
  deleteTransaction: (txId: string) => Promise<void>;

  // Notifications
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

const DEFAULT_SEED = createSeedWorkspace('sandbox_user');

export const AppDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authMode, setAuthMode] = useState<AuthMode>('guest');
  const [authReady, setAuthReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [refreshingDashboard, setRefreshingDashboard] = useState(false);
  const [passwordRecoveryActive, setPasswordRecoveryActive] = useState(false);
  const [cloudUser, setCloudUser] = useState<User | null>(null);

  const [dataset, setDataset] = useState<WorkspaceDataset>(DEFAULT_SEED);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const sandboxInitialized = useRef(false);
  const refreshTokenRef = useRef(0);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const schemaWarnedRef = useRef(false);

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

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecoveryActive(false);
  }, []);

  // Apply theme class to document root
  useEffect(() => {
    const html = document.documentElement;
    if (dataset.settings.theme === 'light') {
      html.classList.remove('dark');
    } else {
      html.classList.add('dark');
    }
    try {
      window.localStorage.setItem('ig-theme', dataset.settings.theme === 'light' ? 'light' : 'dark');
    } catch {
      // Ignore storage restriction
    }
  }, [dataset.settings.theme]);

  // Boot Supabase connectivity check
  useEffect(() => {
    void testSupabaseConnection();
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
    let preferredTheme: 'light' | 'dark' = 'dark';
    try {
      const storedTheme = window.localStorage.getItem('ig-theme');
      if (storedTheme === 'light' || storedTheme === 'dark') {
        preferredTheme = storedTheme;
      }
    } catch {
      preferredTheme = 'dark';
    }
    const stored = await loadSandboxState<WorkspaceDataset>();
    if (
      stored &&
      stored.businessProfile &&
      stored.settings &&
      stored.businessProfile.businessName !== 'Aarav Mehta Studio'
    ) {
      setDataset({
        ...stored,
        invoices: (stored.invoices || []).map((inv) => ({
          ...inv,
          templateId: normalizeTemplateId(inv.templateId),
        })),
        settings: {
          ...DEFAULT_SEED.settings,
          ...stored.settings,
          defaultTemplate: normalizeTemplateId(stored.settings.defaultTemplate),
          quotePrefix: stored.settings.quotePrefix || 'QT',
          nextQuoteNumber: stored.settings.nextQuoteNumber ?? 1001,
          theme: stored.settings.theme === 'light' ? 'light' : 'dark',
          defaultTaxEnabled: stored.settings.defaultTaxEnabled ?? false,
          defaultTaxLabel: stored.settings.defaultTaxLabel || 'GST',
          upiQrMode: stored.settings.upiQrMode || 'dynamic',
          upiInstructions: stored.settings.upiInstructions || '',
          customThemes: stored.settings.customThemes || [],
        },
      });
    } else {
      const seed = createSeedWorkspace('sandbox_user');
      seed.settings.theme = preferredTheme;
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

  // Supabase Auth session listener + ?autostart=1 or persisted local sandbox session
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const autoStart = params.get('autostart') === '1';
    let hasActiveSandbox = false;
    try {
      hasActiveSandbox = window.localStorage.getItem('invogen_sandbox_active') === '1';
    } catch {
      hasActiveSandbox = false;
    }

    if (!isSupabaseConfigured || !supabase) {
      if ((autoStart || hasActiveSandbox) && !sandboxInitialized.current) {
        sandboxInitialized.current = true;
        void enterSandboxMode().finally(() => setAuthReady(true));
      } else {
        setAuthReady(true);
      }
      return;
    }

    let mounted = true;

    const applySession = async (user: User | null) => {
      if (!mounted) return;
      setCloudUser(user);
      if (user) {
        setAuthMode('cloud');
        setAuthReady(true);
      } else {
        if ((autoStart || hasActiveSandbox) && !sandboxInitialized.current) {
          sandboxInitialized.current = true;
          await enterSandboxMode();
        } else {
          setAuthMode((prev) => (prev === 'sandbox' ? 'sandbox' : 'guest'));
        }
        if (mounted) setAuthReady(true);
      }
    };

    void supabase.auth.getSession().then(({ data }) => {
      void applySession(data.session?.user ?? null);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryActive(true);
      }
      void applySession(session?.user ?? null);
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [enterSandboxMode]);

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
            const loaded = await fetchWorkspaceDataset(cloudUser.id);
            if (token !== refreshTokenRef.current) return;

            setDataset((prev) => ({
              businessProfile: loaded.businessProfile ?? prev.businessProfile,
              settings: loaded.settings
                ? {
                    ...DEFAULT_SEED.settings,
                    ...loaded.settings,
                    quotePrefix: loaded.settings.quotePrefix || 'QT',
                    nextQuoteNumber: loaded.settings.nextQuoteNumber ?? 1001,
                    defaultTaxEnabled: loaded.settings.defaultTaxEnabled ?? false,
                    defaultTaxLabel: loaded.settings.defaultTaxLabel || 'GST',
                    upiQrMode: loaded.settings.upiQrMode || 'dynamic',
                    upiInstructions: loaded.settings.upiInstructions || '',
                    customThemes: Array.isArray(loaded.settings.customThemes)
                      ? loaded.settings.customThemes
                      : [],
                    theme: loaded.settings.theme === 'dark' ? 'dark' : 'light',
                  }
                : prev.settings,
              clients: loaded.clients ?? prev.clients,
              invoices: loaded.invoices ?? prev.invoices,
              payments: loaded.payments ?? prev.payments,
              transactions: loaded.transactions ?? prev.transactions,
              notifications: loaded.notifications ?? prev.notifications,
              activityLogs: loaded.activityLogs ?? prev.activityLogs,
            }));
          } else if (authMode === 'sandbox') {
            await new Promise<void>((resolve) =>
              window.setTimeout(resolve, showSkeleton ? 170 : 0)
            );
            if (token !== refreshTokenRef.current) return;
            setDataset((prev) => {
              void saveSandboxState(prev);
              return { ...prev };
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Workspace refresh failed.';
          console.warn('Workspace refresh failed:', msg);
          if (!schemaWarnedRef.current && msg.includes('SQL migrations')) {
            schemaWarnedRef.current = true;
            pushToast({
              title: 'Supabase setup required',
              description: msg,
              variant: 'warning',
            });
          }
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
    [authMode, cloudUser, pushToast]
  );

  // Hydrate cloud workspace & subscribe to Supabase Realtime changes
  useEffect(() => {
    if (authMode !== 'cloud' || !cloudUser) return;
    let active = true;
    setLoadingData(true);

    const bootCloudWorkspace = async () => {
      try {
        await ensureSupabaseUserBootstrap(cloudUser);
        const loaded = await fetchWorkspaceDataset(cloudUser.id);
        if (!active) return;

        const fallbackMeta = (cloudUser.user_metadata || {}) as Record<string, unknown>;
        const nameFallback = String(
          fallbackMeta.full_name || fallbackMeta.name || cloudUser.email?.split('@')[0] || 'My'
        );

        setDataset({
          businessProfile: loaded.businessProfile ?? {
            ownerId: cloudUser.id,
            businessName: `${nameFallback} Studio`,
            email: cloudUser.email || '',
            country: 'India',
          },
          settings: loaded.settings ?? { ...DEFAULT_SEED.settings, ownerId: cloudUser.id },
          clients: loaded.clients ?? [],
          invoices: loaded.invoices ?? [],
          payments: loaded.payments ?? [],
          transactions: loaded.transactions ?? [],
          notifications: loaded.notifications ?? [],
          activityLogs: loaded.activityLogs ?? [],
        });
      } catch (err) {
        const msg = formatSupabaseError(err, 'Failed loading cloud workspace.');
        if (!schemaWarnedRef.current) {
          schemaWarnedRef.current = true;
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

    const unsubscribe = subscribeWorkspaceRealtime(cloudUser.id, () => {
      void refreshWorkspaceData();
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [authMode, cloudUser, pushToast, refreshWorkspaceData]);

  const activeOwnerId = authMode === 'cloud' && cloudUser ? cloudUser.id : 'sandbox_user';

  const appendActivityLog = useCallback(
    async (entry: Omit<ActivityLog, 'id' | 'ownerId' | 'createdAt'>) => {
      const id = generateId('act');
      const now = new Date().toISOString();
      if (authMode === 'cloud' && cloudUser) {
        setDataset((prev) => ({
          ...prev,
          activityLogs: [{ id, ownerId: cloudUser.id, ...entry, createdAt: now }, ...prev.activityLogs].slice(0, 100),
        }));
        await appendActivityLogDb(cloudUser.id, { id, ...entry });
      } else {
        setDataset((prev) => {
          const next = {
            ...prev,
            activityLogs: [
              { id, ownerId: 'sandbox_user', ...entry, createdAt: now },
              ...prev.activityLogs,
            ].slice(0, 60),
          };
          void saveSandboxState(next);
          return next;
        });
      }
    },
    [authMode, cloudUser]
  );

  // --- AUTH ACTIONS ---
  const signInWithGoogle = useCallback(async () => {
    const client = getSupabaseClient();
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });
    if (error) {
      throw new Error(formatSupabaseError(error, 'Google sign-in failed.'));
    }
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const client = getSupabaseClient();
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) {
        throw new Error(formatSupabaseError(error, 'Authentication failed.'));
      }
      if (data.user) {
        setCloudUser(data.user);
        setAuthMode('cloud');
        pushToast({
          title: 'Welcome back',
          description: data.user.email || undefined,
          variant: 'success',
        });
      }
    },
    [pushToast]
  );

  const signUpWithEmail = useCallback(
    async (
      name: string,
      email: string,
      password: string
    ): Promise<{ requiresEmailVerification: boolean }> => {
      const client = getSupabaseClient();
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            full_name: name,
            display_name: name,
          },
        },
      });
      if (error) {
        throw new Error(formatSupabaseError(error, 'Sign up failed.'));
      }
      if (data.session && data.user) {
        setCloudUser(data.user);
        setAuthMode('cloud');
        pushToast({
          title: 'Account created',
          description: 'Your Supabase workspace is ready.',
          variant: 'success',
        });
        return { requiresEmailVerification: false };
      }
      pushToast({
        title: 'Verification email sent',
        description: `Check ${email} to confirm your account before signing in.`,
        variant: 'info',
      });
      return { requiresEmailVerification: true };
    },
    [pushToast]
  );

  const sendPasswordReset = useCallback(
    async (email: string) => {
      const client = getSupabaseClient();
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      });
      if (error) {
        throw new Error(formatSupabaseError(error, 'Unable to send password reset email.'));
      }
      pushToast({
        title: 'Reset link sent',
        description: `Check ${email} for instructions.`,
        variant: 'success',
      });
    },
    [pushToast]
  );

  const changePassword = useCallback(
    async (newPassword: string) => {
      const client = getSupabaseClient();
      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) {
        throw new Error(formatSupabaseError(error, 'Password update failed.'));
      }
      setPasswordRecoveryActive(false);
      pushToast({ title: 'Password updated', variant: 'success' });
    },
    [pushToast]
  );

  const logout = useCallback(async () => {
    if (authMode === 'cloud' && supabase) {
      await supabase.auth.signOut();
      setCloudUser(null);
    }
    try {
      window.localStorage.removeItem('invogen_sandbox_active');
    } catch {
      // Ignore storage restriction
    }
    setPasswordRecoveryActive(false);
    setDataset(createSeedWorkspace('sandbox_user'));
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

    if (authMode === 'cloud' && cloudUser) {
      try {
        await deleteMyAccountDb();
      } catch (err) {
        pushToast({
          title: 'Account deletion failed',
          description: formatSupabaseError(err),
          variant: 'error',
        });
        throw err;
      }
      if (supabase) {
        await supabase.auth.signOut();
      }
      setCloudUser(null);
      setDataset(createSeedWorkspace('sandbox_user'));
      setAuthMode('guest');
      pushToast({ title: 'Account deleted', variant: 'info' });
    }
  }, [authMode, cloudUser, pushToast]);

  const resetSandboxData = useCallback(async () => {
    const fresh = createSeedWorkspace('sandbox_user');
    persistSandbox(fresh);
    pushToast({ title: 'Sandbox workspace reset to defaults', variant: 'info' });
  }, [persistSandbox, pushToast]);

  const loadSampleDataIntoCloud = useCallback(async () => {
    if (authMode !== 'cloud' || !cloudUser) return;
    await loadSampleDataIntoSupabase(cloudUser.id);
    await refreshWorkspaceData();
    pushToast({ title: 'Starter studio data loaded into Supabase', variant: 'success' });
  }, [authMode, cloudUser, pushToast, refreshWorkspaceData]);

  // --- BUSINESS & SETTINGS ---
  const updateBusinessProfile = useCallback(
    async (patch: Partial<BusinessProfile>) => {
      if (authMode === 'cloud' && cloudUser) {
        const nextPatch = { ...patch };
        if (nextPatch.logoDataUrl?.startsWith('data:image/')) {
          nextPatch.logoDataUrl = await uploadBase64AssetIfNeeded(
            nextPatch.logoDataUrl,
            cloudUser.id,
            'logos'
          );
        }
        await upsertBusinessProfileDb(cloudUser.id, nextPatch);
        setDataset((prev) => ({
          ...prev,
          businessProfile: { ...prev.businessProfile, ...nextPatch },
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          businessProfile: { ...prev.businessProfile, ...patch },
        }));
      }
      pushToast({ title: 'Business profile saved', variant: 'success' });
    },
    [authMode, cloudUser, updateSandboxDataset, pushToast]
  );

  const updateSettings = useCallback(
    async (patch: Partial<ApplicationSettings>) => {
      if (authMode === 'cloud' && cloudUser) {
        const nextPatch = { ...patch };
        if (nextPatch.upiStaticQrDataUrl?.startsWith('data:image/')) {
          nextPatch.upiStaticQrDataUrl = await uploadBase64AssetIfNeeded(
            nextPatch.upiStaticQrDataUrl,
            cloudUser.id,
            'upi-qr'
          );
        }
        await upsertSettingsDb(cloudUser.id, nextPatch);
        setDataset((prev) => ({
          ...prev,
          settings: { ...prev.settings, ...nextPatch },
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          settings: { ...prev.settings, ...patch },
        }));
      }
      pushToast({ title: 'Settings updated', variant: 'success' });
    },
    [authMode, cloudUser, updateSandboxDataset, pushToast]
  );

  const updateUserDisplayName = useCallback(
    async (displayName: string) => {
      const clean = displayName.trim();
      if (!clean) return;
      if (authMode === 'cloud' && cloudUser) {
        await updateUserDisplayNameDb(cloudUser.id, clean);
        if (supabase) {
          const { data } = await supabase.auth.getUser();
          if (data.user) setCloudUser(data.user);
        }
        pushToast({ title: 'Profile updated', variant: 'success' });
      }
    },
    [authMode, cloudUser, pushToast]
  );

  // --- CLIENTS ---
  const saveClient = useCallback(
    async (input: Omit<Client, 'id' | 'ownerId'> & { id?: string }): Promise<Client> => {
      const id = input.id || generateId('cli');
      const isEdit = Boolean(input.id && dataset.clients.some((c) => c.id === input.id));
      const now = new Date().toISOString();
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
        updatedAt: now,
        ...(isEdit ? {} : { createdAt: now }),
      };

      if (authMode === 'cloud' && cloudUser) {
        await saveClientDb(cloudUser.id, payload, isEdit);
        setDataset((prev) => ({
          ...prev,
          clients: isEdit
            ? prev.clients.map((c) => (c.id === id ? { ...c, ...payload } : c))
            : [payload, ...prev.clients],
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: isEdit
            ? prev.clients.map((c) => (c.id === id ? { ...c, ...payload } : c))
            : [payload, ...prev.clients],
        }));
      }

      await appendActivityLog({
        action: isEdit ? 'CLIENT_UPDATED' : 'CLIENT_CREATED',
        entityType: 'client',
        entityId: id,
        entityLabel: payload.company || payload.name,
        summary: `${isEdit ? 'Updated' : 'Added'} client ${payload.company || payload.name}.`,
      });
      pushToast({
        title: isEdit ? 'Client updated' : 'Client created',
        description: payload.company || payload.name,
        variant: 'success',
      });
      return payload;
    },
    [authMode, cloudUser, activeOwnerId, dataset.clients, updateSandboxDataset, appendActivityLog, pushToast]
  );

  const archiveClient = useCallback(
    async (clientId: string, archived: boolean) => {
      if (authMode === 'cloud' && cloudUser) {
        await archiveClientDb(cloudUser.id, clientId, archived);
        setDataset((prev) => ({
          ...prev,
          clients: prev.clients.map((c) => (c.id === clientId ? { ...c, archived } : c)),
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: prev.clients.map((c) => (c.id === clientId ? { ...c, archived } : c)),
        }));
      }
      pushToast({ title: archived ? 'Client archived' : 'Client restored', variant: 'info' });
    },
    [authMode, cloudUser, updateSandboxDataset, pushToast]
  );

  const deleteClient = useCallback(
    async (clientId: string) => {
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

      if (authMode === 'cloud' && cloudUser) {
        await deleteClientDb(cloudUser.id, clientId);
        setDataset((prev) => ({
          ...prev,
          clients: prev.clients.filter((c) => c.id !== clientId),
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: prev.clients.filter((c) => c.id !== clientId),
        }));
      }
      pushToast({ title: 'Client deleted', variant: 'info' });
    },
    [authMode, cloudUser, dataset.payments, dataset.invoices, updateSandboxDataset, pushToast]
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

      if (authMode === 'cloud' && cloudUser) {
        await importClientsBatchDb(cloudUser.id, toCreate);
        setDataset((prev) => ({
          ...prev,
          clients: [...toCreate, ...prev.clients],
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: [...toCreate, ...prev.clients],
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
        description:
          skipped > 0
            ? `${skipped} duplicate ${skipped === 1 ? 'row' : 'rows'} skipped.`
            : undefined,
        variant: 'success',
      });
      return { imported: toCreate.length, skipped };
    },
    [authMode, cloudUser, activeOwnerId, dataset.clients, updateSandboxDataset, appendActivityLog, pushToast]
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
      const isEdit = Boolean(input.id && dataset.invoices.some((i) => i.id === input.id));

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
      const now = new Date().toISOString();

      const invoiceRecord: Invoice = {
        ...input,
        id,
        ownerId: activeOwnerId,
        documentType,
        taxEnabled,
        taxLabel: taxEnabled ? input.taxLabel || 'Tax' : '',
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
        updatedAt: now,
        ...(isEdit ? {} : { createdAt: now }),
      };

      if (authMode === 'cloud' && cloudUser) {
        await saveInvoiceAtomicDb(cloudUser.id, invoiceRecord, normalizedItems);
        setDataset((prev) => ({
          ...prev,
          invoices: isEdit
            ? prev.invoices.map((i) => (i.id === id ? invoiceRecord : i))
            : [invoiceRecord, ...prev.invoices],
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
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          invoices: isEdit
            ? prev.invoices.map((i) => (i.id === id ? invoiceRecord : i))
            : [invoiceRecord, ...prev.invoices],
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
    [authMode, cloudUser, activeOwnerId, dataset.invoices, updateSandboxDataset, appendActivityLog, pushToast]
  );

  const updateInvoiceStatus = useCallback(
    async (invoiceId: string, status: InvoiceStatus) => {
      const target = dataset.invoices.find((i) => i.id === invoiceId);
      if (!target) return;
      if (target.status === 'Cancelled') {
        pushToast({ title: 'Cancelled invoices cannot be reopened', variant: 'error' });
        return;
      }

      if (authMode === 'cloud' && cloudUser) {
        await updateInvoiceStatusDb(cloudUser.id, invoiceId, status);
        setDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.map((i) => (i.id === invoiceId ? { ...i, status } : i)),
        }));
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
    [authMode, cloudUser, dataset.invoices, updateSandboxDataset, appendActivityLog, pushToast]
  );

  const updateInvoiceAppearance = useCallback(
    async (
      invoiceId: string,
      patch: { templateId?: InvoiceTemplateId; accentColor?: string; colorTheme?: InvoiceColorTheme }
    ) => {
      const cleanedTheme = patch.colorTheme ? cleanColorThemeForStorage(patch.colorTheme) : undefined;
      if (authMode === 'cloud' && cloudUser) {
        await updateInvoiceAppearanceDb(cloudUser.id, invoiceId, {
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
        updateSandboxDataset((prev) => ({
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
      }
      pushToast({ title: 'Invoice appearance updated', variant: 'info' });
    },
    [authMode, cloudUser, updateSandboxDataset, pushToast]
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
      const isQuote = isQuoteDocument(src);
      const nextNum = isQuote
        ? computeNextQuoteNumber(
            dataset.settings.quotePrefix || 'QT',
            dataset.settings.nextQuoteNumber ?? 1001
          )
        : computeNextInvoiceNumber(
            dataset.settings.invoicePrefix,
            dataset.settings.nextInvoiceNumber
          );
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
    [dataset.invoices, dataset.settings, saveInvoice]
  );

  const convertQuoteToInvoice = useCallback(
    async (quoteId: string): Promise<Invoice | null> => {
      const quote = dataset.invoices.find((i) => i.id === quoteId);
      if (!quote || !isQuoteDocument(quote)) return null;

      const nextNum = computeNextInvoiceNumber(
        dataset.settings.invoicePrefix,
        dataset.settings.nextInvoiceNumber
      );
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
    [dataset.invoices, dataset.settings, saveInvoice, updateInvoiceStatus, pushToast]
  );

  const deleteDraftInvoice = useCallback(
    async (invoiceId: string) => {
      const target = dataset.invoices.find((i) => i.id === invoiceId);
      if (!target) return;
      const canDelete =
        target.status === 'Draft' ||
        (isQuoteDocument(target) && (target.status === 'Declined' || target.status === 'Expired'));
      if (!canDelete) {
        pushToast({
          title: 'Only Draft documents can be deleted',
          description: 'Cancel issued documents instead.',
          variant: 'error',
        });
        return;
      }

      if (authMode === 'cloud' && cloudUser) {
        await deleteDraftInvoiceAtomicDb(invoiceId);
        setDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.filter((i) => i.id !== invoiceId),
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          invoices: prev.invoices.filter((i) => i.id !== invoiceId),
        }));
      }
      pushToast({ title: `${target.invoiceNumber} deleted`, variant: 'info' });
    },
    [authMode, cloudUser, dataset.invoices, updateSandboxDataset, pushToast]
  );

  const importInvoices = useCallback(
    async (
      rows: ParsedInvoiceImportRow[]
    ): Promise<{ imported: number; skipped: number; clientsCreated: number }> => {
      const seenNumbers = new Set(
        dataset.invoices.map((i) => i.invoiceNumber.trim().toLowerCase())
      );
      const knownClients = [...dataset.clients];
      const newClients: Client[] = [];
      const newInvoices: Invoice[] = [];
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
            createdAt: now,
            updatedAt: now,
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
        });
      }

      if (newInvoices.length === 0) {
        pushToast({
          title: 'No new documents to import',
          description:
            skipped > 0 ? `${skipped} duplicate invoice numbers were skipped.` : undefined,
          variant: 'info',
        });
        return { imported: 0, skipped, clientsCreated: 0 };
      }

      if (authMode === 'cloud' && cloudUser) {
        await importInvoicesBatchDb(cloudUser.id, newClients, newInvoices);
        setDataset((prev) => ({
          ...prev,
          clients: [...newClients, ...prev.clients],
          invoices: [...newInvoices, ...prev.invoices],
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          clients: [...newClients, ...prev.clients],
          invoices: [...newInvoices, ...prev.invoices],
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
        description:
          [
            newClients.length > 0
              ? `${newClients.length} new ${newClients.length === 1 ? 'client' : 'clients'} created`
              : null,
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
      cloudUser,
      activeOwnerId,
      dataset.invoices,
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
      const now = new Date().toISOString();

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
        createdAt: now,
      };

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

      if (authMode === 'cloud' && cloudUser) {
        await recordPaymentAtomicDb(cloudUser.id, createdPayment, newTx, invoiceUpdate);
        setDataset((prev) => ({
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
      } else {
        updateSandboxDataset((prev) => ({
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
      cloudUser,
      activeOwnerId,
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
      const existingPay = dataset.payments.find((p) => p.id === paymentId);
      if (!existingPay) return;
      const invoice = existingPay.invoiceId
        ? dataset.invoices.find((i) => i.id === existingPay.invoiceId)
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

      if (authMode === 'cloud' && cloudUser) {
        await editPaymentAtomicDb(
          paymentId,
          { ...patch, amount: updatedAmount },
          invoice ? newStatus : undefined
        );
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
      }
      pushToast({ title: 'Payment updated', variant: 'success' });
    },
    [authMode, cloudUser, dataset.payments, dataset.invoices, updateSandboxDataset, pushToast]
  );

  const saveTransaction = useCallback(
    async (input: Omit<Transaction, 'id' | 'ownerId'> & { id?: string }) => {
      const id = input.id || generateId('tx');
      const isEdit = Boolean(input.id && dataset.transactions.some((t) => t.id === input.id));
      const now = new Date().toISOString();
      const payload: Transaction = {
        ...input,
        id,
        ownerId: activeOwnerId,
        amount: roundCurrency(Number(input.amount) || 0, input.currency),
        updatedAt: now,
        ...(isEdit ? {} : { createdAt: now }),
      };

      if (authMode === 'cloud' && cloudUser) {
        await saveTransactionDb(cloudUser.id, payload, isEdit);
        setDataset((prev) => ({
          ...prev,
          transactions: isEdit
            ? prev.transactions.map((t) => (t.id === id ? payload : t))
            : [payload, ...prev.transactions],
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          transactions: isEdit
            ? prev.transactions.map((t) => (t.id === id ? payload : t))
            : [payload, ...prev.transactions],
        }));
      }
      pushToast({
        title: isEdit ? 'Transaction updated' : 'Transaction added',
        variant: 'success',
      });
    },
    [authMode, cloudUser, activeOwnerId, dataset.transactions, updateSandboxDataset, pushToast]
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
      if (authMode === 'cloud' && cloudUser) {
        await deleteTransactionDb(cloudUser.id, txId);
        setDataset((prev) => ({
          ...prev,
          transactions: prev.transactions.filter((t) => t.id !== txId),
        }));
      } else {
        updateSandboxDataset((prev) => ({
          ...prev,
          transactions: prev.transactions.filter((t) => t.id !== txId),
        }));
      }
      pushToast({ title: 'Transaction removed', variant: 'info' });
    },
    [authMode, cloudUser, dataset.transactions, updateSandboxDataset, pushToast]
  );

  // --- NOTIFICATIONS ---
  const markNotificationRead = useCallback(
    async (id: string) => {
      if (authMode === 'cloud' && cloudUser) {
        await markNotificationReadDb(cloudUser.id, id);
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
      await markAllNotificationsReadDb(cloudUser.id);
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
  }, [authMode, cloudUser, updateSandboxDataset]);

  const userMeta = (cloudUser?.user_metadata || {}) as Record<string, unknown>;
  const activeUserName =
    authMode === 'cloud'
      ? String(
          userMeta.full_name ||
            userMeta.name ||
            userMeta.display_name ||
            cloudUser?.email?.split('@')[0] ||
            'Account'
        )
      : dataset.businessProfile.businessName || 'Beyond Motion Creative Studios Pvt. Ltd.';
  const activeUserEmail =
    authMode === 'cloud'
      ? cloudUser?.email || ''
      : dataset.businessProfile.email || 'hello@beyondmotion.studio';
  const activeUserPhoto =
    authMode === 'cloud'
      ? String(userMeta.avatar_url || userMeta.picture || '')
      : '';

  return (
    <AppDataContext.Provider
      value={{
        authMode,
        authReady,
        loadingData,
        refreshingDashboard,
        passwordRecoveryActive,
        clearPasswordRecovery,
        refreshWorkspaceData,
        cloudUser,
        activeUserName,
        activeUserEmail,
        activeUserPhoto,
        businessProfile: dataset.businessProfile,
        settings: dataset.settings,
        clients: dataset.clients,
        invoices: dataset.invoices,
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
        loadSampleDataIntoCloud,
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
