import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  Folder,
  LayoutGrid,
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
  { id: 'dashboard', label: 'Overview', icon: LayoutGrid },
  { id: 'invoices', label: 'Invoices', icon: FileText },
  { id: 'clients', label: 'Clients', icon: Users },
  { id: 'projects', label: 'Projects', icon: Folder },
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
  const [openNewClient, setOpenNewClient] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>();
  const [openNewProject, setOpenNewProject] = useState(false);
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
    setSelectedInvoiceId(target.page === 'invoices' ? target.invoiceId : undefined);
    setOpenNewInvoice(target.page === 'invoices' && target.action === 'new');
    setSelectedClientId(target.page === 'clients' ? target.clientId : undefined);
    setOpenNewClient(target.page === 'clients' && target.action === 'new');
    setSelectedProjectId(target.page === 'projects' ? target.projectId : undefined);
    setOpenNewProject(target.page === 'projects' && target.action === 'new');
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
          <img
            src="/assets/aistudio/paper-note_a248144a.png"
            alt="INVO GEN logo"
            className="w-5 h-5 object-contain shrink-0 dark:invert"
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
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] transition-colors ${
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

      {/* Sidebar Utilities: Search, Theme, Notifications & Account */}
      <div className="p-3 border-t border-[#E5EAF0] dark:border-[#1F2A37] space-y-2.5">
        {!sidebarCollapsed && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-2.5" />
            <input
              type="search"
              aria-label="Global workspace search"
              value={globalSearch}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] placeholder-[#94A3B8] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
            />
            {searchFocused && searchResults.length > 0 && (
              <div className="absolute left-0 right-0 bottom-full mb-1.5 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl shadow-lg overflow-hidden z-50">
                {searchResults.map((res, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onMouseDown={res.onSelect}
                    className="w-full px-3 py-2 text-left hover:bg-[#F2F5F8] dark:hover:bg-[#16202C] flex items-center justify-between gap-2 border-b last:border-b-0 border-[#E5EAF0] dark:border-[#1F2A37]"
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
        )}

        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            aria-label="Toggle dark or light theme"
            title={settings.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => void updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-xs text-[#475569] dark:text-[#CBD5E1] hover:text-[#111827] dark:hover:text-[#F3F6FA] transition-colors"
          >
            {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {!sidebarCollapsed && <span>{settings.theme === 'dark' ? 'Light' : 'Dark'}</span>}
          </button>

          <div className="relative">
            <button
              type="button"
              aria-label="Notifications"
              title="Notifications"
              onClick={() => setNotifOpen((o) => !o)}
              className="relative p-1.5 rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#475569] dark:text-[#CBD5E1] hover:text-[#111827] dark:hover:text-[#F3F6FA] transition-colors"
            >
              <Bell className="w-3.5 h-3.5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1 min-w-[14px] h-3.5 rounded-full bg-[#2B82C9] text-white text-[9px] font-semibold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute left-0 bottom-full mb-2 w-72 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl shadow-xl p-3 space-y-2 z-50">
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
                        className={`w-full text-left py-2 px-1.5 rounded hover:bg-[#F2F5F8] dark:hover:bg-[#16202C] ${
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

        {authMode === 'sandbox' && !sidebarCollapsed && (
          <div className="p-2.5 rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] space-y-2">
            <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Local Workspace</p>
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
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative w-60 max-w-[80vw] bg-[#F2F5F8] dark:bg-[#0D131C] border-r border-[#E5EAF0] dark:border-[#1F2A37] z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Mobile Top Bar */}
        <header className="no-print lg:hidden sticky top-0 z-30 bg-[#F8FAFC]/95 dark:bg-[#0A0F16]/95 backdrop-blur-sm border-b border-[#E5EAF0] dark:border-[#1F2A37] px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="p-1.5 rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/assets/aistudio/paper-note_a248144a.png"
                alt="INVO GEN logo"
                className="w-4 h-4 object-contain shrink-0 dark:invert"
              />
              <span className="font-display text-sm font-bold tracking-tight truncate">INVO GEN</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate({ page: 'invoices', action: 'new' })}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#216CAD] text-white inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> New invoice
          </button>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-5 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-9 max-w-[1220px] w-full mx-auto">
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
                  initialOpenNew={openNewClient}
                  onClearOpenNew={() => setOpenNewClient(false)}
                  onNavigate={navigate}
                  onQuickCreateInvoiceForClient={(cid) => {
                    setPrefillClientId(cid);
                    setPrefillProject(null);
                    setActivePage('invoices');
                    setOpenNewInvoice(true);
                  }}
                  onQuickCreateProjectForClient={() => {
                    setActivePage('projects');
                    setOpenNewProject(true);
                  }}
                />
              )}
              {activePage === 'projects' && (
                <ProjectsView
                  initialProjectId={selectedProjectId}
                  initialOpenNew={openNewProject}
                  onClearOpenNew={() => setOpenNewProject(false)}
                  onNavigate={navigate}
                  onCreateInvoiceFromProject={(prj) => {
                    setPrefillProject(prj);
                    setPrefillClientId(prj.clientId);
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

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
};
