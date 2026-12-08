import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CreditCard,
  FileText,
  Globe2,
  Plus,
  Users,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCIES, formatMoney } from '../../lib/currencies';
import { computeDashboardMetrics, computeRevenueTimeSeries } from '../../lib/analytics';
import {
  convertMoney,
  fetchExchangeRates,
  formatRateAttribution,
  formatRateDateLabel,
  type ExchangeRatesResponse,
} from '../../lib/exchangeRates';
import { getEffectiveInvoiceStatus, isQuoteDocument, roundCurrency } from '../../lib/finance';
import { buildDashboardGreeting } from '../../lib/greetings';
import { ClientAvatar } from '../ui/DataViz';
import { AnimatedNumber, DashboardSkeleton, InlineSpinner } from '../ui/MotionPrimitives';
import { StatusBadge } from '../ui/SharedUi';
import type { CurrencyCode } from '../../types/models';

export type WorkspaceNavTarget =
  | { page: 'dashboard' }
  | { page: 'invoices'; action?: 'new' | 'new-quote'; invoiceId?: string }
  | { page: 'clients'; action?: 'new'; clientId?: string }
  | { page: 'payments'; action?: 'new' }
  | { page: 'transactions' }
  | { page: 'reports' }
  | { page: 'settings' };

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function formatAxisTick(value: number, currency: CurrencyCode): string {
  const sym = CURRENCIES[currency]?.symbol || `${currency} `;
  if (value <= 0) return `${sym}0`;
  if (currency === 'INR') {
    if (value >= 1e5) return `${sym}${(value / 1e5).toFixed(value % 1e5 === 0 ? 0 : 1)}L`;
    if (value >= 1e3) return `${sym}${Math.round(value / 1e3)}k`;
    return `${sym}${Math.round(value)}`;
  }
  if (value >= 1e6) return `${sym}${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `${sym}${Math.round(value / 1e3)}k`;
  return `${sym}${Math.round(value)}`;
}

function buildSmoothBezierPath(points: [number, number][]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M${points[0][0].toFixed(2)} ${points[0][1].toFixed(2)}`;
  if (n === 2) {
    return `M${points[0][0].toFixed(2)} ${points[0][1].toFixed(2)} L${points[1][0].toFixed(2)} ${points[1][1].toFixed(2)}`;
  }

  // Fritsch-Carlson monotone cubic spline so the line stays smooth without overshooting or kinking
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const ddx = points[i + 1][0] - points[i][0];
    const ddy = points[i + 1][1] - points[i][1];
    dx.push(ddx);
    dy.push(ddy);
    slopes.push(ddx !== 0 ? ddy / ddx : 0);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    const s0 = slopes[i - 1];
    const s1 = slopes[i];
    if (s0 * s1 <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / s0 + w2 / s1);
    }
  }

  let d = `M${points[0][0].toFixed(2)} ${points[0][1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const third = dx[i] / 3;
    const cp1x = points[i][0] + third;
    const cp1y = Math.max(0, Math.min(100, points[i][1] + tangents[i] * third));
    const cp2x = points[i + 1][0] - third;
    const cp2y = Math.max(0, Math.min(100, points[i + 1][1] - tangents[i + 1] * third));
    d += ` C${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${points[i + 1][0].toFixed(2)} ${points[i + 1][1].toFixed(2)}`;
  }
  return d;
}

export const DashboardView: React.FC<{
  onNavigate: (target: WorkspaceNavTarget) => void;
  selectedCurrency?: CurrencyCode;
  onCurrencyChange?: (code: CurrencyCode) => void;
}> = ({ onNavigate, selectedCurrency: controlledCurrency, onCurrencyChange }) => {
  const {
    authMode,
    activeUserName,
    activeUserEmail,
    isNewUserSession,
    invoices,
    payments,
    transactions,
    clients,
    settings,
    activityLogs,
    refreshingDashboard,
  } = useAppData();

  const selectedCurrency = controlledCurrency ?? settings.defaultCurrency;
  const [chartMonths, setChartMonths] = useState<6 | 12>(6);
  const [activeChartIdx, setActiveChartIdx] = useState<number | null>(null);
  const [consolidateAll, setConsolidateAll] = useState(false);
  const [ratesData, setRatesData] = useState<ExchangeRatesResponse | null>(null);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState('');
  const [now, setNow] = useState(() => new Date());
  const gradId = useId();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const greeting = useMemo(
    () =>
      buildDashboardGreeting({
        displayName: activeUserName,
        email: activeUserEmail,
        isNewUser: isNewUserSession,
        authMode,
        now,
      }),
    [activeUserName, activeUserEmail, isNewUserSession, authMode, now]
  );

  const metrics = useMemo(
    () =>
      computeDashboardMetrics({
        invoices,
        payments,
        transactions,
        clients,
        primaryCurrency: selectedCurrency,
      }),
    [invoices, payments, transactions, clients, selectedCurrency]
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

  const recentInvoices = useMemo(
    () =>
      invoices
        .filter((i) => !isQuoteDocument(i))
        .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''))
        .slice(0, 5),
    [invoices]
  );

  const recentPayments = useMemo(
    () =>
      [...payments]
        .sort((a, b) => (b.paymentDate || '').localeCompare(a.paymentDate || ''))
        .slice(0, 4),
    [payments]
  );

  const meaningfulActivity = useMemo(() => activityLogs.slice(0, 4), [activityLogs]);

  // Build N-month revenue series anchored to the latest invoice/payment or current month
  const monthlySeries = useMemo(() => {
    const useFx = consolidateAll && ratesData && availableCurrencies.length > 1;
    const currenciesToAggregate = useFx ? availableCurrencies : [selectedCurrency];
    const perCurrencyMap = new Map<string, { billed: number; collected: number }>();

    let latestKey = '';
    for (const cur of currenciesToAggregate) {
      const raw = computeRevenueTimeSeries({
        invoices,
        payments,
        currency: cur,
        granularity: 'monthly',
      });
      for (const pt of raw) {
        if (pt.key > latestKey) latestKey = pt.key;
        const billedVal =
          useFx && cur !== selectedCurrency
            ? (convertMoney(pt.billed, cur, selectedCurrency, ratesData) ?? 0)
            : pt.billed;
        const collectedVal =
          useFx && cur !== selectedCurrency
            ? (convertMoney(pt.collected, cur, selectedCurrency, ratesData) ?? 0)
            : pt.collected;
        const agg = perCurrencyMap.get(pt.key) ?? { billed: 0, collected: 0 };
        agg.billed = roundCurrency(agg.billed + billedVal, selectedCurrency);
        agg.collected = roundCurrency(agg.collected + collectedVal, selectedCurrency);
        perCurrencyMap.set(pt.key, agg);
      }
    }

    const effectiveLatestKey = latestKey || new Date().toISOString().slice(0, 7);
    const [yrStr, moStr] = effectiveLatestKey.split('-');
    const anchor = new Date(Number(yrStr) || 2026, (Number(moStr) || 1) - 1, 1);

    const points: { key: string; label: string; billed: number; collected: number }[] = [];
    for (let i = chartMonths - 1; i >= 0; i--) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'short' });
      const hit = perCurrencyMap.get(key);
      points.push({
        key,
        label,
        billed: hit?.billed ?? 0,
        collected: hit?.collected ?? 0,
      });
    }
    return points;
  }, [invoices, payments, selectedCurrency, chartMonths, consolidateAll, ratesData, availableCurrencies]);

  const chartMeta = useMemo(() => {
    const values = monthlySeries.map((p) => Math.max(p.billed, p.collected));
    const maxVal = Math.max(...values, 0);
    const step = maxVal > 100000 ? 50000 : maxVal > 10000 ? 10000 : 1000;
    const top = maxVal > 0 ? Math.ceil((maxVal * 1.08) / step) * step : 50000;
    const n = Math.max(monthlySeries.length, 2);
    const coords: [number, number][] = monthlySeries.map((p, idx) => {
      const v = Math.max(p.billed, p.collected);
      const x = (idx / (n - 1)) * 100;
      const y = 100 - (v / top) * 100;
      return [x, y];
    });
    const peakIdx = values.indexOf(maxVal);
    return {
      top,
      coords,
      path: buildSmoothBezierPath(coords),
      peakIdx: peakIdx >= 0 ? peakIdx : monthlySeries.length - 1,
    };
  }, [monthlySeries]);

  const selectedPointIdx = useMemo(() => {
    if (activeChartIdx !== null && activeChartIdx >= 0 && activeChartIdx < monthlySeries.length) {
      return activeChartIdx;
    }
    return chartMeta.peakIdx;
  }, [activeChartIdx, monthlySeries.length, chartMeta.peakIdx]);

  const activeDisplayTotals = useMemo(() => {
    if (!consolidateAll || !ratesData || availableCurrencies.length <= 1) {
      return metrics.primaryTotals;
    }
    return metrics.currencyBreakdown.reduce(
      (acc, row) => {
        const billed = convertMoney(row.totalBilled, row.currency, selectedCurrency, ratesData) ?? 0;
        const received = convertMoney(row.totalReceived, row.currency, selectedCurrency, ratesData) ?? 0;
        const pending = convertMoney(row.pendingAmount, row.currency, selectedCurrency, ratesData) ?? 0;
        const overdue = convertMoney(row.overdueAmount, row.currency, selectedCurrency, ratesData) ?? 0;
        return {
          ...acc,
          totalBilled: roundCurrency(acc.totalBilled + billed, selectedCurrency),
          totalReceived: roundCurrency(acc.totalReceived + received, selectedCurrency),
          pendingAmount: roundCurrency(acc.pendingAmount + pending, selectedCurrency),
          overdueAmount: roundCurrency(acc.overdueAmount + overdue, selectedCurrency),
        };
      },
      {
        currency: selectedCurrency,
        totalBilled: 0,
        totalReceived: 0,
        pendingAmount: 0,
        overdueAmount: 0,
        refundsTotal: 0,
        netCollected: 0,
        openCount: metrics.primaryTotals.openCount,
        overdueCount: metrics.primaryTotals.overdueCount,
      }
    );
  }, [consolidateAll, ratesData, availableCurrencies.length, metrics.currencyBreakdown, metrics.primaryTotals, selectedCurrency]);

  const foreignRateSample = useMemo(() => {
    if (!consolidateAll || !ratesData) return null;
    const other = availableCurrencies.find((c) => c !== selectedCurrency);
    return other ? formatRateAttribution(other, selectedCurrency, ratesData) : null;
  }, [consolidateAll, ratesData, availableCurrencies, selectedCurrency]);

  if (refreshingDashboard) {
    return <DashboardSkeleton />;
  }

  const pendingInvoiceCount = metrics.unpaidInvoices + metrics.partiallyPaidInvoices;
  const totalBilled = activeDisplayTotals.totalBilled;
  const totalReceived = activeDisplayTotals.totalReceived;
  const collectionPct = totalBilled > 0 ? Math.min(100, (totalReceived / totalBilled) * 100) : 0;
  const pendingPct =
    totalBilled > 0 ? Math.min(100, (activeDisplayTotals.pendingAmount / totalBilled) * 100) : 0;

  const kpiCards = [
    {
      label: 'Total revenue',
      raw: totalBilled,
      badge: consolidateAll && ratesData ? `${selectedCurrency} (FX)` : `${selectedCurrency}`,
      sub:
        consolidateAll && ratesData
          ? `Converted across ${availableCurrencies.length} currencies`
          : `Across ${metrics.totalInvoices} ${metrics.totalInvoices === 1 ? 'invoice' : 'invoices'}`,
      accent: true,
      dangerBadge: false,
    },
    {
      label: 'Paid',
      raw: totalReceived,
      badge: `${collectionPct.toFixed(0)}% rate`,
      sub: `${metrics.paidInvoices} ${metrics.paidInvoices === 1 ? 'invoice' : 'invoices'}`,
      accent: false,
      dangerBadge: false,
    },
    {
      label: 'Pending',
      raw: activeDisplayTotals.pendingAmount,
      badge: `${pendingPct.toFixed(0)}% open`,
      sub: `${pendingInvoiceCount} ${pendingInvoiceCount === 1 ? 'invoice' : 'invoices'}`,
      accent: false,
      dangerBadge: false,
    },
    {
      label: 'Overdue',
      raw: activeDisplayTotals.overdueAmount,
      badge: metrics.overdueInvoices > 0 ? `${metrics.overdueInvoices} past due` : 'On track',
      sub: `${metrics.overdueInvoices} ${metrics.overdueInvoices === 1 ? 'invoice' : 'invoices'}`,
      accent: false,
      dangerBadge: metrics.overdueInvoices > 0,
    },
  ];

  const handleChartPointer = (clientX: number, rect: DOMRect) => {
    if (monthlySeries.length <= 1) return;
    const ratio = (clientX - rect.left) / rect.width;
    const idx = Math.max(0, Math.min(monthlySeries.length - 1, Math.round(ratio * (monthlySeries.length - 1))));
    setActiveChartIdx(idx);
  };

  const activePoint = monthlySeries[selectedPointIdx];
  const activeCoord = chartMeta.coords[selectedPointIdx] ?? [0, 100];
  const clampedY = Math.max(0, Math.min(100, activeCoord[1]));

  return (
    <div className="space-y-3.5">
      {/* Page Header (.ph) with Personalized Greeting */}
      <div className="flex flex-wrap items-end justify-between gap-3.5 sm:gap-4 mb-4 sm:mb-6">
        <div>
          <h1 className="font-display font-bold text-[28px] sm:text-[34px] leading-[1.12] tracking-[-0.025em] text-[var(--ink)]">
            {greeting.headline}
          </h1>
          <p className="text-[var(--mute)] mt-1.5 text-sm">{greeting.subline}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {availableCurrencies.length > 1 && (
            <>
              <div
                className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--c2)] border border-[var(--line)] overflow-x-auto max-w-full"
                role="group"
                aria-label="Dashboard currency filter"
              >
                {availableCurrencies.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onCurrencyChange?.(code)}
                    className={`px-3 py-1.5 sm:py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap ${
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
                className={`px-3 py-1.5 text-xs font-medium rounded-full border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  consolidateAll
                    ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_14%,transparent)] text-[var(--pri)]'
                    : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)]'
                }`}
              >
                {ratesLoading ? (
                  <InlineSpinner className="w-3 h-3" />
                ) : (
                  <Globe2 className="w-3.5 h-3.5" />
                )}
                {consolidateAll ? `All → ${selectedCurrency}` : 'Convert all'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onNavigate({ page: 'invoices', action: 'new' })}
            className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-2 px-[18px] py-2.5 min-h-[44px] sm:min-h-0 rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] text-sm font-medium transition-all hover:-translate-y-0.5 whitespace-nowrap"
          >
            <Plus className="w-[18px] h-[18px]" />
            Create invoice
          </button>
        </div>
      </div>

      {ratesError && (
        <div className="text-xs px-3.5 py-2.5 rounded-[12px] bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_25%,transparent)] text-[var(--bad)]">
          {ratesError}
        </div>
      )}

      {consolidateAll && ratesData && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-[12px] bg-[color-mix(in_srgb,var(--pri)_8%,transparent)] border border-[color-mix(in_srgb,var(--pri)_24%,transparent)] text-xs text-[var(--ink)]">
          <span className="inline-flex items-center gap-1.5">
            <Globe2 className="w-3.5 h-3.5 text-[var(--pri)]" />
            Consolidated totals converted to <strong>{selectedCurrency}</strong> using live rates (original invoice currencies remain unchanged).
          </span>
          <span className="font-inter-num text-[11px] text-[var(--mute)]">
            {foreignRateSample || `Updated ${formatRateDateLabel(ratesData.updatedAt)}`} · {ratesData.provider}
          </span>
        </div>
      )}

      {/* 1. 4-Column KPI Row */}
      <section
        aria-label="Financial Overview"
        data-testid="overview-summary-strip"
        className="grid grid-cols-1 min-[460px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5"
      >
        {kpiCards.map((kpi) => (
          <div
            key={kpi.label}
            className={`ig-card p-4 xl:p-[22px] min-w-0 flex flex-col justify-between ${
              kpi.accent ? 'ig-kpi-accent' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[var(--mute)] ig-kpi-muted">
              <small className="text-xs font-normal truncate">{kpi.label}</small>
              <span
                className={`ig-kpi-delta inline-flex px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-medium font-inter-num shrink-0 ${
                  kpi.dangerBadge
                    ? 'bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-[var(--bad)]'
                    : 'bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)]'
                }`}
              >
                {kpi.badge}
              </span>
            </div>
            <b className="block font-inter-num font-bold text-[24px] min-[460px]:text-[22px] sm:text-[25px] lg:text-[21px] xl:text-[29px] leading-[1.15] tracking-[-0.025em] mt-3 mb-1 whitespace-nowrap">
              <AnimatedNumber
                value={kpi.raw}
                format={(val) => formatMoney(val, selectedCurrency)}
              />
            </b>
            <span className="text-xs text-[var(--mute)] ig-kpi-muted">{kpi.sub}</span>
          </div>
        ))}
      </section>

      {/* 2. Revenue Overview Chart (2/3) + Quick Actions & Meter (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        <section className="lg:col-span-8 ig-card p-4 xl:p-[22px] min-w-0 h-full flex flex-col justify-between">
            <div className="flex items-center justify-between gap-3 mb-4 sm:mb-[18px]">
              <h2 className="font-display text-[17px] sm:text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
                Revenue overview
              </h2>
              <button
                type="button"
                onClick={() => {
                  setActiveChartIdx(null);
                  setChartMonths((m) => (m === 6 ? 12 : 6));
                }}
                className="px-3 py-1.5 sm:py-1 text-xs font-medium rounded-full bg-[color-mix(in_srgb,var(--pri)_14%,transparent)] text-[var(--pri)] hover:opacity-85 transition-opacity"
              >
                {chartMonths} months
              </button>
            </div>

            <div className="pl-[40px] sm:pl-[44px] pr-2 sm:pr-5">
              <div
                className="relative h-[210px] sm:h-[250px] cursor-crosshair select-none touch-pan-y"
                onPointerDown={(e) => handleChartPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
                onPointerMove={(e) => handleChartPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
                onClick={(e) => handleChartPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
              >
                {/* 5 horizontal dashed gridlines */}
                {[0, 1, 2, 3, 4].map((k) => (
                  <div
                    key={k}
                    className="absolute left-0 right-0 border-t border-dashed border-[var(--line)] pointer-events-none"
                    style={{ top: `${k * 25}%` }}
                  >
                    <span className="absolute -left-[44px] -top-[9px] text-[11px] font-inter-num text-[var(--mute)]">
                      {formatAxisTick((chartMeta.top * (4 - k)) / 4, selectedCurrency)}
                    </span>
                  </div>
                ))}

                {/* Smooth Bezier Area + Line SVG */}
                <svg
                  key={`${selectedCurrency}-${chartMonths}`}
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full overflow-visible"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--pri)" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="var(--pri)" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path
                    className="ig-chart-ar"
                    d={`${chartMeta.path} L100 100 L0 100 Z`}
                    fill={`url(#${gradId})`}
                  />
                  <path
                    className="ig-chart-ln"
                    d={chartMeta.path}
                    pathLength={1}
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>

                {/* Crosshair, Active Dot & Floating Tooltip */}
                {activePoint && (
                  <>
                    <div
                      className="absolute top-0 bottom-0 w-px bg-gradient-to-b from-[var(--ink)] to-transparent opacity-35 pointer-events-none transition-[left] duration-200"
                      style={{ left: `${activeCoord[0]}%` }}
                    />
                    <i
                      aria-hidden="true"
                      className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-[var(--card)] border-[3px] border-[var(--pri)] shadow-[0_0_0_5px_rgba(var(--g),0.18)] pointer-events-none transition-[left,top] duration-200"
                      style={{ left: `${activeCoord[0]}%`, top: `${clampedY}%` }}
                    />
                    <div
                      className={`absolute px-2.5 sm:px-3 py-1.5 rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-xs text-[var(--mute)] whitespace-nowrap pointer-events-none shadow-[var(--sh)] transition-[left,top] duration-200 z-10 ${
                        activeCoord[0] > 66
                          ? '-translate-x-[88%]'
                          : activeCoord[0] < 24
                            ? '-translate-x-[12%]'
                            : '-translate-x-1/2'
                      } ${clampedY < 34 ? 'translate-y-4' : '-translate-y-[145%]'}`}
                      style={{ left: `${activeCoord[0]}%`, top: `${clampedY}%` }}
                    >
                      <span>{activePoint.label}</span>
                      <b className="block text-sm font-medium text-[var(--ink)] font-inter-num">
                        {formatMoney(Math.max(activePoint.billed, activePoint.collected), selectedCurrency)}
                      </b>
                      <span className="text-[11px] font-inter-num text-[var(--pri)]">
                        Collected: {formatMoney(activePoint.collected, selectedCurrency)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* X-Axis Labels */}
              <div className="flex justify-between mt-3.5">
                {monthlySeries.map((pt, idx) => {
                  const isActive = idx === selectedPointIdx;
                  const hideOnPhone = chartMonths === 12 && idx % 2 === 1 && !isActive;
                  return (
                    <span
                      key={pt.key}
                      className={`w-0 justify-center ${
                        hideOnPhone ? 'hidden sm:flex' : 'flex'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveChartIdx(idx)}
                        className={`px-1.5 sm:px-2.5 py-1 rounded-full text-[11px] sm:text-xs whitespace-nowrap transition-colors ${
                          isActive
                            ? 'bg-[var(--ink)] text-[var(--bg)] font-medium'
                            : 'text-[var(--mute)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {pt.label}
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>
          </section>

        <section className="lg:col-span-4 ig-card p-4 xl:p-[22px] min-w-0 h-full flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-3 mb-4 sm:mb-[18px]">
              <h2 className="font-display text-[17px] sm:text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
                Quick actions
              </h2>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'invoices', action: 'new' })}
                className="p-3 xl:p-3.5 rounded-[16px] border border-[var(--pri)] bg-[var(--pri)] text-[var(--on)] text-left grid gap-2.5 xl:gap-3 font-medium text-[13px] xl:text-[13.5px] transition-all hover:-translate-y-[3px]"
              >
                  <i className="w-[30px] h-[30px] rounded-[10px] grid place-items-center bg-white/20 dark:bg-black/15">
                    <FileText className="w-4 h-4" />
                  </i>
                  Create invoice
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'invoices', action: 'new-quote' })}
                  className="p-3.5 rounded-[16px] border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] text-left grid gap-2.5 sm:gap-3 font-medium text-[13px] sm:text-[13.5px] transition-all hover:-translate-y-[3px] hover:border-[var(--pri)]"
                >
                  <i className="w-[30px] h-[30px] rounded-[10px] grid place-items-center bg-black/5 dark:bg-white/10">
                    <BarChart3 className="w-4 h-4" />
                  </i>
                  Create quote
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'payments', action: 'new' })}
                  className="p-3 xl:p-3.5 rounded-[16px] border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] text-left grid gap-2.5 xl:gap-3 font-medium text-[13px] xl:text-[13.5px] transition-all hover:-translate-y-[3px] hover:border-[var(--pri)]"
                >
                  <i className="w-[30px] h-[30px] rounded-[10px] grid place-items-center bg-black/5 dark:bg-white/10">
                    <CreditCard className="w-4 h-4" />
                  </i>
                  Record payment
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'clients', action: 'new' })}
                  className="p-3 xl:p-3.5 rounded-[16px] border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] text-left grid gap-2.5 xl:gap-3 font-medium text-[13px] xl:text-[13.5px] transition-all hover:-translate-y-[3px] hover:border-[var(--pri)]"
                >
                  <i className="w-[30px] h-[30px] rounded-[10px] grid place-items-center bg-black/5 dark:bg-white/10">
                    <Users className="w-4 h-4" />
                  </i>
                  Add client
                </button>
              </div>
            </div>

            {/* Collected So Far Meter */}
            <div className="mt-6 grid gap-2.5 text-[var(--mute)] text-sm">
              <div className="flex items-baseline">
                <span>Collected so far</span>
                <b className="font-inter-num font-bold text-2xl text-[var(--ink)] ml-2">
                  <AnimatedNumber
                    value={collectionPct}
                    format={(val) => `${val.toFixed(1)}%`}
                  />
                </b>
              </div>
              <div className="h-[7px] rounded-full bg-[var(--c2)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--pri)] ig-meter-bar transition-[width] duration-700 ease-out"
                  style={{ width: `${collectionPct}%` }}
                />
              </div>
            </div>
          </section>
      </div>

      {/* 3. Recent Invoices (2/3) + Recent Payments (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        <section className="lg:col-span-8 ig-card p-4 xl:p-[22px] min-w-0" data-testid="overview-recent-invoices">
            <div className="flex items-center justify-between gap-3 mb-4 sm:mb-[18px]">
              <h2 className="font-display text-[17px] sm:text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
                Recent invoices
              </h2>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'invoices' })}
                className="text-[13px] text-[var(--pri)] inline-flex items-center gap-1.5 hover:underline"
              >
                View all <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {recentInvoices.length === 0 ? (
              <p className="text-xs text-[var(--mute)] py-8 text-center">No invoices created yet.</p>
            ) : (
              <>
                {/* Mobile Cards */}
                <div className="md:hidden divide-y divide-[var(--line)]">
                  {recentInvoices.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => onNavigate({ page: 'invoices', invoiceId: inv.id })}
                      className="w-full py-3 text-left flex items-center justify-between gap-3 hover:opacity-85 transition-opacity"
                    >
                      <div className="min-w-0">
                        <p className="font-inter-num text-sm font-semibold text-[var(--ink)]">
                          {inv.invoiceNumber}
                        </p>
                        <p className="text-xs text-[var(--mute)] truncate mt-0.5">
                          {inv.clientSnapshot.company || inv.clientSnapshot.name}
                        </p>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <p className="font-inter-num text-sm font-semibold text-[var(--ink)]">
                          {formatMoney(inv.grandTotal, inv.currency)}
                        </p>
                        <StatusBadge status={getEffectiveInvoiceStatus(inv)} />
                      </div>
                    </button>
                  ))}
                </div>

                {/* Desktop & Tablet Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="text-xs font-medium text-[var(--mute)]">
                        <th className="px-2.5 sm:px-3 pb-3 font-medium">Invoice</th>
                        <th className="px-2.5 sm:px-3 pb-3 font-medium">Client</th>
                        <th className="px-2.5 sm:px-3 pb-3 text-right font-medium">Amount</th>
                        <th className="px-2.5 sm:px-3 pb-3 text-right font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentInvoices.map((inv) => (
                        <tr
                          key={inv.id}
                          tabIndex={0}
                          onClick={() => onNavigate({ page: 'invoices', invoiceId: inv.id })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              onNavigate({ page: 'invoices', invoiceId: inv.id });
                            }
                          }}
                          className="cursor-pointer hover:bg-[color-mix(in_srgb,var(--c2)_75%,transparent)] transition-colors"
                        >
                          <td className="px-2.5 sm:px-3 py-3.5 border-t border-[var(--line)] font-inter-num font-semibold text-[var(--ink)] whitespace-nowrap">
                            {inv.invoiceNumber}
                          </td>
                          <td className="px-2.5 sm:px-3 py-3.5 border-t border-[var(--line)] text-[var(--ink)] truncate max-w-[200px]">
                            {inv.clientSnapshot.company || inv.clientSnapshot.name}
                          </td>
                          <td className="px-2.5 sm:px-3 py-3.5 border-t border-[var(--line)] text-right font-inter-num font-medium text-[var(--ink)] whitespace-nowrap">
                            {formatMoney(inv.grandTotal, inv.currency)}
                          </td>
                          <td className="px-2.5 sm:px-3 py-3.5 border-t border-[var(--line)] text-right whitespace-nowrap">
                            <StatusBadge status={getEffectiveInvoiceStatus(inv)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

        <section className="lg:col-span-4 ig-card p-4 xl:p-[22px] min-w-0" data-testid="overview-recent-payments">
          <div className="flex items-center justify-between gap-3 mb-4 sm:mb-[18px]">
            <h2 className="font-display text-[17px] sm:text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Recent payments
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'payments' })}
              className="text-[13px] text-[var(--pri)] inline-flex items-center gap-1.5 hover:underline"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentPayments.length === 0 ? (
            <p className="text-xs text-[var(--mute)] py-8 text-center">No payments recorded yet.</p>
          ) : (
            <div>
              {recentPayments.map((pay, idx) => {
                const clientName = pay.clientName || pay.invoiceNumber || 'Payment';
                return (
                  <div
                    key={pay.id}
                    className={`flex items-center gap-2.5 xl:gap-3 ${
                      idx === 0 ? 'pb-3' : 'py-3 border-t border-[var(--line)]'
                    } last:pb-0`}
                  >
                    <ClientAvatar name={clientName} />
                    <div className="flex-1 min-w-0">
                      <b className="block text-[13px] xl:text-sm font-semibold text-[var(--ink)] truncate">{clientName}</b>
                      <small className="block text-xs text-[var(--mute)] truncate">
                        {pay.method} · {formatShortDate(pay.paymentDate)}
                      </small>
                    </div>
                    <span className="text-[13px] xl:text-sm font-semibold font-inter-num text-[var(--ink)] whitespace-nowrap shrink-0">
                      {formatMoney(pay.amount, pay.currency)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 4. Recent Activity Timeline */}
      <section className="ig-card p-4 xl:p-[22px]" data-testid="overview-recent-activity">
        <div className="flex items-center justify-between gap-3 mb-4 sm:mb-[18px]">
          <h2 className="font-display text-[17px] sm:text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
            Recent activity
          </h2>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'transactions' })}
            className="text-[13px] text-[var(--pri)] inline-flex items-center gap-1.5 hover:underline"
          >
            All transactions <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {meaningfulActivity.length === 0 ? (
          <p className="text-xs text-[var(--mute)] py-6 text-center">No activity logged yet.</p>
        ) : (
          <div className="relative pl-6 before:content-[''] before:absolute before:left-[4px] before:top-[8px] before:bottom-[14px] before:w-px before:bg-[var(--line)]">
            {meaningfulActivity.map((act) => (
              <div key={act.id} className="relative pb-4 last:pb-0">
                <span
                  aria-hidden="true"
                  className="absolute -left-6 top-1.5 w-[9px] h-[9px] rounded-full bg-[var(--pri)] shadow-[0_0_0_4px_rgba(var(--g),0.14)]"
                />
                <p className="text-[14px] text-[var(--ink)] leading-snug">{act.summary}</p>
                <small className="block text-xs font-inter-num text-[var(--mute)] mt-0.5">
                  {act.entityLabel || act.entityType}
                  {act.createdAt ? ` · ${act.createdAt.slice(0, 10)}` : ''}
                </small>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
