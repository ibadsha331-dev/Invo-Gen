import React, { useMemo, useState } from 'react';
import { CreditCard, Edit3, Plus, Search } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { getEffectiveInvoiceStatus } from '../../lib/finance';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { EmptyState } from '../ui/SharedUi';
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

export const PaymentsView: React.FC<{ initialOpenRecord?: boolean }> = ({
  initialOpenRecord = false,
}) => {
  const { payments, invoices, recordPayment, editPayment } = useAppData();

  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(initialOpenRecord);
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

  const totalsByCurrency = useMemo(() => {
    const map = new Map<CurrencyCode, number>();
    for (const p of filtered) {
      map.set(p.currency, (map.get(p.currency) || 0) + p.amount);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const activeTargetInv = invoices.find((i) => i.id === selectedInvoiceId);

  const inputCls =
    'w-full px-3 py-2 text-sm font-sans font-normal rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]';
  const labelCls = 'block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1';

  return (
    <div className="space-y-5 font-sans">
      <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#202722] dark:text-[#F3F5F7]">
            Payment History
          </h2>
          <p className="text-xs font-normal text-[#515B54] dark:text-[#B7C0CA] mt-0.5 font-inter-num">
            {filtered.length} recorded {filtered.length === 1 ? 'payment' : 'payments'}
            {totalsByCurrency.length > 0 && (
              <>
                {' · '}
                {totalsByCurrency
                  .map(([code, sum]) => formatMoney(sum, code))
                  .join(' · ')}
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          disabled={collectibleInvoices.length === 0}
          onClick={openNew}
          className="px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
        >
          <Plus className="w-4 h-4" /> Record Payment
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-sm">
          <Search className="w-4 h-4 text-[#707B73] dark:text-[#8793A1] absolute left-3 top-2.5" />
          <input
            type="search"
            aria-label="Search payments"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice, client, or reference..."
            className="w-full pl-9 pr-3 py-2 text-sm font-normal rounded-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]"
          />
        </div>
        <select
          aria-label="Filter by payment method"
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="px-3 py-2 text-xs font-medium rounded-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440]"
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
          actionLabel={collectibleInvoices.length > 0 ? 'Record Payment' : undefined}
          onAction={collectibleInvoices.length > 0 ? openNew : undefined}
          icon={<CreditCard className="w-8 h-8" />}
        />
      ) : (
        <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm font-sans">
              <thead>
                <tr className="border-b border-[#C9D1CA] dark:border-[#293440] bg-[#E8ECE8]/60 dark:bg-[#17212C] text-[11px] font-medium tracking-wider text-[#515B54] dark:text-[#B7C0CA]">
                  <th className="py-3 px-4">DATE</th>
                  <th className="py-3 px-4">INVOICE</th>
                  <th className="py-3 px-4">CLIENT</th>
                  <th className="py-3 px-4">METHOD</th>
                  <th className="py-3 px-4">REFERENCE</th>
                  <th className="py-3 px-4 text-right">AMOUNT</th>
                  <th className="py-3 px-4 text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C9D1CA] dark:divide-[#293440]">
                {filtered.map((pay) => (
                  <tr
                    key={pay.id}
                    className="hover:bg-[#F5F6F3] dark:hover:bg-[#17212C]/50 transition-colors"
                  >
                    <td className="py-3 px-4 font-inter-num text-xs font-normal text-[#515B54] dark:text-[#B7C0CA]">
                      {pay.paymentDate}
                    </td>
                    <td className="py-3 px-4 font-inter-num text-xs font-semibold text-[#416F8D] dark:text-[#83B8D8]">
                      {pay.invoiceNumber || pay.invoiceId}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-[#202722] dark:text-[#F3F5F7]">
                      {pay.clientName || 'Client'}
                    </td>
                    <td className="py-3 px-4 text-xs font-normal text-[#515B54] dark:text-[#B7C0CA]">
                      {pay.method}
                    </td>
                    <td className="py-3 px-4 font-inter-num text-xs font-normal text-[#515B54] dark:text-[#B7C0CA]">
                      {pay.referenceNumber || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-inter-num text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      +{formatMoney(pay.amount, pay.currency)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        aria-label={`Edit payment ${pay.id}`}
                        onClick={() => openEdit(pay)}
                        className="p-1.5 rounded-md text-[#707B73] dark:text-[#8793A1] hover:text-[#416F8D] dark:hover:text-[#83B8D8] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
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
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 font-sans"
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-modal-title"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-6 shadow-xl space-y-4 text-[#202722] dark:text-[#F3F5F7]"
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
              <p className="text-xs font-medium text-[#416F8D] dark:text-[#83B8D8] font-inter-num">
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
                className="px-4 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {busy && <InlineSpinner />}
                {busy ? 'Saving...' : editingPay ? 'Save Changes' : 'Confirm Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
