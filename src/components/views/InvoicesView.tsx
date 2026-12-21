import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  LayoutTemplate,
  Palette,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RotateCcw,
  ScanLine,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { getEffectiveInvoiceStatus, isQuoteDocument, toLocalIsoDate } from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import {
  INVOICE_THEME_PRESETS,
  TEMPLATE_DEFAULT_THEMES,
  buildThemeFromPrimary,
  normalizeTemplateId,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
import { generateInvoicePdf } from '../../lib/pdfGenerator';
import { DocumentScannerModal, type OcrReviewedDraft } from '../invoices/DocumentScannerModal';
import { InvoiceTemplateRenderer, TEMPLATE_CATALOG } from '../invoices/InvoiceTemplateRenderer';
import { PaymentReceiptModal } from '../invoices/PaymentReceiptModal';
import { TemplateGalleryCards } from '../invoices/TemplateGalleryCards';
import { CsvImportModal } from '../modals/CsvImportModal';
import { InlineSpinner, SubtleProgressBar } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, ModalPortal, StatusBadge } from '../ui/SharedUi';
import { InvoiceEditorModal } from './InvoiceEditorModal';
import type { WorkspaceNavTarget } from './DashboardView';
import type {
  DocumentType,
  Invoice,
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
  onClearInvoiceId?: () => void;
  initialOpenNew?: boolean;
  initialDocumentType?: DocumentType;
  prefillClientId?: string;
  onClearPrefills?: () => void;
  onNavigate?: (target: WorkspaceNavTarget) => void;
}> = ({
  initialInvoiceId,
  onClearInvoiceId,
  initialOpenNew,
  initialDocumentType = 'invoice',
  prefillClientId,
  onClearPrefills,
  onNavigate,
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
  const [editorSessionId, setEditorSessionId] = useState(0);
  const [editorPrefillClientId, setEditorPrefillClientId] = useState<string | undefined>(
    prefillClientId
  );
  const [importOpen, setImportOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [ocrDraft, setOcrDraft] = useState<OcrReviewedDraft | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [viewingInvoiceId, setViewingInvoiceId] = useState<string | null>(
    initialInvoiceId || null
  );
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);
  const consumedInitialInvoiceIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialOpenNew || prefillClientId) {
      setEditingInvoice(null);
      setOcrDraft(null);
      setEditorDocType(initialDocumentType);
      setEditorPrefillClientId(prefillClientId);
      setDocFilter(initialDocumentType);
      setStatusFilter('ALL');
      setEditorSessionId((prev) => prev + 1);
      setEditorOpen(true);
      onClearPrefills?.();
    }
  }, [initialOpenNew, initialDocumentType, prefillClientId, onClearPrefills]);

  useEffect(() => {
    if (!initialInvoiceId) {
      consumedInitialInvoiceIdRef.current = null;
      return;
    }
    if (consumedInitialInvoiceIdRef.current === initialInvoiceId) return;
    setViewingInvoiceId(initialInvoiceId);
    const target = invoices.find((i) => i.id === initialInvoiceId);
    if (target) {
      setDocFilter(isQuoteDocument(target) ? 'quote' : 'invoice');
      consumedInitialInvoiceIdRef.current = initialInvoiceId;
      onClearInvoiceId?.();
    }
  }, [initialInvoiceId, invoices, onClearInvoiceId]);

  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [draftViewerColor, setDraftViewerColor] = useState<string | null>(null);
  const colorDebounceRef = useRef<number | null>(null);

  // Quick Record Payment Modal
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => toLocalIsoDate());
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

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

  const primaryTypeTotal = useMemo(
    () =>
      docsOfActiveType
        .filter((inv) => inv.currency === settings.defaultCurrency && inv.status !== 'Cancelled')
        .reduce((sum, inv) => sum + inv.grandTotal, 0),
    [docsOfActiveType, settings.defaultCurrency]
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
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const viewingInvoice = viewingInvoiceId
    ? invoices.find((i) => i.id === viewingInvoiceId)
    : null;

  const openPaymentModal = (inv: Invoice) => {
    setPayingInvoice(inv);
    setPayAmount(String(inv.outstandingBalance));
    setPayDate(toLocalIsoDate());
    setPayMethod(inv.currency === 'INR' ? 'UPI' : 'Bank Transfer');
    setPayRef('');
    setPayNotes('');
    setPayError(null);
  };

  useEffect(() => {
    setDraftViewerColor(null);
    setViewerColorsOpen(false);
    setViewerTemplatesOpen(false);
    if (colorDebounceRef.current) {
      window.clearTimeout(colorDebounceRef.current);
      colorDebounceRef.current = null;
    }
  }, [viewingInvoiceId]);

  useEffect(() => {
    return () => {
      if (colorDebounceRef.current) {
        window.clearTimeout(colorDebounceRef.current);
      }
    };
  }, []);

  const handleDownloadPdf = async (inv: Invoice) => {
    if (pdfBusyId === inv.id) return;
    setPdfBusyId(inv.id);
    try {
      await generateInvoicePdf(inv);
    } catch (err) {
      pushToast({
        title: 'Unable to export PDF',
        description: extractReadableError(err, 'PDF generation failed.'),
        variant: 'error',
      });
    } finally {
      setPdfBusyId(null);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice || payBusy) return;
    setPayError(null);
    const parsedAmt = Number(payAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setPayError('Payment amount must be greater than zero.');
      return;
    }
    if (parsedAmt > payingInvoice.outstandingBalance + 0.009) {
      setPayError(
        `Amount cannot exceed the outstanding balance (${formatMoney(
          payingInvoice.outstandingBalance,
          payingInvoice.currency
        )}).`
      );
      return;
    }
    setPayBusy(true);
    try {
      await recordPayment({
        invoiceId: payingInvoice.id,
        invoiceNumber: payingInvoice.invoiceNumber,
        clientId: payingInvoice.clientId,
        clientName:
          payingInvoice.clientSnapshot.company || payingInvoice.clientSnapshot.name,
        amount: parsedAmt,
        currency: payingInvoice.currency,
        paymentDate: payDate,
        method: payMethod,
        referenceNumber: payRef,
        notes: payNotes,
      });
      setPayingInvoice(null);
    } catch (err) {
      const msg = extractReadableError(err, 'Payment could not be recorded.');
      setPayError(msg);
      pushToast({
        title: 'Unable to record payment',
        description: msg,
        variant: 'error',
      });
    } finally {
      setPayBusy(false);
    }
  };

  const handleStatusUpdate = async (
    invoiceId: string,
    nextStatus: Invoice['status']
  ) => {
    if (actionBusyId === invoiceId) return;
    setActionBusyId(invoiceId);
    try {
      await updateInvoiceStatus(invoiceId, nextStatus);
    } catch (err) {
      pushToast({
        title: 'Status update failed',
        description: extractReadableError(err, 'Unable to update status.'),
        variant: 'error',
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDuplicate = async (invoiceId: string) => {
    if (actionBusyId === invoiceId) return;
    setActionBusyId(invoiceId);
    try {
      await duplicateInvoice(invoiceId);
    } catch (err) {
      pushToast({
        title: 'Duplicate failed',
        description: extractReadableError(err, 'Unable to duplicate document.'),
        variant: 'error',
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleAppearanceUpdate = async (
    invoiceId: string,
    patch: Parameters<typeof updateInvoiceAppearance>[1]
  ) => {
    try {
      await updateInvoiceAppearance(invoiceId, patch);
    } catch (err) {
      pushToast({
        title: 'Theme update failed',
        description: extractReadableError(err, 'Unable to update theme.'),
        variant: 'error',
      });
    }
  };

  const handleTemplateUpdate = async (
    invoiceId: string,
    nextTpl: InvoiceTemplateId
  ) => {
    try {
      await updateInvoiceTemplate(invoiceId, nextTpl);
    } catch (err) {
      pushToast({
        title: 'Template update failed',
        description: extractReadableError(err, 'Unable to switch template.'),
        variant: 'error',
      });
    }
  };

  const handleConvertToInvoice = async (quoteId: string) => {
    if (convertingId === quoteId) return;
    setConvertingId(quoteId);
    try {
      const created = await convertQuoteToInvoice(quoteId);
      if (created) {
        setDocFilter('invoice');
        setStatusFilter('ALL');
        setViewingInvoiceId(created.id);
      }
    } catch (err) {
      pushToast({
        title: 'Conversion failed',
        description: extractReadableError(err, 'Unable to convert quote to invoice.'),
        variant: 'error',
      });
    } finally {
      setConvertingId(null);
    }
  };

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewerColorsOpen, setViewerColorsOpen] = useState(false);
  const [viewerTemplatesOpen, setViewerTemplatesOpen] = useState(false);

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
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  };

  const controlCls =
    'px-3 py-2 text-xs rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]';
  const inputCls =
    'w-full px-3.5 py-2.5 text-sm rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]';
  const labelCls = 'block text-xs font-medium text-[var(--mute)] mb-1.5';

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
          { value: 'Viewed', label: 'Viewed' },
          { value: 'Partially Paid', label: 'Partially Paid' },
          { value: 'Paid', label: 'Paid' },
          { value: 'Overdue', label: 'Overdue' },
          ...(statusCounts['Cancelled'] ? [{ value: 'Cancelled', label: 'Cancelled' }] : []),
        ];

  const hasAdvancedFilters =
    clientFilter !== 'ALL' || Boolean(dateFrom) || Boolean(dateTo) || Boolean(minAmount) || Boolean(maxAmount);

  return (
    <div className="space-y-4">
      <SubtleProgressBar active={Boolean(pdfBusyId)} label="Preparing A4 PDF document..." />

      {/* Page Header (.ph) */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display font-bold text-[30px] sm:text-[36px] leading-[1.1] tracking-[-0.025em] text-[var(--ink)]">
            {docFilter === 'quote' ? 'Quotes' : 'Invoices'}
          </h1>
          <p className="text-[var(--mute)] mt-1.5 text-sm font-inter-num">
            {docsOfActiveType.length} {docFilter === 'quote' ? 'quotes' : 'invoices'},{' '}
            {formatMoney(primaryTypeTotal, settings.defaultCurrency)}{' '}
            {docFilter === 'quote' ? 'quoted' : 'billed'}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="min-h-[42px] sm:min-h-0 justify-center px-3.5 sm:px-4 py-2.5 text-[13px] font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-1.5 transition-all hover:-translate-y-0.5 whitespace-nowrap"
          >
            <ScanLine className="w-3.5 h-3.5 text-[var(--pri)]" /> Scan doc
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="min-h-[42px] sm:min-h-0 justify-center px-3.5 sm:px-4 py-2.5 text-[13px] font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-1.5 transition-all hover:-translate-y-0.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--mute)]" /> Import CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingInvoice(null);
              setOcrDraft(null);
              setEditorDocType('quote');
              setEditorOpen(true);
            }}
            className="min-h-[42px] sm:min-h-0 justify-center px-3.5 sm:px-4 py-2.5 text-[13px] font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-1.5 transition-all hover:-translate-y-0.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--pri)]" /> New quote
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingInvoice(null);
              setOcrDraft(null);
              setEditorDocType('invoice');
              setEditorOpen(true);
            }}
            className="min-h-[44px] sm:min-h-0 justify-center px-[18px] py-2.5 text-[14px] font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-2 transition-all hover:-translate-y-0.5 whitespace-nowrap"
          >
            <Plus className="w-[18px] h-[18px]" /> Create invoice
          </button>
        </div>
      </div>

      {/* Main Documents Card */}
      <div className="ig-card p-4 sm:p-[22px] space-y-4">
        {/* Document Type Switcher + Status Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="w-full max-w-full md:w-auto flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-1.5 pb-1 sm:pb-0"
            role="group"
            aria-label="Filter documents by status"
          >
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
                  className={`shrink-0 px-3.5 py-[7px] text-[13px] rounded-full border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)] font-medium'
                      : 'border-[var(--line)] text-[var(--mute)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
                  <em className="not-italic opacity-65 ml-1.5 font-inter-num">{count}</em>
                </button>
              );
            })}
          </div>

          <div
            className="inline-flex items-center p-1 rounded-full bg-[var(--c2)] border border-[var(--line)] shrink-0"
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
              className={`px-3.5 py-1 text-xs font-medium rounded-full transition-colors ${
                docFilter === 'invoice'
                  ? 'bg-[var(--ink)] text-[var(--bg)]'
                  : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              Invoices <span className="ml-1 font-inter-num opacity-75">{invoiceCount}</span>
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
              className={`px-3.5 py-1 text-xs font-medium rounded-full transition-colors ${
                docFilter === 'quote'
                  ? 'bg-[var(--ink)] text-[var(--bg)]'
                  : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              Quotes <span className="ml-1 font-inter-num opacity-75">{quoteCount}</span>
            </button>
          </div>
        </div>

        {/* Search + Advanced Filters Trigger */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-[340px]">
            <Search className="w-4 h-4 text-[var(--mute)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search invoices"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by invoice or client"
              className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)]"
            />
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            className={`min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-medium rounded-full border inline-flex items-center gap-1.5 transition-colors ${
              filtersOpen || hasAdvancedFilters
                ? 'border-[var(--pri)] text-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_12%,transparent)]'
                : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {hasAdvancedFilters ? 'Filters active' : 'More filters'}
          </button>
        </div>

        {filtersOpen && (
          <div className="p-3.5 rounded-[14px] bg-[var(--c2)]/60 border border-[var(--line)] grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 text-xs">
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
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className={`w-full sm:w-auto ${controlCls}`}
            />
            <input
              type="date"
              aria-label="Filter issue date to"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className={`w-full sm:w-auto ${controlCls}`}
            />
            <input
              type="number"
              aria-label="Min amount"
              placeholder="Min amt"
              value={minAmount}
              onChange={(e) => {
                setMinAmount(e.target.value);
                setPage(1);
              }}
              className={`w-full sm:w-24 ${controlCls}`}
            />
            <input
              type="number"
              aria-label="Max amount"
              placeholder="Max amt"
              value={maxAmount}
              onChange={(e) => {
                setMaxAmount(e.target.value);
                setPage(1);
              }}
              className={`w-full sm:w-24 ${controlCls}`}
            />
            <select
              aria-label="Sort invoices"
              value={`${sortField}:${sortDir}`}
              onChange={(e) => {
                const [f, d] = e.target.value.split(':');
                setSortField(f as typeof sortField);
                setSortDir(d as 'asc' | 'desc');
                setPage(1);
              }}
              className={`col-span-2 sm:col-span-1 w-full sm:w-auto ${controlCls} sm:ml-auto`}
            >
              <option value="issueDate:desc">Newest Issue Date</option>
              <option value="dueDate:asc">Earliest Due Date</option>
              <option value="grandTotal:desc">Highest Amount</option>
              <option value="invoiceNumber:asc">Invoice Number</option>
            </select>
            {hasAdvancedFilters && (
              <button
                type="button"
                onClick={() => {
                  setClientFilter('ALL');
                  setDateFrom('');
                  setDateTo('');
                  setMinAmount('');
                  setMaxAmount('');
                  setPage(1);
                }}
                className="col-span-2 sm:col-span-1 text-xs font-medium text-[var(--pri)] hover:underline px-2 py-1"
              >
                Clear filters
              </button>
            )}
          </div>
        )}

        {/* Documents Table / Empty */}
        {paged.length === 0 ? (
          <div className="py-6">
            {(() => {
              const filtersActive = Boolean(
                search.trim() || statusFilter !== 'ALL' || hasAdvancedFilters
              );
              return (
                <EmptyState
                  title={docFilter === 'quote' ? 'No quotes match' : 'No invoices match'}
                  description={
                    filtersActive
                      ? 'Clear or adjust your search query and filters to view matching documents.'
                      : docFilter === 'quote'
                        ? 'Create a price quote for a client and convert it into an invoice once approved.'
                        : 'Create your first invoice or adjust your search and filter criteria.'
                  }
                  actionLabel={
                    filtersActive
                      ? 'Clear filters'
                      : docFilter === 'quote'
                        ? 'Create Quote'
                        : 'Create Invoice'
                  }
                  onAction={() => {
                    if (filtersActive) {
                      setSearch('');
                      setStatusFilter('ALL');
                      setClientFilter('ALL');
                      setDateFrom('');
                      setDateTo('');
                      setMinAmount('');
                      setMaxAmount('');
                      setPage(1);
                    } else {
                      setEditingInvoice(null);
                      setOcrDraft(null);
                      setEditorDocType(docFilter);
                      setEditorOpen(true);
                    }
                  }}
                  icon={<FileText className="w-8 h-8" />}
                />
              );
            })()}
          </div>
        ) : (
          <>
            {/* Mobile & Tablet Document Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
              {paged.map(({ inv, effectiveStatus }) => {
                const rowIsQuote = isQuoteDocument(inv);
                const latestPay = !rowIsQuote ? latestPaymentByInvoice.get(inv.id) : undefined;
                const canDeleteRow =
                  effectiveStatus === 'Draft' ||
                  (rowIsQuote && (effectiveStatus === 'Declined' || effectiveStatus === 'Expired'));

                return (
                  <div
                    key={inv.id}
                    className="p-3.5 sm:p-4 rounded-[14px] border border-[var(--line)] bg-[var(--c2)]/35 space-y-3 flex flex-col justify-between min-w-0"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setViewingInvoiceId(inv.id)}
                          className="text-left min-w-0"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-inter-num text-sm font-medium text-[var(--ink)]">
                              {inv.invoiceNumber}
                            </span>
                            <StatusBadge status={effectiveStatus} />
                          </div>
                          <p className="text-xs text-[var(--mute)] truncate mt-1">
                            {inv.clientSnapshot.company || inv.clientSnapshot.name}
                          </p>
                        </button>
                        <div className="text-right shrink-0">
                          <p className="font-inter-num text-sm font-medium text-[var(--ink)]">
                            {formatMoney(inv.grandTotal, inv.currency)}
                          </p>
                          {!rowIsQuote && inv.outstandingBalance > 0 && inv.amountPaid > 0 && (
                            <p className="font-inter-num text-[11px] text-[var(--mute)]">
                              Bal: {formatMoney(inv.outstandingBalance, inv.currency)}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--mute)] font-inter-num">
                        <span>Issued: {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.issueDate)}</span>
                        <span>
                          {rowIsQuote ? 'Valid:' : 'Due:'}{' '}
                          {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.dueDate)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setViewingInvoiceId(inv.id)}
                        className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] inline-flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5 text-[var(--pri)]" /> Preview
                      </button>
                      <button
                        type="button"
                        disabled={pdfBusyId === inv.id}
                        onClick={() => void handleDownloadPdf(inv)}
                        className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] inline-flex items-center gap-1 disabled:opacity-40"
                      >
                        {pdfBusyId === inv.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5 text-[var(--pri)]" />}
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
                          className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Edit
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={actionBusyId === inv.id}
                        onClick={() => void handleDuplicate(inv.id)}
                        className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] inline-flex items-center gap-1 disabled:opacity-40"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </button>
                      {effectiveStatus === 'Draft' && (
                        <button
                          type="button"
                          disabled={actionBusyId === inv.id}
                          onClick={() => void handleStatusUpdate(inv.id, 'Sent')}
                          className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full bg-[color-mix(in_srgb,var(--pri)_15%,transparent)] text-[var(--pri)] inline-flex items-center gap-1 disabled:opacity-40"
                        >
                          <Send className="w-3.5 h-3.5" /> Mark Sent
                        </button>
                      )}
                      {rowIsQuote && (effectiveStatus === 'Sent' || effectiveStatus === 'Viewed') && (
                        <>
                          <button
                            type="button"
                            disabled={actionBusyId === inv.id}
                            onClick={() => void handleStatusUpdate(inv.id, 'Accepted')}
                            className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)] inline-flex items-center gap-1 disabled:opacity-40"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                          </button>
                          <button
                            type="button"
                            disabled={actionBusyId === inv.id}
                            onClick={() => void handleStatusUpdate(inv.id, 'Declined')}
                            className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full bg-[color-mix(in_srgb,var(--bad)_15%,transparent)] text-[var(--bad)] inline-flex items-center gap-1 disabled:opacity-40"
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
                          className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full bg-[color-mix(in_srgb,var(--pri)_15%,transparent)] text-[var(--pri)] inline-flex items-center gap-1 disabled:opacity-40"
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
                            className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)] inline-flex items-center gap-1"
                          >
                            <CreditCard className="w-3.5 h-3.5" /> Pay
                          </button>
                        )}
                      {latestPay && (
                        <button
                          type="button"
                          onClick={() => setReceiptPayment(latestPay)}
                          className="min-h-[34px] sm:min-h-[32px] px-2.5 py-1.5 text-[11px] font-medium rounded-full bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)] inline-flex items-center gap-1"
                        >
                          <Receipt className="w-3.5 h-3.5" /> Receipt
                        </button>
                      )}
                      {canDeleteRow ? (
                        <button
                          type="button"
                          aria-label={`Delete ${inv.invoiceNumber}`}
                          onClick={() => setDeleteConfirmId(inv.id)}
                          className="ml-auto min-w-[34px] min-h-[34px] grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--bad)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        effectiveStatus !== 'Cancelled' && (
                          <button
                            type="button"
                            aria-label={`Cancel ${inv.invoiceNumber}`}
                            onClick={() => setCancelConfirmId(inv.id)}
                            className="ml-auto min-w-[34px] min-h-[34px] grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--bad)]"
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

            {/* Desktop Borderless Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="text-xs font-medium text-[var(--mute)]">
                    <th className="px-2.5 xl:px-3 pb-3 font-medium">
                      {docFilter === 'quote' ? 'Quote' : 'Invoice'}
                    </th>
                    <th className="px-2.5 xl:px-3 pb-3 font-medium">Client</th>
                    <th className="px-2.5 xl:px-3 pb-3 font-medium">Issued</th>
                    <th className="px-2.5 xl:px-3 pb-3 font-medium">
                      {docFilter === 'quote' ? 'Valid Until' : 'Due'}
                    </th>
                    <th className="px-2.5 xl:px-3 pb-3 text-right font-medium">Amount</th>
                    <th className="px-2.5 xl:px-3 pb-3 text-right font-medium">Status</th>
                    <th className="px-2.5 xl:px-3 pb-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map(({ inv, effectiveStatus }) => {
                    const rowIsQuote = isQuoteDocument(inv);
                    const latestPay = !rowIsQuote ? latestPaymentByInvoice.get(inv.id) : undefined;
                    const canDeleteRow =
                      effectiveStatus === 'Draft' ||
                      (rowIsQuote && (effectiveStatus === 'Declined' || effectiveStatus === 'Expired'));

                    return (
                      <tr
                        key={inv.id}
                        tabIndex={0}
                        onClick={() => setViewingInvoiceId(inv.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') setViewingInvoiceId(inv.id);
                        }}
                        className="cursor-pointer hover:bg-[color-mix(in_srgb,var(--c2)_75%,transparent)] transition-colors"
                      >
                        <td className="px-2.5 xl:px-3 py-3.5 border-t border-[var(--line)] whitespace-nowrap">
                          <span className="font-inter-num font-medium text-[var(--ink)]">
                            {inv.invoiceNumber}
                          </span>
                        </td>
                        <td className="px-2.5 xl:px-3 py-3.5 border-t border-[var(--line)] text-[var(--ink)] truncate max-w-[140px] xl:max-w-[200px]">
                          {inv.clientSnapshot.company || inv.clientSnapshot.name}
                        </td>
                        <td className="px-2.5 xl:px-3 py-3.5 border-t border-[var(--line)] font-inter-num text-[var(--mute)] whitespace-nowrap">
                          {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.issueDate)}
                        </td>
                        <td className="px-2.5 xl:px-3 py-3.5 border-t border-[var(--line)] font-inter-num text-[var(--mute)] whitespace-nowrap">
                          {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.dueDate)}
                        </td>
                        <td className="px-2.5 xl:px-3 py-3.5 border-t border-[var(--line)] text-right whitespace-nowrap">
                          <span className="font-inter-num font-medium text-[var(--ink)]">
                            {formatMoney(inv.grandTotal, inv.currency)}
                          </span>
                          {!rowIsQuote && inv.outstandingBalance > 0 && inv.amountPaid > 0 && (
                            <p className="font-inter-num text-[11px] text-[var(--mute)]">
                              Bal: {formatMoney(inv.outstandingBalance, inv.currency)}
                            </p>
                          )}
                        </td>
                        <td className="px-2.5 xl:px-3 py-3.5 border-t border-[var(--line)] text-right whitespace-nowrap">
                          <StatusBadge status={effectiveStatus} />
                        </td>
                        <td
                          className="px-2.5 xl:px-3 py-3.5 border-t border-[var(--line)] text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              title="Preview & Templates"
                              aria-label={`View ${inv.invoiceNumber}`}
                              onClick={() => setViewingInvoiceId(inv.id)}
                              className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--pri)] hover:bg-[var(--c2)] transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Download PDF"
                              disabled={pdfBusyId === inv.id}
                              aria-label={`Download PDF for ${inv.invoiceNumber}`}
                              onClick={() => void handleDownloadPdf(inv)}
                              className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--pri)] hover:bg-[var(--c2)] disabled:opacity-40 transition-colors"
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
                                className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={actionBusyId === inv.id}
                              title={rowIsQuote ? 'Duplicate Quote' : 'Duplicate Invoice'}
                              aria-label={`Duplicate ${inv.invoiceNumber}`}
                              onClick={() => void handleDuplicate(inv.id)}
                              className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] disabled:opacity-40 transition-colors"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {effectiveStatus === 'Draft' && (
                              <button
                                type="button"
                                disabled={actionBusyId === inv.id}
                                title="Mark as Sent"
                                aria-label={`Mark ${inv.invoiceNumber} as sent`}
                                onClick={() => void handleStatusUpdate(inv.id, 'Sent')}
                                className="p-1.5 rounded-full text-[var(--pri)] hover:bg-[var(--c2)] disabled:opacity-40 transition-colors"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {rowIsQuote && (effectiveStatus === 'Sent' || effectiveStatus === 'Viewed') && (
                              <>
                                <button
                                  type="button"
                                  disabled={actionBusyId === inv.id}
                                  title="Mark Accepted"
                                  aria-label={`Mark ${inv.invoiceNumber} as accepted`}
                                  onClick={() => void handleStatusUpdate(inv.id, 'Accepted')}
                                  className="p-1.5 rounded-full text-[var(--ok)] hover:bg-[var(--c2)] disabled:opacity-40 transition-colors"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusyId === inv.id}
                                  title="Mark Declined"
                                  aria-label={`Mark ${inv.invoiceNumber} as declined`}
                                  onClick={() => void handleStatusUpdate(inv.id, 'Declined')}
                                  className="p-1.5 rounded-full text-[var(--bad)] hover:bg-[var(--c2)] disabled:opacity-40 transition-colors"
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
                                className="p-1.5 rounded-full text-[var(--pri)] hover:bg-[var(--c2)] disabled:opacity-40 transition-colors"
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
                                  className="p-1.5 rounded-full text-[var(--ok)] hover:bg-[var(--c2)] transition-colors"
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
                                className="p-1.5 rounded-full text-[var(--ok)] hover:bg-[var(--c2)] transition-colors"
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
                                className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[var(--c2)] transition-colors"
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
                                  className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[var(--c2)] transition-colors"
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
              <div className="pt-4 border-t border-[var(--line)] flex items-center justify-between text-xs text-[var(--mute)]">
                <span className="font-inter-num">
                  Page {currentPage} of {totalPages} ({filtered.length}{' '}
                  {docFilter === 'quote' ? 'quotes' : 'invoices'})
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                    className="px-3.5 py-1.5 rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] disabled:opacity-40 hover:border-[var(--pri)] transition-colors"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3.5 py-1.5 rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] disabled:opacity-40 hover:border-[var(--pri)] transition-colors"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Invoice Document Viewer + Template & Color Theme Switcher Modal */}
      {viewingInvoice && (() => {
        const viewerTplId = normalizeTemplateId(viewingInvoice.templateId);
        const activeViewerTheme = resolveInvoiceTheme(
          viewerTplId,
          viewingInvoice.colorTheme,
          viewingInvoice.accentColor
        );
        const tplDefTheme = TEMPLATE_DEFAULT_THEMES[viewerTplId];
        const isDefaultViewerTheme =
          activeViewerTheme.primary === tplDefTheme.primary &&
          activeViewerTheme.tableHeader === tplDefTheme.tableHeader &&
          activeViewerTheme.totalHighlight === tplDefTheme.totalHighlight;

        const viewerStatus = getEffectiveInvoiceStatus(viewingInvoice);
        const isViewerLocked = viewerStatus === 'Cancelled';

        return (
          <ModalPortal>
            <div
              className="print-modal-backdrop fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex flex-col overflow-hidden"
              role="dialog"
              aria-modal="true"
              aria-label={`Preview ${viewingInvoice.invoiceNumber}`}
            >
              <div className="no-print px-3.5 py-2.5 sm:px-6 sm:py-3.5 bg-[var(--card)] border-b border-[var(--line)] text-[var(--ink)] flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    aria-label="Close invoice preview"
                    onClick={() => setViewingInvoiceId(null)}
                    className="w-10 h-10 sm:w-8 sm:h-8 rounded-full border border-[var(--line)] bg-[var(--c2)] grid place-items-center text-[var(--mute)] hover:text-[var(--ink)]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <span className="font-inter-num text-sm font-medium">
                    {viewingInvoice.invoiceNumber}
                  </span>
                  <StatusBadge status={viewerStatus} />
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
                  {!isViewerLocked && (
                    <>
                      <button
                        type="button"
                        onClick={() => setViewerColorsOpen((v) => !v)}
                        aria-expanded={viewerColorsOpen}
                        aria-label="Toggle color themes"
                        className={`md:hidden min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-full border inline-flex items-center gap-1.5 ${
                          viewerColorsOpen
                            ? 'border-[var(--pri)] text-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_12%,transparent)]'
                            : 'bg-[var(--c2)] border-[var(--line)] text-[var(--ink)]'
                        }`}
                      >
                        <Palette className="w-3.5 h-3.5" />
                        <span>Color</span>
                      </button>

                      {/* Inline Multi-Token Color Theme Picker */}
                      <div
                        className={`${
                          viewerColorsOpen ? 'flex w-full order-last' : 'hidden'
                        } md:flex md:w-auto md:order-none items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--c2)] border border-[var(--line)] overflow-x-auto`}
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
                              onClick={() => {
                                setDraftViewerColor(null);
                                void handleAppearanceUpdate(viewingInvoice.id, {
                                  colorTheme: preset,
                                });
                              }}
                              className={`w-5 h-5 md:w-4 md:h-4 shrink-0 rounded-full border ${
                                active
                                  ? 'ring-2 ring-offset-1 ring-[var(--pri)] border-white'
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
                              onClick={() => {
                                setDraftViewerColor(null);
                                void handleAppearanceUpdate(viewingInvoice.id, {
                                  colorTheme: saved.theme,
                                });
                              }}
                              className={`w-5 h-5 md:w-4 md:h-4 shrink-0 rounded-full border ${
                                active
                                  ? 'ring-2 ring-offset-1 ring-[var(--pri)] border-white'
                                  : 'border-black/20'
                              }`}
                              style={{ backgroundColor: saved.theme.primary }}
                            />
                          );
                        })}
                        <input
                          type="color"
                          aria-label="Custom viewer theme primary color"
                          value={draftViewerColor || activeViewerTheme.primary}
                          onChange={(e) => {
                            const nextHex = e.target.value.toUpperCase();
                            setDraftViewerColor(nextHex);
                            if (colorDebounceRef.current) {
                              window.clearTimeout(colorDebounceRef.current);
                            }
                            const targetId = viewingInvoice.id;
                            colorDebounceRef.current = window.setTimeout(() => {
                              void handleAppearanceUpdate(targetId, {
                                colorTheme: buildThemeFromPrimary(nextHex, 'Custom Theme'),
                              });
                            }, 280);
                          }}
                          className="w-6 h-6 md:w-5 md:h-5 p-0 border-0 rounded cursor-pointer bg-transparent shrink-0"
                        />
                        {!isDefaultViewerTheme && (
                          <button
                            type="button"
                            title="Reset to template default theme"
                            onClick={() => {
                              setDraftViewerColor(null);
                              void handleAppearanceUpdate(viewingInvoice.id, {
                                colorTheme: TEMPLATE_DEFAULT_THEMES[viewerTplId],
                              });
                            }}
                            className="text-[11px] text-[var(--pri)] hover:underline ml-0.5 shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5 md:w-3 md:h-3" />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        aria-expanded={viewerTemplatesOpen}
                        onClick={() => setViewerTemplatesOpen((v) => !v)}
                        className={`min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-full border inline-flex items-center gap-1.5 transition-colors ${
                          viewerTemplatesOpen
                            ? 'border-[var(--pri)] text-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_12%,transparent)]'
                            : 'bg-[var(--c2)] border-[var(--line)] text-[var(--ink)] hover:border-[var(--pri)]'
                        }`}
                      >
                        <LayoutTemplate className="w-3.5 h-3.5 text-[var(--pri)]" />
                        <span>
                          {TEMPLATE_CATALOG.find((t) => t.id === viewerTplId)?.name || 'Template'}
                        </span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    disabled={pdfBusyId === viewingInvoice.id}
                    onClick={() => void handleDownloadPdf(viewingInvoice)}
                    className="min-h-[38px] sm:min-h-0 px-4 py-1.5 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {pdfBusyId === viewingInvoice.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                    {pdfBusyId === viewingInvoice.id ? 'Exporting...' : 'Download PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                  {isQuoteDocument(viewingInvoice) ? (
                    !isViewerLocked && (
                      <button
                        type="button"
                        disabled={convertingId === viewingInvoice.id}
                        onClick={() => void handleConvertToInvoice(viewingInvoice.id)}
                        className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-full bg-[var(--ok)] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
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
                          className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-full bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)] inline-flex items-center gap-1.5"
                        >
                          <Receipt className="w-3.5 h-3.5" /> View Receipt
                        </button>
                      )}
                      {viewerStatus !== 'Paid' &&
                        viewerStatus !== 'Draft' &&
                        !isViewerLocked && (
                          <>
                            {onNavigate && (
                              <button
                                type="button"
                                onClick={() => {
                                  const targetId = viewingInvoice.id;
                                  setViewingInvoiceId(null);
                                  onNavigate({ page: 'payments', invoiceId: targetId });
                                }}
                                className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--pri)] hover:border-[var(--pri)] inline-flex items-center gap-1.5 transition-colors"
                              >
                                <QrCode className="w-3.5 h-3.5" /> UPI QR
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openPaymentModal(viewingInvoice)}
                              className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-full bg-[var(--ok)] text-white inline-flex items-center gap-1.5"
                            >
                              <CreditCard className="w-3.5 h-3.5" /> Record Payment
                            </button>
                          </>
                        )}
                    </>
                  )}
                </div>
              </div>

              {viewerTemplatesOpen && !isViewerLocked && (
                <div className="no-print px-3.5 sm:px-6 py-4 bg-[var(--card)] border-b border-[var(--line)] max-h-[42vh] overflow-y-auto">
                  <div className="max-w-[800px] mx-auto space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-wider text-[var(--mute)]">
                        SWITCH TEMPLATE LAYOUT
                      </span>
                      <button
                        type="button"
                        onClick={() => setViewerTemplatesOpen(false)}
                        className="text-xs text-[var(--mute)] hover:text-[var(--ink)]"
                      >
                        Close
                      </button>
                    </div>
                    <TemplateGalleryCards
                      compact
                      selectedTemplateId={viewerTplId}
                      activeColorTheme={activeViewerTheme}
                      onSelect={(nextTpl) => {
                        void handleTemplateUpdate(viewingInvoice.id, nextTpl);
                        setViewerTemplatesOpen(false);
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="print-modal-scroll flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-6 md:p-10 bg-[var(--bg)]">
                <div className="max-w-[800px] mx-auto overflow-x-auto print:overflow-visible">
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
          key={`editor-${editorSessionId}-${editingInvoice?.id || 'new'}`}
          open={editorOpen}
          editingInvoice={editingInvoice}
          initialDocumentType={
            editingInvoice
              ? isQuoteDocument(editingInvoice)
                ? 'quote'
                : 'invoice'
              : ocrDraft
                ? ocrDraft.documentType
                : editorDocType
          }
          prefillClientId={editorPrefillClientId}
          ocrDraft={editingInvoice ? null : ocrDraft}
          onClose={() => {
            setEditorOpen(false);
            setEditingInvoice(null);
            setOcrDraft(null);
            setEditorPrefillClientId(undefined);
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
              className="my-auto w-full max-w-md bg-[var(--card)] border border-[var(--line)] rounded-[20px] p-5 sm:p-6 shadow-[var(--sh)] space-y-4 text-[var(--ink)]"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="record-pay-title" className="font-display text-lg font-semibold font-inter-num">
                  Record Payment · {payingInvoice.invoiceNumber}
                </h2>
                <button
                  type="button"
                  disabled={payBusy}
                  aria-label="Close payment modal"
                  onClick={() => setPayingInvoice(null)}
                  className="w-8 h-8 grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors shrink-0 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--mute)] font-inter-num">
                  Outstanding balance:{' '}
                  <span className="font-medium text-[var(--ink)]">
                    {formatMoney(payingInvoice.outstandingBalance, payingInvoice.currency)}
                  </span>
                </p>
                {onNavigate && (
                  <button
                    type="button"
                    disabled={payBusy}
                    onClick={() => {
                      const targetId = payingInvoice.id;
                      setPayingInvoice(null);
                      onNavigate({ page: 'payments', invoiceId: targetId });
                    }}
                    className="text-xs font-medium text-[var(--pri)] hover:underline inline-flex items-center gap-1"
                  >
                    <QrCode className="w-3.5 h-3.5" /> Generate UPI QR
                  </button>
                )}
              </div>
              {payError && (
                <p
                  role="alert"
                  className="text-xs rounded-[10px] border border-[var(--bad)]/35 bg-[var(--bad)]/10 text-[var(--bad)] px-3 py-2"
                >
                  {payError}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pay-amt" className={labelCls}>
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
                    className={`${inputCls} font-inter-num font-medium`}
                  />
                </div>
                <div>
                  <label htmlFor="pay-dt" className={labelCls}>
                    Payment Date
                  </label>
                  <input
                    id="pay-dt"
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pay-method" className={labelCls}>
                    Method
                  </label>
                  <select
                    id="pay-method"
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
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
                  <label htmlFor="pay-ref" className={labelCls}>
                    Reference #
                  </label>
                  <input
                    id="pay-ref"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Optional txn ref"
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="pay-notes" className={labelCls}>
                  Notes
                </label>
                <textarea
                  id="pay-notes"
                  rows={2}
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={payBusy}
                  onClick={() => setPayingInvoice(null)}
                  className="min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={payBusy}
                  className="min-h-[42px] sm:min-h-0 px-5 py-2 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-1.5 disabled:opacity-60"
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
        busy={cancelBusy}
        onCancel={() => {
          if (!cancelBusy) setCancelConfirmId(null);
        }}
        onConfirm={async () => {
          if (!cancelConfirmId || cancelBusy) return;
          setCancelBusy(true);
          try {
            await updateInvoiceStatus(cancelConfirmId, 'Cancelled');
            setCancelConfirmId(null);
          } catch (err) {
            pushToast({
              title: 'Unable to cancel invoice',
              description: extractReadableError(err, 'Could not cancel document.'),
              variant: 'error',
            });
          } finally {
            setCancelBusy(false);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteConfirmId)}
        title="Delete document?"
        description="This permanently deletes the document and its line items."
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onCancel={() => {
          if (!deleteBusy) setDeleteConfirmId(null);
        }}
        onConfirm={async () => {
          if (!deleteConfirmId || deleteBusy) return;
          setDeleteBusy(true);
          try {
            await deleteDraftInvoice(deleteConfirmId);
            if (viewingInvoiceId === deleteConfirmId) {
              setViewingInvoiceId(null);
            }
            setDeleteConfirmId(null);
          } catch (err) {
            pushToast({
              title: 'Unable to delete document',
              description: extractReadableError(err, 'Could not delete document.'),
              variant: 'error',
            });
          } finally {
            setDeleteBusy(false);
          }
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

      <DocumentScannerModal
        open={scannerOpen}
        defaultCurrency={settings.defaultCurrency}
        defaultTaxRate={settings.defaultTaxRate}
        defaultPaymentTerms={settings.defaultPaymentTerms}
        onClose={() => setScannerOpen(false)}
        onApplyDraft={(draft) => {
          setScannerOpen(false);
          setEditingInvoice(null);
          setEditorDocType(draft.documentType);
          setDocFilter(draft.documentType);
          setOcrDraft(draft);
          setEditorOpen(true);
        }}
      />
    </div>
  );
};
