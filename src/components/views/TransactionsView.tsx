import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Download, Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCY_LIST, formatMoney } from '../../lib/currencies';
import { buildCsv, downloadCsv } from '../../lib/csv';
import { toLocalIsoDate } from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, ModalPortal, StatusBadge } from '../ui/SharedUi';
import type { CurrencyCode, PaymentMethod, Transaction, TransactionType } from '../../types/models';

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
    day: 'numeric',
    month: 'short',
  });
}

export const TransactionsView: React.FC = () => {
  const { transactions, clients, settings, saveTransaction, deleteTransaction, pushToast } =
    useAppData();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [date, setDate] = useState(() => toLocalIsoDate());
  const [description, setDescription] = useState('');
  const [type, setType] = useState<TransactionType>('Manual Entry');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(settings.defaultCurrency);
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [clientId, setClientId] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const formSnapshotRef = useRef<string | null>(null);

  const openNewModal = () => {
    const nextDate = toLocalIsoDate();
    const nextMethod: PaymentMethod = settings.defaultCurrency === 'INR' ? 'UPI' : 'Bank Transfer';
    setEditingTx(null);
    setFormError('');
    setDate(nextDate);
    setDescription('');
    setType('Manual Entry');
    setAmount('');
    setCurrency(settings.defaultCurrency);
    setMethod(nextMethod);
    setClientId('');
    setNotes('');
    formSnapshotRef.current = JSON.stringify({
      date: nextDate,
      description: '',
      type: 'Manual Entry',
      amount: '',
      currency: settings.defaultCurrency,
      method: nextMethod,
      clientId: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (tx: Transaction) => {
    const nextDate = tx.date || toLocalIsoDate();
    const nextAmount = String(Math.abs(tx.amount));
    setEditingTx(tx);
    setFormError('');
    setDate(nextDate);
    setDescription(tx.description || '');
    setType(tx.type);
    setAmount(nextAmount);
    setCurrency(tx.currency);
    setMethod(tx.method);
    setClientId(tx.clientId || '');
    setNotes(tx.notes || '');
    formSnapshotRef.current = JSON.stringify({
      date: nextDate,
      description: tx.description || '',
      type: tx.type,
      amount: nextAmount,
      currency: tx.currency,
      method: tx.method,
      clientId: tx.clientId || '',
      notes: tx.notes || '',
    });
    setModalOpen(true);
  };

  const currentTxSig = JSON.stringify({
    date,
    description,
    type,
    amount,
    currency,
    method,
    clientId,
    notes,
  });
  const isTxFormDirty =
    modalOpen &&
    formSnapshotRef.current !== null &&
    currentTxSig !== formSnapshotRef.current;

  const requestCloseTxModal = () => {
    if (saving) return;
    if (isTxFormDirty) {
      setConfirmDiscardOpen(true);
    } else {
      setModalOpen(false);
      setEditingTx(null);
    }
  };

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDiscardOpen) return;
        e.stopPropagation();
        requestCloseTxModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError('');
    if (!description.trim()) {
      setFormError('Description is required.');
      return;
    }
    const parsedAmt = Number(amount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setFormError('Amount must be greater than zero.');
      return;
    }
    setSaving(true);
    try {
      const cli = clients.find((c) => c.id === clientId);
      await saveTransaction({
        id: editingTx?.id,
        date,
        description: description.trim(),
        type,
        amount: parsedAmt,
        currency,
        method,
        clientId: clientId || undefined,
        clientName: cli ? cli.company || cli.name : undefined,
        notes,
      });
      setModalOpen(false);
      setEditingTx(null);
      setDescription('');
      setAmount('');
      setNotes('');
    } catch (err) {
      const msg = extractReadableError(err, 'Please try again.');
      setFormError(msg);
      pushToast({
        title: 'Could not save transaction',
        description: msg,
        variant: 'error',
      });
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
    downloadCsv(`invo-gen-transactions-${toLocalIsoDate()}.csv`, csv);
  };

  const controlCls =
    'px-3 py-2 text-xs font-sans font-medium rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]';
  const inputCls =
    'w-full px-3.5 py-2.5 text-sm font-sans font-normal rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]';
  const labelCls = 'block text-xs font-medium text-[var(--mute)] mb-1.5';

  const typeTabs: { value: string; label: string }[] = [
    { value: 'ALL', label: 'All' },
    { value: 'Income', label: 'Income' },
    { value: 'Refund', label: 'Refunds' },
    { value: 'Adjustment', label: 'Adjustments' },
    { value: 'Manual Entry', label: 'Manual' },
  ];

  return (
    <div className="space-y-4 font-sans">
      {/* Page Header (.ph) */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display font-bold text-[30px] sm:text-[36px] leading-[1.1] tracking-[-0.025em] text-[var(--ink)]">
            Transactions
          </h1>
          <p className="text-[var(--mute)] mt-1.5 text-sm">
            Every movement of money in one ledger
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 justify-center px-3.5 sm:px-4 py-2.5 text-[13px] font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-1.5 transition-all hover:-translate-y-0.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[var(--mute)]" /> Export CSV
          </button>
          <button
            type="button"
            onClick={openNewModal}
            className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 justify-center px-[18px] py-2.5 text-[14px] font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-2 transition-all hover:-translate-y-0.5 whitespace-nowrap"
          >
            <Plus className="w-[18px] h-[18px]" /> Add entry
          </button>
        </div>
      </div>

      {/* Main Ledger Card */}
      <div className="ig-card p-4 sm:p-[22px] space-y-4">
        {/* Filter Tabs + Search & Date Range */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="w-full max-w-full sm:w-auto flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0"
            role="group"
            aria-label="Filter transactions by type"
          >
            {typeTabs.map((tab) => {
              const active = typeFilter === tab.value;
              const count = typeCounts[tab.value] || 0;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setTypeFilter(tab.value)}
                  className={`shrink-0 whitespace-nowrap px-3.5 py-[7px] text-[13px] rounded-full border transition-colors ${
                    active
                      ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)] font-medium'
                      : 'border-[var(--line)] text-[var(--mute)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
                  <em className="not-italic ml-1.5 opacity-65 font-inter-num">{count}</em>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-2 w-full sm:w-auto">
            <div className="relative col-span-2 sm:w-56">
              <Search className="w-3.5 h-3.5 text-[var(--mute)] absolute left-3 top-2.5" />
              <input
                type="search"
                aria-label="Search transactions"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search description or client..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]"
              />
            </div>
            <div>
              <span className="block sm:hidden text-[10px] text-[var(--mute)] mb-1">From</span>
              <input
                type="date"
                aria-label="Transaction date from"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className={`${controlCls} w-full sm:w-auto font-inter-num font-normal`}
              />
            </div>
            <div>
              <span className="block sm:hidden text-[10px] text-[var(--mute)] mb-1">To</span>
              <input
                type="date"
                aria-label="Transaction date to"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className={`${controlCls} w-full sm:w-auto font-inter-num font-normal`}
              />
            </div>
            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                }}
                className="col-span-2 sm:col-span-1 text-[11px] font-medium text-[var(--pri)] hover:underline py-1"
              >
                Clear dates
              </button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title="No transactions match"
            description={
              typeFilter !== 'ALL' || search.trim() || dateFrom || dateTo
                ? 'Try clearing or widening your search, type, or date range filters.'
                : 'Record manual income, refunds, or adjustments, or log invoice payments.'
            }
            actionLabel={
              typeFilter !== 'ALL' || search.trim() || dateFrom || dateTo
                ? 'Clear filters'
                : 'Add entry'
            }
            onAction={() => {
              if (typeFilter !== 'ALL' || search.trim() || dateFrom || dateTo) {
                setTypeFilter('ALL');
                setSearch('');
                setDateFrom('');
                setDateTo('');
              } else {
                openNewModal();
              }
            }}
            icon={<ArrowLeftRight className="w-8 h-8" />}
          />
        ) : (
          <>
            {/* Mobile & Tablet Transactions Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
              {filtered.map((tx) => {
                const isNegative = tx.type === 'Refund' || tx.amount < 0;
                const refText = [tx.invoiceNumber, tx.clientName].filter(Boolean).join(' · ') || '—';
                return (
                  <div
                    key={tx.id}
                    className="p-3.5 rounded-[14px] border border-[var(--line)] bg-[var(--c2)]/35 space-y-2.5 flex flex-col justify-between min-w-0"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={tx.type} />
                          <span className="text-[11px] font-inter-num text-[var(--mute)]">
                            {formatDisplayDate(tx.date)}
                          </span>
                        </div>
                        <p className="text-[13px] font-medium text-[var(--ink)]">
                          {tx.description}
                        </p>
                      </div>
                      <p
                        className={`font-inter-num text-[13px] font-medium whitespace-nowrap shrink-0 ${
                          isNegative ? 'text-[var(--bad)]' : 'text-[var(--ok)]'
                        }`}
                      >
                        {isNegative ? '-' : '+'}
                        {formatMoney(Math.abs(tx.amount), tx.currency)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0 truncate text-[var(--mute)]">
                        <span className="font-inter-num text-[var(--pri)]">{refText}</span>
                        {' · '}
                        <span>{tx.method}</span>
                      </div>
                      {!tx.paymentId && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-label={`Edit transaction ${tx.description}`}
                            onClick={() => openEditModal(tx)}
                            className="min-w-[34px] min-h-[34px] grid place-items-center rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--pri)]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete transaction ${tx.description}`}
                            onClick={() => setDeleteId(tx.id)}
                            className="min-w-[34px] min-h-[34px] grid place-items-center rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--bad)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Ledger Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="text-[12px] font-medium text-[var(--mute)]">
                    <th className="px-3 pb-3 font-medium">Date</th>
                    <th className="px-3 pb-3 font-medium">Type</th>
                    <th className="px-3 pb-3 font-medium">Description &amp; Reference</th>
                    <th className="px-3 pb-3 font-medium">Method</th>
                    <th className="px-3 pb-3 font-medium text-right">Amount</th>
                    <th className="px-3 pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((tx) => {
                    const isNegative = tx.type === 'Refund' || tx.amount < 0;
                    const refText = [tx.invoiceNumber, tx.clientName].filter(Boolean).join(' · ');
                    return (
                      <tr
                        key={tx.id}
                        className="border-t border-[var(--line)] hover:bg-[color-mix(in_srgb,var(--c2)_75%,transparent)] transition-colors"
                      >
                        <td className="px-3 py-3.5 font-inter-num text-[13px] text-[var(--mute)] whitespace-nowrap">
                          {formatDisplayDate(tx.date)}
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <StatusBadge status={tx.type} />
                        </td>
                        <td className="px-3 py-3.5">
                          <p className="text-[13px] font-medium text-[var(--ink)]">
                            {tx.description}
                          </p>
                          {refText && (
                            <p className="text-[11px] font-inter-num text-[var(--pri)] mt-0.5">
                              {refText}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-[13px] text-[var(--mute)] whitespace-nowrap">
                          {tx.method}
                        </td>
                        <td
                          className={`px-3 py-3.5 text-right font-inter-num text-[13px] font-medium whitespace-nowrap ${
                            isNegative ? 'text-[var(--bad)]' : 'text-[var(--ok)]'
                          }`}
                        >
                          {isNegative ? '-' : '+'}
                          {formatMoney(Math.abs(tx.amount), tx.currency)}
                        </td>
                        <td className="px-3 py-3.5 text-right whitespace-nowrap">
                          {!tx.paymentId && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="Edit entry"
                                aria-label={`Edit transaction ${tx.description}`}
                                onClick={() => openEditModal(tx)}
                                className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--pri)] hover:bg-[var(--c2)] transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Delete entry"
                                aria-label={`Delete transaction ${tx.description}`}
                                onClick={() => setDeleteId(tx.id)}
                                className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[var(--c2)] transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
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

      {/* Add Ledger Transaction Modal */}
      {modalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4 font-sans"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tx-modal-title"
          >
            <form
              onSubmit={handleSave}
              className="my-auto w-full max-w-md bg-[var(--card)] border border-[var(--line)] rounded-[20px] p-5 sm:p-6 shadow-[var(--sh)] space-y-4 text-[var(--ink)]"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="tx-modal-title" className="font-display text-lg font-semibold">
                  {editingTx ? 'Edit ledger entry' : 'Add ledger entry'}
                </h2>
                <button
                  type="button"
                  disabled={saving}
                  aria-label="Close transaction modal"
                  onClick={requestCloseTxModal}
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
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={requestCloseTxModal}
                  className="min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] sm:min-h-0 px-5 py-2 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {saving && <InlineSpinner />}
                  {saving ? 'Saving...' : editingTx ? 'Save Changes' : 'Save Entry'}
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
        busy={deleting}
        onCancel={() => {
          if (!deleting) setDeleteId(null);
        }}
        onConfirm={async () => {
          if (!deleteId || deleting) return;
          setDeleting(true);
          try {
            await deleteTransaction(deleteId);
            setDeleteId(null);
          } catch (err) {
            pushToast({
              title: 'Could not remove transaction',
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
        title="Discard unsaved ledger entry?"
        description="You have unsaved changes in this ledger entry. Closing now will discard them."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        destructive
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          setModalOpen(false);
          setEditingTx(null);
        }}
      />
    </div>
  );
};
