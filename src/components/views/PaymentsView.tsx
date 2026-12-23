import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { CreditCard, Download, Edit3, Plus, QrCode, Receipt, Search, Trash2, X } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCY_LIST, formatMoney } from '../../lib/currencies';
import {
  getEffectiveInvoiceStatus,
  getPaymentReceiptNumber,
  isQuoteDocument,
  toLocalIsoDate,
} from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import { generatePaymentReceiptPdf } from '../../lib/pdfGenerator';
import { formatClientPrimaryLabel, formatClientSelectLabel } from '../../lib/salutation';
import { PaymentReceiptModal } from '../invoices/PaymentReceiptModal';
import { UpiPendingRequestsCard } from '../payments/UpiPendingRequestsCard';
import { UpiQrGeneratorModal } from '../payments/UpiQrGeneratorModal';
import { ClientAvatar, type DonutSegment } from '../ui/DataViz';
import { AnimatedNumber, InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, ModalPortal, StatusBadge } from '../ui/SharedUi';
import type { WorkspaceNavTarget } from './DashboardView';
import type { CurrencyCode, Payment, PaymentMethod, UpiPaymentRequest } from '../../types/models';

const PAYMENT_METHODS: PaymentMethod[] = [
  'UPI',
  'Bank Transfer',
  'Cash',
  'PayPal',
  'Stripe',
  'Wise',
  'Other',
];

const METHOD_COLORS: Record<PaymentMethod, string> = {
  UPI: '#4869B2',
  'Bank Transfer': '#292D35',
  Cash: '#157347',
  PayPal: '#6C8AC6',
  Stripe: '#85A2DF',
  Wise: '#475467',
  Other: '#94A3B8',
};

function formatDisplayDate(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

export const PaymentsView: React.FC<{
  initialOpenRecord?: boolean;
  onClearOpenRecord?: () => void;
  initialUpiInvoiceId?: string;
  onClearUpiInvoiceId?: () => void;
  onNavigate?: (target: WorkspaceNavTarget) => void;
}> = ({
  initialOpenRecord = false,
  onClearOpenRecord,
  initialUpiInvoiceId,
  onClearUpiInvoiceId,
  onNavigate,
}) => {
  const {
    businessProfile,
    clients,
    payments,
    invoices,
    settings,
    recordPayment,
    editPayment,
    deletePayment,
    pushToast,
  } = useAppData();

  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(initialOpenRecord);
  const [editingPay, setEditingPay] = useState<Payment | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Payment | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Customizable UPI QR Generator overlay state (never rendered permanently inline)
  const [upiModalOpen, setUpiModalOpen] = useState(false);
  const [upiModalInvoiceId, setUpiModalInvoiceId] = useState<string | undefined>(undefined);
  const [upiModalRequest, setUpiModalRequest] = useState<UpiPaymentRequest | null>(null);

  useEffect(() => {
    if (!initialUpiInvoiceId) return;
    setUpiModalInvoiceId(initialUpiInvoiceId);
    setUpiModalRequest(null);
    setUpiModalOpen(true);
    onClearUpiInvoiceId?.();
  }, [initialUpiInvoiceId, onClearUpiInvoiceId]);

  const openUpiQrGenerator = (invoiceId?: string, request?: UpiPaymentRequest | null) => {
    setUpiModalInvoiceId(invoiceId);
    setUpiModalRequest(request ?? null);
    setUpiModalOpen(true);
  };

  const collectibleInvoices = useMemo(
    () =>
      invoices.filter((inv) => {
        if (isQuoteDocument(inv)) return false;
        const st = getEffectiveInvoiceStatus(inv);
        return (
          st !== 'Draft' &&
          st !== 'Cancelled' &&
          st !== 'Paid' &&
          inv.outstandingBalance > 0
        );
      }),
    [invoices]
  );

  const activeClients = useMemo(
    () => clients.filter((c) => !c.archived),
    [clients]
  );

  const [receiptMode, setReceiptMode] = useState<'invoice' | 'standalone'>(() =>
    collectibleInvoices.length > 0 ? 'invoice' : 'standalone'
  );
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(
    () => collectibleInvoices[0]?.id || ''
  );
  const [selectedClientId, setSelectedClientId] = useState(
    () => activeClients[0]?.id || clients[0]?.id || ''
  );
  const [standaloneCurrency, setStandaloneCurrency] = useState<CurrencyCode>(
    settings.defaultCurrency
  );
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => toLocalIsoDate());
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [openReceiptAfterSave, setOpenReceiptAfterSave] = useState(false);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const consumedOpenRecordRef = useRef(false);
  const formSnapshotRef = useRef<string | null>(null);

  const openNew = (mode: 'invoice' | 'standalone' = 'invoice') => {
    setEditingPay(null);
    setFormError('');
    const effectiveMode =
      mode === 'invoice' && collectibleInvoices.length === 0 ? 'standalone' : mode;
    setReceiptMode(effectiveMode);
    const first = collectibleInvoices[0];
    const nextInvId = first?.id || '';
    const nextClientId = activeClients[0]?.id || clients[0]?.id || '';
    const nextCurrency = settings.defaultCurrency;
    const nextAmount = effectiveMode === 'invoice' && first ? String(first.outstandingBalance) : '';
    const nextDate = toLocalIsoDate();
    const nextMethod: PaymentMethod =
      effectiveMode === 'invoice'
        ? first?.currency === 'INR'
          ? 'UPI'
          : 'Bank Transfer'
        : settings.defaultCurrency === 'INR'
          ? 'UPI'
          : 'Bank Transfer';
    setSelectedInvoiceId(nextInvId);
    setSelectedClientId(nextClientId);
    setStandaloneCurrency(nextCurrency);
    setAmount(nextAmount);
    setPaymentDate(nextDate);
    setMethod(nextMethod);
    setReferenceNumber('');
    setNotes('');
    setOpenReceiptAfterSave(effectiveMode === 'standalone');
    formSnapshotRef.current = JSON.stringify({
      receiptMode: effectiveMode,
      selectedInvoiceId: nextInvId,
      selectedClientId: nextClientId,
      standaloneCurrency: nextCurrency,
      amount: nextAmount,
      paymentDate: nextDate,
      method: nextMethod,
      referenceNumber: '',
      notes: '',
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (!initialOpenRecord) {
      consumedOpenRecordRef.current = false;
      return;
    }
    if (consumedOpenRecordRef.current) return;
    consumedOpenRecordRef.current = true;
    openNew('invoice');
    onClearOpenRecord?.();
  }, [initialOpenRecord, onClearOpenRecord]);

  const openEdit = (pay: Payment) => {
    setEditingPay(pay);
    setFormError('');
    const nextMode = pay.invoiceId ? 'invoice' : 'standalone';
    const nextAmount = String(pay.amount);
    setReceiptMode(nextMode);
    setSelectedInvoiceId(pay.invoiceId || '');
    setSelectedClientId(pay.clientId);
    setStandaloneCurrency(pay.currency);
    setAmount(nextAmount);
    setPaymentDate(pay.paymentDate);
    setMethod(pay.method);
    setReferenceNumber(pay.referenceNumber || '');
    setNotes(pay.notes || '');
    setOpenReceiptAfterSave(false);
    formSnapshotRef.current = JSON.stringify({
      receiptMode: nextMode,
      selectedInvoiceId: pay.invoiceId || '',
      selectedClientId: pay.clientId,
      standaloneCurrency: pay.currency,
      amount: nextAmount,
      paymentDate: pay.paymentDate,
      method: pay.method,
      referenceNumber: pay.referenceNumber || '',
      notes: pay.notes || '',
    });
    setModalOpen(true);
  };

  const currentPaymentFormSignature = JSON.stringify({
    receiptMode,
    selectedInvoiceId,
    selectedClientId,
    standaloneCurrency,
    amount,
    paymentDate,
    method,
    referenceNumber,
    notes,
  });
  const isPaymentFormDirty =
    modalOpen &&
    formSnapshotRef.current !== null &&
    currentPaymentFormSignature !== formSnapshotRef.current;

  const requestClosePaymentModal = () => {
    if (busy) return;
    if (isPaymentFormDirty) {
      setConfirmDiscardOpen(true);
    } else {
      setModalOpen(false);
    }
  };

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDiscardOpen) return;
        e.stopPropagation();
        requestClosePaymentModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);
  const saveInFlightRef = useRef(false);

  const handleReceiptPdfDownload = async (pay: Payment) => {
    if (pdfBusyId === pay.id) return;
    setPdfBusyId(pay.id);
    const linkedInv = pay.invoiceId ? invoices.find((i) => i.id === pay.invoiceId) : undefined;
    const linkedCli = clients.find((c) => c.id === pay.clientId);
    try {
      await generatePaymentReceiptPdf({
        payment: pay,
        businessProfile,
        invoice: linkedInv,
        client: linkedCli,
        colorTheme:
          linkedInv?.colorTheme || (!linkedInv?.accentColor ? settings.defaultColorTheme : undefined),
      });
    } catch (err) {
      pushToast({
        title: 'Unable to export receipt PDF',
        description: extractReadableError(err, 'PDF generation failed.'),
        variant: 'error',
      });
    } finally {
      setPdfBusyId(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || saveInFlightRef.current) return;
    setFormError('');
    const parsedAmt = Number(amount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setFormError('Payment amount must be greater than zero.');
      return;
    }
    if (editingPay?.invoiceId) {
      const linkedInv = invoices.find((i) => i.id === editingPay.invoiceId);
      if (linkedInv && parsedAmt > linkedInv.outstandingBalance + editingPay.amount + 0.009) {
        setFormError(
          `Updated amount cannot exceed remaining invoice headroom (${formatMoney(
            linkedInv.outstandingBalance + editingPay.amount,
            linkedInv.currency
          )}).`
        );
        return;
      }
    }
    saveInFlightRef.current = true;
    setBusy(true);
    try {
      if (editingPay) {
        await editPayment(editingPay.id, {
          amount: parsedAmt,
          paymentDate,
          method,
          referenceNumber,
          notes,
        });
        setModalOpen(false);
      } else if (receiptMode === 'invoice') {
        const inv = invoices.find((i) => i.id === selectedInvoiceId);
        if (!inv) {
          throw new Error('Please select an invoice to apply this payment to.');
        }
        if (parsedAmt > inv.outstandingBalance + 0.009) {
          throw new Error(
            `Payment cannot exceed the outstanding balance (${formatMoney(
              inv.outstandingBalance,
              inv.currency
            )}).`
          );
        }
        const created = await recordPayment({
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          clientId: inv.clientId,
          clientName: formatClientPrimaryLabel(inv.clientSnapshot),
          amount: parsedAmt,
          currency: inv.currency,
          paymentDate,
          method,
          referenceNumber,
          notes,
        });
        setModalOpen(false);
        if (openReceiptAfterSave) {
          setReceiptPayment(created);
        }
      } else {
        const cli = clients.find((c) => c.id === selectedClientId);
        if (!cli) {
          throw new Error('Please select a client for this payment receipt.');
        }
        const created = await recordPayment({
          invoiceId: '',
          invoiceNumber: '',
          clientId: cli.id,
          clientName: formatClientPrimaryLabel(cli),
          amount: parsedAmt,
          currency: standaloneCurrency,
          paymentDate,
          method,
          referenceNumber,
          notes,
        });
        setModalOpen(false);
        if (openReceiptAfterSave) {
          setReceiptPayment(created);
        }
      }
    } catch (err) {
      const msg = extractReadableError(err, 'Please try again.');
      setFormError(msg);
      pushToast({
        title: 'Could not save payment',
        description: msg,
        variant: 'error',
      });
    } finally {
      saveInFlightRef.current = false;
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    return payments
      .filter((p) => {
        if (methodFilter !== 'ALL' && p.method !== methodFilter) return false;
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          getPaymentReceiptNumber(p).toLowerCase().includes(q) ||
          (p.invoiceNumber || '').toLowerCase().includes(q) ||
          (p.clientName || '').toLowerCase().includes(q) ||
          (p.referenceNumber || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.paymentDate || '').localeCompare(a.paymentDate || ''));
  }, [payments, methodFilter, search]);

  const primaryCurrency = settings.defaultCurrency;

  const availableCurrencies = useMemo(() => {
    const set = new Set<CurrencyCode>([primaryCurrency]);
    payments.forEach((p) => set.add(p.currency));
    collectibleInvoices.forEach((i) => set.add(i.currency));
    return Array.from(set);
  }, [primaryCurrency, payments, collectibleInvoices]);

  const [selectedSummaryCurrency, setSelectedSummaryCurrency] = useState<CurrencyCode>(primaryCurrency);

  useEffect(() => {
    if (!availableCurrencies.includes(selectedSummaryCurrency)) {
      setSelectedSummaryCurrency(primaryCurrency);
    }
  }, [availableCurrencies, selectedSummaryCurrency, primaryCurrency]);

  const receivedSummary = useMemo(() => {
    const activeSet = payments.filter((p) => p.currency === selectedSummaryCurrency);
    const total = activeSet.reduce((sum, p) => sum + p.amount, 0);
    const avg = activeSet.length > 0 ? total / activeSet.length : 0;
    const otherCount = payments.length - activeSet.length;
    return {
      total,
      avg,
      count: activeSet.length,
      currency: selectedSummaryCurrency,
      activeSet,
      otherCount,
    };
  }, [payments, selectedSummaryCurrency]);

  const awaitingStats = useMemo(() => {
    const activeList = collectibleInvoices.filter((i) => i.currency === selectedSummaryCurrency);
    const total = activeList.reduce((sum, i) => sum + i.outstandingBalance, 0);
    const otherCount = collectibleInvoices.length - activeList.length;
    return {
      total,
      count: activeList.length,
      currency: selectedSummaryCurrency,
      totalAllCount: collectibleInvoices.length,
      otherCount,
    };
  }, [collectibleInvoices, selectedSummaryCurrency]);

  const methodSegments: DonutSegment[] = useMemo(() => {
    const sums = new Map<PaymentMethod, number>();
    for (const p of receivedSummary.activeSet) {
      sums.set(p.method, (sums.get(p.method) || 0) + p.amount);
    }
    return PAYMENT_METHODS.map((m) => {
      const val = sums.get(m) || 0;
      return {
        label: m,
        value: val,
        displayValue: formatMoney(val, receivedSummary.currency),
        color: METHOD_COLORS[m],
      };
    }).filter((seg) => seg.value > 0);
  }, [receivedSummary]);

  const activeTargetInv = invoices.find((i) => i.id === selectedInvoiceId);

  const inputCls =
    'w-full px-3.5 py-2.5 text-sm font-sans font-normal rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]';
  const labelCls = 'block text-xs font-medium text-[var(--mute)] mb-1.5';

  return (
    <div className="space-y-6 font-sans">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="ig-page-title">Payments</h1>
          <p className="ig-page-subtitle">
            Money received from clients &amp; payment receipts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {availableCurrencies.length > 1 && (
            <div
              className="inline-flex items-center gap-0.5 p-0.5 rounded-[8px] bg-[var(--c2)] border border-[var(--line)]"
              role="group"
              aria-label="Filter summary currency"
            >
              {availableCurrencies.map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={selectedSummaryCurrency === code}
                  onClick={() => setSelectedSummaryCurrency(code)}
                  className={`px-2.5 h-[30px] text-[12px] rounded-[6px] transition-colors cursor-pointer ${
                    selectedSummaryCurrency === code
                      ? 'bg-[var(--card)] text-[var(--ink)] font-medium border border-[var(--line)]'
                      : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => openUpiQrGenerator()}
            className="ig-btn-secondary flex-1 sm:flex-initial"
          >
            <QrCode className="w-3.5 h-3.5 text-[var(--pri)]" /> UPI QR
          </button>
          <button
            type="button"
            disabled={clients.length === 0}
            onClick={() => openNew('standalone')}
            className="ig-btn-secondary flex-1 sm:flex-initial"
          >
            <Receipt className="w-3.5 h-3.5 text-[var(--mute)]" /> Create receipt
          </button>
          <button
            type="button"
            disabled={collectibleInvoices.length === 0 && clients.length === 0}
            onClick={() => openNew('invoice')}
            className="ig-btn-primary flex-1 sm:flex-initial"
          >
            <Plus className="w-4 h-4" /> Record payment
          </button>
        </div>
      </div>

      {/* 3 KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="ig-card ig-kpi-accent p-5 sm:p-6 min-w-0">
          <div className="flex items-center justify-between gap-2 ig-kpi-muted">
            <span className="text-[12px] font-medium truncate">Total received</span>
            <span className="ig-kpi-delta px-2 py-0.5 rounded-[6px] text-[11px] font-semibold font-inter-num shrink-0">
              {receivedSummary.currency}
            </span>
          </div>
          <b className="block font-inter-num font-bold text-[26px] xl:text-[30px] leading-[1.15] tracking-[-0.025em] mt-3 mb-1.5 whitespace-nowrap">
            <AnimatedNumber
              value={receivedSummary.total}
              format={(val) => formatMoney(val, receivedSummary.currency)}
            />
          </b>
          <span className="text-xs ig-kpi-muted font-inter-num">
            {receivedSummary.count} {receivedSummary.count === 1 ? 'payment' : 'payments'}
            {receivedSummary.otherCount > 0 ? ` · ${receivedSummary.otherCount} in other currencies` : ''}
          </span>
        </div>

        <div className="ig-card p-5 sm:p-6 min-w-0">
          <span className="block text-[12px] font-medium text-[var(--mute)] truncate">
            Average payment
          </span>
          <b className="block font-inter-num font-bold text-[26px] xl:text-[30px] leading-[1.15] tracking-[-0.025em] mt-3 mb-1.5 text-[var(--ink)] whitespace-nowrap">
            <AnimatedNumber
              value={receivedSummary.avg}
              format={(val) => formatMoney(val, receivedSummary.currency)}
            />
          </b>
          <span className="text-xs text-[var(--mute)]">Per {receivedSummary.currency} payment</span>
        </div>

        <div className="ig-card p-5 sm:p-6 min-w-0">
          <span className="block text-[12px] font-medium text-[var(--mute)] truncate">
            Outstanding ({awaitingStats.currency})
          </span>
          <b className="block font-inter-num font-bold text-[26px] xl:text-[30px] leading-[1.15] tracking-[-0.025em] mt-3 mb-1.5 text-[var(--ink)] whitespace-nowrap">
            <AnimatedNumber
              value={awaitingStats.total}
              format={(val) => formatMoney(val, awaitingStats.currency)}
            />
          </b>
          <span className="text-xs text-[var(--mute)] font-inter-num">
            {awaitingStats.count} {awaitingStats.count === 1 ? 'open invoice' : 'open invoices'}
            {awaitingStats.otherCount > 0 ? ` · ${awaitingStats.otherCount} in other currencies` : ''}
          </span>
        </div>
      </div>

      {/* Main 2:1 Grid: Received Table + By Method Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 ig-card p-5 sm:p-6 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 className="ig-section-title">Received</h3>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-[var(--mute)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search payments"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search receipt, client..."
                  className="w-full h-[38px] pl-8 pr-3 text-xs rounded-[10px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)] focus:bg-[var(--card)]"
                />
              </div>
              <select
                aria-label="Filter by payment method"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="h-[38px] px-3 text-xs font-medium rounded-[10px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]"
              >
                <option value="ALL">All Methods</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={search.trim() || methodFilter !== 'ALL' ? 'No payments match your filters' : 'No payments recorded'}
              description={
                search.trim() || methodFilter !== 'ALL'
                  ? 'Clear your search or method filter to view recorded payments.'
                  : 'Record payments against issued invoices or create standalone client payment receipts.'
              }
              actionLabel={
                search.trim() || methodFilter !== 'ALL'
                  ? 'Clear filters'
                  : clients.length > 0
                    ? 'Create receipt'
                    : undefined
              }
              onAction={() => {
                if (search.trim() || methodFilter !== 'ALL') {
                  setSearch('');
                  setMethodFilter('ALL');
                } else if (clients.length > 0) {
                  openNew('standalone');
                }
              }}
              icon={<CreditCard className="w-8 h-8" />}
            />
          ) : (
            <>
              {/* Mobile & Tablet Payments Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
                {filtered.map((pay) => {
                  const rcptNum = getPaymentReceiptNumber(pay);
                  const linkedInv = pay.invoiceId
                    ? invoices.find((i) => i.id === pay.invoiceId)
                    : undefined;
                  const linkedCli = clients.find((c) => c.id === pay.clientId);
                  const displayClient =
                    (linkedInv ? formatClientPrimaryLabel(linkedInv.clientSnapshot, '') : '') ||
                    (linkedCli ? formatClientPrimaryLabel(linkedCli, '') : '') ||
                    pay.clientName ||
                    'Client';
                  return (
                    <div
                      key={pay.id}
                      className="p-3.5 sm:p-4 rounded-[14px] border border-[var(--line)] bg-[var(--c2)]/35 space-y-2.5 flex flex-col justify-between min-w-0"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <ClientAvatar name={displayClient} />
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-[var(--ink)] truncate">
                                {displayClient}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-[var(--mute)]">
                                <button
                                  type="button"
                                  onClick={() => setReceiptPayment(pay)}
                                  className="font-inter-num font-medium text-[var(--pri)] hover:underline"
                                >
                                  {rcptNum}
                                </button>
                                <span>· {pay.method}</span>
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-inter-num text-[13px] font-medium text-[var(--ok)]">
                              +{formatMoney(pay.amount, pay.currency)}
                            </p>
                            <p className="text-[11px] font-inter-num text-[var(--mute)] mt-0.5">
                              {formatDisplayDate(pay.paymentDate)}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--mute)]">
                          {pay.invoiceId ? (
                            onNavigate ? (
                              <button
                                type="button"
                                onClick={() => onNavigate({ page: 'invoices', invoiceId: pay.invoiceId })}
                                className="font-inter-num font-medium text-[var(--pri)] hover:underline"
                              >
                                {pay.invoiceNumber || pay.invoiceId}
                              </button>
                            ) : (
                              <span className="font-inter-num font-medium text-[var(--pri)]">
                                {pay.invoiceNumber || pay.invoiceId}
                              </span>
                            )
                          ) : (
                            <span>Standalone Receipt</span>
                          )}
                          <StatusBadge status="Received" />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setReceiptPayment(pay)}
                          className="ig-btn-secondary !min-h-[32px] !px-2.5 !text-xs !text-[var(--ok)]"
                        >
                          <Receipt className="w-3.5 h-3.5" /> Receipt
                        </button>
                        <button
                          type="button"
                          disabled={pdfBusyId === pay.id}
                          onClick={() => void handleReceiptPdfDownload(pay)}
                          className="ig-btn-secondary !min-h-[32px] !px-2.5 !text-xs"
                        >
                          {pdfBusyId === pay.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />} PDF
                        </button>
                        <button
                          type="button"
                          disabled={linkedInv?.status === 'Cancelled'}
                          title={
                            linkedInv?.status === 'Cancelled'
                              ? 'Cancelled invoice payments cannot be edited'
                              : 'Edit payment'
                          }
                          onClick={() => openEdit(pay)}
                          className="ig-btn-secondary !min-h-[32px] !px-2.5 !text-xs"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={linkedInv?.status === 'Cancelled'}
                          title={
                            linkedInv?.status === 'Cancelled'
                              ? 'Cancelled invoice payments cannot be deleted'
                              : 'Delete payment'
                          }
                          aria-label={`Delete payment ${rcptNum}`}
                          onClick={() => setDeleteTarget(pay)}
                          className="ig-btn-secondary !min-h-[32px] !px-2.5 !text-xs !text-[var(--bad)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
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
                      <th className="px-3 pb-3 font-medium">Client</th>
                      <th className="px-3 pb-3 font-medium">Receipt / Invoice</th>
                      <th className="px-3 pb-3 font-medium">Method</th>
                      <th className="px-3 pb-3 font-medium">Date</th>
                      <th className="px-3 pb-3 font-medium text-right">Amount</th>
                      <th className="px-3 pb-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((pay) => {
                      const rcptNum = getPaymentReceiptNumber(pay);
                      const linkedInv = pay.invoiceId
                        ? invoices.find((i) => i.id === pay.invoiceId)
                        : undefined;
                      const linkedCli = clients.find((c) => c.id === pay.clientId);
                      const displayClient =
                        (linkedInv ? formatClientPrimaryLabel(linkedInv.clientSnapshot, '') : '') ||
                        (linkedCli ? formatClientPrimaryLabel(linkedCli, '') : '') ||
                        pay.clientName ||
                        'Client';

                      return (
                        <tr
                          key={pay.id}
                          onClick={() => setReceiptPayment(pay)}
                          className="border-t border-[var(--line)] hover:bg-[color-mix(in_srgb,var(--c2)_75%,transparent)] cursor-pointer transition-colors"
                        >
                          <td className="px-3 py-3.5 text-[13px] font-medium text-[var(--ink)] whitespace-nowrap">
                            {displayClient}
                          </td>
                          <td className="px-3 py-3.5 text-[13px] whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span className="font-inter-num font-semibold text-[var(--ink)]">
                                {rcptNum}
                              </span>
                              {pay.invoiceId ? (
                                onNavigate ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onNavigate({ page: 'invoices', invoiceId: pay.invoiceId });
                                    }}
                                    className="font-inter-num text-xs text-[var(--pri)] hover:underline"
                                  >
                                    {pay.invoiceNumber || pay.invoiceId}
                                  </button>
                                ) : (
                                  <span className="font-inter-num text-xs text-[var(--pri)]">
                                    {pay.invoiceNumber || pay.invoiceId}
                                  </span>
                                )
                              ) : (
                                <span className="text-xs text-[var(--mute)]">Standalone</span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 text-[13px] text-[var(--mute)] whitespace-nowrap">
                            <span>{pay.method}</span>
                            {pay.referenceNumber && (
                              <span className="ml-1.5 text-[11px] font-inter-num opacity-75">
                                · {pay.referenceNumber}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3.5 font-inter-num text-[13px] text-[var(--mute)] whitespace-nowrap">
                            {formatDisplayDate(pay.paymentDate)}
                          </td>
                          <td className="px-3 py-3.5 text-right font-inter-num text-[13px] font-medium text-[var(--ok)] whitespace-nowrap">
                            +{formatMoney(pay.amount, pay.currency)}
                          </td>
                          <td
                            className="px-3 py-3.5 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="View Receipt"
                                aria-label={`View receipt ${rcptNum}`}
                                onClick={() => setReceiptPayment(pay)}
                                className="p-1.5 rounded-full text-[var(--ok)] hover:bg-[var(--c2)] transition-colors"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={pdfBusyId === pay.id}
                                title="Download Receipt PDF"
                                aria-label={`Download receipt PDF ${rcptNum}`}
                                onClick={() => void handleReceiptPdfDownload(pay)}
                                className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--pri)] hover:bg-[var(--c2)] disabled:opacity-50 transition-colors"
                              >
                                {pdfBusyId === pay.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                disabled={linkedInv?.status === 'Cancelled'}
                                title={
                                  linkedInv?.status === 'Cancelled'
                                    ? 'Cancelled invoice payments cannot be edited'
                                    : 'Edit Payment'
                                }
                                aria-label={`Edit payment ${pay.id}`}
                                onClick={() => openEdit(pay)}
                                className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors disabled:opacity-40 disabled:pointer-events-none"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={linkedInv?.status === 'Cancelled'}
                                title={
                                  linkedInv?.status === 'Cancelled'
                                    ? 'Cancelled invoice payments cannot be deleted'
                                    : 'Delete Payment'
                                }
                                aria-label={`Delete payment ${rcptNum}`}
                                onClick={() => setDeleteTarget(pay)}
                                className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[var(--c2)] transition-colors disabled:opacity-40 disabled:pointer-events-none"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Right Card: By Method Interactive Recharts Donut */}
        <div className="lg:col-span-4 ig-card p-5 sm:p-6 min-w-0 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="ig-section-title">By method</h3>
              <p className="text-[12px] text-[var(--mute)] mt-0.5">Payment channel split</p>
            </div>
            <span className="text-xs font-inter-num font-medium text-[var(--mute)] px-2 py-0.5 rounded-[6px] bg-[var(--c2)]">
              {receivedSummary.currency}
            </span>
          </div>

          {methodSegments.length === 0 ? (
            <p className="text-xs text-[var(--mute)] py-12 text-center">
              Record payments to break down totals by payment method.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="relative w-full h-[190px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={methodSegments}
                      dataKey="value"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={78}
                      paddingAngle={3}
                      cornerRadius={5}
                      stroke="none"
                      animationDuration={620}
                    >
                      {methodSegments.map((seg) => (
                        <Cell key={seg.label} fill={seg.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const seg = payload[0].payload as DonutSegment;
                        return (
                          <div className="rounded-[10px] bg-[#20242C] text-[#F4F6FA] border border-[#3A414D] px-3 py-1.5 text-xs shadow-lg font-inter-num">
                            <span className="text-[#94A3B8] mr-2">{seg.label}</span>
                            <strong>{seg.displayValue}</strong>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-inter-num text-[20px] font-bold text-[var(--ink)] leading-none">
                    {receivedSummary.count}
                  </span>
                  <span className="text-[11px] text-[var(--mute)] mt-1">
                    {receivedSummary.count === 1 ? 'payment' : 'payments'}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-[var(--line)]">
                {methodSegments.map((seg) => {
                  const pct = receivedSummary.total > 0 ? (seg.value / receivedSummary.total) * 100 : 0;
                  return (
                    <div key={seg.label} className="space-y-1">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="inline-flex items-center gap-2 text-[var(--ink)] font-medium truncate">
                          <i
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: seg.color }}
                          />
                          {seg.label}
                        </span>
                        <span className="font-inter-num text-[var(--ink)] font-semibold whitespace-nowrap">
                          {seg.displayValue}
                        </span>
                      </div>
                      <div className="h-[5px] rounded-full bg-[var(--c2)] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-[width] duration-500 ease-out"
                          style={{ width: `${pct}%`, backgroundColor: seg.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Record / Edit Payment Modal */}
      {modalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4 font-sans"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-modal-title"
          >
            <form
              onSubmit={handleSave}
              className="my-auto w-full max-w-md bg-[var(--card)] border border-[var(--line)] rounded-[20px] p-5 sm:p-6 shadow-[var(--sh)] space-y-4 text-[var(--ink)]"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="payment-modal-title" className="font-display text-lg font-semibold">
                  {editingPay
                    ? 'Edit payment'
                    : receiptMode === 'standalone'
                      ? 'Create payment receipt'
                      : 'Record payment'}
                </h2>
                <button
                  type="button"
                  disabled={busy}
                  aria-label="Close payment modal"
                  onClick={requestClosePaymentModal}
                  className="w-8 h-8 grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors shrink-0 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {formError && (
                <p
                  role="alert"
                  className="text-xs rounded-[10px] border border-[var(--bad)]/35 bg-[var(--bad)]/10 text-[var(--bad)] px-3 py-2"
                >
                  {formError}
                </p>
              )}

              {!editingPay && (
                <div
                  className="grid grid-cols-2 p-0.5 rounded-[8px] bg-[var(--c2)] border border-[var(--line)]"
                  role="group"
                  aria-label="Payment receipt mode"
                >
                  <button
                    type="button"
                    disabled={collectibleInvoices.length === 0}
                    onClick={() => {
                      setReceiptMode('invoice');
                      const inv =
                        invoices.find((i) => i.id === selectedInvoiceId) || collectibleInvoices[0];
                      if (inv) {
                        setSelectedInvoiceId(inv.id);
                        setAmount(String(inv.outstandingBalance));
                      }
                    }}
                    className={`py-1.5 text-xs font-medium rounded-[6px] transition-colors disabled:opacity-45 cursor-pointer ${
                      receiptMode === 'invoice'
                        ? 'bg-[var(--card)] text-[var(--ink)] border border-[var(--line)]'
                        : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
                    }`}
                  >
                    Against Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptMode('standalone')}
                    className={`py-1.5 text-xs font-medium rounded-[6px] transition-colors cursor-pointer ${
                      receiptMode === 'standalone'
                        ? 'bg-[var(--card)] text-[var(--ink)] border border-[var(--line)]'
                        : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
                    }`}
                  >
                    Standalone Receipt
                  </button>
                </div>
              )}

              {!editingPay && receiptMode === 'invoice' && (
                <div>
                  <label htmlFor="p-inv" className={labelCls}>
                    Invoice *
                  </label>
                  <select
                    id="p-inv"
                    required
                    value={selectedInvoiceId}
                    onChange={(e) => {
                      setSelectedInvoiceId(e.target.value);
                      const inv = invoices.find((i) => i.id === e.target.value);
                      if (inv) setAmount(String(inv.outstandingBalance));
                    }}
                    className={`${inputCls} font-inter-num`}
                  >
                    {collectibleInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} ·{' '}
                        {formatClientPrimaryLabel(inv.clientSnapshot)} (Due:{' '}
                        {formatMoney(inv.outstandingBalance, inv.currency)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!editingPay && receiptMode === 'standalone' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="p-cli" className={labelCls}>
                      Received From Client *
                    </label>
                    <select
                      id="p-cli"
                      required
                      value={selectedClientId}
                      onChange={(e) => setSelectedClientId(e.target.value)}
                      className={inputCls}
                    >
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {formatClientSelectLabel(c)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="p-cur" className={labelCls}>
                      Currency
                    </label>
                    <select
                      id="p-cur"
                      value={standaloneCurrency}
                      onChange={(e) => setStandaloneCurrency(e.target.value as CurrencyCode)}
                      className={inputCls}
                    >
                      {CURRENCY_LIST.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {activeTargetInv && !editingPay && receiptMode === 'invoice' && (
                <p className="text-xs font-medium text-[var(--pri)] font-inter-num">
                  Balance due:{' '}
                  <span className="font-semibold">
                    {formatMoney(
                      activeTargetInv.outstandingBalance,
                      activeTargetInv.currency
                    )}
                  </span>
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="p-amt" className={labelCls}>
                    Amount *
                  </label>
                  <input
                    id="p-amt"
                    type="number"
                    required
                    min="0.01"
                    max={!editingPay && receiptMode === 'invoice' && activeTargetInv ? activeTargetInv.outstandingBalance : undefined}
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className={`${inputCls} font-inter-num font-semibold`}
                  />
                </div>
                <div>
                  <label htmlFor="p-date" className={labelCls}>
                    Payment Date *
                  </label>
                  <input
                    id="p-date"
                    type="date"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="p-method" className={labelCls}>
                    Method
                  </label>
                  <select
                    id="p-method"
                    value={method}
                    onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                    className={inputCls}
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="p-ref" className={labelCls}>
                    Reference #
                  </label>
                  <input
                    id="p-ref"
                    value={referenceNumber}
                    onChange={(e) => setReferenceNumber(e.target.value)}
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="p-notes" className={labelCls}>
                  Notes
                </label>
                <textarea
                  id="p-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={inputCls}
                />
              </div>

              {!editingPay && (
                <label className="inline-flex items-center gap-2 text-xs text-[var(--mute)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={openReceiptAfterSave}
                    onChange={(e) => setOpenReceiptAfterSave(e.target.checked)}
                    className="rounded accent-[var(--pri)]"
                  />
                  Open payment receipt preview after saving
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={requestClosePaymentModal}
                  className="ig-btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="ig-btn-primary"
                >
                  {busy && <InlineSpinner />}
                  {busy
                    ? 'Saving...'
                    : editingPay
                      ? 'Save Changes'
                      : receiptMode === 'standalone'
                        ? 'Issue Receipt'
                        : 'Confirm Payment'}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      <PaymentReceiptModal
        payment={receiptPayment}
        businessProfile={businessProfile}
        invoice={
          receiptPayment?.invoiceId
            ? invoices.find((i) => i.id === receiptPayment.invoiceId)
            : undefined
        }
        client={
          receiptPayment
            ? clients.find((c) => c.id === receiptPayment.clientId)
            : undefined
        }
        colorTheme={settings.defaultColorTheme}
        onClose={() => setReceiptPayment(null)}
      />

      <UpiPendingRequestsCard
        onOpenRequestInGenerator={(req) => openUpiQrGenerator(req.invoiceId || undefined, req)}
      />

      <UpiQrGeneratorModal
        open={upiModalOpen}
        onClose={() => {
          setUpiModalOpen(false);
          setUpiModalInvoiceId(undefined);
          setUpiModalRequest(null);
        }}
        initialInvoiceId={upiModalInvoiceId}
        initialRequest={upiModalRequest}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteTarget
            ? `Delete payment ${getPaymentReceiptNumber(deleteTarget)}?`
            : 'Delete payment?'
        }
        description={
          deleteTarget?.invoiceNumber
            ? `This permanently removes this payment and its linked ledger entry, and recalculates the balance due on ${deleteTarget.invoiceNumber}.`
            : 'This permanently removes this standalone payment receipt and its linked ledger entry.'
        }
        confirmLabel="Delete Payment"
        destructive
        busy={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={async () => {
          if (!deleteTarget || deleting) return;
          setDeleting(true);
          try {
            await deletePayment(deleteTarget.id);
            if (receiptPayment?.id === deleteTarget.id) {
              setReceiptPayment(null);
            }
            setDeleteTarget(null);
          } catch (err) {
            pushToast({
              title: 'Could not delete payment',
              description: extractReadableError(err, 'Please try again.'),
              variant: 'error',
            });
          } finally {
            setDeleting(false);
          }
        }}
      />
      <ConfirmDialog
        open={confirmDiscardOpen}
        title="Discard unsaved payment details?"
        description="You have unsaved changes in this payment form. Closing now will discard them."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        destructive
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          setModalOpen(false);
        }}
      />
    </div>
  );
};
