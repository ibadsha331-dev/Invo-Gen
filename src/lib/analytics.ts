import { getEffectiveInvoiceStatus, roundCurrency } from './finance';
import type {
  Client,
  CurrencyCode,
  Invoice,
  Payment,
  Project,
  Transaction,
} from '../types/models';

export interface CurrencyTotals {
  currency: CurrencyCode;
  totalBilled: number;
  totalReceived: number;
  pendingAmount: number;
  overdueAmount: number;
  refundsTotal: number;
  netCollected: number;
  openCount: number;
  overdueCount: number;
}

export interface DashboardMetrics {
  currencyBreakdown: CurrencyTotals[];
  primaryCurrency: CurrencyCode;
  primaryTotals: CurrencyTotals;
  totalInvoices: number;
  paidInvoices: number;
  unpaidInvoices: number;
  partiallyPaidInvoices: number;
  overdueInvoices: number;
  draftInvoices: number;
  cancelledInvoices: number;
  activeProjects: number;
  completedProjects: number;
  pendingProjects: number;
  ghostedProjects: number;
  totalClients: number;
  activeClients: number;
  projectCompletionRate: number;
}

export interface TimeSeriesPoint {
  label: string;
  key: string;
  collected: number;
  billed: number;
}

export type DatePreset =
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'last_year'
  | 'all'
  | 'custom';

export function resolveDateRange(
  preset: DatePreset,
  customStart?: string,
  customEnd?: string,
  referenceDate: Date = new Date()
): { start: string; end: string } | null {
  const y = referenceDate.getFullYear();
  const m = referenceDate.getMonth();
  const d = referenceDate.getDate();

  const fmt = (dt: Date) => dt.toISOString().slice(0, 10);

  if (preset === 'all') return null;
  if (preset === 'custom') {
    if (!customStart && !customEnd) return null;
    return {
      start: customStart || '1970-01-01',
      end: customEnd || '2999-12-31',
    };
  }
  if (preset === 'this_week') {
    const day = referenceDate.getDay();
    const diffToMon = (day === 0 ? -6 : 1 - day);
    const startDt = new Date(y, m, d + diffToMon);
    const endDt = new Date(y, m, d + diffToMon + 6);
    return { start: fmt(startDt), end: fmt(endDt) };
  }
  if (preset === 'this_month') {
    return {
      start: fmt(new Date(y, m, 1)),
      end: fmt(new Date(y, m + 1, 0)),
    };
  }
  if (preset === 'last_month') {
    return {
      start: fmt(new Date(y, m - 1, 1)),
      end: fmt(new Date(y, m, 0)),
    };
  }
  if (preset === 'this_year') {
    return {
      start: `${y}-01-01`,
      end: `${y}-12-31`,
    };
  }
  if (preset === 'last_year') {
    return {
      start: `${y - 1}-01-01`,
      end: `${y - 1}-12-31`,
    };
  }
  return null;
}

export function isDateInRange(dateStr: string | undefined, range: { start: string; end: string } | null): boolean {
  if (!range) return true;
  if (!dateStr) return false;
  return dateStr >= range.start && dateStr <= range.end;
}

export function computeDashboardMetrics(params: {
  invoices: Invoice[];
  payments: Payment[];
  transactions: Transaction[];
  projects: Project[];
  clients: Client[];
  primaryCurrency: CurrencyCode;
  dateRange?: { start: string; end: string } | null;
  todayIso?: string;
}): DashboardMetrics {
  const {
    invoices,
    payments,
    transactions,
    projects,
    clients,
    primaryCurrency,
    dateRange = null,
    todayIso = new Date().toISOString().slice(0, 10),
  } = params;

  const filteredInvoices = invoices.filter((inv) => isDateInRange(inv.issueDate, dateRange));
  const filteredPayments = payments.filter((p) => isDateInRange(p.paymentDate, dateRange));
  const filteredTransactions = transactions.filter((t) => isDateInRange(t.date, dateRange));

  const currencyMap = new Map<CurrencyCode, CurrencyTotals>();
  const ensureCurrency = (code: CurrencyCode): CurrencyTotals => {
    let entry = currencyMap.get(code);
    if (!entry) {
      entry = {
        currency: code,
        totalBilled: 0,
        totalReceived: 0,
        pendingAmount: 0,
        overdueAmount: 0,
        refundsTotal: 0,
        netCollected: 0,
        openCount: 0,
        overdueCount: 0,
      };
      currencyMap.set(code, entry);
    }
    return entry;
  };
  ensureCurrency(primaryCurrency);

  let paidInvoices = 0;
  let unpaidInvoices = 0;
  let partiallyPaidInvoices = 0;
  let overdueInvoices = 0;
  let draftInvoices = 0;
  let cancelledInvoices = 0;

  for (const inv of filteredInvoices) {
    const status = getEffectiveInvoiceStatus(inv, todayIso);
    const bucket = ensureCurrency(inv.currency);

    if (status === 'Draft') {
      draftInvoices++;
      continue;
    }
    if (status === 'Cancelled') {
      cancelledInvoices++;
      continue;
    }

    bucket.totalBilled = roundCurrency(bucket.totalBilled + inv.grandTotal, inv.currency);
    if (status === 'Paid') {
      paidInvoices++;
    } else if (status === 'Partially Paid') {
      partiallyPaidInvoices++;
      bucket.openCount++;
      bucket.pendingAmount = roundCurrency(bucket.pendingAmount + inv.outstandingBalance, inv.currency);
    } else if (status === 'Overdue') {
      overdueInvoices++;
      bucket.openCount++;
      bucket.overdueCount++;
      bucket.pendingAmount = roundCurrency(bucket.pendingAmount + inv.outstandingBalance, inv.currency);
      bucket.overdueAmount = roundCurrency(bucket.overdueAmount + inv.outstandingBalance, inv.currency);
    } else {
      unpaidInvoices++;
      bucket.openCount++;
      bucket.pendingAmount = roundCurrency(bucket.pendingAmount + inv.outstandingBalance, inv.currency);
    }
  }

  // Revenue collected strictly from actual payments + manual income transactions (without double-counting payment records)
  for (const pay of filteredPayments) {
    const bucket = ensureCurrency(pay.currency);
    bucket.totalReceived = roundCurrency(bucket.totalReceived + pay.amount, pay.currency);
  }

  for (const tx of filteredTransactions) {
    if (tx.paymentId) continue; // Payment already counted above; prevent double-counting
    const bucket = ensureCurrency(tx.currency);
    if (tx.type === 'Refund') {
      bucket.refundsTotal = roundCurrency(bucket.refundsTotal + Math.abs(tx.amount), tx.currency);
    } else if (tx.type === 'Income' || tx.type === 'Manual Entry' || tx.type === 'Adjustment') {
      bucket.totalReceived = roundCurrency(bucket.totalReceived + tx.amount, tx.currency);
    }
  }

  for (const bucket of currencyMap.values()) {
    bucket.netCollected = roundCurrency(bucket.totalReceived - bucket.refundsTotal, bucket.currency);
  }

  const activeProjects = projects.filter(
    (p) => p.status === 'In Progress' || p.status === 'Not Started' || p.status === 'Pending' || p.status === 'Sent'
  ).length;
  const completedProjects = projects.filter((p) => p.status === 'Completed' || p.status === 'Paid').length;
  const pendingProjects = projects.filter((p) => p.status === 'Pending' || p.status === 'On Hold').length;
  const ghostedProjects = projects.filter((p) => p.status === 'Ghosted').length;
  const nonCancelledProjects = projects.filter((p) => p.status !== 'Cancelled').length;
  const projectCompletionRate =
    nonCancelledProjects > 0 ? Math.round((completedProjects / nonCancelledProjects) * 100) : 0;

  const currencyBreakdown = Array.from(currencyMap.values()).filter(
    (c) =>
      c.currency === primaryCurrency ||
      c.totalBilled > 0 ||
      c.totalReceived > 0 ||
      c.pendingAmount > 0 ||
      c.refundsTotal > 0
  );

  return {
    currencyBreakdown,
    primaryCurrency,
    primaryTotals: ensureCurrency(primaryCurrency),
    totalInvoices: filteredInvoices.length,
    paidInvoices,
    unpaidInvoices,
    partiallyPaidInvoices,
    overdueInvoices,
    draftInvoices,
    cancelledInvoices,
    activeProjects,
    completedProjects,
    pendingProjects,
    ghostedProjects,
    totalClients: clients.length,
    activeClients: clients.filter((c) => !c.archived).length,
    projectCompletionRate,
  };
}

export function computeRevenueTimeSeries(params: {
  invoices: Invoice[];
  payments: Payment[];
  currency: CurrencyCode;
  granularity: 'weekly' | 'monthly' | 'yearly';
  dateRange?: { start: string; end: string } | null;
}): TimeSeriesPoint[] {
  const { invoices, payments, currency, granularity, dateRange = null } = params;
  const buckets = new Map<string, TimeSeriesPoint>();

  const getKeyAndLabel = (dateStr: string): { key: string; label: string } => {
    const dt = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(dt.getTime())) return { key: dateStr.slice(0, 7), label: dateStr.slice(0, 7) };

    if (granularity === 'yearly') {
      const y = String(dt.getFullYear());
      return { key: y, label: y };
    }
    if (granularity === 'weekly') {
      const day = dt.getDay();
      const diff = day === 0 ? -6 : 1 - day;
      const mon = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + diff);
      const key = mon.toISOString().slice(0, 10);
      const label = mon.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      return { key, label };
    }
    // monthly
    const key = dateStr.slice(0, 7);
    const label = dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    return { key, label };
  };

  for (const inv of invoices) {
    if (inv.currency !== currency || inv.status === 'Draft' || inv.status === 'Cancelled') continue;
    if (!isDateInRange(inv.issueDate, dateRange)) continue;
    const { key, label } = getKeyAndLabel(inv.issueDate);
    const pt = buckets.get(key) ?? { key, label, collected: 0, billed: 0 };
    pt.billed = roundCurrency(pt.billed + inv.grandTotal, currency);
    buckets.set(key, pt);
  }

  for (const pay of payments) {
    if (pay.currency !== currency) continue;
    if (!isDateInRange(pay.paymentDate, dateRange)) continue;
    const { key, label } = getKeyAndLabel(pay.paymentDate);
    const pt = buckets.get(key) ?? { key, label, collected: 0, billed: 0 };
    pt.collected = roundCurrency(pt.collected + pay.amount, currency);
    buckets.set(key, pt);
  }

  return Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key));
}

export function computeClientFinancialSummary(
  clientId: string,
  invoices: Invoice[],
  projects: Project[],
  primaryCurrency: CurrencyCode
) {
  const clientInvoices = invoices.filter((i) => i.clientId === clientId && i.status !== 'Cancelled');
  const activeInvoices = clientInvoices.filter((i) => i.status !== 'Draft');
  const clientProjects = projects.filter((p) => p.clientId === clientId);

  const byCurrency = new Map<CurrencyCode, { billed: number; received: number; outstanding: number }>();
  for (const inv of activeInvoices) {
    const cur = byCurrency.get(inv.currency) ?? { billed: 0, received: 0, outstanding: 0 };
    cur.billed = roundCurrency(cur.billed + inv.grandTotal, inv.currency);
    cur.received = roundCurrency(cur.received + inv.amountPaid, inv.currency);
    cur.outstanding = roundCurrency(cur.outstanding + inv.outstandingBalance, inv.currency);
    byCurrency.set(inv.currency, cur);
  }

  const primary = byCurrency.get(primaryCurrency) ?? { billed: 0, received: 0, outstanding: 0 };

  return {
    invoiceCount: clientInvoices.length,
    projectCount: clientProjects.length,
    byCurrency: Array.from(byCurrency.entries()).map(([currency, vals]) => ({ currency, ...vals })),
    primary,
  };
}
