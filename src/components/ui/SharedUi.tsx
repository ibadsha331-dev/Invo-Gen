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
    Paid: 'bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)]',
    Accepted: 'bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)]',
    Received: 'bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)]',
    Completed: 'bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)]',
    Payment: 'bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)]',
    Income: 'bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)]',
    Sent: 'bg-[color-mix(in_srgb,var(--pri)_15%,transparent)] text-[var(--pri)]',
    Viewed: 'bg-[color-mix(in_srgb,var(--vw)_15%,transparent)] text-[var(--vw)]',
    Invoice: 'bg-[color-mix(in_srgb,var(--vw)_15%,transparent)] text-[var(--vw)]',
    'In Progress': 'bg-[color-mix(in_srgb,var(--warn)_15%,transparent)] text-[var(--warn)]',
    'Partially Paid': 'bg-[color-mix(in_srgb,var(--warn)_15%,transparent)] text-[var(--warn)]',
    Pending: 'bg-[color-mix(in_srgb,var(--warn)_15%,transparent)] text-[var(--warn)]',
    Expired: 'bg-[color-mix(in_srgb,var(--warn)_15%,transparent)] text-[var(--warn)]',
    Adjustment: 'bg-[color-mix(in_srgb,var(--warn)_15%,transparent)] text-[var(--warn)]',
    Overdue: 'bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-[var(--bad)]',
    Declined: 'bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-[var(--bad)]',
    Refund: 'bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-[var(--bad)]',
    Ghosted: 'bg-[color-mix(in_srgb,var(--vw)_15%,transparent)] text-[var(--vw)]',
    'On Hold': 'bg-[color-mix(in_srgb,var(--mute)_15%,transparent)] text-[var(--mute)]',
    'Not Started': 'bg-[color-mix(in_srgb,var(--mute)_15%,transparent)] text-[var(--mute)]',
    Draft: 'bg-[color-mix(in_srgb,var(--mute)_15%,transparent)] text-[var(--mute)]',
    Cancelled: 'bg-[color-mix(in_srgb,var(--mute)_15%,transparent)] text-[var(--mute)]',
    'Manual Entry': 'bg-[color-mix(in_srgb,var(--mute)_15%,transparent)] text-[var(--mute)]',
  };

  const cls =
    styles[status] ??
    'bg-[color-mix(in_srgb,var(--mute)_15%,transparent)] text-[var(--mute)]';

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
  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (!busy) onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[70] overflow-y-auto bg-black/55 backdrop-blur-xs p-4 flex items-center justify-center"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
      >
        <div className="my-auto w-full max-w-md bg-[var(--card)] border border-[var(--line)] rounded-[20px] p-6 shadow-[var(--sh)] space-y-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-2.5 rounded-[12px] shrink-0 ${
                destructive
                  ? 'bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-[var(--bad)]'
                  : 'bg-[color-mix(in_srgb,var(--pri)_15%,transparent)] text-[var(--pri)]'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2
                id="confirm-dialog-title"
                className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--ink)]"
              >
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
    <h3 className="font-display text-base font-semibold text-[var(--ink)]">{title}</h3>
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
