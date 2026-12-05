import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastMessage } from '../../context/AppDataContext';
import type { InvoiceStatus } from '../../types/models';

export const ModalPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
};

export const StatusBadge: React.FC<{
  status: InvoiceStatus | 'Received' | 'Invoice' | 'Payment' | 'Refund' | 'Adjustment' | 'Manual Entry' | 'Income';
  size?: 'sm' | 'md';
}> = ({ status, size = 'sm' }) => {
  const styles: Record<string, string> = {
    Paid: 'bg-[#12a36a]/15 text-[#12a36a] dark:text-[#3ddc97]',
    Accepted: 'bg-[#12a36a]/15 text-[#12a36a] dark:text-[#3ddc97]',
    Received: 'bg-[#12a36a]/15 text-[#12a36a] dark:text-[#3ddc97]',
    Completed: 'bg-[#12a36a]/15 text-[#12a36a] dark:text-[#3ddc97]',
    Payment: 'bg-[#12a36a]/15 text-[#12a36a] dark:text-[#3ddc97]',
    Income: 'bg-[#12a36a]/15 text-[#12a36a] dark:text-[#3ddc97]',
    Sent: 'bg-[#1e78b4]/15 text-[#1e78b4] dark:bg-[#5ea6ff]/15 dark:text-[#5ea6ff]',
    Viewed: 'bg-[#6f5ef0]/15 text-[#6f5ef0] dark:bg-[#a79bff]/15 dark:text-[#a79bff]',
    Invoice: 'bg-[#6f5ef0]/15 text-[#6f5ef0] dark:bg-[#a79bff]/15 dark:text-[#a79bff]',
    'In Progress': 'bg-[#d98a1a]/15 text-[#d98a1a] dark:bg-[#f5b44a]/15 dark:text-[#f5b44a]',
    'Partially Paid': 'bg-[#d98a1a]/15 text-[#d98a1a] dark:bg-[#f5b44a]/15 dark:text-[#f5b44a]',
    Pending: 'bg-[#d98a1a]/15 text-[#d98a1a] dark:bg-[#f5b44a]/15 dark:text-[#f5b44a]',
    Expired: 'bg-[#d98a1a]/15 text-[#d98a1a] dark:bg-[#f5b44a]/15 dark:text-[#f5b44a]',
    Adjustment: 'bg-[#d98a1a]/15 text-[#d98a1a] dark:bg-[#f5b44a]/15 dark:text-[#f5b44a]',
    Overdue: 'bg-[#e5484d]/15 text-[#e5484d] dark:bg-[#ff6b6b]/15 dark:text-[#ff6b6b]',
    Declined: 'bg-[#e5484d]/15 text-[#e5484d] dark:bg-[#ff6b6b]/15 dark:text-[#ff6b6b]',
    Refund: 'bg-[#e5484d]/15 text-[#e5484d] dark:bg-[#ff6b6b]/15 dark:text-[#ff6b6b]',
    Ghosted: 'bg-[#6f5ef0]/15 text-[#6f5ef0] dark:bg-[#a79bff]/15 dark:text-[#a79bff]',
    'On Hold': 'bg-[#667085]/15 text-[#667085] dark:bg-[#7d889b]/15 dark:text-[#7d889b]',
    'Not Started': 'bg-[#667085]/15 text-[#667085] dark:bg-[#7d889b]/15 dark:text-[#7d889b]',
    Draft: 'bg-[#667085]/15 text-[#667085] dark:bg-[#7d889b]/15 dark:text-[#7d889b]',
    Cancelled: 'bg-[#667085]/15 text-[#667085] dark:bg-[#7d889b]/15 dark:text-[#7d889b]',
    'Manual Entry': 'bg-[#667085]/15 text-[#667085] dark:bg-[#7d889b]/15 dark:text-[#7d889b]',
  };

  const cls =
    styles[status] ??
    'bg-[#667085]/15 text-[#667085] dark:bg-[#7d889b]/15 dark:text-[#7d889b]';

  return (
    <span
      className={`inline-flex items-center rounded-full font-sans font-medium whitespace-nowrap shrink-0 ${
        size === 'sm' ? 'px-[11px] py-[3px] text-[12px]' : 'px-3.5 py-1 text-xs'
      } ${cls}`}
    >
      {status}
    </span>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 overflow-y-auto bg-black/55 backdrop-blur-xs p-4 flex items-center justify-center"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
      >
        <div className="my-auto w-full max-w-md bg-[var(--card)] border border-[var(--line)] rounded-[20px] p-6 shadow-[var(--sh)] space-y-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-2.5 rounded-[12px] shrink-0 ${
                destructive
                  ? 'bg-[#e5484d]/15 text-[var(--bad)]'
                  : 'bg-[color-mix(in_srgb,var(--pri)_15%,transparent)] text-[var(--pri)]'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 id="confirm-dialog-title" className="font-display text-base font-medium text-[var(--ink)]">
                {title}
              </h2>
              <p className="text-sm text-[var(--mute)]">{description}</p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="px-4 py-2 min-h-[40px] sm:min-h-0 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] transition-colors"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={`px-4 py-2 min-h-[40px] sm:min-h-0 text-xs font-medium rounded-full transition-colors disabled:opacity-60 ${
                destructive
                  ? 'bg-[var(--bad)] hover:opacity-90 text-white'
                  : 'bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)]'
              }`}
            >
              {busy ? 'Working...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

export const ToastContainer: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 sm:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-50 flex flex-col gap-2 sm:max-w-sm sm:w-full pointer-events-none">
      {toasts.map((t) => {
        const icon =
          t.variant === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[var(--ok)] shrink-0" />
          ) : t.variant === 'error' ? (
            <XCircle className="w-4 h-4 text-[var(--bad)] shrink-0" />
          ) : t.variant === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-[var(--warn)] shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[var(--pri)] shrink-0" />
          );

        return (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 bg-[var(--card)] border border-[var(--line)] rounded-[16px] px-4 py-3 shadow-[var(--sh)]"
          >
            <div className="mt-0.5">{icon}</div>
            <div className="flex-1 min-w-0 font-sans">
              <p className="text-sm font-medium text-[var(--ink)] font-inter-num">{t.title}</p>
              {t.description && (
                <p className="text-xs text-[var(--mute)] mt-0.5 line-clamp-2 sm:truncate font-inter-num">
                  {t.description}
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label={`Dismiss ${t.title}`}
              onClick={() => onDismiss(t.id)}
              className="text-[var(--mute)] hover:text-[var(--ink)] p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}> = ({ title, description, actionLabel, onAction, icon }) => (
  <div className="ig-card flex flex-col items-center justify-center text-center py-12 px-6">
    {icon && <div className="mb-3 text-[var(--mute)]">{icon}</div>}
    <h3 className="font-display text-base font-normal text-[var(--ink)]">{title}</h3>
    <p className="text-xs text-[var(--mute)] max-w-md mt-1">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-4 px-5 py-2.5 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] transition-all hover:-translate-y-0.5"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const SkeletonTable: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="ig-card overflow-hidden">
    <div className="divide-y divide-[var(--line)]">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-5 py-4 flex items-center gap-4 animate-pulse">
          <div className="h-3.5 bg-[var(--c2)] rounded-full w-24" />
          <div className="h-3.5 bg-[var(--c2)] rounded-full flex-1" />
          <div className="h-3.5 bg-[var(--c2)] rounded-full w-28" />
          <div className="h-3.5 bg-[var(--c2)] rounded-full w-20" />
        </div>
      ))}
    </div>
  </div>
);
