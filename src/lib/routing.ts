export type WorkspacePageId =
  | 'dashboard'
  | 'invoices'
  | 'clients'
  | 'payments'
  | 'transactions'
  | 'reports'
  | 'settings';

export const WORKSPACE_PAGE_PATHS: Record<WorkspacePageId, string> = {
  dashboard: '/dashboard',
  invoices: '/invoices',
  clients: '/clients',
  payments: '/payments',
  transactions: '/transactions',
  reports: '/reports',
  settings: '/settings',
};

const PATH_TO_PAGE = new Map<string, WorkspacePageId>(
  Object.entries(WORKSPACE_PAGE_PATHS).map(([page, path]) => [path, page as WorkspacePageId])
);

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  const cleaned = pathname.replace(/\/+$/, '').toLowerCase();
  return cleaned || '/';
}

export function parseWorkspacePageFromPath(pathname: string): WorkspacePageId | null {
  const normalized = normalizePathname(pathname);
  return PATH_TO_PAGE.get(normalized) ?? null;
}

export function replaceBrowserPath(path: string): void {
  if (typeof window === 'undefined') return;
  const target = path || '/';
  const current = normalizePathname(window.location.pathname);
  const normalizedTarget = normalizePathname(target);
  if (current !== normalizedTarget || window.location.search) {
    window.history.replaceState(null, '', target);
  }
}

export function pushBrowserPath(path: string): void {
  if (typeof window === 'undefined') return;
  const target = path || '/';
  if (normalizePathname(window.location.pathname) !== normalizePathname(target)) {
    window.history.pushState(null, '', target);
  }
}
