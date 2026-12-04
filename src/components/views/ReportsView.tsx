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
  const { businessProfile, invoices, payments, transactions, clients, settings } = useAppData();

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
        clients,
        primaryCurrency: selectedCurrency,
        dateRange,
      }),
    [invoices, payments, transactions, clients, selectedCurrency, dateRange]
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

  const collectedPct =
    metrics.primaryTotals.totalBilled > 0
      ? Math.round((metrics.primaryTotals.totalReceived / metrics.primaryTotals.totalBilled) * 100)
      : 0;
  const openInvoicesCount =
    metrics.unpaidInvoices + metrics.partiallyPaidInvoices + metrics.overdueInvoices;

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
        })
      );
    } finally {
      window.setTimeout(() => setPdfBusy(false), 180);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <SubtleProgressBar active={pdfBusy} label="Generating financial report PDF..." />

      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight">
            Reports
          </h1>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            Revenue and collections
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            aria-label="Report period"
            value={preset}
            onChange={(e) => setPreset(e.target.value as DatePreset)}
            className="col-span-2 sm:col-span-1 px-3 py-2 sm:py-1.5 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
          >
            <option value="all">All Time</option>
            <option value="this_week">This Week</option>
            <option value="this_month">This Month</option>
            <option value="last_month">Last Month</option>
            <option value="this_year">This Year</option>
            <option value="last_year">Last Year</option>
            <option value="custom">Custom</option>
          </select>

          {availableCurrencies.length > 1 && (
            <div className="col-span-2 sm:col-span-1 inline-flex items-center p-0.5 rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] overflow-x-auto">
              {availableCurrencies.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSelectedCurrency(code)}
                  className={`flex-1 sm:flex-initial px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    selectedCurrency === code
                      ? 'bg-[#2B82C9] text-white'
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
            onClick={handleExportCsv}
            className="justify-center min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => void handleExportPdf()}
            className="justify-center min-h-[36px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-60 shadow-xs whitespace-nowrap"
          >
            {pdfBusy ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
            {pdfBusy ? 'Generating...' : 'Export PDF'}
          </button>
        </div>
      </div>

      {preset === 'custom' && (
        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl px-4 py-3 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3 text-xs">
          <span className="col-span-2 text-[#64748B] dark:text-[#94A3B8] font-medium">Custom range:</span>
          <input
            type="date"
            aria-label="Report start date"
            value={customStart}
            onChange={(e) => setCustomStart(e.target.value)}
            className="w-full sm:w-auto px-2.5 py-1.5 sm:py-1 text-xs rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37]"
          />
          <span className="hidden sm:inline text-[#64748B]">to</span>
          <input
            type="date"
            aria-label="Report end date"
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
            className="w-full sm:w-auto px-2.5 py-1.5 sm:py-1 text-xs rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37]"
          />
        </div>
      )}

      {/* 3 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-[#111923] border border-[#BFDDF4] dark:border-[#244E74] rounded-xl p-4 sm:px-5 sm:py-4 min-w-0">
          <p className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Invoiced ({selectedCurrency})
          </p>
          <p className="mt-2 font-inter-num text-[22px] sm:text-[26px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-none break-words">
            {formatMoney(metrics.primaryTotals.totalBilled, selectedCurrency)}
          </p>
          <p className="mt-2 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] font-inter-num">
            {periodLabels[preset]}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-4 sm:px-5 sm:py-4 min-w-0">
          <p className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Collected
          </p>
          <p className="mt-2 font-inter-num text-[22px] sm:text-[26px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-none break-words">
            {formatMoney(metrics.primaryTotals.totalReceived, selectedCurrency)}
          </p>
          <p className="mt-2 text-[11px] font-medium text-[#1D8A4E] dark:text-emerald-400 font-inter-num">
            {collectedPct}% of invoiced
          </p>
        </div>

        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-4 sm:px-5 sm:py-4 min-w-0">
          <p className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Outstanding
          </p>
          <p className="mt-2 font-inter-num text-[22px] sm:text-[26px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-none break-words">
            {formatMoney(metrics.primaryTotals.pendingAmount, selectedCurrency)}
          </p>
          <p className="mt-2 text-[11px] font-medium text-[#C56B19] dark:text-amber-400 font-inter-num">
            {openInvoicesCount} {openInvoicesCount === 1 ? 'invoice' : 'invoices'}
          </p>
        </div>
      </div>

      {/* Revenue Analytics & Top Clients */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                Revenue by month ({selectedCurrency})
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Issued invoice totals vs. recorded payments
              </p>
            </div>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#F4F7FA] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37]">
              {(['weekly', 'monthly', 'yearly'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGranularity(g)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    granularity === g
                      ? 'bg-white dark:bg-[#111923] text-[#111827] dark:text-[#F3F6FA] shadow-xs'
                      : 'text-[#64748B] dark:text-[#94A3B8]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#BFE0F5] dark:bg-[#244E74]" /> Billed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#3B96DF]" /> Collected
            </span>
          </div>

          {timeSeries.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#64748B] dark:text-[#94A3B8] border border-dashed border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl">
              No {selectedCurrency} activity in the selected period.
            </div>
          ) : (
            <div className="overflow-x-auto pb-1 -mx-1 px-1">
              <div
                className={`relative h-56 flex items-end gap-3 sm:gap-4 pt-6 pb-8 px-2 border-b border-[#E5EAF0] dark:border-[#1F2A37] ${
                  timeSeries.length > 5 ? 'min-w-[460px] sm:min-w-0' : ''
                }`}
              >
                {timeSeries.map((pt, idx) => {
                  const billedH = Math.max(6, Math.round((pt.billed / maxChartVal) * 155));
                  const collectedH = Math.max(6, Math.round((pt.collected / maxChartVal) * 155));
                  const tooltipAlign =
                    idx === 0
                      ? 'left-0'
                      : idx === timeSeries.length - 1
                        ? 'right-0'
                        : 'left-1/2 -translate-x-1/2';
                  return (
                    <div
                      key={pt.key}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => setHoveredIdx((prev) => (prev === idx ? null : idx))}
                      className="flex-1 min-w-[44px] flex flex-col items-center justify-end h-full relative cursor-pointer"
                    >
                      {hoveredIdx === idx && (
                        <div
                          className={`absolute -top-2 z-10 ${tooltipAlign} bg-white dark:bg-[#16202C] text-[#111827] dark:text-[#F3F6FA] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-lg px-2.5 py-1.5 text-[11px] shadow-md whitespace-nowrap pointer-events-none`}
                        >
                          <p className="font-medium">{pt.label}</p>
                          <p className="font-inter-num text-[#64748B] dark:text-[#94A3B8]">
                            Billed: {formatMoney(pt.billed, selectedCurrency)}
                          </p>
                          <p className="font-inter-num text-[#2B82C9] dark:text-[#60A5FA]">
                            Collected: {formatMoney(pt.collected, selectedCurrency)}
                          </p>
                        </div>
                      )}
                      <div className="flex items-end gap-1.5">
                        <div
                          style={{ height: `${billedH}px` }}
                          className="w-5 sm:w-6 rounded-t-md bg-[#BFE0F5] dark:bg-[#244E74] transition-all"
                        />
                        <div
                          style={{ height: `${collectedH}px` }}
                          className="w-5 sm:w-6 rounded-t-md bg-[#3B96DF] transition-all"
                        />
                      </div>
                      <span className="absolute -bottom-6 text-[11px] font-inter-num text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                        {pt.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Top Clients */}
        <div className="lg:col-span-4 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
              Top clients ({selectedCurrency})
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Collected vs billed</p>
          </div>
          {revenueByClient.length === 0 ? (
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-8 text-center">
              No billed clients in {selectedCurrency} yet.
            </p>
          ) : (
            <div className="space-y-3.5">
              {revenueByClient.map((c) => {
                const pct = c.billed > 0 ? Math.min(100, Math.round((c.collected / c.billed) * 100)) : 0;
                return (
                  <div key={c.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#111827] dark:text-[#F3F6FA] truncate">
                        {c.name}
                      </span>
                      <span className="font-inter-num text-[#64748B] dark:text-[#94A3B8] shrink-0">
                        {formatMoney(c.collected, selectedCurrency)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#EEF2F6] dark:bg-[#16202C] overflow-hidden">
                      <div
                        className="h-full bg-[#3B96DF] rounded-full"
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
      <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5EAF0] dark:border-[#1F2A37]">
          <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
            Financial summary by currency
          </h2>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Currencies are tracked separately without unverified conversion. Drafts and cancelled invoices are excluded.
          </p>
        </div>
        {/* Mobile Currency Cards */}
        <div className="md:hidden divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
          {metrics.currencyBreakdown.map((row) => (
            <div key={row.currency} className="p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-inter-num text-xs font-semibold text-[#2B82C9] dark:text-[#60A5FA]">
                  {row.currency}
                </span>
                <span className="font-inter-num text-xs font-semibold text-[#111827] dark:text-[#F3F6FA]">
                  Net {formatMoney(row.netCollected, row.currency)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="flex justify-between gap-2 p-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C]">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Billed</span>
                  <span className="font-inter-num font-medium">{formatMoney(row.totalBilled, row.currency)}</span>
                </div>
                <div className="flex justify-between gap-2 p-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C]">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Received</span>
                  <span className="font-inter-num font-medium text-[#1D8A4E] dark:text-emerald-400">
                    {formatMoney(row.totalReceived, row.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 p-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C]">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Refunds</span>
                  <span className="font-inter-num font-medium text-[#C83A3A] dark:text-rose-400">
                    {formatMoney(row.refundsTotal, row.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 p-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C]">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Outstanding</span>
                  <span className="font-inter-num font-medium text-[#C56B19] dark:text-amber-400">
                    {formatMoney(row.pendingAmount, row.currency)}
                  </span>
                </div>
                <div className="col-span-2 flex justify-between gap-2 p-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C]">
                  <span className="text-[#64748B] dark:text-[#94A3B8]">Overdue</span>
                  <span className="font-inter-num font-semibold text-[#C83A3A] dark:text-rose-400">
                    {formatMoney(row.overdueAmount, row.currency)}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#F4F7FA] dark:bg-[#16202C] border-b border-[#E5EAF0] dark:border-[#1F2A37] text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                <th className="py-3 px-4">Currency</th>
                <th className="py-3 px-4 text-right">Total Billed</th>
                <th className="py-3 px-4 text-right">Received</th>
                <th className="py-3 px-4 text-right">Refunds</th>
                <th className="py-3 px-4 text-right">Net Collected</th>
                <th className="py-3 px-4 text-right">Outstanding</th>
                <th className="py-3 px-4 text-right">Overdue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
              {metrics.currencyBreakdown.map((row) => (
                <tr key={row.currency} className="hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]/60 transition-colors">
                  <td className="py-3 px-4 font-inter-num text-xs font-semibold text-[#2B82C9] dark:text-[#60A5FA]">
                    {row.currency}
                  </td>
                  <td className="py-3 px-4 text-right font-inter-num text-xs">
                    {formatMoney(row.totalBilled, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-inter-num text-xs text-[#1D8A4E] dark:text-emerald-400 font-medium">
                    {formatMoney(row.totalReceived, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-inter-num text-xs text-[#C83A3A] dark:text-rose-400">
                    {formatMoney(row.refundsTotal, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-inter-num text-xs font-medium">
                    {formatMoney(row.netCollected, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-inter-num text-xs text-[#C56B19] dark:text-amber-400">
                    {formatMoney(row.pendingAmount, row.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-inter-num text-xs text-[#C83A3A] dark:text-rose-400 font-medium">
                    {formatMoney(row.overdueAmount, row.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invoice & Collection Reports */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-4 sm:p-5 space-y-4">
          <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
            Invoice status breakdown
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:gap-2.5 text-xs">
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
                className="flex items-center justify-between gap-2 p-2.5 sm:p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] min-w-0"
              >
                <span className="text-[11px] sm:text-xs text-[#64748B] dark:text-[#94A3B8] leading-tight">
                  {label}
                </span>
                <span className="font-inter-num font-semibold text-sm text-[#111827] dark:text-[#F3F6FA] shrink-0">
                  {val}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-4 sm:p-5 space-y-4">
          <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
            Client & collection summary
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:gap-2.5 text-xs">
            {[
              ['Total Clients', metrics.totalClients],
              ['Active Clients', clients.filter((c) => !c.archived).length],
              ['Open Invoices', openInvoicesCount],
              ['Paid Invoices', metrics.paidInvoices],
              ['Currencies Tracked', metrics.currencyBreakdown.length],
              ['Collection Rate', `${collectedPct}%`],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="flex items-center justify-between gap-2 p-2.5 sm:p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] min-w-0"
              >
                <span className="text-[11px] sm:text-xs text-[#64748B] dark:text-[#94A3B8] leading-tight">
                  {label}
                </span>
                <span className="font-inter-num font-semibold text-sm text-[#111827] dark:text-[#F3F6FA] shrink-0">
                  {val}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

