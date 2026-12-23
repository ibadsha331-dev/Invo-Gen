import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Ban,
  CreditCard,
  Edit3,
  FileText,
  Globe2,
  Plus,
  X,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCIES, formatMoney } from '../../lib/currencies';
import {
  computeDashboardMetrics,
  computeRevenueTimeSeries,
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
import {
  getEffectiveInvoiceStatus,
  isQuoteDocument,
  roundCurrency,
  toLocalYearMonth,
} from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import { buildDashboardGreeting } from '../../lib/greetings';
import { formatClientPrimaryLabel } from '../../lib/salutation';
import { useIsDarkTheme } from '../../lib/useIsDarkTheme';
import { ClientAvatar } from '../ui/DataViz';
import { Sparkline } from '../ui/FinancialCharts';
import { AnimatedNumber, DashboardSkeleton, InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, ModalPortal, StatusBadge } from '../ui/SharedUi';
import { FilterSegment, PageHeader, SectionHeader } from '../ui/WorkspaceUi';
import type { CurrencyCode, Invoice, InvoiceStatus } from '../../types/models';

export type WorkspaceNavTarget =
  | { page: 'dashboard' }
  | { page: 'invoices'; action?: 'new' | 'new-quote' | 'edit'; invoiceId?: string }
  | { page: 'clients'; action?: 'new'; clientId?: string }
  | { page: 'payments'; action?: 'new'; invoiceId?: string }
  | { page: 'transactions' }
  | { page: 'reports' }
  | { page: 'settings'; settingsSection?: 'overview' | 'extended' | 'account' };

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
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

const RANGE_OPTIONS: { id: DatePreset; label: string; months: 6 | 12 }[] = [
  { id: 'all', label: 'All time', months: 12 },
  { id: 'this_year', label: 'This year', months: 12 },
  { id: 'this_month', label: 'This month', months: 6 },
  { id: 'last_month', label: 'Last month', months: 6 },
];

type WorkspaceFilter = 'attention' | 'all' | 'overdue' | 'paid';

const FILTER_OPTIONS: { id: WorkspaceFilter; label: string }[] = [
  { id: 'attention', label: 'Attention' },
  { id: 'all', label: 'All' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'paid', label: 'Paid' },
];

const STATUS_PRIORITY: Record<InvoiceStatus, number> = {
  Overdue: 0,
  'Partially Paid': 1,
  Sent: 2,
  Viewed: 3,
  Draft: 4,
  Paid: 5,
  Accepted: 6,
  Declined: 7,
  Expired: 8,
  Cancelled: 9,
};

const PIE_COLORS = {
  paid: '#157347',
  partial: '#B45309',
  open: '#4869B2',
  overdue: '#B91C1C',
};

export const DashboardView: React.FC<{
  onNavigate: (
    target: WorkspaceNavTarget,
    opts?: { settingsSection?: 'overview' | 'extended' | 'account' }
  ) => void;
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
    refreshingDashboard,
    updateInvoiceStatus,
    pushToast,
  } = useAppData();

  const isDark = useIsDarkTheme();
  const selectedCurrency = controlledCurrency ?? settings.defaultCurrency;
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [chartMonths, setChartMonths] = useState<6 | 12>(6);
  const [workspaceFilter, setWorkspaceFilter] = useState<WorkspaceFilter>('attention');
  const [selectedInvId, setSelectedInvId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const [consolidateAll, setConsolidateAll] = useState(false);
  const [ratesData, setRatesData] = useState<ExchangeRatesResponse | null>(null);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState('');
  const [now, setNow] = useState(() => new Date());

  const areaGradId = useId();
  const collectedGradId = useId();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!mobileDetailOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cancelTarget) {
        setMobileDetailOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileDetailOpen, cancelTarget]);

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

  const dateRange = useMemo(() => resolveDateRange(datePreset, '', ''), [datePreset]);

  const periodMetrics = useMemo(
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

  const currentBalanceMetrics = useMemo(
    () =>
      computeDashboardMetrics({
        invoices,
        payments,
        transactions,
        clients,
        primaryCurrency: selectedCurrency,
        dateRange: { start: '', end: '' },
      }),
    [invoices, payments, transactions, clients, selectedCurrency]
  );

  const availableCurrencies = useMemo(() => {
    const set = new Set<CurrencyCode>([settings.defaultCurrency]);
    currentBalanceMetrics.currencyBreakdown.forEach((c) => set.add(c.currency));
    return Array.from(set);
  }, [currentBalanceMetrics.currencyBreakdown, settings.defaultCurrency]);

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

  const nonQuoteInvoices = useMemo(
    () =>
      invoices
        .filter((i) => !isQuoteDocument(i) && i.status !== 'Cancelled')
        .sort((a, b) => {
          const sa = STATUS_PRIORITY[getEffectiveInvoiceStatus(a)] ?? 9;
          const sb = STATUS_PRIORITY[getEffectiveInvoiceStatus(b)] ?? 9;
          if (sa !== sb) return sa - sb;
          return (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
        }),
    [invoices]
  );

  const workspaceInvoices = useMemo(() => {
    const list = nonQuoteInvoices.filter((inv) => {
      const st = getEffectiveInvoiceStatus(inv);
      if (workspaceFilter === 'attention') {
        return st === 'Overdue' || st === 'Partially Paid' || st === 'Sent' || st === 'Viewed' || st === 'Draft';
      }
      if (workspaceFilter === 'overdue') return st === 'Overdue';
      if (workspaceFilter === 'paid') return st === 'Paid';
      return true;
    });
    return list.slice(0, 8);
  }, [nonQuoteInvoices, workspaceFilter]);

  useEffect(() => {
    if (workspaceInvoices.length === 0) {
      setSelectedInvId(null);
      return;
    }
    if (!selectedInvId || !workspaceInvoices.some((i) => i.id === selectedInvId)) {
      setSelectedInvId(workspaceInvoices[0].id);
    }
  }, [workspaceInvoices, selectedInvId]);

  const activeInvoice: Invoice | null = useMemo(
    () => workspaceInvoices.find((i) => i.id === selectedInvId) ?? workspaceInvoices[0] ?? null,
    [workspaceInvoices, selectedInvId]
  );

  const activeInvoicePaymentCount = useMemo(() => {
    if (!activeInvoice) return 0;
    return payments.filter((p) => p.invoiceId === activeInvoice.id).length;
  }, [payments, activeInvoice]);

  const cancelTargetPaymentCount = useMemo(() => {
    if (!cancelTarget) return 0;
    return payments.filter((p) => p.invoiceId === cancelTarget.id).length;
  }, [payments, cancelTarget]);

  const useFx = Boolean(consolidateAll && ratesData && availableCurrencies.length > 1);

  const activeTotals = useMemo(() => {
    if (!useFx || !ratesData) {
      return {
        billed: periodMetrics.primaryTotals.totalBilled,
        received: periodMetrics.primaryTotals.totalReceived,
        outstanding: currentBalanceMetrics.primaryTotals.pendingAmount,
        overdue: currentBalanceMetrics.primaryTotals.overdueAmount,
        openCount: currentBalanceMetrics.primaryTotals.openCount,
        overdueCount: currentBalanceMetrics.primaryTotals.overdueCount,
      };
    }

    const periodAgg = periodMetrics.currencyBreakdown.reduce(
      (acc, row) => ({
        billed: roundCurrency(
          acc.billed + (convertMoney(row.totalBilled, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
        received: roundCurrency(
          acc.received + (convertMoney(row.totalReceived, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
      }),
      { billed: 0, received: 0 }
    );

    const balanceAgg = currentBalanceMetrics.currencyBreakdown.reduce(
      (acc, row) => ({
        outstanding: roundCurrency(
          acc.outstanding +
            (convertMoney(row.pendingAmount, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
        overdue: roundCurrency(
          acc.overdue +
            (convertMoney(row.overdueAmount, row.currency, selectedCurrency, ratesData) ?? 0),
          selectedCurrency
        ),
        openCount: acc.openCount + row.openCount,
        overdueCount: acc.overdueCount + row.overdueCount,
      }),
      { outstanding: 0, overdue: 0, openCount: 0, overdueCount: 0 }
    );

    return {
      billed: periodAgg.billed,
      received: periodAgg.received,
      outstanding: balanceAgg.outstanding,
      overdue: balanceAgg.overdue,
      openCount: balanceAgg.openCount,
      overdueCount: balanceAgg.overdueCount,
    };
  }, [useFx, ratesData, periodMetrics, currentBalanceMetrics, selectedCurrency]);

  const monthlySeries = useMemo(() => {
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
          useFx && ratesData && cur !== selectedCurrency
            ? (convertMoney(pt.billed, cur, selectedCurrency, ratesData) ?? 0)
            : pt.billed;
        const collectedVal =
          useFx && ratesData && cur !== selectedCurrency
            ? (convertMoney(pt.collected, cur, selectedCurrency, ratesData) ?? 0)
            : pt.collected;
        const agg = perCurrencyMap.get(pt.key) ?? { billed: 0, collected: 0 };
        agg.billed = roundCurrency(agg.billed + billedVal, selectedCurrency);
        agg.collected = roundCurrency(agg.collected + collectedVal, selectedCurrency);
        perCurrencyMap.set(pt.key, agg);
      }
    }

    const effectiveLatestKey = latestKey || toLocalYearMonth();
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
  }, [invoices, payments, selectedCurrency, chartMonths, useFx, ratesData, availableCurrencies]);

  const billedSparkData = useMemo(() => monthlySeries.map((p) => p.billed), [monthlySeries]);
  const collectedSparkData = useMemo(() => monthlySeries.map((p) => p.collected), [monthlySeries]);
  const outstandingSparkData = useMemo(
    () => monthlySeries.map((p) => Math.max(0, p.billed - p.collected)),
    [monthlySeries]
  );

  // Receivables Ageing Breakdown (scoped by currency or FX consolidated)
  const ageingBuckets = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const buckets = [
      { key: 'current', label: 'Current', amount: 0, count: 0, color: '#60A5FA' },
      { key: '1-30', label: '1–30 days', amount: 0, count: 0, color: '#3B82F6' },
      { key: '31-60', label: '31–60 days', amount: 0, count: 0, color: '#B45309' },
      { key: '61+', label: '61+ days', amount: 0, count: 0, color: '#B91C1C' },
    ];
    for (const inv of nonQuoteInvoices) {
      const st = getEffectiveInvoiceStatus(inv);
      if (st === 'Paid' || st === 'Draft' || st === 'Cancelled') continue;
      if (!useFx && inv.currency !== selectedCurrency) continue;
      const balance =
        useFx && ratesData && inv.currency !== selectedCurrency
          ? (convertMoney(inv.outstandingBalance || 0, inv.currency, selectedCurrency, ratesData) ?? 0)
          : inv.outstandingBalance || 0;
      if (balance <= 0) continue;

      let daysLate = 0;
      if (inv.dueDate) {
        const due = new Date(`${inv.dueDate.slice(0, 10)}T00:00:00`);
        if (!Number.isNaN(due.getTime())) {
          daysLate = Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
        }
      }
      const target =
        daysLate <= 0
          ? buckets[0]
          : daysLate <= 30
            ? buckets[1]
            : daysLate <= 60
              ? buckets[2]
              : buckets[3];
      target.amount = roundCurrency(target.amount + balance, selectedCurrency);
      target.count += 1;
    }
    return buckets;
  }, [nonQuoteInvoices, useFx, ratesData, selectedCurrency]);

  const totalAgeing = ageingBuckets.reduce((s, b) => s + b.amount, 0);

  // Top Clients Revenue Breakdown
  const topClientsBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; billed: number; collected: number }>();
    for (const inv of nonQuoteInvoices) {
      const st = getEffectiveInvoiceStatus(inv);
      if (st === 'Draft' || st === 'Cancelled') continue;
      if (!useFx && inv.currency !== selectedCurrency) continue;
      const key = inv.clientId || formatClientPrimaryLabel(inv.clientSnapshot);
      const name = formatClientPrimaryLabel(inv.clientSnapshot);
      const billedVal =
        useFx && ratesData && inv.currency !== selectedCurrency
          ? (convertMoney(inv.grandTotal || 0, inv.currency, selectedCurrency, ratesData) ?? 0)
          : inv.grandTotal || 0;
      const paidVal =
        useFx && ratesData && inv.currency !== selectedCurrency
          ? (convertMoney(inv.amountPaid || 0, inv.currency, selectedCurrency, ratesData) ?? 0)
          : inv.amountPaid || 0;
      const existing = map.get(key) ?? { name, billed: 0, collected: 0 };
      existing.billed = roundCurrency(existing.billed + billedVal, selectedCurrency);
      existing.collected = roundCurrency(existing.collected + paidVal, selectedCurrency);
      map.set(key, existing);
    }
    return Array.from(map.values())
      .sort((a, b) => b.billed - a.billed)
      .slice(0, 5);
  }, [nonQuoteInvoices, useFx, ratesData, selectedCurrency]);

  const maxClientBilled = topClientsBreakdown[0]?.billed || 1;

  const statusDonutData = useMemo(() => {
    const scopeInvoices = nonQuoteInvoices.filter((inv) =>
      useFx ? true : inv.currency === selectedCurrency
    );
    let paid = 0;
    let partial = 0;
    let open = 0;
    let overdue = 0;
    for (const inv of scopeInvoices) {
      const st = getEffectiveInvoiceStatus(inv);
      if (st === 'Paid') paid += 1;
      else if (st === 'Partially Paid') partial += 1;
      else if (st === 'Overdue') overdue += 1;
      else if (st === 'Sent' || st === 'Viewed' || st === 'Draft') open += 1;
    }
    return [
      { key: 'paid', name: 'Paid', value: paid, color: PIE_COLORS.paid },
      { key: 'partial', name: 'Partially paid', value: partial, color: PIE_COLORS.partial },
      { key: 'open', name: 'Open', value: open, color: PIE_COLORS.open },
      { key: 'overdue', name: 'Overdue', value: overdue, color: PIE_COLORS.overdue },
    ].filter((d) => d.value > 0);
  }, [nonQuoteInvoices, useFx, selectedCurrency]);

  const statusDonutTotal = statusDonutData.reduce((s, d) => s + d.value, 0);

  const foreignRateSample = useMemo(() => {
    if (!consolidateAll || !ratesData) return null;
    const other = availableCurrencies.find((c) => c !== selectedCurrency);
    return other ? formatRateAttribution(other, selectedCurrency, ratesData) : null;
  }, [consolidateAll, ratesData, availableCurrencies, selectedCurrency]);

  const hasChartData = monthlySeries.some((m) => m.billed > 0 || m.collected > 0);
  const collectionPct =
    activeTotals.billed > 0 ? Math.min(100, (activeTotals.received / activeTotals.billed) * 100) : 0;

  const periodLabel = RANGE_OPTIONS.find((r) => r.id === datePreset)?.label ?? 'All time';

  const axisTickColor = isDark ? '#9BA6B8' : '#667085';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : '#E1E5EC';
  const tooltipBg = '#20242C';

  if (refreshingDashboard) {
    return <DashboardSkeleton />;
  }

  const renderDetailCard = (inv: Invoice, isDrawer = false) => {
    const status = getEffectiveInvoiceStatus(inv);
    const paidPct = inv.grandTotal > 0 ? Math.min(100, ((inv.amountPaid || 0) / inv.grandTotal) * 100) : 0;
    const canPay = status !== 'Paid' && status !== 'Cancelled' && (inv.outstandingBalance || 0) > 0;
    const canCancel = status !== 'Cancelled';

    return (
      <div className="bg-[var(--surface-soft)] border border-[var(--line)] rounded-[12px] p-5 flex flex-col justify-between gap-4 h-full">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--mute)]">
                  Selected invoice
                </span>
                <StatusBadge status={status} />
              </div>
              <h3 className="font-display font-inter-num text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink)] mt-1.5">
                {inv.invoiceNumber}
              </h3>
              <p className="text-[13px] text-[var(--mute)] truncate">
                {formatClientPrimaryLabel(inv.clientSnapshot)}
              </p>
            </div>
            {isDrawer && (
              <button
                type="button"
                aria-label="Close invoice details"
                onClick={() => setMobileDetailOpen(false)}
                className="w-8 h-8 rounded-[8px] border border-[var(--line)] bg-[var(--card)] hover:bg-[var(--c2)] grid place-items-center text-[var(--mute)] hover:text-[var(--ink)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Primary Balance Figures */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[10px] bg-[var(--card)] border border-[var(--line)] p-2.5">
              <span className="text-[10.5px] text-[var(--mute)] block">Total</span>
              <b className="font-inter-num text-[12.5px] font-semibold text-[var(--ink)] mt-0.5 block truncate">
                {formatMoney(inv.grandTotal, inv.currency)}
              </b>
            </div>
            <div className="rounded-[10px] bg-[var(--card)] border border-[var(--line)] p-2.5">
              <span className="text-[10.5px] text-[var(--mute)] block">Paid</span>
              <b className="font-inter-num text-[12.5px] font-semibold text-[var(--ok)] mt-0.5 block truncate">
                {formatMoney(inv.amountPaid || 0, inv.currency)}
              </b>
            </div>
            <div className="rounded-[10px] bg-[var(--card)] border border-[var(--line)] p-2.5">
              <span className="text-[10.5px] text-[var(--mute)] block">Due</span>
              <b className="font-inter-num text-[12.5px] font-semibold text-[var(--ink)] mt-0.5 block truncate">
                {formatMoney(inv.outstandingBalance || 0, inv.currency)}
              </b>
            </div>
          </div>

          {/* Payment Progress */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[var(--mute)]">Collection progress</span>
              <span className="font-inter-num font-semibold text-[var(--ink)]">{paidPct.toFixed(0)}%</span>
            </div>
            <div className="h-[6px] rounded-full bg-[var(--c2)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#4869B2] transition-[width] duration-500 ease-out"
                style={{ width: `${paidPct}%` }}
              />
            </div>
          </div>

          {/* Dates */}
          <div className="grid grid-cols-2 gap-3 text-[12px] py-3 border-y border-[var(--line)]">
            <div>
              <span className="text-[var(--mute)] block">Issued</span>
              <span className="font-inter-num font-medium text-[var(--ink)] mt-0.5 block">
                {formatShortDate(inv.issueDate)}
              </span>
            </div>
            <div>
              <span className="text-[var(--mute)] block">Due date</span>
              <span
                className={`font-inter-num font-medium mt-0.5 block ${
                  status === 'Overdue' ? 'text-[var(--bad)]' : 'text-[var(--ink)]'
                }`}
              >
                {formatShortDate(inv.dueDate)}
              </span>
            </div>
          </div>

          {/* Top line items */}
          {inv.items && inv.items.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-medium uppercase tracking-[0.05em] text-[var(--mute)]">
                Line items
              </p>
              <div className="divide-y divide-[var(--line)] rounded-[10px] bg-[var(--card)] border border-[var(--line)] overflow-hidden">
                {inv.items.slice(0, 3).map((item, idx) => (
                  <div
                    key={item.id || idx}
                    className="px-3 py-2 flex items-center justify-between gap-3 text-[12px]"
                  >
                    <span className="text-[var(--ink)] truncate">
                      {item.description || 'Service item'}
                    </span>
                    <span className="font-inter-num font-medium text-[var(--ink)] shrink-0">
                      {formatMoney(item.lineTotal ?? item.quantity * item.unitPrice, inv.currency)}
                    </span>
                  </div>
                ))}
                {inv.items.length > 3 && (
                  <div className="px-3 py-1.5 text-[11px] text-[var(--mute)]">
                    +{inv.items.length - 3} more {inv.items.length - 3 === 1 ? 'item' : 'items'}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="space-y-2 pt-3 border-t border-[var(--line)]">
          {canPay && (
            <button
              type="button"
              onClick={() => {
                setMobileDetailOpen(false);
                onNavigate({ page: 'payments', action: 'new', invoiceId: inv.id });
              }}
              className="w-full ig-btn-primary"
            >
              <CreditCard className="w-4 h-4" />
              Record payment
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileDetailOpen(false);
                onNavigate({ page: 'invoices', invoiceId: inv.id });
              }}
              className="ig-btn-secondary !min-h-[34px] !text-[12.5px]"
            >
              <FileText className="w-3.5 h-3.5 text-[var(--mute)]" />
              View / PDF
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileDetailOpen(false);
                onNavigate({ page: 'invoices', action: 'edit', invoiceId: inv.id });
              }}
              className="ig-btn-secondary !min-h-[34px] !text-[12.5px]"
            >
              <Edit3 className="w-3.5 h-3.5 text-[var(--mute)]" />
              Edit
            </button>
          </div>
          {canCancel && (
            <div className="pt-1.5 flex items-center justify-between gap-2 text-[11.5px]">
              <span className="text-[var(--mute)]">
                {activeInvoicePaymentCount > 0
                  ? `${activeInvoicePaymentCount} payment${activeInvoicePaymentCount === 1 ? '' : 's'} linked`
                  : 'Need to void?'}
              </span>
              <button
                type="button"
                onClick={() => setCancelTarget(inv)}
                className="font-medium text-[var(--bad)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                Cancel invoice
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* A. Header */}
      <PageHeader
        title={greeting.headline}
        subtitle={greeting.subline}
        actions={
          <>
            <FilterSegment
              options={RANGE_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
              value={datePreset}
              onChange={(next) => {
                setDatePreset(next);
                const found = RANGE_OPTIONS.find((r) => r.id === next);
                if (found) setChartMonths(found.months);
              }}
              ariaLabel="Dashboard date range"
            />

            {availableCurrencies.length > 1 && (
              <>
                <FilterSegment
                  options={availableCurrencies.map((c) => ({ id: c, label: c }))}
                  value={selectedCurrency}
                  onChange={(code) => onCurrencyChange?.(code)}
                  ariaLabel="Dashboard currency filter"
                />
                <button
                  type="button"
                  aria-pressed={consolidateAll}
                  disabled={ratesLoading}
                  onClick={() => setConsolidateAll((v) => !v)}
                  className={`h-[36px] px-3 rounded-[10px] border text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    consolidateAll
                      ? 'border-[var(--pri)] bg-[var(--pri-soft)] text-[var(--pri)]'
                      : 'border-[var(--line)] bg-[var(--card)] text-[var(--mute)] hover:text-[var(--ink)]'
                  }`}
                >
                  {ratesLoading ? (
                    <InlineSpinner className="w-3 h-3" />
                  ) : (
                    <Globe2 className="w-3.5 h-3.5" />
                  )}
                  {consolidateAll ? `All → ${selectedCurrency}` : 'Convert FX'}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => onNavigate({ page: 'invoices', action: 'new' })}
              className="ig-btn-primary"
            >
              <Plus className="w-4 h-4" />
              Create invoice
            </button>
          </>
        }
      />

      {ratesError && (
        <div className="text-xs px-3.5 py-2.5 rounded-[10px] bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_25%,transparent)] text-[var(--bad)]">
          {ratesError}
        </div>
      )}

      {consolidateAll && ratesData && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-[12px] bg-[var(--pri-soft)] border border-[color-mix(in_srgb,var(--pri)_22%,transparent)] text-[12px] text-[var(--ink)]">
          <span className="inline-flex items-center gap-1.5">
            <Globe2 className="w-3.5 h-3.5 text-[var(--pri)]" />
            Consolidated into <strong>{selectedCurrency}</strong> using reference exchange rates.
          </span>
          <span className="font-inter-num text-[11px] text-[var(--mute)]">
            {foreignRateSample || `Updated ${formatRateDateLabel(ratesData.updatedAt)}`} · {ratesData.provider}
          </span>
        </div>
      )}

      {/* B. Unified Charcoal-Gradient Financial Overview */}
      <section
        aria-label="Financial summary"
        data-testid="overview-summary-strip"
        className="ig-summary-hero overflow-hidden"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[#3A414D]">
          {/* Primary Emphasis: Collected Revenue */}
          <div className="md:col-span-6 p-6 sm:p-7 flex items-end justify-between gap-4 min-w-0">
            <div className="min-w-0 space-y-1.5">
              <p className="text-[12px] font-medium text-[#B4BDCA]">
                Collected revenue · {periodLabel}
              </p>
              <b className="block font-display font-inter-num text-[32px] sm:text-[36px] font-semibold tracking-[-0.03em] leading-[1.08] text-[#F4F6FA] truncate">
                <AnimatedNumber
                  value={activeTotals.received}
                  format={(val) => formatMoney(val, selectedCurrency)}
                />
              </b>
              <p className="text-[12px] text-[#B4BDCA] font-inter-num">
                {collectionPct.toFixed(0)}% of {formatMoney(activeTotals.billed, selectedCurrency)} billed
              </p>
            </div>
            {collectedSparkData.some((v) => v > 0) && (
              <div className="w-[100px] sm:w-[120px] shrink-0 hidden sm:block">
                <Sparkline data={collectedSparkData} color="#85A2DF" height={44} />
              </div>
            )}
          </div>

          {/* Outstanding Balance */}
          <div className="md:col-span-3 p-5 sm:p-6 flex flex-col justify-between gap-1.5 min-w-0">
            <p className="text-[12px] font-medium text-[#B4BDCA]">Outstanding</p>
            <b className="block font-display font-inter-num text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#F4F6FA] truncate">
              <AnimatedNumber
                value={activeTotals.outstanding}
                format={(val) => formatMoney(val, selectedCurrency)}
              />
            </b>
            <p className="text-[12px] text-[#B4BDCA] font-inter-num">
              {activeTotals.openCount} open {activeTotals.openCount === 1 ? 'invoice' : 'invoices'}
            </p>
          </div>

          {/* Overdue Balance */}
          <div className="md:col-span-3 p-5 sm:p-6 flex flex-col justify-between gap-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-medium text-[#B4BDCA] inline-flex items-center gap-1.5">
                {activeTotals.overdueCount > 0 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#F87171] shrink-0" />
                )}
                Overdue
              </p>
              {activeTotals.overdueCount > 0 && (
                <button
                  type="button"
                  onClick={() => setWorkspaceFilter('overdue')}
                  className="text-[11.5px] font-medium text-[#9EB6EE] hover:text-white cursor-pointer shrink-0"
                >
                  Review
                </button>
              )}
            </div>
            <b
              className={`block font-display font-inter-num text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] truncate ${
                activeTotals.overdueCount > 0 ? 'text-[#FCA5A5]' : 'text-[#F4F6FA]'
              }`}
            >
              <AnimatedNumber
                value={activeTotals.overdue}
                format={(val) => formatMoney(val, selectedCurrency)}
              />
            </b>
            <p className="text-[12px] text-[#B4BDCA] font-inter-num">
              {activeTotals.overdueCount > 0
                ? `${activeTotals.overdueCount} past due`
                : 'None past due'}
            </p>
          </div>
        </div>
      </section>

      {/* C. Actionable Invoice Workspace — Clean Table + Neutral Side Detail Panel */}
      <section
        aria-label="Invoice workspace"
        data-testid="overview-recent-invoices"
        className="ig-card p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[17px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Invoices needing attention
            </h2>
            <p className="text-[12.5px] text-[var(--mute)] mt-0.5">
              Select any row to inspect details, record a payment, or edit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <FilterSegment
              options={FILTER_OPTIONS}
              value={workspaceFilter}
              onChange={setWorkspaceFilter}
              ariaLabel="Filter dashboard invoices"
            />
            <button
              type="button"
              onClick={() => onNavigate({ page: 'invoices' })}
              className="text-[12.5px] font-medium text-[var(--pri)] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              All invoices
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {workspaceInvoices.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[var(--line)] bg-[var(--surface-soft)]/50 py-12 px-6 text-center space-y-3">
            <p className="text-[14px] font-medium text-[var(--ink)]">
              {nonQuoteInvoices.length === 0
                ? 'No invoices created yet'
                : workspaceFilter === 'attention'
                  ? 'All caught up — no unpaid invoices need attention'
                  : 'No invoices match this filter'}
            </p>
            <p className="text-[12.5px] text-[var(--mute)] max-w-md mx-auto">
              {nonQuoteInvoices.length === 0
                ? 'Create your first invoice to start tracking collections and cash flow.'
                : 'Switch filters or open the full invoice ledger to view everything.'}
            </p>
            {workspaceFilter !== 'all' && nonQuoteInvoices.length > 0 && (
              <button
                type="button"
                onClick={() => setWorkspaceFilter('all')}
                className="ig-btn-secondary"
              >
                Show all invoices
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Clean Invoice Table */}
            <div className="lg:col-span-7 xl:col-span-8 min-w-0 overflow-x-auto">
              <div className="divide-y divide-[var(--line)] border border-[var(--line)] rounded-[12px] overflow-hidden">
                <div className="hidden sm:grid grid-cols-12 gap-3 px-4 py-2.5 bg-[var(--surface-soft)] text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--mute)]">
                  <span className="col-span-5">Client / Invoice</span>
                  <span className="col-span-2">Due</span>
                  <span className="col-span-3 text-right">Amount</span>
                  <span className="col-span-2 text-right">Status</span>
                </div>
                {workspaceInvoices.map((inv) => {
                  const isSelected = activeInvoice?.id === inv.id;
                  const status = getEffectiveInvoiceStatus(inv);
                  const clientLabel = formatClientPrimaryLabel(inv.clientSnapshot);
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      aria-selected={isSelected}
                      onClick={() => {
                        setSelectedInvId(inv.id);
                        if (window.innerWidth < 1024) {
                          setMobileDetailOpen(true);
                        }
                      }}
                      className={`w-full text-left px-4 py-3 grid grid-cols-12 gap-3 items-center transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--pri-soft)]'
                          : 'bg-[var(--card)] hover:bg-[var(--surface-soft)]/70'
                      }`}
                    >
                      <div className="col-span-7 sm:col-span-5 flex items-center gap-3 min-w-0">
                        <ClientAvatar name={clientLabel} className="!w-8 !h-8 text-[11px]" />
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-[var(--ink)] truncate">
                            {clientLabel}
                          </p>
                          <p className="font-inter-num text-[11.5px] text-[var(--mute)] truncate">
                            {inv.invoiceNumber}
                          </p>
                        </div>
                      </div>
                      <div className="hidden sm:block col-span-2">
                        <span
                          className={`font-inter-num text-[12px] ${
                            status === 'Overdue' ? 'text-[var(--bad)] font-medium' : 'text-[var(--mute)]'
                          }`}
                        >
                          {formatShortDate(inv.dueDate)}
                        </span>
                      </div>
                      <div className="col-span-5 sm:col-span-3 text-right">
                        <b className="font-inter-num text-[13px] font-semibold text-[var(--ink)] block">
                          {formatMoney(inv.grandTotal, inv.currency)}
                        </b>
                        {inv.outstandingBalance > 0 && inv.amountPaid > 0 && (
                          <span className="font-inter-num text-[10.5px] text-[var(--mute)] block">
                            Due {formatMoney(inv.outstandingBalance, inv.currency)}
                          </span>
                        )}
                      </div>
                      <div className="col-span-12 sm:col-span-2 flex sm:justify-end">
                        <StatusBadge status={status} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Neutral Side Detail Panel (Desktop) */}
            {activeInvoice && (
              <aside
                aria-label="Selected invoice details"
                className="hidden lg:block lg:col-span-5 xl:col-span-4 min-w-0"
              >
                {renderDetailCard(activeInvoice, false)}
              </aside>
            )}
          </div>
        )}
      </section>

      {/* Mobile / Tablet Detail Drawer */}
      <AnimatePresence>
        {mobileDetailOpen && activeInvoice && (
          <ModalPortal>
            <div className="lg:hidden fixed inset-0 z-50 flex justify-end">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="fixed inset-0 bg-[#182235]/45 backdrop-blur-[2px]"
                onClick={() => setMobileDetailOpen(false)}
              />
              <motion.aside
                role="dialog"
                aria-modal="true"
                aria-label={`Details for ${activeInvoice.invoiceNumber}`}
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                className="relative w-full max-w-[390px] h-full max-h-[100dvh] bg-[var(--card)] border-l border-[var(--line)] p-4 overflow-y-auto z-10 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]"
              >
                {renderDetailCard(activeInvoice, true)}
              </motion.aside>
            </div>
          </ModalPortal>
        )}
      </AnimatePresence>

      {/* D. Focused Dashboard Analytics — One Dominant Revenue Trend + Supporting Status Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <section className="lg:col-span-8 ig-card p-5 sm:p-6 min-w-0 flex flex-col gap-4">
          <SectionHeader
            title="Revenue trend"
            subtitle={`Billed vs. collected (${selectedCurrency}${
              useFx ? ' · consolidated' : ''
            }).`}
            action={
              <div className="flex items-center gap-3">
                <div className="hidden sm:flex items-center gap-3 text-[11.5px] text-[var(--mute)]">
                  <span className="inline-flex items-center gap-1.5">
                    <i className="w-2 h-2 rounded-full bg-[#4869B2]" />
                    Billed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <i className="w-2 h-2 rounded-full bg-[#157347]" />
                    Collected
                  </span>
                </div>
                <FilterSegment
                  options={[
                    { id: '6', label: '6M' },
                    { id: '12', label: '12M' },
                  ]}
                  value={String(chartMonths)}
                  onChange={(val) => setChartMonths(val === '12' ? 12 : 6)}
                  ariaLabel="Revenue trend timeframe"
                />
              </div>
            }
          />

          <div className="h-[250px] w-full min-w-0">
            {hasChartData ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#4869B2" stopOpacity={isDark ? 0.34 : 0.22} />
                      <stop offset="100%" stopColor="#4869B2" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id={collectedGradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#157347" stopOpacity={isDark ? 0.22 : 0.14} />
                      <stop offset="100%" stopColor="#157347" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: axisTickColor, fontSize: 11.5 }}
                    dy={8}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={54}
                    tick={{ fill: axisTickColor, fontSize: 11 }}
                    tickFormatter={(v) => formatAxisTick(Number(v), selectedCurrency)}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      border: '1px solid #3A414D',
                      borderRadius: '10px',
                      color: '#F4F6FA',
                      fontSize: '12px',
                      boxShadow: '0 10px 24px -10px rgba(24,34,53,0.45)',
                    }}
                    labelStyle={{ color: '#B4BDCA', marginBottom: 4, fontWeight: 500 }}
                    formatter={(val: unknown, name: unknown) => [
                      formatMoney(Number(val) || 0, selectedCurrency),
                      name === 'billed' ? 'Billed' : 'Collected',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="billed"
                    stroke="#4869B2"
                    strokeWidth={2.25}
                    fill={`url(#${areaGradId})`}
                    animationDuration={680}
                    activeDot={{ r: 4.5, fill: '#4869B2', stroke: isDark ? '#181D26' : '#FFFFFF', strokeWidth: 2 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="collected"
                    stroke="#157347"
                    strokeWidth={1.85}
                    fill={`url(#${collectedGradId})`}
                    animationDuration={720}
                    activeDot={{ r: 4, fill: '#157347', stroke: isDark ? '#181D26' : '#FFFFFF', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full rounded-[12px] border border-dashed border-[var(--line)] flex flex-col items-center justify-center text-center px-6">
                <p className="text-[13px] font-medium text-[var(--ink)]">No revenue trend yet</p>
                <p className="text-[12px] text-[var(--mute)] mt-1">
                  Revenue and collection trends appear once invoices are created in {selectedCurrency}.
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="lg:col-span-4 ig-card p-5 sm:p-6 min-w-0 flex flex-col gap-4">
          <SectionHeader
            title="Paid vs outstanding"
            subtitle={useFx ? 'All active invoices' : `${selectedCurrency} active invoices`}
          />

          {statusDonutTotal > 0 ? (
            <div className="flex-1 flex flex-col justify-between gap-4">
              <div className="h-[178px] w-full relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusDonutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={76}
                      paddingAngle={2.5}
                      cornerRadius={4}
                      stroke="none"
                      animationDuration={650}
                    >
                      {statusDonutData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: '10px',
                        color: '#F8FAFC',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown, name: unknown) => [
                        `${val} invoice${Number(val) === 1 ? '' : 's'}`,
                        String(name),
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <b className="font-display font-inter-num text-[24px] font-semibold text-[var(--ink)] leading-none">
                    {statusDonutTotal}
                  </b>
                  <span className="text-[11px] text-[var(--mute)] mt-1">invoices</span>
                </div>
              </div>

              <div className="space-y-2 border-t border-[var(--line)] pt-3">
                {statusDonutData.map((d) => (
                  <div key={d.key} className="flex items-center justify-between text-[12.5px]">
                    <span className="inline-flex items-center gap-2 text-[var(--ink)]">
                      <i className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                      {d.name}
                    </span>
                    <span className="font-inter-num font-medium text-[var(--ink)]">
                      {d.value}{' '}
                      <span className="text-[var(--mute)] font-normal">
                        ({Math.round((d.value / statusDonutTotal) * 100)}%)
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-[180px] rounded-[14px] border border-dashed border-[var(--line)] flex flex-col items-center justify-center text-center px-6">
              <AlertCircle className="w-5 h-5 text-[var(--mute)] mb-2" />
              <p className="text-[13px] font-medium text-[var(--ink)]">No invoices to chart</p>
              <p className="text-[12px] text-[var(--mute)] mt-1">
                Status breakdown updates automatically as invoices are issued.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Link to deeper analytics in Reports */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[12px] border border-[var(--line)] bg-[var(--card)] text-[12.5px]">
        <span className="text-[var(--mute)]">
          Need receivables ageing, top client rankings, or the billing activity heatmap?
        </span>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'reports' })}
          className="font-medium text-[var(--pri)] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          Open Reports
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Cancel Invoice Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={cancelTarget ? `Cancel ${cancelTarget.invoiceNumber}?` : 'Cancel invoice?'}
        description={
          cancelTarget
            ? cancelTargetPaymentCount > 0
              ? `This invoice has ${cancelTargetPaymentCount} recorded payment${
                  cancelTargetPaymentCount === 1 ? '' : 's'
                }. Cancelling will remove it from active receivables while preserving payment history.`
              : 'Cancelling marks this invoice as void and removes it from your active outstanding balance.'
            : ''
        }
        confirmLabel="Cancel invoice"
        destructive
        busy={cancelling}
        onCancel={() => {
          if (!cancelling) setCancelTarget(null);
        }}
        onConfirm={async () => {
          if (!cancelTarget || cancelling) return;
          setCancelling(true);
          try {
            await updateInvoiceStatus(cancelTarget.id, 'Cancelled');
            pushToast({
              title: 'Invoice cancelled',
              description: `${cancelTarget.invoiceNumber} has been marked as cancelled.`,
              variant: 'success',
            });
            setCancelTarget(null);
            setMobileDetailOpen(false);
          } catch (err) {
            pushToast({
              title: 'Could not cancel invoice',
              description: extractReadableError(err),
              variant: 'error',
            });
          } finally {
            setCancelling(false);
          }
        }}
      />
    </div>
  );
};
