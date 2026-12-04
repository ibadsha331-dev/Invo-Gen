import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastMessage } from '../../context/AppDataContext';
import type { InvoiceStatus } from '../../types/models';

export const ModalPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
};

export const StatusBadge: React.FC<{ status: InvoiceStatus | 'Received'; size?: 'sm' | 'md' }> = ({
  status,
  size = 'sm',
}) => {
  const styles: Record<string, string> = {
    Paid: 'bg-[#E6F5EC] dark:bg-emerald-500/15 text-[#1D8A4E] dark:text-emerald-400',
    Accepted: 'bg-[#E6F5EC] dark:bg-emerald-500/15 text-[#1D8A4E] dark:text-emerald-400',
    Received: 'bg-[#E6F5EC] dark:bg-emerald-500/15 text-[#1D8A4E] dark:text-emerald-400',
    Completed: 'bg-[#E6F5EC] dark:bg-emerald-500/15 text-[#1D8A4E] dark:text-emerald-400',
    Sent: 'bg-[#E5F1FA] dark:bg-[#19334D] text-[#2573B0] dark:text-[#6FB7EE]',
    Viewed: 'bg-[#E5F1FA] dark:bg-[#19334D] text-[#2573B0] dark:text-[#6FB7EE]',
    'In Progress': 'bg-[#FDF1E2] dark:bg-amber-500/15 text-[#C56B19] dark:text-amber-400',
    'Partially Paid': 'bg-[#FDF1E2] dark:bg-amber-500/15 text-[#C56B19] dark:text-amber-400',
    Pending: 'bg-[#FDF1E2] dark:bg-amber-500/15 text-[#C56B19] dark:text-amber-400',
    'On Hold': 'bg-[#EFF2F6] dark:bg-[#1E293B] text-[#5B6778] dark:text-[#CBD5E1]',
    'Not Started': 'bg-[#EFF2F6] dark:bg-[#1E293B] text-[#5B6778] dark:text-[#CBD5E1]',
    Draft: 'bg-[#EFF2F6] dark:bg-[#1E293B] text-[#5B6778] dark:text-[#CBD5E1]',
    Overdue: 'bg-[#FCEAEA] dark:bg-rose-500/15 text-[#C83A3A] dark:text-rose-400',
    Declined: 'bg-[#FCEAEA] dark:bg-rose-500/15 text-[#C83A3A] dark:text-rose-400',
    Expired: 'bg-[#FDF1E2] dark:bg-amber-500/15 text-[#C56B19] dark:text-amber-400',
    Ghosted: 'bg-[#F1ECFA] dark:bg-violet-500/15 text-[#6D48B5] dark:text-violet-400',
    Cancelled: 'bg-[#EFF2F6] dark:bg-[#1E293B] text-[#64748B] dark:text-[#94A3B8]',
  };

  const cls =
    styles[status] ??
    'bg-[#EFF2F6] dark:bg-[#1E293B] text-[#5B6778] dark:text-[#CBD5E1]';
  return (
    <span
      className={`inline-flex items-center rounded-md font-sans font-medium whitespace-nowrap shrink-0 ${
        size === 'sm' ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs'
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
        className="fixed inset-0 z-50 overflow-y-auto bg-black/45 backdrop-blur-xs p-4 flex items-center justify-center"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
      >
        <div className="my-auto w-full max-w-md bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-5 sm:p-6 shadow-xl space-y-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-2 rounded-lg shrink-0 ${
                destructive
                  ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  : 'bg-[#E5F1FA] dark:bg-[#17304A] text-[#2B82C9] dark:text-[#6FB7EE]'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 id="confirm-dialog-title" className="text-base font-semibold text-[#111827] dark:text-[#F3F6FA]">
                {title}
              </h2>
              <p className="text-sm text-[#475569] dark:text-[#CBD5E1]">{description}</p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="px-4 py-2 min-h-[40px] sm:min-h-0 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F2F5F8] dark:hover:bg-[#16202C] transition-colors"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={`px-4 py-2 min-h-[40px] sm:min-h-0 text-xs font-medium rounded-lg transition-colors disabled:opacity-60 ${
                destructive
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : 'bg-[#2B82C9] hover:bg-[#216CAD] text-white'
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
    <div className="fixed bottom-20 lg:bottom-4 left-4 right-4 sm:left-auto z-50 flex flex-col gap-2 sm:max-w-sm sm:w-full pointer-events-none">
      {toasts.map((t) => {
        const icon =
          t.variant === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#1D8A4E] dark:text-emerald-400 shrink-0" />
          ) : t.variant === 'error' ? (
            <XCircle className="w-4 h-4 text-[#C83A3A] dark:text-rose-400 shrink-0" />
          ) : t.variant === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-[#C56B19] dark:text-amber-400 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#2B82C9] dark:text-[#6FB7EE] shrink-0" />
          );

        return (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl px-4 py-3 shadow-lg"
          >
            <div className="mt-0.5">{icon}</div>
            <div className="flex-1 min-w-0 font-sans">
              <p className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA] font-inter-num">{t.title}</p>
              {t.description && (
                <p className="text-xs font-normal text-[#475569] dark:text-[#CBD5E1] mt-0.5 line-clamp-2 sm:truncate font-inter-num">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              aria-label={`Dismiss ${t.title}`}
              onClick={() => onDismiss(t.id)}
              className="text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA] p-0.5"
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
  <div className="flex flex-col items-center justify-center text-center py-12 px-6 border border-dashed border-[#CBD5E1] dark:border-[#334155] rounded-xl bg-white/70 dark:bg-[#111923]">
    {icon && <div className="mb-3 text-[#64748B] dark:text-[#94A3B8]">{icon}</div>}
    <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">{title}</h3>
    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] max-w-md mt-1">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#216CAD] text-white transition-colors"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const SkeletonTable: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl overflow-hidden bg-white dark:bg-[#111923]">
    <div className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-4 py-3.5 flex items-center gap-4 animate-pulse">
          <div className="h-3.5 bg-[#EEF2F6] dark:bg-[#16202C] rounded w-24" />
          <div className="h-3.5 bg-[#EEF2F6] dark:bg-[#16202C] rounded flex-1" />
          <div className="h-3.5 bg-[#EEF2F6] dark:bg-[#16202C] rounded w-28" />
          <div className="h-3.5 bg-[#EEF2F6] dark:bg-[#16202C] rounded w-20" />
        </div>
      ))}
    </div>
  </div>
);
