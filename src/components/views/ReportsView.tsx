import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Globe2 } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { buildCsv, downloadCsv } from '../../lib/csv';
import {
  computeDashboardMetrics,
  computeRevenueTimeSeries,
  isDateInRange,
  resolveDateRange,
  type DatePreset,
} from '../../lib/analytics';
import {
  convertMoney,
  fetchExchangeRates,
  formatRateAttribution,
  formatRateDateLabel,
  type ExchangeRatesResponse,
} from '../../lib/exchangeRates';
import { toLocalIsoDate } from '../../lib/finance';
import { isQuoteDocument, roundCurrency } from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import { exportFinancialReportPdf } from '../../lib/pdfGenerator';
import { ClientAvatar, DonutChart, type DonutSegment } from '../ui/DataViz';
import { AnimatedNumber, InlineSpinner, SubtleProgressBar } from '../ui/MotionPrimitives';
import type { CurrencyCode } from '../../types/models';

export const ReportsView: React.FC = () => {
  const { businessProfile, invoices, payments, transactions, clients, settings, pushToast } =
    useAppData();

  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(settings.defaultCurrency);
  const hasCustomCurrency = useRef(false);
  const [granularity, setGranularity] = useState<'weekly' | 'monthly' | 'yearly'>('monthly');
  const [preset, setPreset] = useState<DatePreset>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [consolidateAll, setConsolidateAll] = useState(false);
  const [ratesData, setRatesData] = useState<ExchangeRatesResponse | null>(null);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState('');

  useEffect(() => {
    if (!hasCustomCurrency.current) {
      setSelectedCurrency(settings.defaultCurrency);
    }
  }, [settings.defaultCurrency]);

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

  useEffect(() => {
    if (!consolidateAll || availableCurrencies.length <= 1) return;
    let active = true;
    setRatesLoading(true);
    setRatesError('');
    fetchExchangeRates(selectedCurrency)
      .then((res) => {
        if (active) setRatesData(res);
      })
      .catch((err) => {
        if (active) {
          setRatesError(err instanceof Error ? err.message : 'Unable to fetch exchange rates.');
          setConsolidateAll(false);
        }
      })
      .finally(() => {
        if (active) setRatesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [consolidateAll, selectedCurrency, availableCurrencies.length]);

  const consolidatedBreakdownTotals = useMemo(() => {
    if (!consolidateAll || !ratesData || availableCurrencies.length <= 1) return null;
    return metrics.currencyBreakdown.reduce(
      (acc, row) => ({
        totalBilled: roundCurrency(
          acc.totalBilled + (convertMoney(row.totalBilled, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
        totalReceived: roundCurrency(
          acc.totalReceived + (convertMoney(row.totalReceived, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
        refundsTotal: roundCurrency(
          acc.refundsTotal + (convertMoney(row.refundsTotal, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
        netCollected: roundCurrency(
          acc.netCollected + (convertMoney(row.netCollected, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
        pendingAmount: roundCurrency(
          acc.pendingAmount + (convertMoney(row.pendingAmount, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
        overdueAmount: roundCurrency(
          acc.overdueAmount + (convertMoney(row.overdueAmount, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
      }),
      {
        totalBilled: 0,
        totalReceived: 0,
        refundsTotal: 0,
        netCollected: 0,
        pendingAmount: 0,
        overdueAmount: 0,
      }
    );
  }, [consolidateAll, ratesData, availableCurrencies.length, metrics.currencyBreakdown, selectedCurrency]);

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
      if (
        isQuoteDocument(inv) ||
        inv.currency !== selectedCurrency ||
        inv.status === 'Draft' ||
        inv.status === 'Cancelled' ||
        !isDateInRange(inv.issueDate, dateRange)
      ) {
        continue;
      }
      const name = inv.clientSnapshot.company || inv.clientSnapshot.name;
      const entry = map.get(inv.clientId) ?? { name, collected: 0, billed: 0 };
      entry.billed += inv.grandTotal;
      entry.collected += inv.amountPaid;
      map.set(inv.clientId, entry);
    }
    return Array.from(map.entries())
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => b.billed - a.billed)
      .slice(0, 6);
  }, [invoices, selectedCurrency, dateRange]);

  const maxChartVal = useMemo(() => {
    const m = Math.max(...timeSeries.map((pt) => Math.max(pt.billed, pt.collected)), 0);
    return m > 0 ? m : 1000;
  }, [timeSeries]);

  const maxClientBilled = useMemo(
    () => Math.max(...revenueByClient.map((c) => c.billed), 1),
    [revenueByClient]
  );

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

  const billedCountInCurrency = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          !isQuoteDocument(inv) &&
          inv.currency === selectedCurrency &&
          inv.status !== 'Draft' &&
          inv.status !== 'Cancelled' &&
          isDateInRange(inv.issueDate, dateRange)
      ).length,
    [invoices, selectedCurrency, dateRange]
  );

  const averageInvoice =
    billedCountInCurrency > 0 ? metrics.primaryTotals.totalBilled / billedCountInCurrency : 0;

  const statusSegments: DonutSegment[] = useMemo(() => {
    const sentOnly = Math.max(0, metrics.unpaidInvoices);
    const items: { label: string; count: number; color: string }[] = [
      { label: 'Paid', count: metrics.paidInvoices, color: 'var(--ok)' },
      { label: 'Sent / Viewed', count: sentOnly, color: 'var(--pri)' },
      { label: 'Partially Paid', count: metrics.partiallyPaidInvoices, color: 'var(--warn)' },
      { label: 'Overdue', count: metrics.overdueInvoices, color: 'var(--bad)' },
      { label: 'Draft', count: metrics.draftInvoices, color: 'var(--mute)' },
    ];
    return items
      .filter((item) => item.count > 0)
      .map((item) => ({
        label: item.label,
        value: item.count,
        displayValue: String(item.count),
        color: item.color,
      }));
  }, [metrics]);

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
    downloadCsv(`invo-gen-financial-report-${toLocalIsoDate()}.csv`, csv);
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
    } catch (err) {
      pushToast({
        title: 'Report PDF export failed',
        description: extractReadableError(err, 'Unable to generate PDF report.'),
        variant: 'error',
      });
    } finally {
      window.setTimeout(() => setPdfBusy(false), 180);
    }
  };

  return (
    <div className="space-y-4 font-sans">
      <SubtleProgressBar active={pdfBusy} label="Generating financial report PDF..." />

      {/* Page Header (.ph) */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display font-bold text-[30px] sm:text-[36px] leading-[1.1] tracking-[-0.025em] text-[var(--ink)]">
            Reports
          </h1>
          <p className="text-[var(--mute)] mt-1.5 text-sm">
            How your billing &amp; collections are performing
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            aria-label="Report period"
            value={preset}
            onChange={(e) => setPreset(e.target.value as DatePreset)}
            className="col-span-2 sm:col-span-1 px-3.5 py-2 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]"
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
            <>
              <div className="col-span-2 sm:col-span-1 inline-flex items-center p-1 rounded-full bg-[var(--c2)] border border-[var(--line)] overflow-x-auto">
                {availableCurrencies.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      hasCustomCurrency.current = true;
                      setSelectedCurrency(code);
                    }}
                    className={`flex-1 sm:flex-initial px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
                      selectedCurrency === code
                        ? 'bg-[var(--ink)] text-[var(--bg)]'
                        : 'text-[var(--mute)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-pressed={consolidateAll}
                disabled={ratesLoading}
                onClick={() => setConsolidateAll((v) => !v)}
                className={`col-span-2 sm:col-span-1 min-h-[42px] sm:min-h-0 justify-center px-3.5 py-2 text-xs font-medium rounded-full border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  consolidateAll
                    ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_14%,transparent)] text-[var(--pri)]'
                    : 'border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)]'
                }`}
              >
                {ratesLoading ? (
                  <InlineSpinner className="w-3.5 h-3.5" />
                ) : (
                  <Globe2 className="w-3.5 h-3.5" />
                )}
                {consolidateAll ? `Showing All → ${selectedCurrency}` : `Convert all → ${selectedCurrency}`}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[42px] sm:min-h-0 justify-center px-4 py-2 text-[13px] font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-1.5 transition-all hover:-translate-y-0.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--mute)]" /> Export CSV
          </button>
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => void handleExportPdf()}
            className="min-h-[42px] sm:min-h-0 justify-center px-4 py-2 text-[13px] font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-1.5 disabled:opacity-60 transition-all hover:-translate-y-0.5 whitespace-nowrap"
          >
            {pdfBusy ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
            {pdfBusy ? 'Generating...' : 'Export PDF'}
          </button>
        </div>
      </div>

      {preset === 'custom' && (
        <div className="ig-card px-5 py-3.5 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3 text-xs">
          <span className="col-span-2 text-[var(--mute)] font-medium">Custom range:</span>
          <input
            type="date"
            aria-label="Report start date"
            value={customStart}
            onChange={(e) => setCustomStart(e.target.value)}
            className="w-full sm:w-auto px-3 py-1.5 text-xs rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)]"
          />
          <span className="hidden sm:inline text-[var(--mute)]">to</span>
          <input
            type="date"
            aria-label="Report end date"
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
            className="w-full sm:w-auto px-3 py-1.5 text-xs rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)]"
          />
        </div>
      )}

      {ratesError && (
        <div className="text-xs px-3.5 py-2.5 rounded-[12px] bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_25%,transparent)] text-[var(--bad)]">
          {ratesError}
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 min-[460px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
        <div className="ig-card ig-kpi-accent p-4 xl:p-[22px] min-w-0">
          <div className="flex items-center justify-between gap-2 ig-kpi-muted">
            <span className="text-[13px] truncate">Collection rate</span>
            <span className="ig-kpi-delta px-2.5 py-0.5 rounded-full text-xs font-medium font-inter-num shrink-0">
              {selectedCurrency}
            </span>
          </div>
          <b className="block font-inter-num font-bold text-[25px] sm:text-[24px] lg:text-[18px] xl:text-[27px] leading-[1.15] tracking-[-0.025em] mt-3 sm:mt-3.5 mb-1.5 truncate">
            <AnimatedNumber
              value={
                consolidatedBreakdownTotals
                  ? consolidatedBreakdownTotals.totalBilled > 0
                    ? Math.round(
                        (consolidatedBreakdownTotals.totalReceived /
                          consolidatedBreakdownTotals.totalBilled) *
                          100
                      )
                    : 0
                  : collectedPct
              }
              format={(val) => `${Math.round(val)}%`}
            />
          </b>
          <span className="text-xs ig-kpi-muted">
            {consolidatedBreakdownTotals ? `Consolidated across ${availableCurrencies.length} currencies` : 'Paid vs billed'}
          </span>
        </div>

        <div className="ig-card p-4 xl:p-[22px] min-w-0">
          <div className="flex items-center justify-between gap-2 text-[var(--mute)]">
            <span className="text-[13px] truncate">Average invoice</span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[color-mix(in_srgb,var(--pri)_15%,transparent)] text-[var(--pri)] font-inter-num shrink-0">
              Avg
            </span>
          </div>
          <b className="block font-inter-num font-bold text-[25px] sm:text-[24px] lg:text-[18px] xl:text-[27px] leading-[1.15] tracking-[-0.025em] mt-3 sm:mt-3.5 mb-1.5 text-[var(--ink)] truncate">
            <AnimatedNumber
              value={averageInvoice}
              format={(val) => formatMoney(val, selectedCurrency)}
            />
          </b>
          <span className="text-xs text-[var(--mute)] font-inter-num">
            Across {billedCountInCurrency} {selectedCurrency} invoices
          </span>
        </div>

        <div className="ig-card p-4 xl:p-[22px] min-w-0">
          <div className="flex items-center justify-between gap-2 text-[var(--mute)]">
            <span className="text-[13px] truncate">Collected</span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)] font-inter-num shrink-0">
              {consolidatedBreakdownTotals ? 'FX Net' : 'Net'}
            </span>
          </div>
          <b className="block font-inter-num font-bold text-[25px] sm:text-[24px] lg:text-[18px] xl:text-[27px] leading-[1.15] tracking-[-0.025em] mt-3 sm:mt-3.5 mb-1.5 text-[var(--ink)] truncate">
            <AnimatedNumber
              value={
                consolidatedBreakdownTotals
                  ? consolidatedBreakdownTotals.totalReceived
                  : metrics.primaryTotals.totalReceived
              }
              format={(val) => formatMoney(val, selectedCurrency)}
            />
          </b>
          <span className="text-xs text-[var(--mute)]">{periodLabels[preset]}</span>
        </div>

        <div className="ig-card p-4 xl:p-[22px] min-w-0">
          <div className="flex items-center justify-between gap-2 text-[var(--mute)]">
            <span className="text-[13px] truncate">Overdue</span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-[var(--bad)] font-inter-num shrink-0">
              {metrics.overdueInvoices} open
            </span>
          </div>
          <b className="block font-inter-num font-bold text-[25px] sm:text-[24px] lg:text-[18px] xl:text-[27px] leading-[1.15] tracking-[-0.025em] mt-3 sm:mt-3.5 mb-1.5 text-[var(--ink)] truncate">
            <AnimatedNumber
              value={
                consolidatedBreakdownTotals
                  ? consolidatedBreakdownTotals.overdueAmount
                  : metrics.primaryTotals.overdueAmount
              }
              format={(val) => formatMoney(val, selectedCurrency)}
            />
          </b>
          <span className="text-xs text-[var(--mute)] font-inter-num">
            {metrics.overdueInvoices} {metrics.overdueInvoices === 1 ? 'invoice' : 'invoices'}
          </span>
        </div>
      </div>

      {/* Billed vs Collected Bar Chart + Invoice Status Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <div className="lg:col-span-8 ig-card p-4 sm:p-[22px] space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
                Billed vs collected ({selectedCurrency})
              </h3>
              <p className="text-xs text-[var(--mute)] mt-0.5">
                Issued invoice totals vs. recorded payments
              </p>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-4 text-xs text-[var(--mute)]">
                <span className="inline-flex items-center gap-1.5">
                  <i className="w-2.5 h-2.5 rounded-full bg-[rgba(var(--g),0.4)]" /> Billed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="w-2.5 h-2.5 rounded-full bg-[var(--pri)]" /> Collected
                </span>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-full bg-[var(--c2)] border border-[var(--line)]">
                {(['weekly', 'monthly', 'yearly'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGranularity(g)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-full capitalize transition-colors ${
                      granularity === g
                        ? 'bg-[var(--ink)] text-[var(--bg)]'
                        : 'text-[var(--mute)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {timeSeries.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-xs text-[var(--mute)] border border-dashed border-[var(--line)] rounded-[16px]">
              No {selectedCurrency} activity in the selected period.
            </div>
          ) : (
            <div className="overflow-x-auto pb-1">
              <div
                className={`flex items-end gap-1.5 sm:gap-3.5 h-[235px] sm:h-[255px] pt-14 ${
                  timeSeries.length > 6 ? 'min-w-[440px] sm:min-w-0' : ''
                }`}
              >
                {timeSeries.map((pt, idx) => {
                  const billedPct = Math.max(4, Math.round((pt.billed / maxChartVal) * 100));
                  const collectedPctBar = Math.max(
                    pt.collected > 0 ? 4 : 0,
                    Math.round((pt.collected / maxChartVal) * 100)
                  );
                  const tooltipAlign =
                    idx <= 1
                      ? 'left-0'
                      : idx >= timeSeries.length - 2
                        ? 'right-0'
                        : 'left-1/2 -translate-x-1/2';
                  return (
                      <div
                        key={`${selectedCurrency}-${granularity}-${preset}-${pt.key}`}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onClick={() => setHoveredIdx((prev) => (prev === idx ? null : idx))}
                        className="flex-1 min-w-[36px] sm:min-w-[42px] h-full flex flex-col gap-2.5 text-center relative cursor-pointer"
                      >
                        {hoveredIdx === idx && (
                          <div
                            className={`absolute top-1 z-10 ${tooltipAlign} bg-[var(--c2)] text-[var(--ink)] border border-[var(--line)] rounded-[12px] px-3 py-1.5 text-[11px] shadow-[var(--sh)] whitespace-nowrap pointer-events-none text-left`}
                          >
                            <p className="font-medium">{pt.label}</p>
                            <p className="font-inter-num text-[var(--mute)]">
                              Billed: {formatMoney(pt.billed, selectedCurrency)}
                            </p>
                            <p className="font-inter-num text-[var(--pri)]">
                              Collected: {formatMoney(pt.collected, selectedCurrency)}
                            </p>
                          </div>
                        )}
                        <div className="flex-1 flex gap-1.5 items-end px-0.5">
                          <i
                            style={{ height: `${billedPct}%` }}
                            className="flex-1 rounded-t-[8px] rounded-b-[3px] bg-[rgba(var(--g),0.28)] ig-bar-rise transition-[height] duration-500 ease-out"
                          />
                          <i
                            style={{ height: `${collectedPctBar}%`, animationDelay: '120ms' }}
                            className="flex-1 rounded-t-[8px] rounded-b-[3px] bg-[var(--pri)] ig-bar-rise transition-[height] duration-500 ease-out"
                          />
                        </div>
                        <span className="text-[11px] font-inter-num text-[var(--mute)] whitespace-nowrap">
                          {pt.label}
                        </span>
                      </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Invoice Status Donut */}
        <div className="lg:col-span-4 ig-card p-4 sm:p-[22px] min-w-0">
          <div className="flex items-center justify-between gap-2 mb-[18px]">
            <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Invoice status
            </h3>
            <span className="text-xs font-inter-num text-[var(--mute)]">
              {metrics.totalInvoices} total
            </span>
          </div>
          <DonutChart
            segments={statusSegments}
            emptyText="Create invoices to see status distribution."
          />
        </div>
      </div>

      {/* Top Clients Bar List */}
      <div className="ig-card p-4 sm:p-[22px]">
        <div className="flex items-center justify-between gap-2 mb-[18px]">
          <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
            Top clients ({selectedCurrency})
          </h3>
          <span className="text-xs text-[var(--mute)]">Billed vs collected</span>
        </div>

        {revenueByClient.length === 0 ? (
          <p className="text-xs text-[var(--mute)] py-8 text-center">
            No billed clients in {selectedCurrency} yet.
          </p>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {revenueByClient.map((c) => {
              const barPct = Math.min(100, Math.round((c.billed / maxClientBilled) * 100));
              const paidPct = c.billed > 0 ? Math.round((c.collected / c.billed) * 100) : 0;
              return (
                <div key={c.id} className="flex items-center gap-2.5 sm:gap-3.5 py-3 first:pt-0 last:pb-0">
                  <ClientAvatar name={c.name} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <b className="font-medium text-[13px] sm:text-sm text-[var(--ink)] truncate">{c.name}</b>
                      <span className="text-[11px] sm:text-xs text-[var(--mute)] font-inter-num shrink-0">
                        {paidPct}% collected
                      </span>
                    </div>
                    <div className="mt-2 h-[7px] rounded-full bg-[var(--c2)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--pri)] ig-meter-bar"
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="text-right shrink-0 pl-1 sm:pl-2">
                    <span className="block font-medium text-[13px] sm:text-sm font-inter-num text-[var(--ink)]">
                      {formatMoney(c.billed, selectedCurrency)}
                    </span>
                    <small className="block text-[11px] font-inter-num text-[var(--ok)]">
                      {formatMoney(c.collected, selectedCurrency)} paid
                    </small>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Multi-currency Financial Report */}
      <div className="ig-card p-4 sm:p-[22px] overflow-hidden">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Financial summary by currency
            </h3>
            <p className="text-xs text-[var(--mute)] mt-0.5">
              {consolidatedBreakdownTotals && ratesData
                ? `Original invoice amounts preserved; converted equivalents shown in ${selectedCurrency} (Updated ${formatRateDateLabel(ratesData.updatedAt)} via ${ratesData.provider}).`
                : 'Currencies are tracked separately without unverified conversion. Drafts and cancelled invoices are excluded.'}
            </p>
          </div>
          {consolidatedBreakdownTotals && ratesData && (
            <span className="px-3 py-1 rounded-full bg-[color-mix(in_srgb,var(--pri)_12%,transparent)] text-[var(--pri)] text-xs font-medium font-inter-num">
              Consolidated Net: {formatMoney(consolidatedBreakdownTotals.netCollected, selectedCurrency)}
            </span>
          )}
        </div>

        {/* Mobile & Tablet Currency Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
          {metrics.currencyBreakdown.map((row) => {
            const rateAttr =
              consolidateAll && ratesData && row.currency !== selectedCurrency
                ? formatRateAttribution(row.currency, selectedCurrency, ratesData)
                : null;
            return (
              <div
                key={row.currency}
                className="p-3.5 sm:p-4 rounded-[14px] border border-[var(--line)] bg-[var(--c2)]/35 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-inter-num text-xs font-semibold text-[var(--pri)]">
                    {row.currency}
                  </span>
                  <span className="font-inter-num text-xs font-semibold text-[var(--ink)]">
                    Net {formatMoney(row.netCollected, row.currency)}
                  </span>
                </div>
                {rateAttr && (
                  <p className="text-[11px] font-inter-num text-[var(--mute)]">
                    {rateAttr} · ≈ {formatMoney(convertMoney(row.totalBilled, row.currency, selectedCurrency, ratesData) ?? 0, selectedCurrency)} billed
                  </p>
                )}
                <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2 text-[11px]">
                  <div className="flex justify-between gap-2 p-2.5 rounded-[12px] bg-[var(--c2)] min-w-0">
                    <span className="text-[var(--mute)] shrink-0">Billed</span>
                    <span className="font-inter-num font-medium truncate">{formatMoney(row.totalBilled, row.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2 p-2.5 rounded-[12px] bg-[var(--c2)] min-w-0">
                    <span className="text-[var(--mute)] shrink-0">Received</span>
                    <span className="font-inter-num font-medium text-[var(--ok)] truncate">
                      {formatMoney(row.totalReceived, row.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 p-2.5 rounded-[12px] bg-[var(--c2)] min-w-0">
                    <span className="text-[var(--mute)] shrink-0">Refunds</span>
                    <span className="font-inter-num font-medium text-[var(--bad)] truncate">
                      {formatMoney(row.refundsTotal, row.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 p-2.5 rounded-[12px] bg-[var(--c2)] min-w-0">
                    <span className="text-[var(--mute)] shrink-0">Outstanding</span>
                    <span className="font-inter-num font-medium text-[var(--warn)] truncate">
                      {formatMoney(row.pendingAmount, row.currency)}
                    </span>
                  </div>
                  <div className="min-[380px]:col-span-2 flex justify-between gap-2 p-2.5 rounded-[12px] bg-[var(--c2)] min-w-0">
                    <span className="text-[var(--mute)] shrink-0">Overdue</span>
                    <span className="font-inter-num font-semibold text-[var(--bad)] truncate">
                      {formatMoney(row.overdueAmount, row.currency)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="text-[12px] font-medium text-[var(--mute)]">
                <th className="px-3 pb-3 font-medium">Currency</th>
                <th className="px-3 pb-3 font-medium text-right">Total Billed</th>
                <th className="px-3 pb-3 font-medium text-right">Received</th>
                <th className="px-3 pb-3 font-medium text-right">Refunds</th>
                <th className="px-3 pb-3 font-medium text-right">Net Collected</th>
                <th className="px-3 pb-3 font-medium text-right">Outstanding</th>
                <th className="px-3 pb-3 font-medium text-right">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {metrics.currencyBreakdown.map((row) => {
                const convertedBilled =
                  consolidatedBreakdownTotals && ratesData && row.currency !== selectedCurrency
                    ? convertMoney(row.totalBilled, row.currency, selectedCurrency, ratesData)
                    : null;
                return (
                  <tr
                    key={row.currency}
                    className="border-t border-[var(--line)] hover:bg-[color-mix(in_srgb,var(--c2)_75%,transparent)] transition-colors"
                  >
                    <td className="px-3 py-3.5 font-inter-num text-xs font-semibold text-[var(--pri)]">
                      <div>{row.currency}</div>
                      {convertedBilled !== null && (
                        <div className="text-[10px] font-normal text-[var(--mute)] mt-0.5">
                          ≈ {formatMoney(convertedBilled, selectedCurrency)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--ink)]">
                      {formatMoney(row.totalBilled, row.currency)}
                    </td>
                    <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--ok)] font-medium">
                      {formatMoney(row.totalReceived, row.currency)}
                    </td>
                    <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--bad)]">
                      {formatMoney(row.refundsTotal, row.currency)}
                    </td>
                    <td className="px-3 py-3.5 text-right font-inter-num text-xs font-medium text-[var(--ink)]">
                      {formatMoney(row.netCollected, row.currency)}
                    </td>
                    <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--warn)]">
                      {formatMoney(row.pendingAmount, row.currency)}
                    </td>
                    <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--bad)] font-medium">
                      {formatMoney(row.overdueAmount, row.currency)}
                    </td>
                  </tr>
                );
              })}
              {consolidatedBreakdownTotals && (
                <tr className="border-t-2 border-[var(--line)] bg-[color-mix(in_srgb,var(--pri)_6%,transparent)] font-semibold">
                  <td className="px-3 py-3.5 font-inter-num text-xs text-[var(--pri)]">
                    Total ({selectedCurrency})
                  </td>
                  <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--ink)]">
                    {formatMoney(consolidatedBreakdownTotals.totalBilled, selectedCurrency)}
                  </td>
                  <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--ok)]">
                    {formatMoney(consolidatedBreakdownTotals.totalReceived, selectedCurrency)}
                  </td>
                  <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--bad)]">
                    {formatMoney(consolidatedBreakdownTotals.refundsTotal, selectedCurrency)}
                  </td>
                  <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--ink)]">
                    {formatMoney(consolidatedBreakdownTotals.netCollected, selectedCurrency)}
                  </td>
                  <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--warn)]">
                    {formatMoney(consolidatedBreakdownTotals.pendingAmount, selectedCurrency)}
                  </td>
                  <td className="px-3 py-3.5 text-right font-inter-num text-xs text-[var(--bad)]">
                    {formatMoney(consolidatedBreakdownTotals.overdueAmount, selectedCurrency)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
