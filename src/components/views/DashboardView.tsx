import React, { useMemo, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { computeDashboardMetrics, computeRevenueTimeSeries } from '../../lib/analytics';
import { getEffectiveInvoiceStatus } from '../../lib/finance';
import { DashboardSkeleton, Reveal } from '../ui/MotionPrimitives';
import { StatusBadge } from '../ui/SharedUi';
import type { CurrencyCode } from '../../types/models';

export type WorkspaceNavTarget =
  | { page: 'dashboard' }
  | { page: 'invoices'; action?: 'new'; invoiceId?: string }
  | { page: 'clients'; action?: 'new'; clientId?: string }
  | { page: 'projects'; action?: 'new'; projectId?: string }
  | { page: 'payments'; action?: 'new' }
  | { page: 'transactions' }
  | { page: 'reports' }
  | { page: 'settings' };

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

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
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const [chartMonths, setChartMonths] = useState<6 | 12>(6);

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
    () => [...payments].sort((a, b) => (b.paymentDate || '').localeCompare(a.paymentDate || '')).slice(0, 4),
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

  // Build N-month revenue series anchored to the latest invoice/payment or current month
  const monthlySeries = useMemo(() => {
    const raw = computeRevenueTimeSeries({
      invoices,
      payments,
      currency: selectedCurrency,
      granularity: 'monthly',
    });
    const byKey = new Map(raw.map((p) => [p.key, p]));

    const latestKey =
      raw.length > 0
        ? raw[raw.length - 1].key
        : new Date().toISOString().slice(0, 7);
    const [yrStr, moStr] = latestKey.split('-');
    const anchor = new Date(Number(yrStr) || 2026, (Number(moStr) || 1) - 1, 1);

    const points: { key: string; label: string; billed: number; collected: number }[] = [];
    for (let i = chartMonths - 1; i >= 0; i--) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'short' });
      const hit = byKey.get(key);
      points.push({
        key,
        label,
        billed: hit?.billed ?? 0,
        collected: hit?.collected ?? 0,
      });
    }
    return points;
  }, [invoices, payments, selectedCurrency, chartMonths]);

  const maxBarValue = useMemo(() => {
    const m = Math.max(...monthlySeries.map((p) => Math.max(p.billed, p.collected)), 0);
    return m > 0 ? m : 1000;
  }, [monthlySeries]);

  if (refreshingDashboard) {
    return <DashboardSkeleton />;
  }

  const cardCls =
    'bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)]';

  const pendingInvoiceCount = metrics.unpaidInvoices + metrics.partiallyPaidInvoices;

  const kpiCards = [
    {
      label: 'Total revenue',
      value: formatMoney(metrics.primaryTotals.totalBilled, selectedCurrency),
      sub: `Across ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`,
      highlight: true,
    },
    {
      label: 'Paid',
      value: formatMoney(metrics.primaryTotals.totalReceived, selectedCurrency),
      sub: `${metrics.paidInvoices} ${metrics.paidInvoices === 1 ? 'invoice' : 'invoices'}`,
      highlight: false,
    },
    {
      label: 'Pending',
      value: formatMoney(metrics.primaryTotals.pendingAmount, selectedCurrency),
      sub: `${pendingInvoiceCount} ${pendingInvoiceCount === 1 ? 'invoice' : 'invoices'}`,
      highlight: false,
    },
    {
      label: 'Overdue',
      value: formatMoney(metrics.primaryTotals.overdueAmount, selectedCurrency),
      sub: `${metrics.overdueInvoices} ${metrics.overdueInvoices === 1 ? 'invoice' : 'invoices'}`,
      highlight: false,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[28px] font-bold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight">
            Overview
          </h1>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            Your invoicing at a glance
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {availableCurrencies.length > 1 && (
            <div
              className="flex items-center gap-1 p-1 rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37]"
              role="group"
              aria-label="Dashboard currency filter"
            >
              {availableCurrencies.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onCurrencyChange?.(code)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    selectedCurrency === code
                      ? 'bg-[#E5F1FA] dark:bg-[#17304A] text-[#2573B0] dark:text-[#6FB7EE]'
                      : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => onNavigate({ page: 'invoices', action: 'new' })}
            className="px-4 py-2.5 text-[13px] font-medium rounded-lg bg-[#2B82C9] hover:bg-[#216CAD] text-white inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New invoice
          </button>
        </div>
      </div>

      {/* 1. 4-Column KPI Row */}
      <Reveal>
        <section
          aria-label="Financial Overview"
          data-testid="overview-summary-strip"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          {kpiCards.map((kpi) => (
            <div
              key={kpi.label}
              className={`${cardCls} p-5 flex flex-col justify-between gap-2 box-hover ${
                kpi.highlight ? 'border-[#BFDDF4] dark:border-[#244E75]' : ''
              }`}
            >
              <span className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                {kpi.label}
              </span>
              <p className="font-display font-inter-num text-[26px] font-bold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-none">
                {kpi.value}
              </p>
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {kpi.sub}
              </span>
            </div>
          ))}
        </section>
      </Reveal>

      {/* 2. Revenue Overview Chart (2/3) + Quick Actions (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <Reveal delayMs={40} className="lg:col-span-8 h-full">
          <section className={`${cardCls} p-5 sm:p-6 h-full flex flex-col justify-between`}>
            <div className="flex items-center justify-between gap-3 mb-5">
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                Revenue overview
              </h2>
              <button
                type="button"
                onClick={() => setChartMonths((m) => (m === 6 ? 12 : 6))}
                className="px-3 py-1 text-xs font-medium rounded-full bg-[#E5F1FA] dark:bg-[#17304A] border border-[#BFDDF4] dark:border-[#244E75] text-[#2573B0] dark:text-[#6FB7EE] hover:opacity-90 transition-opacity"
              >
                {chartMonths} months
              </button>
            </div>

            <div className="relative h-36 flex items-end gap-3 sm:gap-4 pt-4">
              {monthlySeries.map((pt, idx) => {
                const value = Math.max(pt.collected, pt.billed);
                const heightPct = value > 0 ? Math.max(14, Math.round((value / maxBarValue) * 100)) : 10;
                const isLatest = idx === monthlySeries.length - 1;
                return (
                  <div
                    key={pt.key}
                    onMouseEnter={() => setHoveredBarIdx(idx)}
                    onMouseLeave={() => setHoveredBarIdx(null)}
                    className="flex-1 flex flex-col items-center justify-end h-full relative group"
                  >
                    {hoveredBarIdx === idx && (
                      <div className="absolute -top-11 z-20 bg-white dark:bg-[#16202C] text-[#111827] dark:text-[#F3F6FA] border border-[#E5EAF0] dark:border-[#334155] rounded-lg px-2.5 py-1.5 text-[11px] shadow-md whitespace-nowrap pointer-events-none">
                        <p className="font-semibold">{pt.label}</p>
                        <p className="font-inter-num text-[#64748B] dark:text-[#94A3B8]">
                          Billed: {formatMoney(pt.billed, selectedCurrency)}
                        </p>
                        <p className="font-inter-num text-[#2B82C9] dark:text-[#6FB7EE]">
                          Collected: {formatMoney(pt.collected, selectedCurrency)}
                        </p>
                      </div>
                    )}
                    <div className="w-full flex items-end justify-center h-[108px]">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full rounded-t-md transition-all duration-200 ${
                          isLatest
                            ? 'bg-[#3B96DF] dark:bg-[#3B96DF]'
                            : value > 0
                              ? 'bg-[#BFE0F5] dark:bg-[#1E4366] group-hover:bg-[#93C8EA] dark:group-hover:bg-[#2A5D8C]'
                              : 'bg-[#EEF2F6] dark:bg-[#16202C]'
                        }`}
                      />
                    </div>
                    <span className="mt-2.5 text-[11px] text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                      {pt.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </Reveal>

        <Reveal delayMs={70} className="lg:col-span-4 h-full">
          <section className={`${cardCls} p-5 sm:p-6 h-full flex flex-col justify-between`}>
            <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA] mb-4">
              Quick actions
            </h2>
            <div className="space-y-2.5 flex-1 flex flex-col justify-center">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'invoices', action: 'new' })}
                className="w-full py-2.5 px-4 text-[13px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#16202C]/60 text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F8FAFC] dark:hover:bg-[#16202C] transition-colors text-center"
              >
                Create invoice
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'payments', action: 'new' })}
                className="w-full py-2.5 px-4 text-[13px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#16202C]/60 text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F8FAFC] dark:hover:bg-[#16202C] transition-colors text-center"
              >
                Record payment
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'clients', action: 'new' })}
                className="w-full py-2.5 px-4 text-[13px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#16202C]/60 text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F8FAFC] dark:hover:bg-[#16202C] transition-colors text-center"
              >
                Add client
              </button>
            </div>
          </section>
        </Reveal>
      </div>

      {/* 3. Recent Invoices (2/3) + Recent Payments (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Reveal delayMs={90} className="lg:col-span-8">
          <section data-testid="overview-recent-invoices" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                Recent invoices
              </h2>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'invoices' })}
                className="text-xs font-medium text-[#2B82C9] dark:text-[#6FB7EE] hover:underline inline-flex items-center gap-1"
              >
                View all <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className={`${cardCls} overflow-hidden`}>
              {recentInvoices.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-10 text-center">
                  No invoices created yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-[#F4F7FA] dark:bg-[#16202C] border-b border-[#E5EAF0] dark:border-[#1F2A37] text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                        <th className="py-2.5 px-4 font-medium">Invoice</th>
                        <th className="py-2.5 px-4 font-medium">Client</th>
                        <th className="py-2.5 px-4 text-right font-medium">Amount</th>
                        <th className="py-2.5 px-4 text-right font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                      {recentInvoices.map((inv) => (
                        <tr
                          key={inv.id}
                          onClick={() => onNavigate({ page: 'invoices', invoiceId: inv.id })}
                          className="cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]/60 transition-colors"
                        >
                          <td className="py-3 px-4 font-inter-num text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA] whitespace-nowrap">
                            {inv.invoiceNumber}
                          </td>
                          <td className="py-3 px-4 text-[13px] text-[#334155] dark:text-[#CBD5E1] truncate max-w-[180px]">
                            {inv.clientSnapshot.company || inv.clientSnapshot.name}
                          </td>
                          <td className="py-3 px-4 text-right font-inter-num text-[13px] font-medium text-[#111827] dark:text-[#F3F6FA] whitespace-nowrap">
                            {formatMoney(inv.grandTotal, inv.currency)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <StatusBadge status={getEffectiveInvoiceStatus(inv)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </Reveal>

        <Reveal delayMs={110} className="lg:col-span-4">
          <section className={`${cardCls} p-5`} data-testid="overview-recent-payments">
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                Recent payments
              </h2>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'payments' })}
                className="text-xs font-medium text-[#2B82C9] dark:text-[#6FB7EE] hover:underline inline-flex items-center gap-1"
              >
                View all <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {recentPayments.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-8 text-center">
                No payments recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                {recentPayments.map((pay) => (
                  <div
                    key={pay.id}
                    className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA] truncate">
                        {pay.clientName || pay.invoiceNumber || 'Payment'}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5 truncate">
                        {pay.method} · {formatShortDate(pay.paymentDate)}
                      </p>
                    </div>
                    <span className="font-inter-num text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA] whitespace-nowrap shrink-0">
                      {formatMoney(pay.amount, pay.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </Reveal>
      </div>

      {/* 4. Active Projects + Recent Activity (preserved core dashboard sections) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        <Reveal delayMs={130} className="h-full">
          <section className={`${cardCls} p-5 h-full flex flex-col`} data-testid="overview-active-projects">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E5EAF0] dark:border-[#1F2A37]">
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                Active projects
              </h2>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'projects' })}
                className="text-xs font-medium text-[#2B82C9] dark:text-[#6FB7EE] hover:underline inline-flex items-center gap-1"
              >
                View all <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {activeProjectsList.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-8 text-center">
                No active projects.
              </p>
            ) : (
              <div className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37] pt-1 flex-1">
                {activeProjectsList.map((prj) => (
                  <button
                    key={prj.id}
                    type="button"
                    onClick={() => onNavigate({ page: 'projects', projectId: prj.id })}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]/60 -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[#111827] dark:text-[#F3F6FA] truncate">
                        {prj.name}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5">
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

        <Reveal delayMs={150} className="h-full">
          <section className={`${cardCls} p-5 h-full flex flex-col`} data-testid="overview-recent-activity">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E5EAF0] dark:border-[#1F2A37]">
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                Recent activity
              </h2>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'reports' })}
                className="text-xs font-medium text-[#2B82C9] dark:text-[#6FB7EE] hover:underline inline-flex items-center gap-1"
              >
                Reports <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {meaningfulActivity.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-8 text-center">
                No activity logged yet.
              </p>
            ) : (
              <ol className="relative border-l border-[#E5EAF0] dark:border-[#1F2A37] ml-2 mt-4 space-y-3.5">
                {meaningfulActivity.map((act) => (
                  <li key={act.id} className="pl-4 relative">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full bg-[#2B82C9] dark:bg-[#3B96DF] absolute -left-[4.5px] top-1.5"
                    />
                    <p className="text-xs text-[#111827] dark:text-[#F3F6FA] leading-snug">
                      {act.summary}
                    </p>
                    <p className="font-inter-num text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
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
