import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { buildCsv, downloadCsv } from '../../lib/csv';
import {
  computeDashboardMetrics,
  computeRevenueTimeSeries,
  resolveDateRange,
  type DatePreset,
} from '../../lib/analytics';
import { exportFinancialReportPdf } from '../../lib/pdfGenerator';
import { InlineSpinner, SubtleProgressBar } from '../ui/MotionPrimitives';
import type { CurrencyCode } from '../../types/models';

export const ReportsView: React.FC = () => {
  const { businessProfile, invoices, payments, transactions, projects, clients, settings } = useAppData();

  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(settings.defaultCurrency);
  const [granularity, setGranularity] = useState<'weekly' | 'monthly' | 'yearly'>('monthly');
  const [preset, setPreset] = useState<DatePreset>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  const dateRange = useMemo(
    () => resolveDateRange(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const metrics = useMemo(
    () =>
      computeDashboardMetrics({
        invoices,
        payments,
        transactions,
        projects,
        clients,
        primaryCurrency: selectedCurrency,
        dateRange,
      }),
    [invoices, payments, transactions, projects, clients, selectedCurrency, dateRange]
  );

  const availableCurrencies = useMemo(() => {
    const set = new Set<CurrencyCode>([settings.defaultCurrency]);
    metrics.currencyBreakdown.forEach((c) => set.add(c.currency));
    return Array.from(set);
  }, [metrics.currencyBreakdown, settings.defaultCurrency]);

  const timeSeries = useMemo(
    () =>
      computeRevenueTimeSeries({
        invoices,
        payments,
        currency: selectedCurrency,
        granularity,
        dateRange,
      }),
    [invoices, payments, selectedCurrency, granularity, dateRange]
  );

  const revenueByClient = useMemo(() => {
    const map = new Map<string, { name: string; collected: number; billed: number }>();
    for (const inv of invoices) {
      if (inv.currency !== selectedCurrency || inv.status === 'Draft' || inv.status === 'Cancelled') continue;
      const name = inv.clientSnapshot.company || inv.clientSnapshot.name;
      const entry = map.get(inv.clientId) ?? { name, collected: 0, billed: 0 };
      entry.billed += inv.grandTotal;
      entry.collected += inv.amountPaid;
      map.set(inv.clientId, entry);
    }
    return Array.from(map.entries())
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => b.collected - a.collected)
      .slice(0, 6);
  }, [invoices, selectedCurrency]);

  const maxChartVal = useMemo(() => {
    const m = Math.max(...timeSeries.map((pt) => Math.max(pt.billed, pt.collected)), 0);
    return m > 0 ? m : 1000;
  }, [timeSeries]);

  const periodLabels: Record<DatePreset, string> = {
    all: 'All Time',
    this_week: 'This Week',
    this_month: 'This Month',
    last_month: 'Last Month',
    this_year: 'This Year',
    last_year: 'Last Year',
    custom: `${customStart || '...'} to ${customEnd || '...'}`,
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['Currency', 'Total Billed', 'Payments Received', 'Refunds', 'Net Collected', 'Outstanding', 'Overdue'],
      metrics.currencyBreakdown.map((c) => [
        c.currency,
        c.totalBilled,
        c.totalReceived,
        c.refundsTotal,
        c.netCollected,
        c.pendingAmount,
        c.overdueAmount,
      ])
    );
    downloadCsv(`invo-gen-financial-report-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const handleExportPdf = async () => {
    setPdfBusy(true);
    try {
      await Promise.resolve(
        exportFinancialReportPdf({
          businessName: businessProfile.businessName,
          periodLabel: periodLabels[preset],
          currencySummaries: metrics.currencyBreakdown,
          invoiceStats: {
            total: metrics.totalInvoices,
            paid: metrics.paidInvoices,
            partiallyPaid: metrics.partiallyPaidInvoices,
            unpaid: metrics.unpaidInvoices,
            overdue: metrics.overdueInvoices,
            cancelled: metrics.cancelledInvoices,
          },
          projectStats: {
            active: metrics.activeProjects,
            completed: metrics.completedProjects,
            pending: metrics.pendingProjects,
            ghosted: metrics.ghostedProjects,
            completionRate: metrics.projectCompletionRate,
          },
        })
      );
    } finally {
      window.setTimeout(() => setPdfBusy(false), 180);
    }
  };

  return (
    <div className="space-y-6">
      <SubtleProgressBar active={pdfBusy} label="Generating financial report PDF..." />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[24px] font-semibold tracking-tight text-[#202722] dark:text-[#F3F5F7]">
            Reports
          </h2>
          <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] mt-1">
            Revenue trends, client totals, and currency-isolated financial summaries.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] text-[#202722] dark:text-[#F3F5F7] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => void handleExportPdf()}
            className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            {pdfBusy ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
            {pdfBusy ? 'Generating...' : 'Export PDF Report'}
          </button>
        </div>
      </div>

      {/* Period & Currency Toolbar */}
      <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', 'All Time'],
              ['this_week', 'This Week'],
              ['this_month', 'This Month'],
              ['last_month', 'Last Month'],
              ['this_year', 'This Year'],
              ['last_year', 'Last Year'],
              ['custom', 'Custom'],
            ] as [DatePreset, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPreset(key)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                preset === key
                  ? 'bg-[#D5E5EF] dark:bg-[#203B50] text-[#416F8D] dark:text-[#83B8D8]'
                  : 'text-[#515B54] dark:text-[#B7C0CA] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]'
              }`}
            >
              {label}
            </button>
          ))}
          {preset === 'custom' && (
            <div className="flex items-center gap-1.5 ml-1">
              <input
                type="date"
                aria-label="Report start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2 py-1 text-xs rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
              />
              <input
                type="date"
                aria-label="Report end date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2 py-1 text-xs rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-xs text-[#515B54] dark:text-[#B7C0CA]">Currency:</span>
          {availableCurrencies.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setSelectedCurrency(code)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                selectedCurrency === code
                  ? 'bg-[#5489AA] text-white'
                  : 'bg-[#E8ECE8] dark:bg-[#17212C] text-[#515B54] dark:text-[#B7C0CA]'
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      </div>

      {/* Revenue Analytics & Top Clients */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-[#202722] dark:text-[#F3F5F7]">
                Revenue & Collection ({selectedCurrency})
              </h3>
              <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">
                Issued invoice totals vs. recorded payments
              </p>
            </div>
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#E8ECE8] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]">
              {(['weekly', 'monthly', 'yearly'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGranularity(g)}
                  className={`px-2.5 py-1 text-xs font-medium rounded capitalize transition-colors ${
                    granularity === g
                      ? 'bg-white dark:bg-[#111821] text-[#202722] dark:text-[#F3F5F7]'
                      : 'text-[#515B54] dark:text-[#B7C0CA]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-5 text-xs text-[#515B54] dark:text-[#B7C0CA]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#C9D1CA] dark:bg-[#293440]" /> Billed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#5489AA] dark:bg-[#83B8D8]" /> Collected
            </span>
          </div>

          {timeSeries.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#515B54] dark:text-[#B7C0CA] border border-dashed border-[#C9D1CA] dark:border-[#293440] rounded-md">
              No {selectedCurrency} activity in the selected period.
            </div>
          ) : (
            <div className="relative h-56 flex items-end gap-4 pt-6 pb-8 px-2 border-b border-[#C9D1CA] dark:border-[#293440]">
              {timeSeries.map((pt, idx) => {
                const billedH = Math.max(4, Math.round((pt.billed / maxChartVal) * 155));
                const collectedH = Math.max(4, Math.round((pt.collected / maxChartVal) * 155));
                return (
                  <div
                    key={pt.key}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="flex-1 min-w-[40px] flex flex-col items-center justify-end h-full relative"
                  >
                    {hoveredIdx === idx && (
                      <div className="absolute -top-2 z-10 bg-white dark:bg-[#17212C] text-[#202722] dark:text-[#F3F5F7] border border-[#C9D1CA] dark:border-[#293440] rounded-md px-2.5 py-1.5 text-[11px] shadow-md whitespace-nowrap pointer-events-none">
                        <p className="font-medium">{pt.label}</p>
                        <p className="font-mono-num text-[#515B54] dark:text-[#B7C0CA]">
                          Billed: {formatMoney(pt.billed, selectedCurrency)}
                        </p>
                        <p className="font-mono-num text-[#416F8D] dark:text-[#83B8D8]">
                          Collected: {formatMoney(pt.collected, selectedCurrency)}
                        </p>
                      </div>
                    )}
                    <div className="flex items-end gap-1.5">
                      <div
                        style={{ height: `${billedH}px` }}
                        className="w-4 sm:w-5 rounded-t-xs bg-[#C9D1CA] dark:bg-[#293440] transition-all"
                      />
                      <div
                        style={{ height: `${collectedH}px` }}
                        className="w-4 sm:w-5 rounded-t-xs bg-[#5489AA] dark:bg-[#83B8D8] transition-all"
                      />
                    </div>
                    <span className="absolute -bottom-6 text-[11px] font-mono-num text-[#515B54] dark:text-[#B7C0CA] whitespace-nowrap">
                      {pt.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Top Clients */}
        <div className="lg:col-span-4 bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-[#202722] dark:text-[#F3F5F7]">
              Top Clients ({selectedCurrency})
            </h3>
            <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">Collected vs billed</p>
          </div>
          {revenueByClient.length === 0 ? (
            <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] py-8 text-center">
              No billed clients in {selectedCurrency} yet.
            </p>
          ) : (
            <div className="space-y-3.5">
              {revenueByClient.map((c) => {
                const pct = c.billed > 0 ? Math.min(100, Math.round((c.collected / c.billed) * 100)) : 0;
                return (
                  <div key={c.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#202722] dark:text-[#F3F5F7] truncate">
                        {c.name}
                      </span>
                      <span className="font-mono-num text-[#515B54] dark:text-[#B7C0CA] shrink-0">
                        {formatMoney(c.collected, selectedCurrency)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#E8ECE8] dark:bg-[#17212C] overflow-hidden">
                      <div
                        className="h-full bg-[#5489AA] dark:bg-[#83B8D8] rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Multi-currency Financial Report */}
      <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#C9D1CA] dark:border-[#293440]">
          <h3 className="text-base font-semibold">Financial Summary by Currency</h3>
          <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">
            Currencies are tracked separately without unverified conversion. Drafts and cancelled invoices are excluded.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#E8ECE8]/60 dark:bg-[#17212C] border-b border-[#C9D1CA] dark:border-[#293440] text-[11px] font-medium text-[#515B54] dark:text-[#B7C0CA]">
                <th className="py-2.5 px-4">Currency</th>
                <th className="py-2.5 px-4 text-right">Total Billed</th>
                <th className="py-2.5 px-4 text-right">Received</th>
                <th className="py-2.5 px-4 text-right">Refunds</th>
                <th className="py-2.5 px-4 text-right">Net Collected</th>
                <th className="py-2.5 px-4 text-right">Outstanding</th>
                <th className="py-2.5 px-4 text-right">Overdue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#C9D1CA] dark:divide-[#293440]">
              {metrics.currencyBreakdown.map((row) => (
                <tr key={row.currency}>
                  <td className="py-3 px-4 font-mono-num text-xs font-semibold text-[#416F8D] dark:text-[#83B8D8]">
                    {row.currency}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs">
                    {formatMoney(row.totalBilled, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                    {formatMoney(row.totalReceived, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs text-rose-700 dark:text-rose-400">
                    {formatMoney(row.refundsTotal, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs font-medium">
                    {formatMoney(row.netCollected, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs text-amber-700 dark:text-amber-400">
                    {formatMoney(row.pendingAmount, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-xs text-rose-700 dark:text-rose-400 font-medium">
                    {formatMoney(row.overdueAmount, row.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invoice & Project Reports */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-5 space-y-4">
          <h3 className="text-base font-semibold">Invoice Status Breakdown</h3>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            {[
              ['Total Invoices', metrics.totalInvoices],
              ['Paid', metrics.paidInvoices],
              ['Partially Paid', metrics.partiallyPaidInvoices],
              ['Unpaid (Sent/Viewed)', metrics.unpaidInvoices],
              ['Overdue', metrics.overdueInvoices],
              ['Drafts', metrics.draftInvoices],
              ['Cancelled', metrics.cancelledInvoices],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="flex items-center justify-between p-3 rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
              >
                <span className="text-[#515B54] dark:text-[#B7C0CA]">{label}</span>
                <span className="font-mono-num font-semibold text-sm">{val}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-5 space-y-4">
          <h3 className="text-base font-semibold">Project Pipeline Breakdown</h3>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            {[
              ['Active Projects', metrics.activeProjects],
              ['Completed Projects', metrics.completedProjects],
              ['Pending / On Hold', metrics.pendingProjects],
              ['Ghosted Projects', metrics.ghostedProjects],
              ['Total Clients', metrics.totalClients],
              ['Completion Rate', `${metrics.projectCompletionRate}%`],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="flex items-center justify-between p-3 rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
              >
                <span className="text-[#515B54] dark:text-[#B7C0CA]">{label}</span>
                <span className="font-mono-num font-semibold text-sm">{val}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
