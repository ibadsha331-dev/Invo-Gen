import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Ban,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Edit3,
  Eye,
  FileText,
  Palette,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { getEffectiveInvoiceStatus, isQuoteDocument } from '../../lib/finance';
import {
  INVOICE_THEME_PRESETS,
  TEMPLATE_DEFAULT_THEMES,
  buildThemeFromPrimary,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
import { generateInvoicePdf } from '../../lib/pdfGenerator';
import { InvoiceTemplateRenderer, TEMPLATE_CATALOG } from '../invoices/InvoiceTemplateRenderer';
import { PaymentReceiptModal } from '../invoices/PaymentReceiptModal';
import { CsvImportModal } from '../modals/CsvImportModal';
import { InlineSpinner, SubtleProgressBar } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, ModalPortal, StatusBadge } from '../ui/SharedUi';
import { InvoiceEditorModal } from './InvoiceEditorModal';
import type {
  DocumentType,
  Invoice,
  InvoiceStatus,
  InvoiceTemplateId,
  Payment,
  PaymentMethod,
} from '../../types/models';

const PAYMENT_METHODS: PaymentMethod[] = [
  'Bank Transfer',
  'UPI',
  'Cash',
  'PayPal',
  'Stripe',
  'Wise',
  'Other',
];

export const InvoicesView: React.FC<{
  initialInvoiceId?: string;
  initialOpenNew?: boolean;
  initialDocumentType?: DocumentType;
  prefillClientId?: string;
  onClearPrefills?: () => void;
}> = ({
  initialInvoiceId,
  initialOpenNew,
  initialDocumentType = 'invoice',
  prefillClientId,
  onClearPrefills,
}) => {
  const {
    businessProfile,
    invoices,
    payments,
    clients,
    settings,
    updateInvoiceStatus,
    updateInvoiceTemplate,
    updateInvoiceAppearance,
    duplicateInvoice,
    convertQuoteToInvoice,
    deleteDraftInvoice,
    recordPayment,
    pushToast,
  } = useAppData();

  const [docFilter, setDocFilter] = useState<DocumentType>(() => {
    if (initialInvoiceId) {
      const target = invoices.find((i) => i.id === initialInvoiceId);
      if (target && isQuoteDocument(target)) return 'quote';
    }
    return initialOpenNew ? initialDocumentType : 'invoice';
  });
  const [editorDocType, setEditorDocType] = useState<DocumentType>(initialDocumentType);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [clientFilter, setClientFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [sortField, setSortField] = useState<
    'issueDate' | 'dueDate' | 'grandTotal' | 'invoiceNumber'
  >('issueDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [editorOpen, setEditorOpen] = useState(
    Boolean(initialOpenNew || prefillClientId)
  );
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [viewingInvoiceId, setViewingInvoiceId] = useState<string | null>(
    initialInvoiceId || null
  );
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);

  useEffect(() => {
    if (initialOpenNew || prefillClientId) {
      setEditingInvoice(null);
      setEditorDocType(initialDocumentType);
      setDocFilter(initialDocumentType);
      setStatusFilter('ALL');
      setEditorOpen(true);
    }
  }, [initialOpenNew, initialDocumentType, prefillClientId]);

  useEffect(() => {
    if (initialInvoiceId) {
      setViewingInvoiceId(initialInvoiceId);
      const target = invoices.find((i) => i.id === initialInvoiceId);
      if (target) {
        setDocFilter(isQuoteDocument(target) ? 'quote' : 'invoice');
      }
    }
  }, [initialInvoiceId, invoices]);
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);

  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Quick Record Payment Modal
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payBusy, setPayBusy] = useState(false);

  const invoiceCount = useMemo(
    () => invoices.filter((inv) => !isQuoteDocument(inv)).length,
    [invoices]
  );
  const quoteCount = useMemo(
    () => invoices.filter((inv) => isQuoteDocument(inv)).length,
    [invoices]
  );

  const docsOfActiveType = useMemo(
    () =>
      invoices.filter((inv) =>
        docFilter === 'quote' ? isQuoteDocument(inv) : !isQuoteDocument(inv)
      ),
    [invoices, docFilter]
  );

  const latestPaymentByInvoice = useMemo(() => {
    const map = new Map<string, Payment>();
    const sorted = [...payments].sort((a, b) =>
      (b.paymentDate || '').localeCompare(a.paymentDate || '')
    );
    for (const p of sorted) {
      if (p.invoiceId && !map.has(p.invoiceId)) {
        map.set(p.invoiceId, p);
      }
    }
    return map;
  }, [payments]);

  const filtered = useMemo(() => {
    return docsOfActiveType
      .map((inv) => ({ inv, effectiveStatus: getEffectiveInvoiceStatus(inv) }))
      .filter(({ inv, effectiveStatus }) => {
        if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) return false;
        if (clientFilter !== 'ALL' && inv.clientId !== clientFilter) return false;
        if (dateFrom && inv.issueDate < dateFrom) return false;
        if (dateTo && inv.issueDate > dateTo) return false;
        if (minAmount && inv.grandTotal < Number(minAmount)) return false;
        if (maxAmount && inv.grandTotal > Number(maxAmount)) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          const cli = (
            inv.clientSnapshot.company || inv.clientSnapshot.name
          ).toLowerCase();
          return inv.invoiceNumber.toLowerCase().includes(q) || cli.includes(q);
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'grandTotal') cmp = a.inv.grandTotal - b.inv.grandTotal;
        else
          cmp = String(a.inv[sortField] || '').localeCompare(
            String(b.inv[sortField] || '')
          );
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [
    docsOfActiveType,
    statusFilter,
    clientFilter,
    dateFrom,
    dateTo,
    minAmount,
    maxAmount,
    search,
    sortField,
    sortDir,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const viewingInvoice = viewingInvoiceId
    ? invoices.find((i) => i.id === viewingInvoiceId)
    : null;

  const openPaymentModal = (inv: Invoice) => {
    setPayingInvoice(inv);
    setPayAmount(String(inv.outstandingBalance));
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayMethod(inv.currency === 'INR' ? 'UPI' : 'Bank Transfer');
    setPayRef('');
    setPayNotes('');
  };

  const handleDownloadPdf = async (inv: Invoice) => {
    setPdfBusyId(inv.id);
    try {
      await generateInvoicePdf(inv);
    } catch (err) {
      pushToast({
        title: 'Unable to export PDF',
        description: err instanceof Error ? err.message : 'PDF generation failed',
        variant: 'error',
      });
    } finally {
      setPdfBusyId(null);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice) return;
    setPayBusy(true);
    try {
      await recordPayment({
        invoiceId: payingInvoice.id,
        invoiceNumber: payingInvoice.invoiceNumber,
        clientId: payingInvoice.clientId,
        clientName:
          payingInvoice.clientSnapshot.company || payingInvoice.clientSnapshot.name,
        amount: Number(payAmount),
        currency: payingInvoice.currency,
        paymentDate: payDate,
        method: payMethod,
        referenceNumber: payRef,
        notes: payNotes,
      });
      setPayingInvoice(null);
    } catch {
      // Toast handles error messaging
    } finally {
      setPayBusy(false);
    }
  };

  const handleConvertToInvoice = async (quoteId: string) => {
    setConvertingId(quoteId);
    try {
      const created = await convertQuoteToInvoice(quoteId);
      if (created) {
        setDocFilter('invoice');
        setStatusFilter('ALL');
        setViewingInvoiceId(created.id);
      }
    } finally {
      setConvertingId(null);
    }
  };

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewerColorsOpen, setViewerColorsOpen] = useState(false);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: docsOfActiveType.length };
    for (const inv of docsOfActiveType) {
      const st = getEffectiveInvoiceStatus(inv);
      counts[st] = (counts[st] || 0) + 1;
    }
    return counts;
  }, [docsOfActiveType]);

  const formatDisplayDate = (iso?: string) => {
    if (!iso) return '—';
    const dt = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const controlCls =
    'px-2.5 py-1.5 text-xs rounded-lg bg-[#F8FAFC] dark:bg-[#0A0F16] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]';

  const statusTabs: { value: string; label: string }[] =
    docFilter === 'quote'
      ? [
          { value: 'ALL', label: 'All' },
          { value: 'Draft', label: 'Draft' },
          { value: 'Sent', label: 'Sent' },
          { value: 'Accepted', label: 'Accepted' },
          { value: 'Declined', label: 'Declined' },
          { value: 'Expired', label: 'Expired' },
          ...(statusCounts['Viewed'] ? [{ value: 'Viewed', label: 'Viewed' }] : []),
          ...(statusCounts['Cancelled'] ? [{ value: 'Cancelled', label: 'Cancelled' }] : []),
        ]
      : [
          { value: 'ALL', label: 'All' },
          { value: 'Draft', label: 'Draft' },
          { value: 'Sent', label: 'Sent' },
          { value: 'Partially Paid', label: 'Pending' },
          { value: 'Paid', label: 'Paid' },
          { value: 'Overdue', label: 'Overdue' },
          ...(statusCounts['Viewed'] ? [{ value: 'Viewed', label: 'Viewed' }] : []),
          ...(statusCounts['Cancelled'] ? [{ value: 'Cancelled', label: 'Cancelled' }] : []),
        ];

  const hasAdvancedFilters =
    clientFilter !== 'ALL' || Boolean(dateFrom) || Boolean(dateTo) || Boolean(minAmount) || Boolean(maxAmount);

  return (
    <div className="space-y-6">
      <SubtleProgressBar active={Boolean(pdfBusyId)} label="Preparing A4 PDF document..." />

      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[28px] font-bold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight">
            {docFilter === 'quote' ? 'Quotes' : 'Invoices'}
          </h1>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            Create, send and manage invoices and client quotes
          </p>
        </div>
      </div>

      {/* Document Type Switcher + Inline Creation Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div
          className="grid grid-cols-2 sm:inline-flex items-center p-1 rounded-xl bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37]"
          role="tablist"
          aria-label="Document type"
        >
          <button
            type="button"
            role="tab"
            aria-selected={docFilter === 'invoice'}
            onClick={() => {
              setDocFilter('invoice');
              setStatusFilter('ALL');
              setPage(1);
            }}
            className={`px-3.5 py-2 sm:py-1.5 text-xs font-medium rounded-lg transition-colors text-center ${
              docFilter === 'invoice'
                ? 'bg-[#E5F1FA] dark:bg-[#17304A] text-[#1E6091] dark:text-[#6FB7EE]'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
            }`}
          >
            Invoices <span className="ml-1 font-inter-num opacity-80">{invoiceCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={docFilter === 'quote'}
            onClick={() => {
              setDocFilter('quote');
              setStatusFilter('ALL');
              setPage(1);
            }}
            className={`px-3.5 py-2 sm:py-1.5 text-xs font-medium rounded-lg transition-colors text-center ${
              docFilter === 'quote'
                ? 'bg-[#E5F1FA] dark:bg-[#17304A] text-[#1E6091] dark:text-[#6FB7EE]'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
            }`}
          >
            Quotes <span className="ml-1 font-inter-num opacity-80">{quoteCount}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8]" /> Import CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingInvoice(null);
              setEditorDocType('quote');
              setEditorOpen(true);
            }}
            className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#6FB7EE]" /> New quote
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingInvoice(null);
              setEditorDocType('invoice');
              setEditorOpen(true);
            }}
            className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#216CAD] text-white inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> New invoice
          </button>
        </div>
      </div>

      {/* Status Filter Pills + Search */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3">
          <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-2 pb-1 sm:pb-0 -mx-1 px-1 sm:mx-0 sm:px-0" role="group" aria-label="Filter invoices by status">
            {statusTabs.map((tab) => {
              const active = statusFilter === tab.value;
              const count = statusCounts[tab.value] || 0;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.value);
                    setPage(1);
                  }}
                  className={`shrink-0 px-3.5 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#E5F1FA] dark:bg-[#17304A] border-[#7FB6E3] dark:border-[#3B96DF] text-[#1E6091] dark:text-[#6FB7EE]'
                      : 'bg-white dark:bg-[#111923] border-[#E5EAF0] dark:border-[#1F2A37] text-[#475569] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
                  }`}
                >
                  {tab.label} <span className="ml-0.5 opacity-75 font-inter-num">{count}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setFiltersOpen((o) => !o)}
              className={`shrink-0 px-3 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap ${
                filtersOpen || hasAdvancedFilters
                  ? 'bg-[#E5F1FA] dark:bg-[#17304A] border-[#7FB6E3] dark:border-[#3B96DF] text-[#1E6091] dark:text-[#6FB7EE]'
                  : 'bg-white dark:bg-[#111923] border-[#E5EAF0] dark:border-[#1F2A37] text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
              }`}
            >
              {hasAdvancedFilters ? 'Filters active' : 'More filters'}
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-2.5" />
            <input
              type="search"
              aria-label="Search invoices"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search"
              className="w-full pl-8 pr-3 py-2 text-[13px] rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] placeholder-[#94A3B8] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
            />
          </div>
        </div>

        {filtersOpen && (
          <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-3.5 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 text-xs">
            <select
              aria-label="Filter by client"
              value={clientFilter}
              onChange={(e) => {
                setClientFilter(e.target.value);
                setPage(1);
              }}
              className={`col-span-2 sm:col-span-1 w-full sm:w-auto ${controlCls}`}
            >
              <option value="ALL">All Clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.company || c.name}
                </option>
              ))}
            </select>

            <input
              type="date"
              aria-label="Filter issue date from"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className={`w-full sm:w-auto ${controlCls}`}
            />
            <input
              type="date"
              aria-label="Filter issue date to"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className={`w-full sm:w-auto ${controlCls}`}
            />
            <input
              type="number"
              aria-label="Min amount"
              placeholder="Min amt"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              className={`w-full sm:w-24 ${controlCls}`}
            />
            <input
              type="number"
              aria-label="Max amount"
              placeholder="Max amt"
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              className={`w-full sm:w-24 ${controlCls}`}
            />
            <select
              aria-label="Sort invoices"
              value={`${sortField}:${sortDir}`}
              onChange={(e) => {
                const [f, d] = e.target.value.split(':');
                setSortField(f as typeof sortField);
                setSortDir(d as 'asc' | 'desc');
              }}
              className={`col-span-2 sm:col-span-1 w-full sm:w-auto ${controlCls} sm:ml-auto`}
            >
              <option value="issueDate:desc">Newest Issue Date</option>
              <option value="dueDate:asc">Earliest Due Date</option>
              <option value="grandTotal:desc">Highest Amount</option>
              <option value="invoiceNumber:asc">Invoice Number</option>
            </select>
          </div>
        )}
      </div>

      {/* Documents Table */}
      {paged.length === 0 ? (
        <EmptyState
          title={docFilter === 'quote' ? 'No quotes found' : 'No invoices found'}
          description={
            docFilter === 'quote'
              ? 'Create a price quote for a client and convert it into an invoice once approved.'
              : 'Create your first invoice or adjust your search and filter criteria.'
          }
          actionLabel={docFilter === 'quote' ? 'Create Quote' : 'Create Invoice'}
          onAction={() => {
            setEditingInvoice(null);
            setEditorDocType(docFilter);
            setEditorOpen(true);
          }}
          icon={<FileText className="w-8 h-8" />}
        />
      ) : (
        <div className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
          {/* Mobile Document Cards */}
          <div className="md:hidden divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
            {paged.map(({ inv, effectiveStatus }) => {
              const rowIsQuote = isQuoteDocument(inv);
              const latestPay = !rowIsQuote ? latestPaymentByInvoice.get(inv.id) : undefined;
              const canDeleteRow =
                effectiveStatus === 'Draft' ||
                (rowIsQuote && (effectiveStatus === 'Declined' || effectiveStatus === 'Expired'));

              return (
                <div key={inv.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setViewingInvoiceId(inv.id)}
                      className="text-left min-w-0"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-inter-num text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
                          {inv.invoiceNumber}
                        </span>
                        <StatusBadge status={effectiveStatus} />
                      </div>
                      <p className="text-xs text-[#475569] dark:text-[#CBD5E1] truncate mt-1">
                        {inv.clientSnapshot.company || inv.clientSnapshot.name}
                      </p>
                    </button>
                    <div className="text-right shrink-0">
                      <p className="font-inter-num text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
                        {formatMoney(inv.grandTotal, inv.currency)}
                      </p>
                      {!rowIsQuote && inv.outstandingBalance > 0 && inv.amountPaid > 0 && (
                        <p className="font-inter-num text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          Bal: {formatMoney(inv.outstandingBalance, inv.currency)}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8] font-inter-num">
                    <span>Issued: {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.issueDate)}</span>
                    <span>
                      {rowIsQuote ? 'Valid:' : 'Due:'}{' '}
                      {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.dueDate)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#E5EAF0]/70 dark:border-[#1F2A37]">
                    <button
                      type="button"
                      onClick={() => setViewingInvoiceId(inv.id)}
                      className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] text-[#111827] dark:text-[#F3F6FA] inline-flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#6FB7EE]" /> Preview
                    </button>
                    <button
                      type="button"
                      disabled={pdfBusyId === inv.id}
                      onClick={() => void handleDownloadPdf(inv)}
                      className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] text-[#111827] dark:text-[#F3F6FA] inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      {pdfBusyId === inv.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#6FB7EE]" />}
                      PDF
                    </button>
                    {effectiveStatus !== 'Cancelled' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingInvoice(inv);
                          setEditorDocType(rowIsQuote ? 'quote' : 'invoice');
                          setEditorOpen(true);
                        }}
                        className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] text-[#111827] dark:text-[#F3F6FA] inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void duplicateInvoice(inv.id)}
                      className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] text-[#475569] dark:text-[#CBD5E1] inline-flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                    {effectiveStatus === 'Draft' && (
                      <button
                        type="button"
                        onClick={() => void updateInvoiceStatus(inv.id, 'Sent')}
                        className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-[#E5F1FA] dark:bg-[#17304A] text-[#1E6091] dark:text-[#6FB7EE] inline-flex items-center gap-1"
                      >
                        <Send className="w-3.5 h-3.5" /> Mark Sent
                      </button>
                    )}
                    {rowIsQuote && (effectiveStatus === 'Sent' || effectiveStatus === 'Viewed') && (
                      <>
                        <button
                          type="button"
                          onClick={() => void updateInvoiceStatus(inv.id, 'Accepted')}
                          className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-[#1D8A4E] dark:text-emerald-400 inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => void updateInvoiceStatus(inv.id, 'Declined')}
                          className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-rose-50 dark:bg-rose-500/15 text-[#C83A3A] dark:text-rose-400 inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Decline
                        </button>
                      </>
                    )}
                    {rowIsQuote && effectiveStatus !== 'Cancelled' && (
                      <button
                        type="button"
                        disabled={convertingId === inv.id}
                        onClick={() => void handleConvertToInvoice(inv.id)}
                        className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-[#E5F1FA] dark:bg-[#17304A] text-[#1E6091] dark:text-[#6FB7EE] inline-flex items-center gap-1 disabled:opacity-40"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" /> To Invoice
                      </button>
                    )}
                    {!rowIsQuote &&
                      effectiveStatus !== 'Draft' &&
                      effectiveStatus !== 'Paid' &&
                      effectiveStatus !== 'Cancelled' && (
                        <button
                          type="button"
                          onClick={() => openPaymentModal(inv)}
                          className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-[#1D8A4E] dark:text-emerald-400 inline-flex items-center gap-1"
                        >
                          <CreditCard className="w-3.5 h-3.5" /> Pay
                        </button>
                      )}
                    {latestPay && (
                      <button
                        type="button"
                        onClick={() => setReceiptPayment(latestPay)}
                        className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-[#1D8A4E] dark:text-emerald-400 inline-flex items-center gap-1"
                      >
                        <Receipt className="w-3.5 h-3.5" /> Receipt
                      </button>
                    )}
                    {canDeleteRow ? (
                      <button
                        type="button"
                        aria-label={`Delete ${inv.invoiceNumber}`}
                        onClick={() => setDeleteConfirmId(inv.id)}
                        className="ml-auto p-1.5 rounded-lg text-[#64748B] hover:text-rose-600 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      effectiveStatus !== 'Cancelled' && (
                        <button
                          type="button"
                          aria-label={`Cancel ${inv.invoiceNumber}`}
                          onClick={() => setCancelConfirmId(inv.id)}
                          className="ml-auto p-1.5 rounded-lg text-[#64748B] hover:text-rose-600 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F4F7FA] dark:bg-[#16202C] text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 px-4 font-medium">
                    {docFilter === 'quote' ? 'Quote' : 'Invoice'}
                  </th>
                  <th className="py-3 px-4 font-medium">Client</th>
                  <th className="py-3 px-4 text-right font-medium">Amount</th>
                  <th className="py-3 px-4 font-medium">Issued</th>
                  <th className="py-3 px-4 font-medium">
                    {docFilter === 'quote' ? 'Valid Until' : 'Due'}
                  </th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                {paged.map(({ inv, effectiveStatus }) => {
                  const rowIsQuote = isQuoteDocument(inv);
                  const latestPay = !rowIsQuote ? latestPaymentByInvoice.get(inv.id) : undefined;
                  const canDeleteRow =
                    effectiveStatus === 'Draft' ||
                    (rowIsQuote && (effectiveStatus === 'Declined' || effectiveStatus === 'Expired'));

                  return (
                  <tr
                    key={inv.id}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]/60 transition-colors"
                  >
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setViewingInvoiceId(inv.id)}
                        className="font-inter-num text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA] hover:text-[#2B82C9] dark:hover:text-[#6FB7EE]"
                      >
                        {inv.invoiceNumber}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-[13px] text-[#334155] dark:text-[#CBD5E1]">
                      {inv.clientSnapshot.company || inv.clientSnapshot.name}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <span className="font-inter-num text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                        {formatMoney(inv.grandTotal, inv.currency)}
                      </span>
                      {!rowIsQuote && inv.outstandingBalance > 0 && inv.amountPaid > 0 && (
                        <p className="font-inter-num text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          Bal: {formatMoney(inv.outstandingBalance, inv.currency)}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[13px] font-inter-num text-[#475569] dark:text-[#94A3B8] whitespace-nowrap">
                      {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.issueDate)}
                    </td>
                    <td className="py-3.5 px-4 text-[13px] font-inter-num text-[#475569] dark:text-[#94A3B8] whitespace-nowrap">
                      {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.dueDate)}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={effectiveStatus} />
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          title="Preview & Templates"
                          aria-label={`View ${inv.invoiceNumber}`}
                          onClick={() => setViewingInvoiceId(inv.id)}
                          className="p-1.5 rounded-md text-[#64748B] hover:text-[#2B82C9] dark:hover:text-[#6FB7EE] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Download PDF"
                          disabled={pdfBusyId === inv.id}
                          aria-label={`Download PDF for ${inv.invoiceNumber}`}
                          onClick={() => void handleDownloadPdf(inv)}
                          className="p-1.5 rounded-md text-[#64748B] hover:text-[#2B82C9] dark:hover:text-[#6FB7EE] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C] disabled:opacity-40"
                        >
                          {pdfBusyId === inv.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                        </button>
                        {effectiveStatus !== 'Cancelled' && (
                          <button
                            type="button"
                            title={rowIsQuote ? 'Edit Quote' : 'Edit Invoice'}
                            aria-label={`Edit ${inv.invoiceNumber}`}
                            onClick={() => {
                              setEditingInvoice(inv);
                              setEditorDocType(rowIsQuote ? 'quote' : 'invoice');
                              setEditorOpen(true);
                            }}
                            className="p-1.5 rounded-md text-[#64748B] hover:text-[#111827] dark:hover:text-[#F3F6FA] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title={rowIsQuote ? 'Duplicate Quote' : 'Duplicate Invoice'}
                          aria-label={`Duplicate ${inv.invoiceNumber}`}
                          onClick={() => void duplicateInvoice(inv.id)}
                          className="p-1.5 rounded-md text-[#64748B] hover:text-[#111827] dark:hover:text-[#F3F6FA] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {effectiveStatus === 'Draft' && (
                          <button
                            type="button"
                            title="Mark as Sent"
                            aria-label={`Mark ${inv.invoiceNumber} as sent`}
                            onClick={() => void updateInvoiceStatus(inv.id, 'Sent')}
                            className="p-1.5 rounded-md text-[#2B82C9] dark:text-[#6FB7EE] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {rowIsQuote && (effectiveStatus === 'Sent' || effectiveStatus === 'Viewed') && (
                          <>
                            <button
                              type="button"
                              title="Mark Accepted"
                              aria-label={`Mark ${inv.invoiceNumber} as accepted`}
                              onClick={() => void updateInvoiceStatus(inv.id, 'Accepted')}
                              className="p-1.5 rounded-md text-[#1D8A4E] dark:text-emerald-400 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Mark Declined"
                              aria-label={`Mark ${inv.invoiceNumber} as declined`}
                              onClick={() => void updateInvoiceStatus(inv.id, 'Declined')}
                              className="p-1.5 rounded-md text-[#C83A3A] dark:text-rose-400 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {rowIsQuote && effectiveStatus !== 'Cancelled' && (
                          <button
                            type="button"
                            title="Convert to Invoice"
                            disabled={convertingId === inv.id}
                            aria-label={`Convert ${inv.invoiceNumber} to invoice`}
                            onClick={() => void handleConvertToInvoice(inv.id)}
                            className="p-1.5 rounded-md text-[#2B82C9] dark:text-[#6FB7EE] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C] disabled:opacity-40"
                          >
                            {convertingId === inv.id ? (
                              <InlineSpinner className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        {!rowIsQuote &&
                          effectiveStatus !== 'Draft' &&
                          effectiveStatus !== 'Paid' &&
                          effectiveStatus !== 'Cancelled' && (
                            <button
                              type="button"
                              title="Record Payment"
                              aria-label={`Record payment for ${inv.invoiceNumber}`}
                              onClick={() => openPaymentModal(inv)}
                              className="p-1.5 rounded-md text-[#1D8A4E] dark:text-emerald-400 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                            </button>
                          )}
                        {latestPay && (
                          <button
                            type="button"
                            title="View Payment Receipt"
                            aria-label={`View payment receipt for ${inv.invoiceNumber}`}
                            onClick={() => setReceiptPayment(latestPay)}
                            className="p-1.5 rounded-md text-[#1D8A4E] dark:text-emerald-400 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteRow ? (
                          <button
                            type="button"
                            title={rowIsQuote ? 'Delete Quote' : 'Delete Draft'}
                            aria-label={`Delete ${inv.invoiceNumber}`}
                            onClick={() => setDeleteConfirmId(inv.id)}
                            className="p-1.5 rounded-md text-[#64748B] hover:text-rose-600 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          effectiveStatus !== 'Cancelled' && (
                            <button
                              type="button"
                              title={rowIsQuote ? 'Cancel Quote' : 'Cancel Invoice'}
                              aria-label={`Cancel ${inv.invoiceNumber}`}
                              onClick={() => setCancelConfirmId(inv.id)}
                              className="p-1.5 rounded-md text-[#64748B] hover:text-rose-600 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-[#E5EAF0] dark:border-[#1F2A37] flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
              <span>
                Page {page} of {totalPages} ({filtered.length}{' '}
                {docFilter === 'quote' ? 'quotes' : 'invoices'})
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3 py-1 rounded-md border border-[#E5EAF0] dark:border-[#1F2A37] disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1 rounded-md border border-[#E5EAF0] dark:border-[#1F2A37] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Invoice Document Viewer + Template & Color Theme Switcher Modal */}
      {viewingInvoice && (() => {
        const activeViewerTheme = resolveInvoiceTheme(
          viewingInvoice.templateId,
          viewingInvoice.colorTheme,
          viewingInvoice.accentColor
        );
        const tplDefTheme = TEMPLATE_DEFAULT_THEMES[viewingInvoice.templateId];
        const isDefaultViewerTheme =
          activeViewerTheme.primary === tplDefTheme.primary &&
          activeViewerTheme.tableHeader === tplDefTheme.tableHeader &&
          activeViewerTheme.totalHighlight === tplDefTheme.totalHighlight;

        return (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex flex-col overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview ${viewingInvoice.invoiceNumber}`}
          >
          <div className="no-print px-3.5 py-2.5 sm:px-6 sm:py-3.5 bg-white dark:bg-[#111923] border-b border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                aria-label="Close invoice preview"
                onClick={() => setViewingInvoiceId(null)}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
              >
                <X className="w-5 h-5" />
              </button>
              <span className="font-inter-num text-sm font-semibold">
                {viewingInvoice.invoiceNumber}
              </span>
              <StatusBadge status={getEffectiveInvoiceStatus(viewingInvoice)} />
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
              {/* Mobile Color Theme Toggle */}
              <button
                type="button"
                onClick={() => setViewerColorsOpen((v) => !v)}
                aria-expanded={viewerColorsOpen}
                aria-label="Toggle color themes"
                className={`md:hidden px-2.5 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 ${
                  viewerColorsOpen
                    ? 'bg-[#E5F1FA] dark:bg-[#17304A] border-[#7FB6E3] dark:border-[#3B96DF] text-[#1E6091] dark:text-[#6FB7EE]'
                    : 'bg-[#F8FAFC] dark:bg-[#0D131C] border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA]'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Color</span>
              </button>

              {/* Inline Multi-Token Color Theme Picker */}
              <div
                className={`${
                  viewerColorsOpen ? 'flex w-full order-last' : 'hidden'
                } md:flex md:w-auto md:order-none items-center gap-1.5 px-2.5 py-1.5 md:py-1 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] overflow-x-auto`}
              >
                {INVOICE_THEME_PRESETS.slice(0, 7).map((preset) => {
                  const active =
                    activeViewerTheme.presetId === preset.presetId ||
                    (activeViewerTheme.primary === preset.primary &&
                      activeViewerTheme.tableHeader === preset.tableHeader);
                  return (
                    <button
                      key={preset.presetId}
                      type="button"
                      title={preset.name}
                      aria-label={`Apply color theme ${preset.name}`}
                      onClick={() =>
                        void updateInvoiceAppearance(viewingInvoice.id, {
                          colorTheme: preset,
                        })
                      }
                      className={`w-5 h-5 md:w-4 md:h-4 shrink-0 rounded-full border ${
                        active
                          ? 'ring-2 ring-offset-1 ring-[#2B82C9] dark:ring-[#3B96DF] border-white'
                          : 'border-black/15'
                      }`}
                      style={{ backgroundColor: preset.primary }}
                    />
                  );
                })}
                {(settings.customThemes ?? []).slice(0, 3).map((saved) => {
                  const active =
                    activeViewerTheme.name === saved.theme.name &&
                    activeViewerTheme.primary === saved.theme.primary;
                  return (
                    <button
                      key={saved.id}
                      type="button"
                      title={`Saved: ${saved.theme.name}`}
                      aria-label={`Apply saved theme ${saved.theme.name}`}
                      onClick={() =>
                        void updateInvoiceAppearance(viewingInvoice.id, {
                          colorTheme: saved.theme,
                        })
                      }
                      className={`w-5 h-5 md:w-4 md:h-4 shrink-0 rounded-xs border ${
                        active
                          ? 'ring-2 ring-offset-1 ring-[#2B82C9] border-white'
                          : 'border-black/20'
                      }`}
                      style={{ backgroundColor: saved.theme.primary }}
                    />
                  );
                })}
                <input
                  type="color"
                  aria-label="Custom viewer theme primary color"
                  value={activeViewerTheme.primary}
                  onChange={(e) =>
                    void updateInvoiceAppearance(viewingInvoice.id, {
                      colorTheme: buildThemeFromPrimary(
                        e.target.value.toUpperCase(),
                        'Custom Theme'
                      ),
                    })
                  }
                  className="w-6 h-6 md:w-5 md:h-5 p-0 border-0 rounded cursor-pointer bg-transparent shrink-0"
                />
                {!isDefaultViewerTheme && (
                  <button
                    type="button"
                    title="Reset to template default theme"
                    onClick={() =>
                      void updateInvoiceAppearance(viewingInvoice.id, {
                        colorTheme: TEMPLATE_DEFAULT_THEMES[viewingInvoice.templateId],
                      })
                    }
                    className="text-[11px] text-[#2B82C9] dark:text-[#60A5FA] hover:underline ml-0.5 shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5 md:w-3 md:h-3" />
                  </button>
                )}
              </div>

              <select
                aria-label="Switch invoice template"
                value={viewingInvoice.templateId}
                onChange={(e) =>
                  void updateInvoiceTemplate(
                    viewingInvoice.id,
                    e.target.value as InvoiceTemplateId
                  )
                }
                className="flex-1 sm:flex-initial min-w-[130px] px-2.5 sm:px-3 py-1.5 text-xs rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA]"
              >
                {TEMPLATE_CATALOG.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code}: {t.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={pdfBusyId === viewingInvoice.id}
                onClick={() => void handleDownloadPdf(viewingInvoice)}
                className="px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {pdfBusyId === viewingInvoice.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                {pdfBusyId === viewingInvoice.id ? 'Exporting...' : 'Download PDF'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#16202C] hover:bg-[#F4F7FA] dark:hover:bg-[#1C2836] inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
              {isQuoteDocument(viewingInvoice) ? (
                getEffectiveInvoiceStatus(viewingInvoice) !== 'Cancelled' && (
                  <button
                    type="button"
                    disabled={convertingId === viewingInvoice.id}
                    onClick={() => void handleConvertToInvoice(viewingInvoice.id)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    {convertingId === viewingInvoice.id ? 'Converting...' : 'Convert to Invoice'}
                  </button>
                )
              ) : (
                <>
                  {latestPaymentByInvoice.get(viewingInvoice.id) && (
                    <button
                      type="button"
                      onClick={() =>
                        setReceiptPayment(latestPaymentByInvoice.get(viewingInvoice.id) || null)
                      }
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:opacity-90 inline-flex items-center gap-1.5"
                    >
                      <Receipt className="w-3.5 h-3.5" /> View Receipt
                    </button>
                  )}
                  {getEffectiveInvoiceStatus(viewingInvoice) !== 'Paid' &&
                    getEffectiveInvoiceStatus(viewingInvoice) !== 'Draft' &&
                    getEffectiveInvoiceStatus(viewingInvoice) !== 'Cancelled' && (
                      <button
                        type="button"
                        onClick={() => openPaymentModal(viewingInvoice)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> Record Payment
                      </button>
                    )}
                </>
              )}
            </div>
          </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-10 bg-[#F1F5F9] dark:bg-[#0A0F16]">
              <div className="max-w-[800px] mx-auto">
                <InvoiceTemplateRenderer invoice={viewingInvoice} />
              </div>
            </div>
          </div>
        </ModalPortal>
        );
      })()}

      {/* Invoice / Quote Editor Modal */}
      {editorOpen && (
        <InvoiceEditorModal
          open={editorOpen}
          editingInvoice={editingInvoice}
          initialDocumentType={editingInvoice ? (isQuoteDocument(editingInvoice) ? 'quote' : 'invoice') : editorDocType}
          prefillClientId={prefillClientId}
          onClose={() => {
            setEditorOpen(false);
            setEditingInvoice(null);
            onClearPrefills?.();
          }}
        />
      )}

      {/* Record Payment Modal */}
      {payingInvoice && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/55 backdrop-blur-xs p-4 font-sans"
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-pay-title"
          >
            <form
              onSubmit={handleRecordPayment}
              className="my-auto w-full max-w-md bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-5 sm:p-6 shadow-xl space-y-4 text-[#111827] dark:text-[#F3F6FA]"
            >
            <h2 id="record-pay-title" className="text-base font-semibold font-inter-num">
              Record Payment · {payingInvoice.invoiceNumber}
            </h2>
            <p className="text-xs font-normal text-[#64748B] dark:text-[#94A3B8] font-inter-num">
              Outstanding balance:{' '}
              <span className="font-semibold text-[#111827] dark:text-[#F3F6FA]">
                {formatMoney(payingInvoice.outstandingBalance, payingInvoice.currency)}
              </span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pay-amt"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1"
                >
                  Amount ({payingInvoice.currency})
                </label>
                <input
                  id="pay-amt"
                  type="number"
                  required
                  min="0.01"
                  max={payingInvoice.outstandingBalance}
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-inter-num font-semibold rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
                />
              </div>
              <div>
                <label
                  htmlFor="pay-dt"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1"
                >
                  Payment Date
                </label>
                <input
                  id="pay-dt"
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-inter-num font-normal rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pay-method"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1"
                >
                  Method
                </label>
                <select
                  id="pay-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm font-normal rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="pay-ref"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1"
                >
                  Reference #
                </label>
                <input
                  id="pay-ref"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Optional txn ref"
                  className="w-full px-3 py-2 text-sm font-inter-num font-normal rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="pay-notes"
                className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1"
              >
                Notes
              </label>
              <textarea
                id="pay-notes"
                rows={2}
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm font-normal rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={payBusy}
                onClick={() => setPayingInvoice(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={payBusy}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {payBusy && <InlineSpinner />}
                {payBusy ? 'Recording...' : 'Confirm Payment'}
              </button>
            </div>
            </form>
          </div>
        </ModalPortal>
      )}

      <ConfirmDialog
        open={Boolean(cancelConfirmId)}
        title="Cancel this invoice?"
        description="Cancelled invoices cannot be edited or treated as collectible receivables."
        confirmLabel="Cancel Invoice"
        destructive
        onCancel={() => setCancelConfirmId(null)}
        onConfirm={async () => {
          if (cancelConfirmId) await updateInvoiceStatus(cancelConfirmId, 'Cancelled');
          setCancelConfirmId(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteConfirmId)}
        title="Delete document?"
        description="This permanently deletes the document and its line items."
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteConfirmId(null)}
        onConfirm={async () => {
          if (deleteConfirmId) await deleteDraftInvoice(deleteConfirmId);
          setDeleteConfirmId(null);
        }}
      />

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

      <CsvImportModal
        open={importOpen}
        mode="invoices"
        defaultDocType={docFilter}
        onClose={() => setImportOpen(false)}
      />
    </div>
  );
};
