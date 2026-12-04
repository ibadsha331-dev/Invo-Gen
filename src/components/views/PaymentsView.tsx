import React, { useEffect, useMemo, useState } from 'react';
import { CreditCard, Download, Edit3, Plus, Receipt, Search } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCY_LIST, formatMoney } from '../../lib/currencies';
import {
  getEffectiveInvoiceStatus,
  getPaymentReceiptNumber,
  isQuoteDocument,
} from '../../lib/finance';
import { generatePaymentReceiptPdf } from '../../lib/pdfGenerator';
import { PaymentReceiptModal } from '../invoices/PaymentReceiptModal';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { EmptyState, ModalPortal, StatusBadge } from '../ui/SharedUi';
import type { WorkspaceNavTarget } from './DashboardView';
import type { CurrencyCode, Payment, PaymentMethod } from '../../types/models';

const PAYMENT_METHODS: PaymentMethod[] = [
  'UPI',
  'Bank Transfer',
  'Cash',
  'PayPal',
  'Stripe',
  'Wise',
  'Other',
];

function formatDisplayDate(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const PaymentsView: React.FC<{
  initialOpenRecord?: boolean;
  onNavigate?: (target: WorkspaceNavTarget) => void;
}> = ({ initialOpenRecord = false, onNavigate }) => {
  const { businessProfile, clients, payments, invoices, settings, recordPayment, editPayment } =
    useAppData();

  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(initialOpenRecord);
  const [editingPay, setEditingPay] = useState<Payment | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);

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
  const [paymentDate, setPaymentDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [openReceiptAfterSave, setOpenReceiptAfterSave] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialOpenRecord) {
      setEditingPay(null);
      setReceiptMode(collectibleInvoices.length > 0 ? 'invoice' : 'standalone');
      setModalOpen(true);
    }
  }, [initialOpenRecord, collectibleInvoices.length]);

  const openNew = (mode: 'invoice' | 'standalone' = 'invoice') => {
    setEditingPay(null);
    const effectiveMode =
      mode === 'invoice' && collectibleInvoices.length === 0 ? 'standalone' : mode;
    setReceiptMode(effectiveMode);
    const first = collectibleInvoices[0];
    setSelectedInvoiceId(first?.id || '');
    setSelectedClientId(activeClients[0]?.id || clients[0]?.id || '');
    setStandaloneCurrency(settings.defaultCurrency);
    setAmount(effectiveMode === 'invoice' && first ? String(first.outstandingBalance) : '');
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setMethod(
      effectiveMode === 'invoice'
        ? first?.currency === 'INR'
          ? 'UPI'
          : 'Bank Transfer'
        : settings.defaultCurrency === 'INR'
          ? 'UPI'
          : 'Bank Transfer'
    );
    setReferenceNumber('');
    setNotes('');
    setOpenReceiptAfterSave(effectiveMode === 'standalone');
    setModalOpen(true);
  };

  const openEdit = (pay: Payment) => {
    setEditingPay(pay);
    setReceiptMode(pay.invoiceId ? 'invoice' : 'standalone');
    setSelectedInvoiceId(pay.invoiceId || '');
    setSelectedClientId(pay.clientId);
    setStandaloneCurrency(pay.currency);
    setAmount(String(pay.amount));
    setPaymentDate(pay.paymentDate);
    setMethod(pay.method);
    setReferenceNumber(pay.referenceNumber || '');
    setNotes(pay.notes || '');
    setOpenReceiptAfterSave(false);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingPay) {
        await editPayment(editingPay.id, {
          amount: Number(amount),
          paymentDate,
          method,
          referenceNumber,
          notes,
        });
        setModalOpen(false);
      } else if (receiptMode === 'invoice') {
        const inv = invoices.find((i) => i.id === selectedInvoiceId);
        if (!inv) return;
        const created = await recordPayment({
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          clientId: inv.clientId,
          clientName: inv.clientSnapshot.company || inv.clientSnapshot.name,
          amount: Number(amount),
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
        if (!cli) return;
        const created = await recordPayment({
          invoiceId: '',
          invoiceNumber: '',
          clientId: cli.id,
          clientName: cli.company || cli.name,
          amount: Number(amount),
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
    } catch {
      // Toast notifies error
    } finally {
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

  const receivedMonthStats = useMemo(() => {
    const primaryPayments = payments.filter((p) => p.currency === primaryCurrency);
    const activeSet = primaryPayments.length > 0 ? primaryPayments : payments;
    const currency: CurrencyCode = activeSet[0]?.currency || primaryCurrency;
    const currentMonth = new Date().toISOString().slice(0, 7);
    const hasCurrentMonth = activeSet.some((p) => (p.paymentDate || '').startsWith(currentMonth));
    const latestMonth =
      activeSet
        .map((p) => (p.paymentDate || '').slice(0, 7))
        .filter(Boolean)
        .sort()
        .pop() || currentMonth;
    const targetMonth = hasCurrentMonth ? currentMonth : latestMonth;
    const matching = activeSet.filter((p) => (p.paymentDate || '').startsWith(targetMonth));
    const total = matching.reduce((sum, p) => sum + p.amount, 0);
    return {
      total,
      count: matching.length,
      currency,
      isCurrentMonth: hasCurrentMonth,
      monthLabel: targetMonth,
    };
  }, [payments, primaryCurrency]);

  const awaitingStats = useMemo(() => {
    const primaryPending = collectibleInvoices.filter((i) => i.currency === primaryCurrency);
    const activeList = primaryPending.length > 0 ? primaryPending : collectibleInvoices;
    const currency: CurrencyCode = activeList[0]?.currency || primaryCurrency;
    const total = activeList.reduce((sum, i) => sum + i.outstandingBalance, 0);
    return {
      total,
      count: activeList.length,
      currency,
      totalAllCount: collectibleInvoices.length,
    };
  }, [collectibleInvoices, primaryCurrency]);

  const activeTargetInv = invoices.find((i) => i.id === selectedInvoiceId);

  const inputCls =
    'w-full px-3 py-2 text-sm font-sans font-normal rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]';
  const labelCls = 'block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1';

  return (
    <div className="space-y-6 font-sans">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight">
            Payments & Receipts
          </h1>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            Track received payments and issue A4 payment receipts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            disabled={clients.length === 0}
            onClick={() => openNew('standalone')}
            className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Receipt className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#6FB7EE]" /> Create receipt
          </button>
          <button
            type="button"
            disabled={collectibleInvoices.length === 0 && clients.length === 0}
            onClick={() => openNew('invoice')}
            className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors shadow-xs whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Record payment
          </button>
        </div>
      </div>

      {/* 2 KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl px-3.5 py-3.5 sm:px-5 sm:py-4 min-w-0">
          <p className="text-[11px] sm:text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8] truncate">
            {receivedMonthStats.isCurrentMonth ? 'Received this month' : `Received (${receivedMonthStats.monthLabel})`}
          </p>
          <p className="mt-2 font-inter-num text-[19px] sm:text-[26px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight break-words">
            {formatMoney(receivedMonthStats.total, receivedMonthStats.currency)}
          </p>
          <p className="mt-1.5 sm:mt-2 text-[11px] font-medium text-[#1D8A4E] dark:text-emerald-400 font-inter-num">
            {receivedMonthStats.count} {receivedMonthStats.count === 1 ? 'payment' : 'payments'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl px-3.5 py-3.5 sm:px-5 sm:py-4 min-w-0">
          <p className="text-[11px] sm:text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Awaiting
          </p>
          <p className="mt-2 font-inter-num text-[19px] sm:text-[26px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight break-words">
            {formatMoney(awaitingStats.total, awaitingStats.currency)}
          </p>
          <p className="mt-1.5 sm:mt-2 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] font-inter-num">
            {awaitingStats.totalAllCount} {awaitingStats.totalAllCount === 1 ? 'invoice' : 'invoices'}
          </p>
        </div>
      </div>

      {/* Search & Method Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-sm">
          <Search className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-2.5" />
          <input
            type="search"
            aria-label="Search payments"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search receipt, invoice, client, or reference..."
            className="w-full pl-9 pr-3 py-2 text-xs font-normal rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
          />
        </div>
        <select
          aria-label="Filter by payment method"
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="w-full sm:w-auto px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
        >
          <option value="ALL">All Methods</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No payments recorded"
          description="Record payments against issued invoices or create standalone client payment receipts."
          actionLabel={clients.length > 0 ? 'Create receipt' : undefined}
          onAction={clients.length > 0 ? () => openNew('standalone') : undefined}
          icon={<CreditCard className="w-8 h-8" />}
        />
      ) : (
        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl overflow-hidden">
          {/* Mobile Payments Cards */}
          <div className="md:hidden divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
            {filtered.map((pay) => {
              const rcptNum = getPaymentReceiptNumber(pay);
              const linkedInv = pay.invoiceId
                ? invoices.find((i) => i.id === pay.invoiceId)
                : undefined;
              const linkedCli = clients.find((c) => c.id === pay.clientId);
              return (
                <div key={pay.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setReceiptPayment(pay)}
                          className="font-inter-num text-sm font-semibold text-[#111827] dark:text-[#F3F6FA] hover:text-[#2B82C9]"
                        >
                          {rcptNum}
                        </button>
                        <StatusBadge status="Received" />
                      </div>
                      <p className="text-xs font-medium text-[#111827] dark:text-[#F3F6FA] mt-1 truncate">
                        {pay.clientName || 'Client'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-inter-num text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
                        {formatMoney(pay.amount, pay.currency)}
                      </p>
                      <p className="text-[11px] font-inter-num text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {formatDisplayDate(pay.paymentDate)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    <span>
                      {pay.method}
                      {pay.referenceNumber ? ` · ${pay.referenceNumber}` : ''}
                    </span>
                    {pay.invoiceId ? (
                      onNavigate ? (
                        <button
                          type="button"
                          onClick={() => onNavigate({ page: 'invoices', invoiceId: pay.invoiceId })}
                          className="font-inter-num font-medium text-[#2B82C9] dark:text-[#60A5FA] hover:underline"
                        >
                          Invoice {pay.invoiceNumber || pay.invoiceId}
                        </button>
                      ) : (
                        <span className="font-inter-num font-medium text-[#2B82C9] dark:text-[#60A5FA]">
                          Invoice {pay.invoiceNumber || pay.invoiceId}
                        </span>
                      )
                    ) : (
                      <span>Standalone Receipt</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E5EAF0]/70 dark:border-[#1F2A37]/70">
                    <button
                      type="button"
                      onClick={() => setReceiptPayment(pay)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] text-[#1D8A4E] dark:text-emerald-400 hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5"
                    >
                      <Receipt className="w-3.5 h-3.5" /> Receipt
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void generatePaymentReceiptPdf({
                          payment: pay,
                          businessProfile,
                          invoice: linkedInv,
                          client: linkedCli,
                          colorTheme: settings.defaultColorTheme,
                        })
                      }
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(pay)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm font-sans">
              <thead>
                <tr className="border-b border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F4F7FA] dark:bg-[#16202C] text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 px-4">Receipt #</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4">Invoice</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                {filtered.map((pay) => {
                  const rcptNum = getPaymentReceiptNumber(pay);
                  const linkedInv = pay.invoiceId
                    ? invoices.find((i) => i.id === pay.invoiceId)
                    : undefined;
                  const linkedCli = clients.find((c) => c.id === pay.clientId);

                  return (
                  <tr
                    key={pay.id}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]/60 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-inter-num text-[13px] font-semibold whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setReceiptPayment(pay)}
                        className="text-[#111827] dark:text-[#F3F6FA] hover:text-[#2B82C9] dark:hover:text-[#6FB7EE]"
                      >
                        {rcptNum}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 font-inter-num text-[13px] text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                      {formatDisplayDate(pay.paymentDate)}
                    </td>
                    <td className="py-3.5 px-4 font-inter-num text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA] whitespace-nowrap">
                      {formatMoney(pay.amount, pay.currency)}
                    </td>
                    <td className="py-3.5 px-4 text-[13px] text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                      <span>{pay.method}</span>
                      {pay.referenceNumber && (
                        <span className="ml-1.5 text-[11px] font-inter-num text-[#94A3B8] dark:text-[#64748B]">
                          · {pay.referenceNumber}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-inter-num text-[13px] whitespace-nowrap">
                      {pay.invoiceId ? (
                        onNavigate ? (
                          <button
                            type="button"
                            onClick={() => onNavigate({ page: 'invoices', invoiceId: pay.invoiceId })}
                            className="font-medium text-[#2B82C9] dark:text-[#60A5FA] hover:underline"
                          >
                            {pay.invoiceNumber || pay.invoiceId}
                          </button>
                        ) : (
                          <span className="font-medium text-[#2B82C9] dark:text-[#60A5FA]">
                            {pay.invoiceNumber || pay.invoiceId}
                          </span>
                        )
                      ) : (
                        <span className="text-xs font-sans text-[#64748B] dark:text-[#94A3B8]">
                          Standalone Receipt
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[13px] font-medium text-[#111827] dark:text-[#F3F6FA]">
                      {pay.clientName || 'Client'}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status="Received" />
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          title="View Receipt"
                          aria-label={`View receipt ${rcptNum}`}
                          onClick={() => setReceiptPayment(pay)}
                          className="p-1.5 rounded-lg text-[#1D8A4E] dark:text-emerald-400 hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Download Receipt PDF"
                          aria-label={`Download receipt PDF ${rcptNum}`}
                          onClick={() =>
                            void generatePaymentReceiptPdf({
                              payment: pay,
                              businessProfile,
                              invoice: linkedInv,
                              client: linkedCli,
                              colorTheme: settings.defaultColorTheme,
                            })
                          }
                          className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-[#2B82C9] dark:hover:text-[#60A5FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Edit Payment"
                          aria-label={`Edit payment ${pay.id}`}
                          onClick={() => openEdit(pay)}
                          className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-[#2B82C9] dark:hover:text-[#60A5FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-4 font-sans"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-modal-title"
          >
            <form
              onSubmit={handleSave}
              className="my-auto w-full max-w-md bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-5 sm:p-6 shadow-xl space-y-4 text-[#111827] dark:text-[#F3F6FA]"
            >
            <h2 id="payment-modal-title" className="text-base font-semibold">
              {editingPay
                ? 'Edit Payment'
                : receiptMode === 'standalone'
                  ? 'Create Payment Receipt'
                  : 'Record Payment'}
            </h2>

            {!editingPay && (
              <div
                className="grid grid-cols-2 p-1 rounded-lg bg-[#F1F5F9] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37]"
                role="group"
                aria-label="Payment receipt mode"
              >
                <button
                  type="button"
                  disabled={collectibleInvoices.length === 0}
                  onClick={() => {
                    setReceiptMode('invoice');
                    const inv = invoices.find((i) => i.id === selectedInvoiceId) || collectibleInvoices[0];
                    if (inv) {
                      setSelectedInvoiceId(inv.id);
                      setAmount(String(inv.outstandingBalance));
                    }
                  }}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors disabled:opacity-45 ${
                    receiptMode === 'invoice'
                      ? 'bg-white dark:bg-[#16202C] text-[#111827] dark:text-[#F3F6FA] shadow-2xs'
                      : 'text-[#64748B] dark:text-[#94A3B8]'
                  }`}
                >
                  Against Invoice
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptMode('standalone')}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                    receiptMode === 'standalone'
                      ? 'bg-white dark:bg-[#16202C] text-[#111827] dark:text-[#F3F6FA] shadow-2xs'
                      : 'text-[#64748B] dark:text-[#94A3B8]'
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
                      {inv.clientSnapshot.company || inv.clientSnapshot.name} (Due:{' '}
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
                        {c.company ? `${c.company} (${c.name})` : c.name}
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
              <p className="text-xs font-medium text-[#2B82C9] dark:text-[#60A5FA] font-inter-num">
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
              <label className="inline-flex items-center gap-2 text-xs text-[#475569] dark:text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={openReceiptAfterSave}
                  onChange={(e) => setOpenReceiptAfterSave(e.target.checked)}
                  className="rounded accent-[#2B82C9]"
                />
                Open payment receipt preview after saving
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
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
    </div>
  );
};

