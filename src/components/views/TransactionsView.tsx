import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Download, Plus, Search, Trash2 } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCY_LIST, formatMoney } from '../../lib/currencies';
import { buildCsv, downloadCsv } from '../../lib/csv';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, ModalPortal } from '../ui/SharedUi';
import type { CurrencyCode, PaymentMethod, TransactionType } from '../../types/models';

const TX_TYPES: TransactionType[] = ['Income', 'Refund', 'Adjustment', 'Manual Entry'];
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

export const TransactionsView: React.FC = () => {
  const { transactions, clients, settings, saveTransaction, deleteTransaction } =
    useAppData();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [type, setType] = useState<TransactionType>('Manual Entry');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(settings.defaultCurrency);
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [clientId, setClientId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: transactions.length };
    for (const tx of transactions) {
      counts[tx.type] = (counts[tx.type] || 0) + 1;
    }
    return counts;
  }, [transactions]);

  const filtered = useMemo(() => {
    return transactions
      .filter((t) => {
        if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
        if (dateFrom && t.date < dateFrom) return false;
        if (dateTo && t.date > dateTo) return false;
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          t.description.toLowerCase().includes(q) ||
          (t.clientName || '').toLowerCase().includes(q) ||
          (t.invoiceNumber || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [transactions, typeFilter, dateFrom, dateTo, search]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) return;
    setSaving(true);
    try {
      const cli = clients.find((c) => c.id === clientId);
      await saveTransaction({
        date,
        description: description.trim(),
        type,
        amount: Number(amount) || 0,
        currency,
        method,
        clientId: clientId || undefined,
        clientName: cli ? cli.company || cli.name : undefined,
        notes,
      });
      setModalOpen(false);
      setDescription('');
      setAmount('');
      setNotes('');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      [
        'Transaction ID',
        'Date',
        'Description',
        'Client',
        'Invoice',
        'Type',
        'Currency',
        'Amount',
        'Method',
      ],
      filtered.map((t) => [
        t.id,
        t.date,
        t.description,
        t.clientName || '',
        t.invoiceNumber || '',
        t.type,
        t.currency,
        t.type === 'Refund' ? -Math.abs(t.amount) : t.amount,
        t.method,
      ])
    );
    downloadCsv(`invo-gen-transactions-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const controlCls =
    'px-2.5 py-1.5 text-xs font-sans font-medium rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]';
  const inputCls =
    'w-full px-3 py-2 text-sm font-sans font-normal rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]';
  const labelCls = 'block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1';

  const typeTabs: { value: string; label: string }[] = [
    { value: 'ALL', label: 'All' },
    { value: 'Income', label: 'Income' },
    { value: 'Refund', label: 'Refunds' },
    { value: 'Adjustment', label: 'Adjustments' },
    { value: 'Manual Entry', label: 'Manual' },
  ];

  return (
    <div className="space-y-6 font-sans">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight">
            Transactions
          </h1>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            Every movement of money in one ledger
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 transition-colors shadow-xs whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Add entry
          </button>
        </div>
      </div>

      {/* Filter Pills + Search & Date Range */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-auto flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 -mx-1 px-1 sm:mx-0 sm:px-0" role="group" aria-label="Filter transactions by type">
          {typeTabs.map((tab) => {
            const active = typeFilter === tab.value;
            const count = typeCounts[tab.value] || 0;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setTypeFilter(tab.value)}
                className={`shrink-0 whitespace-nowrap px-3 py-1.5 text-xs font-medium rounded-full border transition-colors ${
                  active
                    ? 'bg-[#E5F1FA] dark:bg-[#17304A] border-[#7FB6E3] dark:border-[#3B96DF] text-[#1E6091] dark:text-[#6FB7EE]'
                    : 'bg-white dark:bg-[#111923] border-[#E5EAF0] dark:border-[#1F2A37] text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
                }`}
              >
                {tab.label}
                <span className="ml-1.5 text-[11px] opacity-75 font-inter-num">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative col-span-2 sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-2.5" />
            <input
              type="search"
              aria-label="Search transactions"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              className="w-full pl-8 pr-3 py-2 sm:py-1.5 text-xs font-normal rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
            />
          </div>
          <input
            type="date"
            aria-label="Transaction date from"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className={`${controlCls} w-full sm:w-auto font-inter-num font-normal`}
          />
          <input
            type="date"
            aria-label="Transaction date to"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className={`${controlCls} w-full sm:w-auto font-inter-num font-normal`}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No transactions match"
          description="Record manual income, refunds, or adjustments, or log invoice payments."
          actionLabel="Add Transaction"
          onAction={() => setModalOpen(true)}
          icon={<ArrowLeftRight className="w-8 h-8" />}
        />
      ) : (
        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl overflow-hidden">
          {/* Mobile Transactions Cards */}
          <div className="md:hidden divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
            {filtered.map((tx) => {
              const isNegative = tx.type === 'Refund' || tx.amount < 0;
              const refText = [tx.invoiceNumber, tx.clientName].filter(Boolean).join(' · ') || '—';
              return (
                <div key={tx.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-[#111827] dark:text-[#F3F6FA]">
                        {tx.description}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {tx.type} · {formatDisplayDate(tx.date)}
                      </p>
                    </div>
                    <p
                      className={`font-inter-num text-[13px] font-semibold whitespace-nowrap shrink-0 ${
                        isNegative
                          ? 'text-[#C83A3A] dark:text-rose-400'
                          : 'text-[#1D8A4E] dark:text-emerald-400'
                      }`}
                    >
                      {isNegative ? '-' : '+'}
                      {formatMoney(Math.abs(tx.amount), tx.currency)}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0 truncate text-[#64748B] dark:text-[#94A3B8]">
                      <span className="font-inter-num text-[#2B82C9] dark:text-[#60A5FA]">{refText}</span>
                      {' · '}
                      <span>{tx.method}</span>
                    </div>
                    {!tx.paymentId && (
                      <button
                        type="button"
                        aria-label={`Delete transaction ${tx.description}`}
                        onClick={() => setDeleteId(tx.id)}
                        className="p-1.5 rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] text-[#64748B] dark:text-[#94A3B8] hover:text-rose-600 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm font-sans">
              <thead>
                <tr className="border-b border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F4F7FA] dark:bg-[#16202C] text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                {filtered.map((tx) => {
                  const isNegative = tx.type === 'Refund' || tx.amount < 0;
                  const refText = [tx.invoiceNumber, tx.clientName].filter(Boolean).join(' · ') || '—';
                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]/60 transition-colors"
                    >
                      <td className="py-3.5 px-4 font-inter-num text-[13px] text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                        {formatDisplayDate(tx.date)}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="text-[13px] font-medium text-[#111827] dark:text-[#F3F6FA]">
                          {tx.description}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          {tx.type}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-inter-num text-[13px] text-[#2B82C9] dark:text-[#60A5FA]">
                        {refText}
                      </td>
                      <td className="py-3.5 px-4 text-[13px] text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                        {tx.method}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-inter-num text-[13px] font-semibold whitespace-nowrap ${
                          isNegative
                            ? 'text-[#C83A3A] dark:text-rose-400'
                            : 'text-[#1D8A4E] dark:text-emerald-400'
                        }`}
                      >
                        {isNegative ? '-' : '+'}
                        {formatMoney(Math.abs(tx.amount), tx.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {!tx.paymentId && (
                          <button
                            type="button"
                            aria-label={`Delete transaction ${tx.description}`}
                            onClick={() => setDeleteId(tx.id)}
                            className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-rose-600 hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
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
            aria-labelledby="tx-modal-title"
          >
            <form
              onSubmit={handleAdd}
              className="my-auto w-full max-w-md bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-5 sm:p-6 shadow-xl space-y-4 text-[#111827] dark:text-[#F3F6FA]"
            >
            <h2 id="tx-modal-title" className="text-base font-semibold">
              Add Ledger Transaction
            </h2>
            <div>
              <label htmlFor="tx-desc" className={labelCls}>
                Description *
              </label>
              <input
                id="tx-desc"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={inputCls}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="tx-type" className={labelCls}>
                  Type
                </label>
                <select
                  id="tx-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as TransactionType)}
                  className={inputCls}
                >
                  {TX_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="tx-date" className={labelCls}>
                  Date
                </label>
                <input
                  id="tx-date"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className={`${inputCls} font-inter-num`}
                />
              </div>
              <div>
                <label htmlFor="tx-amt" className={labelCls}>
                  Amount *
                </label>
                <input
                  id="tx-amt"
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
                <label htmlFor="tx-cur" className={labelCls}>
                  Currency
                </label>
                <select
                  id="tx-cur"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className={inputCls}
                >
                  {CURRENCY_LIST.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="tx-method" className={labelCls}>
                  Method
                </label>
                <select
                  id="tx-method"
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
                <label htmlFor="tx-client" className={labelCls}>
                  Client (Optional)
                </label>
                <select
                  id="tx-client"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  className={inputCls}
                >
                  <option value="">None</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.company || c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="tx-notes" className={labelCls}>
                Notes
              </label>
              <textarea
                id="tx-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={inputCls}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {saving && <InlineSpinner />}
                {saving ? 'Saving...' : 'Save Entry'}
              </button>
            </div>
            </form>
          </div>
        </ModalPortal>
      )}

      <ConfirmDialog
        open={Boolean(deleteId)}
        title="Remove transaction?"
        description="This permanently deletes the manual ledger entry."
        confirmLabel="Remove"
        destructive
        onCancel={() => setDeleteId(null)}
        onConfirm={async () => {
          if (deleteId) await deleteTransaction(deleteId);
          setDeleteId(null);
        }}
      />
    </div>
  );
};

