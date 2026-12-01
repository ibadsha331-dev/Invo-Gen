import React, { useEffect, useMemo, useState } from 'react';
import { CreditCard, Edit3, Plus, Search } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { getEffectiveInvoiceStatus } from '../../lib/finance';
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
  const { payments, invoices, settings, recordPayment, editPayment } = useAppData();

  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(initialOpenRecord);
  useEffect(() => {
    if (initialOpenRecord) {
      setEditingPay(null);
      setModalOpen(true);
    }
  }, [initialOpenRecord]);
  const [editingPay, setEditingPay] = useState<Payment | null>(null);

  const collectibleInvoices = useMemo(
    () =>
      invoices.filter((inv) => {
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

  const [selectedInvoiceId, setSelectedInvoiceId] = useState(
    () => collectibleInvoices[0]?.id || ''
  );
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const openNew = () => {
    setEditingPay(null);
    const first = collectibleInvoices[0];
    setSelectedInvoiceId(first?.id || '');
    setAmount(first ? String(first.outstandingBalance) : '');
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setMethod(first?.currency === 'INR' ? 'UPI' : 'Bank Transfer');
    setReferenceNumber('');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (pay: Payment) => {
    setEditingPay(pay);
    setSelectedInvoiceId(pay.invoiceId);
    setAmount(String(pay.amount));
    setPaymentDate(pay.paymentDate);
    setMethod(pay.method);
    setReferenceNumber(pay.referenceNumber || '');
    setNotes(pay.notes || '');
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
      } else {
        const inv = invoices.find((i) => i.id === selectedInvoiceId);
        if (!inv) return;
        await recordPayment({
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
      }
      setModalOpen(false);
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
            Payments
          </h1>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            Money received against invoices
          </p>
        </div>

        <button
          type="button"
          disabled={collectibleInvoices.length === 0}
          onClick={openNew}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors shadow-xs"
        >
          <Plus className="w-4 h-4" /> Record payment
        </button>
      </div>

      {/* 2 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl px-5 py-4">
          <p className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            {receivedMonthStats.isCurrentMonth ? 'Received this month' : `Received (${receivedMonthStats.monthLabel})`}
          </p>
          <p className="mt-2 font-inter-num text-[26px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-none">
            {formatMoney(receivedMonthStats.total, receivedMonthStats.currency)}
          </p>
          <p className="mt-2 text-[11px] font-medium text-[#1D8A4E] dark:text-emerald-400 font-inter-num">
            {receivedMonthStats.count} {receivedMonthStats.count === 1 ? 'payment' : 'payments'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl px-5 py-4">
          <p className="text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
            Awaiting
          </p>
          <p className="mt-2 font-inter-num text-[26px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-none">
            {formatMoney(awaitingStats.total, awaitingStats.currency)}
          </p>
          <p className="mt-2 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] font-inter-num">
            {awaitingStats.totalAllCount} {awaitingStats.totalAllCount === 1 ? 'invoice' : 'invoices'}
          </p>
        </div>
      </div>

      {/* Search & Method Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-sm">
          <Search className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-2.5" />
          <input
            type="search"
            aria-label="Search payments"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice, client, or reference..."
            className="w-full pl-9 pr-3 py-2 text-xs font-normal rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
          />
        </div>
        <select
          aria-label="Filter by payment method"
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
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
          description="Record full or partial payments against issued invoices to automatically reconcile balances."
          actionLabel={collectibleInvoices.length > 0 ? 'Record payment' : undefined}
          onAction={collectibleInvoices.length > 0 ? openNew : undefined}
          icon={<CreditCard className="w-8 h-8" />}
        />
      ) : (
        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm font-sans">
              <thead>
                <tr className="border-b border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F4F7FA] dark:bg-[#16202C] text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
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
                {filtered.map((pay) => (
                  <tr
                    key={pay.id}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]/60 transition-colors"
                  >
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
                      {onNavigate ? (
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
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[13px] font-medium text-[#111827] dark:text-[#F3F6FA]">
                      {pay.clientName || 'Client'}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status="Received" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        aria-label={`Edit payment ${pay.id}`}
                        onClick={() => openEdit(pay)}
                        className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-[#2B82C9] dark:hover:text-[#60A5FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 font-sans"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-modal-title"
          >
            <form
              onSubmit={handleSave}
              className="my-auto w-full max-w-md bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-6 shadow-xl space-y-4 text-[#111827] dark:text-[#F3F6FA]"
            >
            <h2 id="payment-modal-title" className="text-base font-semibold">
              {editingPay ? 'Edit Payment' : 'Record Payment'}
            </h2>

            {!editingPay && (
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

            {activeTargetInv && !editingPay && (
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

            <div className="grid grid-cols-2 gap-3">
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

            <div className="grid grid-cols-2 gap-3">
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

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {busy && <InlineSpinner />}
                {busy ? 'Saving...' : editingPay ? 'Save Changes' : 'Confirm Payment'}
              </button>
            </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

