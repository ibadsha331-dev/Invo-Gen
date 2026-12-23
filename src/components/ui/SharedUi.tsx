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
  tone?: 'auto' | 'dark' | 'detail';
}> = ({ status, size = 'sm', tone = 'auto' }) => {
  const autoStyles: Record<string, string> = {
    Paid: 'bg-[#E9F5EE] text-[#157347] dark:bg-[#157347]/22 dark:text-[#6EE7B7]',
    Accepted: 'bg-[#E9F5EE] text-[#157347] dark:bg-[#157347]/22 dark:text-[#6EE7B7]',
    Received: 'bg-[#E9F5EE] text-[#157347] dark:bg-[#157347]/22 dark:text-[#6EE7B7]',
    Completed: 'bg-[#E9F5EE] text-[#157347] dark:bg-[#157347]/22 dark:text-[#6EE7B7]',
    Payment: 'bg-[#E9F5EE] text-[#157347] dark:bg-[#157347]/22 dark:text-[#6EE7B7]',
    Income: 'bg-[#E9F5EE] text-[#157347] dark:bg-[#157347]/22 dark:text-[#6EE7B7]',
    Sent: 'bg-[#EAF0FC] text-[#3B5999] dark:bg-[#4869B2]/24 dark:text-[#B8CCF0]',
    Viewed: 'bg-[#EAF0FC] text-[#3B5999] dark:bg-[#4869B2]/24 dark:text-[#B8CCF0]',
    Invoice: 'bg-[#EAF0FC] text-[#3B5999] dark:bg-[#4869B2]/24 dark:text-[#B8CCF0]',
    'In Progress': 'bg-[#FEF3E2] text-[#B45309] dark:bg-[#B45309]/24 dark:text-[#FCD34D]',
    'Partially Paid': 'bg-[#FEF3E2] text-[#B45309] dark:bg-[#B45309]/24 dark:text-[#FCD34D]',
    Pending: 'bg-[#FEF3E2] text-[#B45309] dark:bg-[#B45309]/24 dark:text-[#FCD34D]',
    Expired: 'bg-[#FEF3E2] text-[#B45309] dark:bg-[#B45309]/24 dark:text-[#FCD34D]',
    Adjustment: 'bg-[#FEF3E2] text-[#B45309] dark:bg-[#B45309]/24 dark:text-[#FCD34D]',
    Overdue: 'bg-[#FDECEC] text-[#B91C1C] dark:bg-[#B91C1C]/24 dark:text-[#FCA5A5]',
    Declined: 'bg-[#FDECEC] text-[#B91C1C] dark:bg-[#B91C1C]/24 dark:text-[#FCA5A5]',
    Refund: 'bg-[#FDECEC] text-[#B91C1C] dark:bg-[#B91C1C]/24 dark:text-[#FCA5A5]',
    Ghosted: 'bg-[#E8EDF3] text-[#475467] dark:bg-white/10 dark:text-[#CBD5E1]',
    'On Hold': 'bg-[#E8EDF3] text-[#475467] dark:bg-white/10 dark:text-[#CBD5E1]',
    'Not Started': 'bg-[#E8EDF3] text-[#475467] dark:bg-white/10 dark:text-[#CBD5E1]',
    Draft: 'bg-[#E8EDF3] text-[#475467] dark:bg-white/10 dark:text-[#CBD5E1]',
    Cancelled: 'bg-[#E8EDF3] text-[#475467] dark:bg-white/10 dark:text-[#CBD5E1]',
    'Manual Entry': 'bg-[#E8EDF3] text-[#475467] dark:bg-white/10 dark:text-[#CBD5E1]',
  };

  const darkStyles: Record<string, string> = {
    Paid: 'bg-[#157347]/28 text-[#86EFAC]',
    Accepted: 'bg-[#157347]/28 text-[#86EFAC]',
    Sent: 'bg-[#4869B2]/32 text-[#D5E2F8]',
    Viewed: 'bg-white/14 text-[#E2E8F0]',
    'Partially Paid': 'bg-[#B45309]/28 text-[#FCD34D]',
    Overdue: 'bg-[#B91C1C]/28 text-[#FCA5A5]',
    Declined: 'bg-[#B91C1C]/28 text-[#FCA5A5]',
    Draft: 'bg-white/12 text-[#CBD5E1]',
    Expired: 'bg-[#B45309]/28 text-[#FCD34D]',
    Cancelled: 'bg-white/10 text-[#98A2B3]',
  };

  const detailStyles = autoStyles;

  const palette = tone === 'dark' ? darkStyles : tone === 'detail' ? detailStyles : autoStyles;
  const fallback =
    tone === 'dark'
      ? 'bg-white/12 text-[#CBD5E1]'
      : 'bg-[#E8EDF3] text-[#475467] dark:bg-white/10 dark:text-[#CBD5E1]';

  const cls = palette[status] ?? fallback;

  return (
    <span
      className={`inline-flex items-center rounded-full font-sans font-medium whitespace-nowrap shrink-0 ${
        size === 'sm' ? 'px-2 py-[2px] text-[11px] leading-[1.35]' : 'px-2.5 py-0.5 text-[11.5px]'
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
        <div className="my-auto w-full max-w-md bg-[var(--card)] border border-[var(--line)] rounded-[16px] p-6 shadow-[var(--sh)] space-y-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-2 rounded-[10px] shrink-0 ${
                destructive
                  ? 'bg-[color-mix(in_srgb,var(--bad)_14%,transparent)] text-[var(--bad)]'
                  : 'bg-[color-mix(in_srgb,var(--pri)_14%,transparent)] text-[var(--pri)]'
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
              <p className="text-[13px] text-[var(--mute)] leading-relaxed">{description}</p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="ig-btn-secondary"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={destructive ? 'ig-btn-destructive-solid' : 'ig-btn-primary'}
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
            className="pointer-events-auto flex items-start gap-3 bg-[var(--card)] border border-[var(--line)] rounded-[12px] px-4 py-3 shadow-[var(--sh-sm)]"
          >
            <div className="mt-0.5">{icon}</div>
            <div className="flex-1 min-w-0 font-sans">
              <p className="text-[13px] font-medium text-[var(--ink)] font-inter-num">{t.title}</p>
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
              className="text-[var(--mute)] hover:text-[var(--ink)] p-0.5 rounded-[6px]"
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
    <h3 className="font-display text-[15px] font-semibold text-[var(--ink)]">{title}</h3>
    <p className="text-[13px] text-[var(--mute)] max-w-md mt-1">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-4 ig-btn-primary"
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
          <div className="h-3.5 bg-[var(--c2)] rounded w-24" />
          <div className="h-3.5 bg-[var(--c2)] rounded flex-1" />
          <div className="h-3.5 bg-[var(--c2)] rounded w-28" />
          <div className="h-3.5 bg-[var(--c2)] rounded w-20" />
        </div>
      ))}
    </div>
  </div>
);
