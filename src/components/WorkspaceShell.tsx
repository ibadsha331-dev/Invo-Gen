import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Moon,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { isQuoteDocument } from '../lib/finance';
import { AuthModal } from './AuthModal';
import { DashboardSkeleton } from './ui/MotionPrimitives';
import { SkeletonTable } from './ui/SharedUi';
import { ClientsView } from './views/ClientsView';
import { DashboardView, type WorkspaceNavTarget } from './views/DashboardView';
import { InvoicesView } from './views/InvoicesView';
import { PaymentsView } from './views/PaymentsView';
import { ReportsView } from './views/ReportsView';
import { SettingsView } from './views/SettingsView';
import { TransactionsView } from './views/TransactionsView';
import type { CurrencyCode, DocumentType } from '../types/models';

type PageId =
  | 'dashboard'
  | 'invoices'
  | 'clients'
  | 'payments'
  | 'transactions'
  | 'reports'
  | 'settings';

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
    updateSettings,
    logout,
  } = useAppData();

  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [dashboardCurrency, setDashboardCurrency] = useState<CurrencyCode>(settings.defaultCurrency);
  const hasCustomDashCurrency = useRef(false);
  const prevPageRef = useRef<PageId>('dashboard');

  useEffect(() => {
    if (!hasCustomDashCurrency.current) {
      setDashboardCurrency(settings.defaultCurrency);
    }
  }, [settings.defaultCurrency]);

  useEffect(() => {
    const prevPage = prevPageRef.current;
    prevPageRef.current = activePage;
    if (prevPage !== 'dashboard' && activePage === 'dashboard') {
      void refreshWorkspaceData({ showSkeleton: true });
    }
  }, [activePage, refreshWorkspaceData]);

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

  // Utility menus
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navigate = (target: WorkspaceNavTarget) => {
    setActivePage(target.page);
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
  };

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

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand Header */}
      <div className={`px-4 pt-5 pb-3 flex items-center gap-2 ${sidebarCollapsed ? 'flex-col justify-center' : 'justify-between'}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            role="img"
            aria-label="INVO GEN logo"
            className="brand-logo-mark w-5 h-5"
          />
          {!sidebarCollapsed && (
            <span className="font-display text-[15px] font-bold tracking-tight text-[#111827] dark:text-[#F3F6FA] whitespace-nowrap">
              INVO GEN
            </span>
          )}
        </div>
        <button
          type="button"
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setSidebarCollapsed((c) => !c)}
          className="hidden lg:inline-flex p-1.5 rounded-md text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA] hover:bg-[#E5EAF0]/70 dark:hover:bg-[#16202C] transition-colors"
        >
          {sidebarCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-[#64748B] dark:text-[#94A3B8]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto" aria-label="Main workspace navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate({ page: item.id })}
              className={`w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] lg:min-h-0 rounded-lg text-[13.5px] transition-colors ${
                active
                  ? 'bg-[#E1EFFA] dark:bg-[#17304A] text-[#111827] dark:text-[#F3F6FA] font-medium'
                  : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#E8EEF4] dark:hover:bg-[#16202C] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
              }`}
              title={sidebarCollapsed ? item.label : undefined}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active ? 'text-[#2B82C9] dark:text-[#6FB7EE]' : 'text-[#64748B] dark:text-[#94A3B8]'
                }`}
              />
              {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Sidebar Footer: Account */}
      <div className="p-3 border-t border-[#E5EAF0] dark:border-[#1F2A37] space-y-2.5">

        {authMode === 'sandbox' && !sidebarCollapsed && (
          <div className="p-2.5 rounded-lg bg-[#E5F1FA]/70 dark:bg-[#17304A]/50 border border-[#BFDBFE] dark:border-[#24476B] space-y-2">
            <div className="space-y-0.5">
              <p className="text-[11px] font-semibold text-[#1E6091] dark:text-[#6FB7EE]">
                You are in a demo account now
              </p>
              <p className="text-[11px] font-medium text-[#111827] dark:text-[#F3F6FA]">
                BEYOND MOTION · Creative Media & Production
              </p>
              <p className="text-[10.5px] text-[#64748B] dark:text-[#94A3B8]">
                We move ideas beyond imagination.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full py-1.5 px-2.5 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#216CAD] text-white transition-colors"
            >
              Sign In to Sync
            </button>
          </div>
        )}

        <div className="flex items-center gap-2.5 px-1.5 py-1">
          {activeUserPhoto && !avatarError ? (
            <img
              src={activeUserPhoto}
              alt={activeUserName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarError(true)}
              className="w-7 h-7 rounded-full object-cover shrink-0 border border-[#E5EAF0] dark:border-[#1F2A37]"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-[#E5F1FA] dark:bg-[#17304A] text-[#2B82C9] dark:text-[#6FB7EE] flex items-center justify-center text-[11px] font-semibold shrink-0">
              {initials}
            </div>
          )}
          {!sidebarCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#111827] dark:text-[#F3F6FA] truncate">{activeUserName}</p>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">{activeUserEmail}</p>
            </div>
          )}
          {!sidebarCollapsed && (
            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => void logout()}
              className="p-1.5 rounded-md text-[#64748B] dark:text-[#94A3B8] hover:text-rose-600 dark:hover:text-rose-400"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#0A0F16] text-[#111827] dark:text-[#F3F6FA]">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden lg:flex flex-col shrink-0 bg-[#F2F5F8] dark:bg-[#0D131C] border-r border-[#E5EAF0] dark:border-[#1F2A37] transition-all duration-150 ${
          sidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-[1px]" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative w-68 max-w-[82vw] bg-[#F2F5F8] dark:bg-[#0D131C] border-r border-[#E5EAF0] dark:border-[#1F2A37] z-10 pb-[env(safe-area-inset-bottom,0px)]">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility Header Bar */}
        <header className="no-print sticky top-0 z-30 bg-[#F8FAFC]/95 dark:bg-[#0A0F16]/95 backdrop-blur-sm border-b border-[#E5EAF0] dark:border-[#1F2A37] px-3.5 sm:px-8 lg:px-10 py-2.5">
          <div className="max-w-[1220px] w-full mx-auto flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2 min-w-0 lg:hidden shrink-0">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileNavOpen(true)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923]"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  role="img"
                  aria-label="INVO GEN logo"
                  className="brand-logo-mark w-4 h-4"
                />
                <span className="font-display text-sm font-bold tracking-tight truncate hidden xs:inline sm:inline">INVO GEN</span>
              </div>
            </div>

            {authMode === 'sandbox' && (
              <div className="hidden md:flex items-center gap-2.5 min-w-0 px-3 py-1 rounded-lg bg-[#E5F1FA] dark:bg-[#17304A]/70 border border-[#BFDBFE] dark:border-[#24476B]">
                <span className="text-xs font-medium text-[#1E6091] dark:text-[#6FB7EE] truncate">
                  You are in a demo account now
                </span>
                <span className="text-[11px] text-[#475569] dark:text-[#CBD5E1] hidden xl:inline truncate">
                  · BEYOND MOTION (INR · IST UTC+5:30)
                </span>
              </div>
            )}

            <div className="flex items-center gap-1.5 sm:gap-2 ml-auto min-w-0 flex-1 sm:flex-initial justify-end">
              <div className="relative flex-1 max-w-[175px] sm:flex-initial sm:w-64 sm:max-w-none">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Global workspace search"
                  value={globalSearch}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Search..."
                  className="w-full h-9 sm:h-auto pl-8 pr-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] placeholder-[#94A3B8] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
                />
                {searchFocused && searchResults.length > 0 && (
                  <div className="fixed sm:absolute left-4 right-4 sm:left-0 sm:right-0 top-[56px] sm:top-full sm:mt-1.5 sm:min-w-[240px] bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl shadow-lg overflow-hidden z-50">
                    {searchResults.map((res, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onMouseDown={res.onSelect}
                        className="w-full px-3 py-2.5 text-left hover:bg-[#F2F5F8] dark:hover:bg-[#16202C] flex items-center justify-between gap-2 border-b last:border-b-0 border-[#E5EAF0] dark:border-[#1F2A37]"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium truncate">{res.label}</p>
                          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">{res.sub}</p>
                        </div>
                        <span className="text-[10px] font-medium text-[#2B82C9] dark:text-[#6FB7EE] shrink-0">
                          {res.type}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label="Toggle dark or light theme"
                title={settings.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={() => void updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
                className="inline-flex items-center justify-center gap-1.5 w-9 h-9 sm:w-auto sm:h-auto sm:py-1.5 sm:px-2.5 rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-xs text-[#475569] dark:text-[#CBD5E1] hover:text-[#111827] dark:hover:text-[#F3F6FA] transition-colors shrink-0"
              >
                {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{settings.theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>

              <div className="relative shrink-0">
                <button
                  type="button"
                  aria-label="Notifications"
                  title="Notifications"
                  onClick={() => setNotifOpen((o) => !o)}
                  className="relative w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 inline-flex items-center justify-center rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#475569] dark:text-[#CBD5E1] hover:text-[#111827] dark:hover:text-[#F3F6FA] transition-colors"
                >
                  <Bell className="w-3.5 h-3.5" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 px-1 min-w-[14px] h-3.5 rounded-full bg-[#2B82C9] text-white text-[9px] font-semibold flex items-center justify-center">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 top-[56px] sm:top-full sm:mt-2 sm:w-72 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl shadow-xl p-3 space-y-2 z-50">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-xs font-semibold">Notifications</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllNotificationsRead()}
                          className="text-[11px] text-[#2B82C9] dark:text-[#6FB7EE] hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37] max-h-60 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-4 text-center">No notifications.</p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => void markNotificationRead(n.id)}
                            className={`w-full text-left py-2.5 px-1.5 rounded hover:bg-[#F2F5F8] dark:hover:bg-[#16202C] ${
                              n.read ? 'opacity-60' : ''
                            }`}
                          >
                            <p className="text-xs font-medium">{n.title}</p>
                            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">{n.message}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 pt-4 pb-24 sm:px-8 sm:py-8 lg:px-10 lg:py-9 max-w-[1220px] w-full mx-auto">
          {authMode === 'sandbox' && (
            <div className="no-print md:hidden mb-4 px-3 py-2 rounded-xl bg-[#E5F1FA] dark:bg-[#17304A]/70 border border-[#BFDBFE] dark:border-[#24476B] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#1E6091] dark:text-[#6FB7EE] truncate">
                  Demo account · BEYOND MOTION
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#2B82C9] text-white shrink-0 whitespace-nowrap"
              >
                Sign In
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
                  onCurrencyChange={(code) => {
                    hasCustomDashCurrency.current = true;
                    setDashboardCurrency(code);
                  }}
                />
              )}
              {activePage === 'invoices' && (
                <InvoicesView
                  initialInvoiceId={selectedInvoiceId}
                  initialOpenNew={openNewInvoice}
                  initialDocumentType={openNewDocType}
                  prefillClientId={prefillClientId}
                  onClearPrefills={() => {
                    setOpenNewInvoice(false);
                    setOpenNewDocType('invoice');
                    setPrefillClientId(undefined);
                  }}
                />
              )}
              {activePage === 'clients' && (
                <ClientsView
                  initialClientId={selectedClientId}
                  initialOpenNew={openNewClient}
                  onClearOpenNew={() => setOpenNewClient(false)}
                  onNavigate={navigate}
                  onQuickCreateInvoiceForClient={(cid) => {
                    setPrefillClientId(cid);
                    setOpenNewDocType('invoice');
                    setActivePage('invoices');
                    setOpenNewInvoice(true);
                  }}
                />
              )}
              {activePage === 'payments' && (
                <PaymentsView
                  initialOpenRecord={openNewPayment}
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

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile workspace navigation"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#0D131C]/95 backdrop-blur-md border-t border-[#E5EAF0] dark:border-[#1F2A37] pb-[env(safe-area-inset-bottom,0px)]"
      >
        <div className="grid grid-cols-5">
          {NAV_ITEMS.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate({ page: item.id })}
                className={`min-h-[56px] flex flex-col items-center justify-center gap-1 px-1 text-[10.5px] font-medium transition-colors ${
                  active
                    ? 'text-[#2B82C9] dark:text-[#6FB7EE]'
                    : 'text-[#64748B] dark:text-[#94A3B8]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className={`min-h-[56px] flex flex-col items-center justify-center gap-1 px-1 text-[10.5px] font-medium transition-colors ${
              activePage === 'transactions' || activePage === 'reports' || activePage === 'settings'
                ? 'text-[#2B82C9] dark:text-[#6FB7EE]'
                : 'text-[#64748B] dark:text-[#94A3B8]'
            }`}
          >
            <Menu className="w-4 h-4 shrink-0" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
};
