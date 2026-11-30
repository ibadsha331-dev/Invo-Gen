import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { AuthModal } from './AuthModal';
import { DashboardSkeleton } from './ui/MotionPrimitives';
import { SkeletonTable } from './ui/SharedUi';
import { ClientsView } from './views/ClientsView';
import { DashboardView, type WorkspaceNavTarget } from './views/DashboardView';
import { InvoicesView } from './views/InvoicesView';
import { PaymentsView } from './views/PaymentsView';
import { ProjectsView } from './views/ProjectsView';
import { ReportsView } from './views/ReportsView';
import { SettingsView } from './views/SettingsView';
import { TransactionsView } from './views/TransactionsView';
import type { CurrencyCode, Project } from '../types/models';

type PageId =
  | 'dashboard'
  | 'invoices'
  | 'clients'
  | 'projects'
  | 'payments'
  | 'transactions'
  | 'reports'
  | 'settings';

const NAV_ITEMS: { id: PageId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'invoices', label: 'Invoices', icon: FileText },
  { id: 'clients', label: 'Clients', icon: Users },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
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
    projects,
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
  const [prefillClientId, setPrefillClientId] = useState<string | undefined>();
  const [prefillProject, setPrefillProject] = useState<Project | null>(null);
  const [selectedClientId, setSelectedClientId] = useState<string | undefined>();
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>();
  const [openNewPayment, setOpenNewPayment] = useState(false);

  // Header menus
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navigate = (target: WorkspaceNavTarget) => {
    setActivePage(target.page);
    setMobileNavOpen(false);
    setSelectedInvoiceId(target.page === 'invoices' ? target.invoiceId : undefined);
    setOpenNewInvoice(target.page === 'invoices' && target.action === 'new');
    setSelectedClientId(target.page === 'clients' ? target.clientId : undefined);
    setSelectedProjectId(target.page === 'projects' ? target.projectId : undefined);
    setOpenNewPayment(false);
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
          type: 'Invoice',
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

    projects
      .filter((p) => p.name.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((p) =>
        out.push({
          type: 'Project',
          label: p.name,
          sub: `${p.clientName || 'Client'} · ${p.status}`,
          onSelect: () => {
            navigate({ page: 'projects', projectId: p.id });
            setGlobalSearch('');
          },
        })
      );

    return out;
  }, [globalSearch, invoices, clients, projects]);

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0];
  const initials =
    activeUserName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'IG';

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3.5 border-b border-[#C9D1CA] dark:border-[#293440] flex items-center justify-between gap-2">
        {!sidebarCollapsed && (
          <span className="text-sm font-semibold tracking-tight text-[#202722] dark:text-[#F3F5F7] whitespace-nowrap">
            INVO GEN
          </span>
        )}
        <button
          type="button"
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setSidebarCollapsed((c) => !c)}
          className="hidden lg:inline-flex p-1.5 rounded-md text-[#515B54] dark:text-[#B7C0CA] hover:bg-[#C9D1CA]/40 dark:hover:bg-[#17212C]"
        >
          {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-[#515B54] dark:text-[#B7C0CA]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 p-2.5 space-y-0.5 overflow-y-auto" aria-label="Main workspace navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate({ page: item.id })}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] transition-colors ${
                active
                  ? 'bg-[#D5E5EF] dark:bg-[#203B50] text-[#202722] dark:text-[#F3F5F7] font-medium'
                  : 'text-[#515B54] dark:text-[#B7C0CA] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] hover:text-[#202722] dark:hover:text-[#F3F5F7]'
              }`}
              title={sidebarCollapsed ? item.label : undefined}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active ? 'text-[#416F8D] dark:text-[#83B8D8]' : 'text-[#515B54] dark:text-[#8793A1]'
                }`}
              />
              {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      <div className="p-2.5 border-t border-[#C9D1CA] dark:border-[#293440] space-y-2">
        {authMode === 'sandbox' && !sidebarCollapsed && (
          <div className="p-2.5 rounded-md bg-white/80 dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] space-y-2">
            <p className="text-[11px] font-medium text-[#515B54] dark:text-[#B7C0CA]">Local Workspace</p>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full py-1.5 px-2.5 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white transition-colors"
            >
              Sign In to Sync
            </button>
          </div>
        )}

        <div className="flex items-center gap-2.5 px-2 py-1.5">
          {activeUserPhoto && !avatarError ? (
            <img
              src={activeUserPhoto}
              alt={activeUserName}
              referrerPolicy="no-referrer"
              onError={() => setAvatarError(true)}
              className="w-7 h-7 rounded-full object-cover shrink-0 border border-[#C9D1CA] dark:border-[#293440]"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-[#E1EDF4] dark:bg-[#203B50] border border-[#C9D1CA] dark:border-[#293440] text-[#416F8D] dark:text-[#83B8D8] flex items-center justify-center text-[11px] font-semibold shrink-0">
              {initials}
            </div>
          )}
          {!sidebarCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#202722] dark:text-[#F3F5F7] truncate">{activeUserName}</p>
              <p className="text-[11px] text-[#515B54] dark:text-[#8793A1] truncate">{activeUserEmail}</p>
            </div>
          )}
          {!sidebarCollapsed && (
            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => void logout()}
              className="p-1.5 rounded-md text-[#515B54] dark:text-[#8793A1] hover:text-rose-600 dark:hover:text-rose-400"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F6F3] dark:bg-[#0D1218] text-[#202722] dark:text-[#F3F5F7]">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden lg:flex flex-col shrink-0 bg-[#E3E7E3] dark:bg-[#0B0F14] border-r border-[#C9D1CA] dark:border-[#293440] transition-all duration-150 ${
          sidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative w-60 max-w-[80vw] bg-[#E3E7E3] dark:bg-[#0B0F14] border-r border-[#C9D1CA] dark:border-[#293440] z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Application Header */}
        <header className="no-print sticky top-0 z-30 bg-[#F5F6F3]/95 dark:bg-[#0D1218]/95 backdrop-blur-sm border-b border-[#C9D1CA] dark:border-[#293440] px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold tracking-tight text-[#202722] dark:text-[#F3F5F7] truncate">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Global Search */}
            <div className="relative hidden md:block w-60">
              <Search className="w-3.5 h-3.5 text-[#707B73] dark:text-[#8793A1] absolute left-2.5 top-2.5" />
              <input
                type="search"
                aria-label="Global workspace search"
                value={globalSearch}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search invoices, clients..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] placeholder-[#707B73] dark:placeholder-[#8793A1] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]"
              />
              {searchFocused && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg shadow-lg overflow-hidden z-40">
                  {searchResults.map((res, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onMouseDown={res.onSelect}
                      className="w-full px-3 py-2 text-left hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] flex items-center justify-between gap-2 border-b last:border-b-0 border-[#C9D1CA] dark:border-[#293440]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">{res.label}</p>
                        <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA] truncate">{res.sub}</p>
                      </div>
                      <span className="text-[10px] font-medium text-[#416F8D] dark:text-[#83B8D8] shrink-0">
                        {res.type}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              aria-label="Toggle dark or light theme"
              onClick={() => void updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
              className="p-1.5 rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] text-[#515B54] dark:text-[#B7C0CA] hover:text-[#202722] dark:hover:text-[#F3F5F7]"
            >
              {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setQuickMenuOpen(false);
                }}
                className="relative p-1.5 rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] text-[#515B54] dark:text-[#B7C0CA] hover:text-[#202722] dark:hover:text-[#F3F5F7]"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1 min-w-[15px] h-3.5 rounded-full bg-[#5489AA] text-white text-[10px] font-semibold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg shadow-lg p-3 space-y-2 z-40">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-semibold">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllNotificationsRead()}
                        className="text-[11px] text-[#416F8D] dark:text-[#83B8D8] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[#C9D1CA] dark:divide-[#293440] max-h-64 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] py-4 text-center">No notifications.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className={`w-full text-left py-2 px-1.5 rounded hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] ${
                            n.read ? 'opacity-60' : ''
                          }`}
                        >
                          <p className="text-xs font-medium">{n.title}</p>
                          <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA] mt-0.5">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Actions */}
            <div className="relative">
              <button
                type="button"
                aria-label="Quick Action"
                onClick={() => {
                  setQuickMenuOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Quick Action</span>
                <span className="sm:hidden">New</span>
              </button>
              {quickMenuOpen && (
                <div className="absolute right-0 mt-2 w-44 bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg shadow-lg p-1 z-40">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setPrefillClientId(undefined);
                      setPrefillProject(null);
                      navigate({ page: 'invoices', action: 'new' });
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs font-medium rounded hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                  >
                    Create Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      navigate({ page: 'clients' });
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs font-medium rounded hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                  >
                    Manage Clients
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      navigate({ page: 'projects' });
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs font-medium rounded hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                  >
                    Manage Projects
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setActivePage('payments');
                      setOpenNewPayment(true);
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs font-medium rounded hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                  >
                    Record Payment
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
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
                  prefillClientId={prefillClientId}
                  prefillProject={prefillProject}
                  onClearPrefills={() => {
                    setOpenNewInvoice(false);
                    setPrefillClientId(undefined);
                    setPrefillProject(null);
                  }}
                />
              )}
              {activePage === 'clients' && (
                <ClientsView
                  initialClientId={selectedClientId}
                  onNavigate={navigate}
                  onQuickCreateInvoiceForClient={(cid) => {
                    setPrefillClientId(cid);
                    setPrefillProject(null);
                    setActivePage('invoices');
                    setOpenNewInvoice(true);
                  }}
                  onQuickCreateProjectForClient={() => {
                    setActivePage('projects');
                  }}
                />
              )}
              {activePage === 'projects' && (
                <ProjectsView
                  initialProjectId={selectedProjectId}
                  onNavigate={navigate}
                  onCreateInvoiceFromProject={(prj) => {
                    setPrefillProject(prj);
                    setPrefillClientId(prj.clientId);
                    setActivePage('invoices');
                    setOpenNewInvoice(true);
                  }}
                />
              )}
              {activePage === 'payments' && <PaymentsView initialOpenRecord={openNewPayment} />}
              {activePage === 'transactions' && <TransactionsView />}
              {activePage === 'reports' && <ReportsView />}
              {activePage === 'settings' && <SettingsView />}
            </div>
          )}
        </main>
      </div>

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
};
