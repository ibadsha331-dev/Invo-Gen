import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  LayoutGrid,
  LogOut,
  Menu,
  Search,
  Settings,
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

const NAV_ITEMS: { id: PageId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Overview', icon: LayoutGrid },
  { id: 'invoices', label: 'Invoices', icon: FileText },
  { id: 'clients', label: 'Clients', icon: Users },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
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
  const [dashboardCurrency, setDashboardCurrency] = useState<CurrencyCode>(settings.defaultCurrency);
  const hasCustomDashCurrency = useRef(false);
  const prevPageRef = useRef<PageId>(activePage);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (authMode !== 'cloud') return;
    const syncFromPath = () => {
      const page = parseWorkspacePageFromPath(window.location.pathname);
      if (page) {
        setActivePage(page);
      }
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

  // Global Cmd/Ctrl + K search shortcut & Escape handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (document.querySelector('[role="dialog"]')) return;
        setNotifOpen(false);
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Navigation context & prefills
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | undefined>();
  const [openNewInvoice, setOpenNewInvoice] = useState(false);
  const [openNewDocType, setOpenNewDocType] = useState<DocumentType>('invoice');
  const [prefillClientId, setPrefillClientId] = useState<string | undefined>();
  const [selectedClientId, setSelectedClientId] = useState<string | undefined>();
  const [openNewClient, setOpenNewClient] = useState(false);
  const [openNewPayment, setOpenNewPayment] = useState(false);
  const [selectedPaymentInvoiceId, setSelectedPaymentInvoiceId] = useState<string | undefined>();

  // Utility menus
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    if (!notifOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [notifOpen]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navigate = useCallback((target: WorkspaceNavTarget) => {
    setActivePage(target.page);
    if (authMode === 'cloud') {
      pushBrowserPath(WORKSPACE_PAGE_PATHS[target.page]);
    }
    setMobileNavOpen(false);
    setNotifOpen(false);
    setSelectedInvoiceId(target.page === 'invoices' ? target.invoiceId : undefined);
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
  }, [authMode]);

  const handleClearInvoicePrefills = useCallback(() => {
    setOpenNewInvoice(false);
    setOpenNewDocType('invoice');
    setPrefillClientId(undefined);
  }, []);

  const handleClearSelectedInvoiceId = useCallback(() => {
    setSelectedInvoiceId(undefined);
  }, []);

  const handleClearOpenNewClient = useCallback(() => {
    setOpenNewClient(false);
  }, []);

  const handleQuickCreateInvoiceForClient = useCallback((cid: string) => {
    setPrefillClientId(cid);
    setOpenNewDocType('invoice');
    setActivePage('invoices');
    if (authMode === 'cloud') {
      pushBrowserPath(WORKSPACE_PAGE_PATHS.invoices);
    }
    setOpenNewInvoice(true);
  }, [authMode]);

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
          (i.clientSnapshot.company || i.clientSnapshot.name).toLowerCase().includes(q)
      )
      .slice(0, 4)
      .forEach((i) =>
        out.push({
          type: isQuoteDocument(i) ? 'Quote' : 'Invoice',
          label: i.invoiceNumber,
          sub: i.clientSnapshot.company || i.clientSnapshot.name,
          onSelect: () => {
            navigate({ page: 'invoices', invoiceId: i.id });
            setGlobalSearch('');
          },
        })
      );

    clients
      .filter((c) => c.name.toLowerCase().includes(q) || (c.company || '').toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((c) =>
        out.push({
          type: 'Client',
          label: c.company || c.name,
          sub: c.email || c.name,
          onSelect: () => {
            navigate({ page: 'clients', clientId: c.id });
            setGlobalSearch('');
          },
        })
      );

    return out;
  }, [globalSearch, invoices, clients]);

  const initials =
    activeUserName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'IG';

  const renderSidebarContent = (isDrawer = false) => {
    const collapsed = !isDrawer && sidebarCollapsed;
    return (
      <div className="flex flex-col h-full min-h-0 px-[14px] py-[16px] gap-1">
        {/* Brand Header */}
        <div
          className={`flex items-center gap-2.5 pb-4 shrink-0 ${
            collapsed ? 'flex-col justify-center px-0' : 'justify-between px-2.5 pt-0.5'
          }`}
        >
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
            title={authMode === 'cloud' ? 'Visit INVO GEN Home' : 'Overview'}
            className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-85 transition-opacity"
          >
            <span className="w-[30px] h-[30px] rounded-[9px] bg-[var(--pri)] text-[var(--on)] grid place-items-center shrink-0">
              <span
                role="img"
                aria-label="INVO GEN logo"
                className="brand-logo-mark w-4 h-4 !bg-current"
              />
            </span>
            {!collapsed && (
              <span className="font-display text-[15px] font-semibold tracking-[0.05em] text-[var(--ink)] whitespace-nowrap">
                INVO GEN
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden lg:inline-flex p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors"
          >
            {sidebarCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Primary Navigation */}
        <nav className="flex-1 min-h-0 space-y-1 overflow-y-auto pr-0.5" aria-label="Main workspace navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate({ page: item.id })}
                className={`w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] lg:min-h-[40px] rounded-[12px] border text-[14px] transition-colors ${
                  collapsed ? 'justify-center px-0' : ''
                } ${
                  active
                    ? 'bg-[var(--c2)] border-[var(--line)] text-[var(--ink)] font-medium'
                    : 'border-transparent text-[var(--mute)] hover:bg-[var(--c2)] hover:text-[var(--ink)]'
                }`}
                title={collapsed ? item.label : undefined}
              >
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    active ? 'text-[var(--pri)]' : 'text-current'
                  }`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer: Demo Sync Card & User Profile */}
        <div className="mt-auto pt-2.5 shrink-0 space-y-2">
          {authMode === 'sandbox' && !collapsed && (
            <div className="p-3.5 rounded-[14px] bg-[var(--c2)] border border-[var(--line)] text-xs text-[var(--mute)] grid gap-0.5">
              <b className="text-[var(--ink)] font-medium">You are in a demo account now</b>
              <span className="leading-snug">BEYOND MOTION · Creative Media &amp; Production</span>
              <span className="leading-snug">We move ideas beyond imagination.</span>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setAuthModalOpen(true);
                }}
                className="mt-2 w-full py-2 px-3.5 text-[13px] font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] transition-all hover:-translate-y-0.5 text-center"
              >
                Sign in to Sync
              </button>
            </div>
          )}

          <div
            className={`flex items-center gap-2.5 px-2 py-1.5 rounded-[12px] ${
              collapsed ? 'justify-center px-0' : ''
            }`}
          >
          {activeUserPhoto && !avatarError ? (
            <img
              src={activeUserPhoto}
              alt={activeUserName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarError(true)}
              className="w-8 h-8 rounded-[10px] object-cover shrink-0 border border-[var(--line)]"
            />
          ) : (
            <div className="w-8 h-8 rounded-[10px] bg-[color-mix(in_srgb,var(--pri)_15%,transparent)] text-[var(--pri)] flex items-center justify-center font-display text-xs font-semibold shrink-0">
              {initials}
            </div>
          )}
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[var(--ink)] truncate">{activeUserName}</p>
              <p className="text-[11px] text-[var(--mute)] truncate">{activeUserEmail}</p>
            </div>
          )}
          {!collapsed && (
            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              disabled={signingOut}
              onClick={() => {
                setMobileNavOpen(false);
                if (authMode === 'sandbox') {
                  void logout();
                } else {
                  setConfirmSignOut(true);
                }
              }}
              className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[var(--c2)] transition-colors disabled:opacity-60"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
    );
  };

  return (
    <div className="ig-ws flex h-screen h-[100dvh] overflow-hidden print:h-auto print:overflow-visible">
      {/* Fixed Desktop/Laptop Sidebar (never scrolls with main content) */}
      <aside
        className={`no-print hidden lg:flex flex-col shrink-0 h-full overflow-hidden border-r border-[var(--line)] bg-[var(--bg)] transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[252px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile & Tablet Drawer Sidebar */}
      {mobileNavOpen && (
        <ModalPortal>
          <div className="no-print fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="relative w-[268px] max-w-[84vw] h-full max-h-[100dvh] overflow-hidden bg-[var(--card)] border-r border-[var(--line)] z-10 pb-[env(safe-area-inset-bottom,0px)]">
              {renderSidebarContent(true)}
            </aside>
          </div>
        </ModalPortal>
      )}

      {/* Main Column (Top bar fixed, only main viewport scrolls) */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden print:h-auto print:overflow-visible">
        {/* Fixed Top Utility Bar */}
        <header className="no-print shrink-0 relative z-30 flex items-center gap-2 sm:gap-3 px-3.5 sm:px-6 lg:px-8 py-2 sm:py-3 backdrop-blur-[14px] bg-[color-mix(in_srgb,var(--bg)_86%,transparent)] border-b border-[var(--line)]">
          <div className="flex items-center gap-2 lg:hidden shrink-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="w-11 h-11 sm:w-10 sm:h-10 rounded-full border border-[var(--line)] bg-[var(--c2)] inline-grid place-items-center text-[var(--ink)]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-[8px] bg-[var(--pri)] text-[var(--on)] grid place-items-center shrink-0">
                <span
                  role="img"
                  aria-label="INVO GEN logo"
                  className="brand-logo-mark w-3.5 h-3.5 !bg-current"
                />
              </span>
              <span className="hidden min-[420px]:inline font-display text-sm font-semibold tracking-[0.05em] text-[var(--ink)] whitespace-nowrap">
                INVO GEN
              </span>
            </div>
          </div>

          {authMode === 'sandbox' && (
            <div className="hidden xl:inline-flex items-center gap-2 mr-auto px-3.5 py-1.5 rounded-full text-xs text-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_12%,transparent)] border border-[color-mix(in_srgb,var(--pri)_25%,transparent)] truncate max-w-[460px]">
              <span className="truncate">
                You are in a demo account now · BEYOND MOTION (INR · IST UTC+5:30)
              </span>
            </div>
          )}

          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 ml-auto flex-1 sm:flex-initial justify-end">
            {/* Global Search Pill */}
            <div className="relative flex-1 min-w-0 sm:flex-initial sm:w-[230px] md:w-[260px]">
              <label className="flex items-center gap-2 px-3 sm:px-3.5 py-2 min-h-[42px] sm:min-h-0 rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] focus-within:border-[var(--pri)] transition-colors">
                <Search className="w-4 h-4 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="search"
                  aria-label="Search invoices and clients"
                  value={globalSearch}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchResults.length > 0) {
                      e.preventDefault();
                      searchResults[0].onSelect();
                    }
                  }}
                  placeholder="Search invoices"
                  className="bg-transparent border-0 outline-none w-full text-[13.5px] text-[var(--ink)] placeholder-[var(--mute)] min-w-0"
                />
              </label>

              {searchFocused && searchResults.length > 0 && (
                <div className="fixed sm:absolute left-3.5 right-3.5 sm:left-0 sm:right-0 top-[62px] sm:top-full sm:mt-2 sm:min-w-[280px] bg-[var(--card)] border border-[var(--line)] rounded-[16px] shadow-[var(--sh)] overflow-hidden z-50">
                  {searchResults.map((res, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onMouseDown={res.onSelect}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--c2)] flex items-center justify-between gap-2 border-b last:border-b-0 border-[var(--line)] transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[var(--ink)] truncate">{res.label}</p>
                        <p className="text-[11px] text-[var(--mute)] truncate">{res.sub}</p>
                      </div>
                      <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-[color-mix(in_srgb,var(--pri)_14%,transparent)] text-[var(--pri)] shrink-0">
                        {res.type}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Circular Notifications Bell */}
            <div ref={notifContainerRef} className="relative shrink-0">
              <button
                type="button"
                aria-label="Notifications"
                title="Notifications"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative w-11 h-11 sm:w-10 sm:h-10 lg:w-[38px] lg:h-[38px] rounded-full border border-[var(--line)] bg-[var(--c2)] grid place-items-center text-[var(--ink)] hover:border-[var(--pri)] transition-colors"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadCount > 0 && (
                  <b className="absolute -top-[2px] -right-[2px] min-w-[16px] h-[16px] px-1 rounded-[9px] bg-[var(--bad)] text-white text-[10px] font-semibold leading-[16px] text-center font-inter-num">
                    {unreadCount}
                  </b>
                )}
              </button>

              {notifOpen && (
                <div className="fixed sm:absolute left-3.5 right-3.5 sm:left-auto sm:right-0 top-[62px] sm:top-full sm:mt-2 sm:w-80 bg-[var(--card)] border border-[var(--line)] rounded-[20px] shadow-[var(--sh)] p-4 space-y-2.5 z-50">
                  <div className="flex items-center justify-between px-1">
                    <span className="font-display text-sm font-semibold text-[var(--ink)]">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllNotificationsRead()}
                        className="text-xs text-[var(--pri)] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[var(--line)] max-h-64 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-[var(--mute)] py-6 text-center">No notifications.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className={`w-full text-left py-2.5 px-2 rounded-[10px] hover:bg-[var(--c2)] transition-colors ${
                            n.read ? 'opacity-60' : ''
                          }`}
                        >
                          <p className="text-xs font-medium text-[var(--ink)]">{n.title}</p>
                          <p className="text-[11px] text-[var(--mute)] mt-0.5">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Independent Scrollable Main Viewport */}
        <div
          id="workspace-main-scroll"
          ref={mainScrollRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain print:overflow-visible"
        >
          <main className="px-3.5 pt-4 pb-8 sm:px-6 md:px-8 sm:pt-6 sm:pb-12 lg:pb-[72px] max-w-[1200px] w-full mx-auto">
            {authMode === 'sandbox' && (
              <div className="no-print lg:hidden mb-4 sm:mb-5 px-3.5 py-2.5 rounded-[16px] bg-[color-mix(in_srgb,var(--pri)_12%,transparent)] border border-[color-mix(in_srgb,var(--pri)_25%,transparent)] flex items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--pri)] truncate">
                    Demo account · BEYOND MOTION (INR · IST UTC+5:30)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-full bg-[var(--pri)] text-[var(--on)] shrink-0 whitespace-nowrap"
                >
                  Sign in
                </button>
              </div>
            )}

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
              {activePage === 'settings' && <SettingsView />}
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
  );
};
