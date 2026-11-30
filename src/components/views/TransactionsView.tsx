import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Download, Plus, Search, Trash2 } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCY_LIST, formatMoney } from '../../lib/currencies';
import { buildCsv, downloadCsv } from '../../lib/csv';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState } from '../ui/SharedUi';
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
    'px-2.5 py-1.5 text-xs font-sans font-medium rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]';
  const inputCls =
    'w-full px-3 py-2 text-sm font-sans font-normal rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]';
  const labelCls = 'block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1';

  return (
    <div className="space-y-5 font-sans">
      <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#202722] dark:text-[#F3F5F7]">
              Transaction Ledger
            </h2>
            <p className="text-xs font-normal text-[#515B54] dark:text-[#B7C0CA] mt-0.5 font-inter-num">
              {filtered.length} {filtered.length === 1 ? 'entry' : 'entries'} across invoices and manual records
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" /> Add Entry
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-xs">
            <Search className="w-4 h-4 text-[#707B73] dark:text-[#8793A1] absolute left-3 top-2.5" />
            <input
              type="search"
              aria-label="Search transactions"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search description, client, invoice..."
              className="w-full pl-9 pr-3 py-2 text-sm font-normal rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]"
            />
          </div>
          <select
            aria-label="Filter transaction type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className={controlCls}
          >
            <option value="ALL">All Types</option>
            {TX_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Transaction date from"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className={`${controlCls} font-inter-num font-normal`}
          />
          <input
            type="date"
            aria-label="Transaction date to"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className={`${controlCls} font-inter-num font-normal`}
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
        <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm font-sans">
              <thead>
                <tr className="border-b border-[#C9D1CA] dark:border-[#293440] bg-[#E8ECE8]/60 dark:bg-[#17212C] text-[11px] font-medium tracking-wider text-[#515B54] dark:text-[#B7C0CA]">
                  <th className="py-3 px-4">DATE</th>
                  <th className="py-3 px-4">DESCRIPTION</th>
                  <th className="py-3 px-4">CLIENT / INVOICE</th>
                  <th className="py-3 px-4">TYPE</th>
                  <th className="py-3 px-4">METHOD</th>
                  <th className="py-3 px-4 text-right">AMOUNT</th>
                  <th className="py-3 px-4 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C9D1CA] dark:divide-[#293440]">
                {filtered.map((tx) => {
                  const isNegative = tx.type === 'Refund' || tx.amount < 0;
                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-[#F5F6F3] dark:hover:bg-[#17212C]/50 transition-colors"
                    >
                      <td className="py-3 px-4 font-inter-num text-xs font-normal text-[#515B54] dark:text-[#B7C0CA]">
                        {tx.date}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-[#202722] dark:text-[#F3F5F7]">
                        {tx.description}
                      </td>
                      <td className="py-3 px-4 font-inter-num text-xs font-normal text-[#515B54] dark:text-[#B7C0CA]">
                        {[tx.clientName, tx.invoiceNumber].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-[#202722] dark:text-[#F3F5F7]">
                        {tx.type}
                      </td>
                      <td className="py-3 px-4 text-xs font-normal text-[#515B54] dark:text-[#B7C0CA]">
                        {tx.method}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-inter-num text-xs font-semibold ${
                          isNegative
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isNegative ? '-' : '+'}
                        {formatMoney(Math.abs(tx.amount), tx.currency)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {!tx.paymentId && (
                          <button
                            type="button"
                            aria-label={`Delete transaction ${tx.description}`}
                            onClick={() => setDeleteId(tx.id)}
                            className="p-1.5 rounded-md text-[#707B73] dark:text-[#8793A1] hover:text-rose-600"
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
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 font-sans"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tx-modal-title"
        >
          <form
            onSubmit={handleAdd}
            className="w-full max-w-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-6 shadow-xl space-y-4 text-[#202722] dark:text-[#F3F5F7]"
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
            <div className="grid grid-cols-2 gap-3">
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
                className="px-4 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {saving && <InlineSpinner />}
                {saving ? 'Saving...' : 'Save Entry'}
              </button>
            </div>
          </form>
        </div>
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
