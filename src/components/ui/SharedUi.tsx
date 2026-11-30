import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastMessage } from '../../context/AppDataContext';
import type { InvoiceStatus, ProjectStatus } from '../../types/models';

export const StatusBadge: React.FC<{ status: InvoiceStatus | ProjectStatus; size?: 'sm' | 'md' }> = ({
  status,
  size = 'sm',
}) => {
  const styles: Record<string, string> = {
    Paid: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
    Completed: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
    Sent: 'bg-[#E1EDF4] dark:bg-[#203B50] text-[#416F8D] dark:text-[#83B8D8] border-[#5489AA]/30 dark:border-[#83B8D8]/30',
    Viewed: 'bg-[#E1EDF4] dark:bg-[#203B50] text-[#416F8D] dark:text-[#83B8D8] border-[#5489AA]/30 dark:border-[#83B8D8]/30',
    'In Progress': 'bg-[#E1EDF4] dark:bg-[#203B50] text-[#416F8D] dark:text-[#83B8D8] border-[#5489AA]/30 dark:border-[#83B8D8]/30',
    'Partially Paid': 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20',
    Pending: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20',
    'On Hold': 'bg-[#E8ECE8] dark:bg-[#17212C] text-[#515B54] dark:text-[#B7C0CA] border-[#C9D1CA] dark:border-[#293440]',
    'Not Started': 'bg-[#E8ECE8] dark:bg-[#17212C] text-[#515B54] dark:text-[#B7C0CA] border-[#C9D1CA] dark:border-[#293440]',
    Draft: 'bg-[#E8ECE8] dark:bg-[#17212C] text-[#515B54] dark:text-[#B7C0CA] border-[#C9D1CA] dark:border-[#293440]',
    Overdue: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20',
    Ghosted: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20',
    Cancelled: 'bg-[#E8ECE8] dark:bg-[#17212C] text-[#707B73] dark:text-[#8793A1] border-[#C9D1CA] dark:border-[#293440]',
  };

  const cls =
    styles[status] ??
    'bg-[#E8ECE8] dark:bg-[#17212C] text-[#515B54] dark:text-[#B7C0CA] border-[#C9D1CA] dark:border-[#293440]';
  return (
    <span
      className={`inline-flex items-center border rounded-md font-sans font-medium whitespace-nowrap shrink-0 ${
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs'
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-6 shadow-xl space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`p-2 rounded-md shrink-0 ${
              destructive
                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                : 'bg-[#E1EDF4] dark:bg-[#203B50] text-[#416F8D] dark:text-[#83B8D8]'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 id="confirm-dialog-title" className="text-base font-semibold text-[#202722] dark:text-[#F3F5F7]">
              {title}
            </h2>
            <p className="text-sm text-[#515B54] dark:text-[#B7C0CA]">{description}</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-3.5 py-2 text-sm font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`px-3.5 py-2 text-sm font-medium rounded-md transition-colors disabled:opacity-60 ${
              destructive
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-[#5489AA] hover:bg-[#416F8D] text-white'
            }`}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ToastContainer: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.map((t) => {
        const icon =
          t.variant === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : t.variant === 'error' ? (
            <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          ) : t.variant === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#416F8D] dark:text-[#83B8D8] shrink-0" />
          );

        return (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg px-4 py-3 shadow-lg"
          >
            <div className="mt-0.5">{icon}</div>
            <div className="flex-1 min-w-0 font-sans">
              <p className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7] font-inter-num">{t.title}</p>
              {t.description && (
                <p className="text-xs font-normal text-[#515B54] dark:text-[#B7C0CA] mt-0.5 truncate font-inter-num">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              aria-label={`Dismiss ${t.title}`}
              onClick={() => onDismiss(t.id)}
              className="text-[#707B73] dark:text-[#8793A1] hover:text-[#202722] dark:hover:text-[#F3F5F7] p-0.5"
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
  <div className="flex flex-col items-center justify-center text-center py-12 px-6 border border-dashed border-[#C9D1CA] dark:border-[#293440] rounded-lg bg-[#E8ECE8]/50 dark:bg-[#111821]">
    {icon && <div className="mb-3 text-[#515B54] dark:text-[#8793A1]">{icon}</div>}
    <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">{title}</h3>
    <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] max-w-md mt-1">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-4 px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white transition-colors"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const SkeletonTable: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="border border-[#C9D1CA] dark:border-[#293440] rounded-lg overflow-hidden bg-white dark:bg-[#111821]">
    <div className="divide-y divide-[#C9D1CA] dark:divide-[#293440]">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-4 py-3.5 flex items-center gap-4 animate-pulse">
          <div className="h-3.5 bg-[#E8ECE8] dark:bg-[#17212C] rounded w-24" />
          <div className="h-3.5 bg-[#E8ECE8] dark:bg-[#17212C] rounded flex-1" />
          <div className="h-3.5 bg-[#E8ECE8] dark:bg-[#17212C] rounded w-28" />
          <div className="h-3.5 bg-[#E8ECE8] dark:bg-[#17212C] rounded w-20" />
        </div>
      ))}
    </div>
  </div>
);
