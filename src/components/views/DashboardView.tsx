import React, { useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Plus,
  Receipt,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { computeDashboardMetrics } from '../../lib/analytics';
import { getEffectiveInvoiceStatus } from '../../lib/finance';
import { DashboardSkeleton, Reveal } from '../ui/MotionPrimitives';
import { StatusBadge } from '../ui/SharedUi';
import type { CurrencyCode } from '../../types/models';

export type WorkspaceNavTarget =
  | { page: 'dashboard' }
  | { page: 'invoices'; action?: 'new'; invoiceId?: string }
  | { page: 'clients'; clientId?: string }
  | { page: 'projects'; projectId?: string }
  | { page: 'payments' }
  | { page: 'transactions' }
  | { page: 'reports' }
  | { page: 'settings' };

export const DashboardView: React.FC<{
  onNavigate: (target: WorkspaceNavTarget) => void;
  selectedCurrency?: CurrencyCode;
  onCurrencyChange?: (code: CurrencyCode) => void;
}> = ({ onNavigate, selectedCurrency: controlledCurrency, onCurrencyChange }) => {
  const {
    invoices,
    payments,
    transactions,
    projects,
    clients,
    settings,
    activityLogs,
    refreshingDashboard,
  } = useAppData();

  const selectedCurrency = controlledCurrency ?? settings.defaultCurrency;

  const metrics = useMemo(
    () =>
      computeDashboardMetrics({
        invoices,
        payments,
        transactions,
        projects,
        clients,
        primaryCurrency: selectedCurrency,
      }),
    [invoices, payments, transactions, projects, clients, selectedCurrency]
  );

  const availableCurrencies = useMemo(() => {
    const set = new Set<CurrencyCode>([settings.defaultCurrency]);
    metrics.currencyBreakdown.forEach((c) => set.add(c.currency));
    return Array.from(set);
  }, [metrics.currencyBreakdown, settings.defaultCurrency]);

  const recentInvoices = useMemo(
    () => [...invoices].sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || '')).slice(0, 5),
    [invoices]
  );

  const recentPayments = useMemo(
    () => [...payments].sort((a, b) => (b.paymentDate || '').localeCompare(a.paymentDate || '')).slice(0, 5),
    [payments]
  );

  const activeProjectsList = useMemo(() => {
    const active = projects.filter(
      (p) => p.status !== 'Paid' && p.status !== 'Cancelled' && p.status !== 'Completed'
    );
    const list = active.length > 0 ? active : projects;
    return list.slice(0, 4);
  }, [projects]);

  const meaningfulActivity = useMemo(() => activityLogs.slice(0, 5), [activityLogs]);

  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  if (refreshingDashboard) {
    return <DashboardSkeleton />;
  }

  const boxCls =
    'bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-5 flex flex-col box-hover';

  const financialCards = [
    {
      label: 'Received',
      value: formatMoney(metrics.primaryTotals.totalReceived, selectedCurrency),
      icon: CheckCircle2,
      iconCls: 'text-emerald-600 dark:text-emerald-400',
      valueCls: 'text-[#202722] dark:text-[#F3F5F7]',
    },
    {
      label: 'Outstanding',
      value: formatMoney(metrics.primaryTotals.pendingAmount, selectedCurrency),
      icon: Clock,
      iconCls: 'text-[#416F8D] dark:text-[#83B8D8]',
      valueCls: 'text-[#202722] dark:text-[#F3F5F7]',
    },
    {
      label: 'Overdue',
      value: formatMoney(metrics.primaryTotals.overdueAmount, selectedCurrency),
      icon: AlertCircle,
      iconCls: 'text-rose-600 dark:text-rose-400',
      valueCls: 'text-rose-700 dark:text-rose-400',
    },
    {
      label: 'Total Invoiced',
      value: formatMoney(metrics.primaryTotals.totalBilled, selectedCurrency),
      icon: Receipt,
      iconCls: 'text-[#515B54] dark:text-[#B7C0CA]',
      valueCls: 'text-[#202722] dark:text-[#F3F5F7]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row: Overview + Date + Compact Quick Actions */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[24px] sm:text-[26px] font-semibold tracking-tight text-[#202722] dark:text-[#F3F5F7] leading-tight">
            Overview
          </h2>
          <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] mt-1">{todayFormatted}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'clients' })}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] text-[#202722] dark:text-[#F3F5F7] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] transition-colors"
          >
            New Client
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'projects' })}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] text-[#202722] dark:text-[#F3F5F7] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] transition-colors"
          >
            New Project
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'payments' })}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] text-[#202722] dark:text-[#F3F5F7] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] transition-colors"
          >
            Record Payment
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'invoices', action: 'new' })}
            className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            New Invoice
          </button>
        </div>
      </div>

      {/* 1. Financial Overview Box (4 Equal Compact Metric Boxes Inside) */}
      <Reveal>
        <section
          aria-label="Financial Overview"
          data-testid="overview-summary-strip"
          className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">
                Financial Overview
              </h3>
              <p className="text-[11px] text-[#707B73] dark:text-[#8793A1]">
                Currency-isolated figures ({selectedCurrency})
              </p>
            </div>
            {availableCurrencies.length > 1 && (
              <div className="flex items-center gap-1" role="group" aria-label="Dashboard currency filter">
                {availableCurrencies.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onCurrencyChange?.(code)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                      selectedCurrency === code
                        ? 'bg-[#D5E5EF] dark:bg-[#203B50] border-[#5489AA]/40 dark:border-[#83B8D8]/40 text-[#416F8D] dark:text-[#83B8D8]'
                        : 'border-transparent text-[#515B54] dark:text-[#B7C0CA] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {financialCards.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="rounded-lg border border-[#C9D1CA] dark:border-[#293440] bg-[#F5F6F3]/60 dark:bg-[#0D1218] p-4 flex flex-col justify-between gap-2 box-hover"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#515B54] dark:text-[#B7C0CA]">
                      {item.label}
                    </span>
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${item.iconCls}`} aria-hidden="true" />
                  </div>
                  <p className={`font-inter-num text-xl font-semibold tracking-tight ${item.valueCls}`}>
                    {item.value}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </Reveal>

      {/* 2 & 3. Recent Invoices (4 cols, latest 5) + Recent Payments (3 cols, latest 5) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <Reveal delayMs={40} className="h-full">
          <section className={`${boxCls} h-full`} data-testid="overview-recent-invoices">
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-[#C9D1CA]/70 dark:border-[#293440]">
              <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">
                Recent Invoices
              </h3>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'invoices' })}
                className="text-xs font-medium text-[#416F8D] dark:text-[#83B8D8] hover:underline inline-flex items-center gap-1"
              >
                View All <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {recentInvoices.length === 0 ? (
              <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] py-10 text-center">
                No invoices created yet.
              </p>
            ) : (
              <div className="overflow-x-auto -mx-5 px-5 pt-1 flex-1">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#C9D1CA]/70 dark:border-[#293440] text-[11px] font-medium text-[#707B73] dark:text-[#8793A1]">
                      <th className="py-2.5 pr-3">Invoice Number</th>
                      <th className="py-2.5 px-3">Client</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 pl-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#C9D1CA]/60 dark:divide-[#293440]">
                    {recentInvoices.map((inv) => (
                      <tr
                        key={inv.id}
                        onClick={() => onNavigate({ page: 'invoices', invoiceId: inv.id })}
                        className="cursor-pointer hover:bg-[#F5F6F3] dark:hover:bg-[#17212C]/70 transition-colors"
                      >
                        <td className="py-3 pr-3 font-inter-num text-xs font-medium text-[#202722] dark:text-[#F3F5F7] whitespace-nowrap">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-3 px-3 text-xs text-[#202722] dark:text-[#F3F5F7] truncate max-w-[150px]">
                          {inv.clientSnapshot.company || inv.clientSnapshot.name}
                        </td>
                        <td className="py-3 px-3 text-right font-inter-num text-xs font-semibold text-[#202722] dark:text-[#F3F5F7] whitespace-nowrap">
                          {formatMoney(inv.grandTotal, inv.currency)}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <StatusBadge status={getEffectiveInvoiceStatus(inv)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </Reveal>

        <Reveal delayMs={80} className="h-full">
          <section className={`${boxCls} h-full font-sans`} data-testid="overview-recent-payments">
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-[#C9D1CA]/70 dark:border-[#293440]">
              <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">
                Recent Payments
              </h3>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'payments' })}
                className="text-xs font-medium text-[#416F8D] dark:text-[#83B8D8] hover:underline inline-flex items-center gap-1"
              >
                View All <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {recentPayments.length === 0 ? (
              <p className="text-xs font-normal text-[#515B54] dark:text-[#B7C0CA] py-10 text-center">
                No payments recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto -mx-5 px-5 pt-1 flex-1">
                <table className="w-full text-left border-collapse text-sm font-sans">
                  <thead>
                    <tr className="border-b border-[#C9D1CA]/70 dark:border-[#293440] text-[11px] font-medium text-[#707B73] dark:text-[#8793A1]">
                      <th className="py-2.5 pr-3">Client / Description</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 pl-3 text-right">Payment Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#C9D1CA]/60 dark:divide-[#293440]">
                    {recentPayments.map((pay) => (
                      <tr
                        key={pay.id}
                        className="hover:bg-[#F5F6F3] dark:hover:bg-[#17212C]/70 transition-colors"
                      >
                        <td className="py-3 pr-3 text-xs font-medium text-[#202722] dark:text-[#F3F5F7] truncate max-w-[190px]">
                          {pay.clientName || pay.invoiceNumber || 'Payment'}
                          {pay.clientName && pay.invoiceNumber ? (
                            <span className="font-normal text-[#707B73] dark:text-[#8793A1]">
                              {` · ${pay.invoiceNumber}`}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 px-3 text-right font-inter-num text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatMoney(pay.amount, pay.currency)}
                        </td>
                        <td className="py-3 pl-3 text-right font-inter-num text-xs font-normal text-[#515B54] dark:text-[#B7C0CA] whitespace-nowrap">
                          {pay.paymentDate}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </Reveal>
      </div>

      {/* 4 & 5. Active Projects (4 recent projects) + Recent Activity (compact vertical timeline) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <Reveal delayMs={80} className="h-full">
          <section className={`${boxCls} h-full`} data-testid="overview-active-projects">
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-[#C9D1CA]/70 dark:border-[#293440]">
              <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">
                Active Projects
              </h3>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'projects' })}
                className="text-xs font-medium text-[#416F8D] dark:text-[#83B8D8] hover:underline inline-flex items-center gap-1"
              >
                View All <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {activeProjectsList.length === 0 ? (
              <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] py-10 text-center">
                No active projects.
              </p>
            ) : (
              <div className="divide-y divide-[#C9D1CA]/60 dark:divide-[#293440] -mx-5 px-5 pt-1 flex-1">
                {activeProjectsList.map((prj) => (
                  <button
                    key={prj.id}
                    type="button"
                    onClick={() => onNavigate({ page: 'projects', projectId: prj.id })}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F5F6F3] dark:hover:bg-[#17212C]/70 -mx-2 px-2 rounded-md transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#202722] dark:text-[#F3F5F7] truncate">
                        {prj.name}
                      </p>
                      <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA] truncate mt-0.5">
                        {prj.clientName || 'Client'}
                      </p>
                    </div>
                    <StatusBadge status={prj.status} />
                  </button>
                ))}
              </div>
            )}
          </section>
        </Reveal>

        <Reveal delayMs={120} className="h-full">
          <section className={`${boxCls} h-full`} data-testid="overview-recent-activity">
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-[#C9D1CA]/70 dark:border-[#293440]">
              <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">
                Recent Activity
              </h3>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'reports' })}
                className="text-xs font-medium text-[#416F8D] dark:text-[#83B8D8] hover:underline inline-flex items-center gap-1"
              >
                Reports <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {meaningfulActivity.length === 0 ? (
              <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] py-10 text-center">
                No activity logged yet.
              </p>
            ) : (
              <ol className="relative border-l border-[#C9D1CA] dark:border-[#293440] ml-2 mt-4 space-y-4">
                {meaningfulActivity.map((act) => (
                  <li key={act.id} className="pl-4 relative">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full bg-[#5489AA] dark:bg-[#83B8D8] absolute -left-[4.5px] top-1.5"
                    />
                    <p className="text-xs text-[#202722] dark:text-[#F3F5F7] leading-snug">
                      {act.summary}
                    </p>
                    <p className="font-inter-num text-[11px] text-[#707B73] dark:text-[#8793A1] mt-0.5">
                      {act.entityLabel || act.entityType}
                      {act.createdAt ? ` · ${act.createdAt.slice(0, 10)}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </Reveal>
      </div>
    </div>
  );
};
