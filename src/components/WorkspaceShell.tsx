import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig, motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  CreditCard,
  FileText,
  LayoutGrid,
  LayoutTemplate,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { isQuoteDocument } from '../lib/finance';
import {
  WORKSPACE_PAGE_PATHS,
  parseWorkspacePageFromPath,
  pushBrowserPath,
  type WorkspacePageId,
} from '../lib/routing';
import { formatClientName, formatClientPrimaryLabel } from '../lib/salutation';
import { AuthModal } from './AuthModal';
import { DashboardSkeleton } from './ui/MotionPrimitives';
import { ConfirmDialog, ModalPortal, SkeletonTable } from './ui/SharedUi';
import { ClientsView } from './views/ClientsView';
import { DashboardView, type WorkspaceNavTarget } from './views/DashboardView';
import { InvoicesView } from './views/InvoicesView';
import { PaymentsView } from './views/PaymentsView';
import { ReportsView } from './views/ReportsView';
import { SettingsView } from './views/SettingsView';
import { TransactionsView } from './views/TransactionsView';
import type { CurrencyCode, DocumentType } from '../types/models';

type PageId = WorkspacePageId;
type SettingsSection = 'overview' | 'extended' | 'account';

interface NavItemDef {
  id: string;
  page: PageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  settingsSection?: SettingsSection;
}

const PRIMARY_NAV_ITEMS: NavItemDef[] = [
  { id: 'dashboard', page: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
  { id: 'invoices', page: 'invoices', label: 'Invoices', icon: FileText },
  { id: 'clients', page: 'clients', label: 'Clients', icon: Users },
  { id: 'payments', page: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'reports', page: 'reports', label: 'Reports', icon: BarChart3 },
];

const SECONDARY_NAV_ITEMS: NavItemDef[] = [
  { id: 'transactions', page: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
  {
    id: 'templates',
    page: 'settings',
    settingsSection: 'extended',
    label: 'Templates & Details',
    icon: LayoutTemplate,
  },
  {
    id: 'settings',
    page: 'settings',
    settingsSection: 'overview',
    label: 'Settings',
    icon: Settings,
  },
];

export const WorkspaceShell: React.FC = () => {
  const {
    authMode,
    loadingData,
    refreshWorkspaceData,
    activeUserName,
    activeUserEmail,
    activeUserPhoto,
    settings,
    updateSettings,
    clients,
    invoices,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    setShowLandingForSignedIn,
    logout,
  } = useAppData();

  const [activePage, setActivePage] = useState<PageId>(() =>
    authMode === 'cloud'
      ? (parseWorkspacePageFromPath(window.location.pathname) ?? 'dashboard')
      : 'dashboard'
  );
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('overview');
  const [dashboardCurrency, setDashboardCurrency] = useState<CurrencyCode>(settings.defaultCurrency);
  const hasCustomDashCurrency = useRef(false);
  const prevPageRef = useRef<PageId>(activePage);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (authMode !== 'cloud') return;
    const syncFromPath = () => {
      const page = parseWorkspacePageFromPath(window.location.pathname);
      if (page) setActivePage(page);
    };
    syncFromPath();
    window.addEventListener('popstate', syncFromPath);
    return () => window.removeEventListener('popstate', syncFromPath);
  }, [authMode]);

  useEffect(() => {
    if (!hasCustomDashCurrency.current) {
      setDashboardCurrency(settings.defaultCurrency);
    }
  }, [settings.defaultCurrency]);

  useEffect(() => {
    const prevPage = prevPageRef.current;
    prevPageRef.current = activePage;
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    if (prevPage !== 'dashboard' && activePage === 'dashboard') {
      void refreshWorkspaceData({ showSkeleton: false });
    }
  }, [activePage, refreshWorkspaceData]);

  // Utility states
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  // Navigation context & prefills
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | undefined>();
  const [openNewInvoice, setOpenNewInvoice] = useState(false);
  const [openNewDocType, setOpenNewDocType] = useState<DocumentType>('invoice');
  const [prefillClientId, setPrefillClientId] = useState<string | undefined>();
  const [selectedClientId, setSelectedClientId] = useState<string | undefined>();
  const [openNewClient, setOpenNewClient] = useState(false);
  const [openNewPayment, setOpenNewPayment] = useState(false);
  const [selectedPaymentInvoiceId, setSelectedPaymentInvoiceId] = useState<string | undefined>();
  const [openEditInvoiceId, setOpenEditInvoiceId] = useState<string | undefined>();

  // Global Cmd/Ctrl + K search shortcut & Escape handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        setNotifOpen(false);
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
      } else if (e.key === 'Escape') {
        if (document.querySelector('[role="dialog"]')) return;
        setNotifOpen(false);
        setSearchOpen(false);
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (notifOpen && notifContainerRef.current && !notifContainerRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (searchOpen && searchContainerRef.current && !searchContainerRef.current.contains(target)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [notifOpen, searchOpen]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navigate = useCallback(
    (target: WorkspaceNavTarget, opts?: { settingsSection?: SettingsSection }) => {
      setActivePage(target.page);
      if (target.page === 'settings') {
        const nextSec = opts?.settingsSection ?? target.settingsSection ?? 'overview';
        setSettingsSection(nextSec);
      }
      if (authMode === 'cloud') {
        pushBrowserPath(WORKSPACE_PAGE_PATHS[target.page]);
      }
      setMobileNavOpen(false);
      setNotifOpen(false);
      setSearchOpen(false);
      setSelectedInvoiceId(target.page === 'invoices' ? target.invoiceId : undefined);
      setOpenEditInvoiceId(
        target.page === 'invoices' && target.action === 'edit' ? target.invoiceId : undefined
      );
      setOpenNewDocType(
        target.page === 'invoices' && target.action === 'new-quote' ? 'quote' : 'invoice'
      );
      setOpenNewInvoice(
        target.page === 'invoices' && (target.action === 'new' || target.action === 'new-quote')
      );
      setSelectedClientId(target.page === 'clients' ? target.clientId : undefined);
      setOpenNewClient(target.page === 'clients' && target.action === 'new');
      setOpenNewPayment(target.page === 'payments' && target.action === 'new');
      setSelectedPaymentInvoiceId(target.page === 'payments' ? target.invoiceId : undefined);
    },
    [authMode]
  );

  const handleClearInvoicePrefills = useCallback(() => {
    setOpenNewInvoice(false);
    setOpenNewDocType('invoice');
    setPrefillClientId(undefined);
  }, []);

  const handleClearSelectedInvoiceId = useCallback(() => {
    setSelectedInvoiceId(undefined);
    setOpenEditInvoiceId(undefined);
  }, []);

  const handleClearOpenNewClient = useCallback(() => {
    setOpenNewClient(false);
  }, []);

  const handleQuickCreateInvoiceForClient = useCallback(
    (cid: string) => {
      setPrefillClientId(cid);
      setOpenNewDocType('invoice');
      setActivePage('invoices');
      if (authMode === 'cloud') {
        pushBrowserPath(WORKSPACE_PAGE_PATHS.invoices);
      }
      setOpenNewInvoice(true);
    },
    [authMode]
  );

  const handleClearOpenNewPayment = useCallback(() => {
    setOpenNewPayment(false);
  }, []);

  const handleClearUpiInvoiceId = useCallback(() => {
    setSelectedPaymentInvoiceId(undefined);
  }, []);

  const handleDashboardCurrencyChange = useCallback((code: CurrencyCode) => {
    hasCustomDashCurrency.current = true;
    setDashboardCurrency(code);
  }, []);

  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    const out: { type: string; label: string; sub: string; onSelect: () => void }[] = [];

    invoices
      .filter(
        (i) =>
          i.invoiceNumber.toLowerCase().includes(q) ||
          formatClientPrimaryLabel(i.clientSnapshot).toLowerCase().includes(q) ||
          formatClientName(i.clientSnapshot.name, i.clientSnapshot.salutation)
            .toLowerCase()
            .includes(q)
      )
      .slice(0, 4)
      .forEach((i) =>
        out.push({
          type: isQuoteDocument(i) ? 'Quote' : 'Invoice',
          label: i.invoiceNumber,
          sub: formatClientPrimaryLabel(i.clientSnapshot),
          onSelect: () => {
            navigate({ page: 'invoices', invoiceId: i.id });
            setGlobalSearch('');
            setSearchOpen(false);
          },
        })
      );

    clients
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          formatClientName(c.name, c.salutation).toLowerCase().includes(q) ||
          (c.company || '').toLowerCase().includes(q)
      )
      .slice(0, 4)
      .forEach((c) =>
        out.push({
          type: 'Client',
          label: formatClientPrimaryLabel(c),
          sub: c.email || formatClientName(c.name, c.salutation),
          onSelect: () => {
            navigate({ page: 'clients', clientId: c.id });
            setGlobalSearch('');
            setSearchOpen(false);
          },
        })
      );

    return out;
  }, [globalSearch, invoices, clients, navigate]);

  const initials =
    activeUserName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'IG';

  const isNavItemActive = (item: NavItemDef): boolean => {
    if (item.page === 'settings') {
      if (activePage !== 'settings') return false;
      if (item.settingsSection === 'extended') return settingsSection === 'extended';
      return settingsSection !== 'extended';
    }
    return activePage === item.id;
  };

  const handleToggleTheme = () => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    void updateSettings({ theme: nextTheme });
  };

  const handleSignOutClick = () => {
    setMobileNavOpen(false);
    if (authMode === 'sandbox') {
      void logout();
    } else {
      setConfirmSignOut(true);
    }
  };

  const renderBrand = () => (
    <button
      type="button"
      onClick={() => {
        if (authMode === 'cloud') {
          pushBrowserPath('/');
          setShowLandingForSignedIn(true);
        } else {
          navigate({ page: 'dashboard' });
        }
      }}
      title={authMode === 'cloud' ? 'Visit Invoi Gen Home' : 'Dashboard'}
      className="flex items-center gap-2.5 text-left hover:opacity-90 transition-opacity shrink-0 cursor-pointer"
    >
      <span className="w-8 h-8 rounded-[8px] bg-[#4869B2] text-white grid place-items-center shrink-0">
        <span role="img" aria-label="Invoi Gen logo" className="brand-logo-mark w-4 h-4" />
      </span>
      <span className="font-display text-[15px] font-semibold tracking-[-0.02em] text-[var(--ink)] whitespace-nowrap">
        Invoi Gen
      </span>
    </button>
  );

  const renderNavItem = (item: NavItemDef) => {
    const Icon = item.icon;
    const active = isNavItemActive(item);
    return (
      <button
        key={item.id}
        type="button"
        aria-current={active ? 'page' : undefined}
        onClick={() =>
          navigate(
            { page: item.page },
            item.settingsSection ? { settingsSection: item.settingsSection } : undefined
          )
        }
        className={`w-full h-[38px] px-3 rounded-[8px] flex items-center gap-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
          active
            ? 'bg-[var(--pri-soft)] text-[var(--pri-h)] dark:text-[#D5E2F8]'
            : 'text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--surface-soft)]'
        }`}
      >
        <Icon className={`w-[16px] h-[16px] shrink-0 ${active ? 'text-[var(--pri)]' : ''}`} />
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  const renderSidebarFooter = () => (
    <div className="p-3.5 border-t border-[var(--line)] space-y-2.5 shrink-0">
      {authMode === 'sandbox' && (
        <button
          type="button"
          onClick={() => {
            setMobileNavOpen(false);
            setAuthModalOpen(true);
          }}
          className="w-full ig-btn-primary !min-h-[34px] !text-[12px]"
        >
          Sign in to sync
        </button>
      )}
      <div className="flex items-center gap-2.5">
        {activeUserPhoto && !avatarError ? (
          <img
            src={activeUserPhoto}
            alt={activeUserName}
            referrerPolicy="no-referrer"
            onError={() => setAvatarError(true)}
            className="w-8 h-8 rounded-[8px] object-cover shrink-0 border border-[var(--line)]"
          />
        ) : (
          <span className="w-8 h-8 rounded-[8px] bg-[#292D35] text-[#F4F6FA] grid place-items-center font-display text-[11px] font-semibold shrink-0">
            {initials}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-[var(--ink)] truncate leading-tight">
            {activeUserName}
          </p>
          <p className="text-[11px] text-[var(--mute)] truncate mt-0.5 leading-tight">
            {authMode === 'sandbox' ? 'Demo workspace' : activeUserEmail}
          </p>
        </div>
        <button
          type="button"
          aria-label="Sign out"
          title="Sign out"
          onClick={handleSignOutClick}
          className="w-8 h-8 rounded-[8px] hover:bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] text-[var(--mute)] hover:text-[var(--bad)] grid place-items-center transition-colors cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  const pageLabel = useMemo(() => {
    if (activePage === 'settings' && settingsSection === 'extended') return 'Templates & Details';
    const match = [...PRIMARY_NAV_ITEMS, ...SECONDARY_NAV_ITEMS].find((i) => i.page === activePage);
    return match?.label || 'Dashboard';
  }, [activePage, settingsSection]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="ig-ws flex h-screen h-[100dvh] overflow-hidden print:h-auto print:overflow-visible">
        {/* Desktop Left Sidebar */}
        <aside className="no-print hidden lg:flex flex-col w-[240px] shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--line)]">
          <div className="h-[60px] px-5 flex items-center border-b border-[var(--line)] shrink-0">
            {renderBrand()}
          </div>

          <nav
            aria-label="Workspace navigation"
            className="flex-1 overflow-y-auto px-3 py-4 flex flex-col gap-5"
          >
            <div className="space-y-1">
              <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--mute)]/80">
                Workspace
              </p>
              {PRIMARY_NAV_ITEMS.map(renderNavItem)}
            </div>

            <div className="space-y-1">
              <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--mute)]/80">
                Manage
              </p>
              {SECONDARY_NAV_ITEMS.map(renderNavItem)}
            </div>
          </nav>

          {renderSidebarFooter()}
        </aside>

        {/* Mobile Slide-Over Drawer */}
        <AnimatePresence>
          {mobileNavOpen && (
            <ModalPortal>
              <div className="no-print fixed inset-0 z-50 lg:hidden flex">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="fixed inset-0 bg-[#182235]/45 backdrop-blur-[2px]"
                  onClick={() => setMobileNavOpen(false)}
                />
                <motion.aside
                  initial={{ x: '-100%' }}
                  animate={{ x: 0 }}
                  exit={{ x: '-100%' }}
                  transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                  className="relative w-[264px] max-w-[85vw] h-full max-h-[100dvh] bg-[var(--card)] border-r border-[var(--line)] z-10 shadow-[var(--sh)] flex flex-col pb-[env(safe-area-inset-bottom,0px)]"
                >
                  <div className="h-[60px] px-4 flex items-center justify-between border-b border-[var(--line)] shrink-0">
                    {renderBrand()}
                    <button
                      type="button"
                      aria-label="Close navigation menu"
                      onClick={() => setMobileNavOpen(false)}
                      className="w-8 h-8 rounded-[8px] border border-[var(--line)] hover:bg-[var(--surface-soft)] grid place-items-center text-[var(--mute)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <nav
                    aria-label="Mobile workspace navigation"
                    className="flex-1 overflow-y-auto px-3 py-4 flex flex-col gap-5"
                  >
                    <div className="space-y-1">
                      <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--mute)]/80">
                        Workspace
                      </p>
                      {PRIMARY_NAV_ITEMS.map(renderNavItem)}
                    </div>
                    <div className="space-y-1">
                      <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--mute)]/80">
                        Manage
                      </p>
                      {SECONDARY_NAV_ITEMS.map(renderNavItem)}
                    </div>
                  </nav>

                  {renderSidebarFooter()}
                </motion.aside>
              </div>
            </ModalPortal>
          )}
        </AnimatePresence>

        {/* Right Workspace Column: Compact Top Utility Bar + Scrollable Main */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <header className="no-print shrink-0 relative z-20 h-[60px] px-4 sm:px-6 lg:px-8 border-b border-[var(--line)] bg-[var(--card)]/85 backdrop-blur-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden w-9 h-9 rounded-[8px] border border-[var(--line)] bg-[var(--card)] inline-grid place-items-center text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors shrink-0 cursor-pointer"
              >
                <Menu className="w-[17px] h-[17px]" />
              </button>
              <span className="font-display text-[14.5px] font-medium text-[var(--ink)] truncate lg:hidden">
                {pageLabel}
              </span>

              {/* Desktop Search Trigger */}
              <div ref={searchContainerRef} className="relative hidden sm:block">
                <button
                  type="button"
                  aria-label="Search invoices and clients"
                  onClick={() => {
                    setSearchOpen((prev) => {
                      const next = !prev;
                      if (next) window.setTimeout(() => searchInputRef.current?.focus(), 20);
                      return next;
                    });
                    setNotifOpen(false);
                  }}
                  className="h-[34px] w-[220px] md:w-[260px] px-3 rounded-[8px] border border-[var(--line)] bg-[var(--surface-soft)] hover:border-[var(--border-strong)] inline-flex items-center justify-between gap-2 text-[12.5px] text-[var(--mute)] transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Search invoices, clients...</span>
                  </span>
                  <kbd className="text-[10px] font-medium px-1.5 py-0.5 rounded-[5px] bg-[var(--card)] border border-[var(--line)] text-[var(--mute)] shrink-0">
                    ⌘K
                  </kbd>
                </button>

                <AnimatePresence>
                  {searchOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -4, scale: 0.99 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.99 }}
                      transition={{ duration: 0.15, ease: [0.2, 0.8, 0.2, 1] }}
                      className="absolute left-0 top-full mt-2 w-[360px] max-w-[90vw] bg-[var(--card)] border border-[var(--line)] rounded-[12px] shadow-[var(--sh)] p-2.5 z-50"
                    >
                      <label className="flex items-center gap-2 px-3 h-[36px] rounded-[8px] bg-[var(--surface-soft)] border border-[var(--line)] focus-within:border-[var(--pri)] transition-colors">
                        <Search className="w-4 h-4 text-[var(--mute)] shrink-0" />
                        <input
                          ref={searchInputRef}
                          type="search"
                          aria-label="Search invoices and clients"
                          value={globalSearch}
                          onChange={(e) => setGlobalSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && searchResults.length > 0) {
                              e.preventDefault();
                              searchResults[0].onSelect();
                            }
                          }}
                          placeholder="Invoice number, client, or company..."
                          className="bg-transparent border-0 outline-none w-full text-[13px] text-[var(--ink)] placeholder-[var(--mute)] min-w-0"
                        />
                        {globalSearch && (
                          <button
                            type="button"
                            onClick={() => setGlobalSearch('')}
                            className="text-[var(--mute)] hover:text-[var(--ink)] p-0.5 rounded cursor-pointer"
                            aria-label="Clear search"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </label>

                      {globalSearch.trim() ? (
                        searchResults.length > 0 ? (
                          <div className="mt-2 divide-y divide-[var(--line)] max-h-64 overflow-y-auto">
                            {searchResults.map((res, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={res.onSelect}
                                className="w-full px-3 py-2 text-left hover:bg-[var(--surface-soft)] flex items-center justify-between gap-2 rounded-[8px] transition-colors cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <p className="text-[12.5px] font-medium text-[var(--ink)] truncate">
                                    {res.label}
                                  </p>
                                  <p className="text-[11px] text-[var(--mute)] truncate">{res.sub}</p>
                                </div>
                                <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-[var(--pri-soft)] text-[var(--pri-h)] dark:text-[#D5E2F8] shrink-0">
                                  {res.type}
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-[var(--mute)] py-4 text-center">
                            No matching invoices or clients.
                          </p>
                        )
                      ) : (
                        <p className="text-[11.5px] text-[var(--mute)] px-2 pt-2.5 pb-1">
                          Jump directly to any invoice, quote, or client.
                        </p>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {authMode === 'sandbox' && (
                <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-[var(--pri-soft)] text-[var(--pri-h)] dark:text-[#D5E2F8]">
                  Demo mode
                </span>
              )}

              <button
                type="button"
                aria-label="Search invoices and clients"
                onClick={() => {
                  setSearchOpen((prev) => {
                    const next = !prev;
                    if (next) window.setTimeout(() => searchInputRef.current?.focus(), 20);
                    return next;
                  });
                  setNotifOpen(false);
                }}
                className="sm:hidden w-9 h-9 rounded-[8px] border border-[var(--line)] bg-[var(--card)] grid place-items-center text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer"
              >
                <Search className="w-[15px] h-[15px]" />
              </button>

              <button
                type="button"
                aria-label={settings.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={settings.theme === 'dark' ? 'Light mode' : 'Dark mode'}
                onClick={handleToggleTheme}
                className="w-9 h-9 rounded-[8px] border border-[var(--line)] bg-[var(--card)] hover:bg-[var(--surface-soft)] grid place-items-center text-[var(--ink)] transition-colors cursor-pointer"
              >
                {settings.theme === 'dark' ? (
                  <Sun className="w-[15px] h-[15px]" />
                ) : (
                  <Moon className="w-[15px] h-[15px]" />
                )}
              </button>

              <div ref={notifContainerRef} className="relative">
                <button
                  type="button"
                  aria-label="Notifications"
                  title="Notifications"
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    setSearchOpen(false);
                  }}
                  className="relative w-9 h-9 rounded-[8px] border border-[var(--line)] bg-[var(--card)] grid place-items-center text-[var(--ink)] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer"
                >
                  <Bell className="w-[15px] h-[15px]" />
                  {unreadCount > 0 && (
                    <b className="absolute -top-[3px] -right-[3px] min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--bad)] text-white text-[9.5px] font-semibold leading-[16px] text-center font-inter-num">
                      {unreadCount}
                    </b>
                  )}
                </button>

                <AnimatePresence>
                  {notifOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -4, scale: 0.99 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.99 }}
                      transition={{ duration: 0.15, ease: [0.2, 0.8, 0.2, 1] }}
                      className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 top-[66px] sm:top-full sm:mt-2 sm:w-80 bg-[var(--card)] border border-[var(--line)] rounded-[12px] shadow-[var(--sh)] p-3.5 space-y-2 z-50"
                    >
                      <div className="flex items-center justify-between px-1">
                        <span className="font-display text-[13.5px] font-semibold text-[var(--ink)]">
                          Notifications
                        </span>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void markAllNotificationsRead()}
                            className="text-[11.5px] font-medium text-[var(--pri)] hover:underline cursor-pointer"
                          >
                            Mark all read
                          </button>
                        )}
                      </div>
                      <div className="divide-y divide-[var(--line)] max-h-64 overflow-y-auto">
                        {notifications.length === 0 ? (
                          <p className="text-xs text-[var(--mute)] py-6 text-center">
                            No notifications.
                          </p>
                        ) : (
                          notifications.map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => void markNotificationRead(n.id)}
                              className={`w-full text-left py-2.5 px-2 rounded-[8px] hover:bg-[var(--surface-soft)] transition-colors cursor-pointer ${
                                n.read ? 'opacity-60' : ''
                              }`}
                            >
                              <p className="text-xs font-medium text-[var(--ink)]">{n.title}</p>
                              <p className="text-[11px] text-[var(--mute)] mt-0.5">{n.message}</p>
                            </button>
                          ))
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </header>

          {/* Main Scrollable Content */}
          <div
            id="workspace-main-scroll"
            ref={mainScrollRef}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain print:overflow-visible"
          >
            <main className="px-4 py-6 sm:px-6 lg:px-8 max-w-[1320px] w-full mx-auto pb-12">
              {loadingData ? (
                activePage === 'dashboard' ? <DashboardSkeleton /> : <SkeletonTable rows={6} />
              ) : (
                <div key={activePage} className="animate-view-enter">
                  {activePage === 'dashboard' && (
                    <DashboardView
                      onNavigate={navigate}
                      selectedCurrency={dashboardCurrency}
                      onCurrencyChange={handleDashboardCurrencyChange}
                    />
                  )}
                  {activePage === 'invoices' && (
                    <InvoicesView
                      initialInvoiceId={selectedInvoiceId}
                      initialEditInvoiceId={openEditInvoiceId}
                      onClearInvoiceId={handleClearSelectedInvoiceId}
                      initialOpenNew={openNewInvoice}
                      initialDocumentType={openNewDocType}
                      prefillClientId={prefillClientId}
                      onClearPrefills={handleClearInvoicePrefills}
                      onNavigate={navigate}
                    />
                  )}
                  {activePage === 'clients' && (
                    <ClientsView
                      initialClientId={selectedClientId}
                      initialOpenNew={openNewClient}
                      onClearOpenNew={handleClearOpenNewClient}
                      onNavigate={navigate}
                      onQuickCreateInvoiceForClient={handleQuickCreateInvoiceForClient}
                    />
                  )}
                  {activePage === 'payments' && (
                    <PaymentsView
                      initialOpenRecord={openNewPayment}
                      onClearOpenRecord={handleClearOpenNewPayment}
                      initialUpiInvoiceId={selectedPaymentInvoiceId}
                      onClearUpiInvoiceId={handleClearUpiInvoiceId}
                      onNavigate={navigate}
                    />
                  )}
                  {activePage === 'transactions' && <TransactionsView />}
                  {activePage === 'reports' && <ReportsView />}
                  {activePage === 'settings' && <SettingsView initialSection={settingsSection} />}
                </div>
              )}
            </main>
          </div>
        </div>

        <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />

        <ConfirmDialog
          open={confirmSignOut && authMode === 'cloud'}
          title="Sign out of your account?"
          description="You will be signed out on this device and returned to the home page. Your cloud data stays safely saved."
          confirmLabel="Sign Out"
          destructive
          busy={signingOut}
          onCancel={() => {
            if (!signingOut) setConfirmSignOut(false);
          }}
          onConfirm={async () => {
            if (signingOut) return;
            setSigningOut(true);
            try {
              await logout();
              setConfirmSignOut(false);
            } finally {
              setSigningOut(false);
            }
          }}
        />
      </div>
    </MotionConfig>
  );
};
