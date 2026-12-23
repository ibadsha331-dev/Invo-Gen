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
  MoreHorizontal,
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
import { getEffectiveInvoiceStatus, getPaymentReceiptNumber, isQuoteDocument, toLocalIsoDate } from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import {
  INVOICE_THEME_PRESETS,
  TEMPLATE_DEFAULT_THEMES,
  buildThemeFromPrimary,
  normalizeTemplateId,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
import { generateInvoicePdf } from '../../lib/pdfGenerator';
import { formatClientName, formatClientPrimaryLabel, formatClientSelectLabel } from '../../lib/salutation';
import { DocumentScannerModal, type OcrReviewedDraft } from '../invoices/DocumentScannerModal';
import { InvoiceTemplateRenderer, TEMPLATE_CATALOG } from '../invoices/InvoiceTemplateRenderer';
import { PaymentReceiptModal } from '../invoices/PaymentReceiptModal';
import { CsvImportModal } from '../modals/CsvImportModal';
import { ClientAvatar } from '../ui/DataViz';
import { InlineSpinner, SubtleProgressBar } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, ModalPortal, StatusBadge } from '../ui/SharedUi';
import { InvoiceEditorModal } from './InvoiceEditorModal';
import type { WorkspaceNavTarget } from './DashboardView';
import type {
  DocumentType,
  Invoice,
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
  initialEditInvoiceId?: string;
  onClearInvoiceId?: () => void;
  initialOpenNew?: boolean;
  initialDocumentType?: DocumentType;
  prefillClientId?: string;
  onClearPrefills?: () => void;
  onNavigate?: (
    target: WorkspaceNavTarget,
    opts?: { settingsSection?: 'overview' | 'extended' | 'account' }
  ) => void;
}> = ({
  initialInvoiceId,
  initialEditInvoiceId,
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
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const [ocrDraft, setOcrDraft] = useState<OcrReviewedDraft | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [viewingInvoiceId, setViewingInvoiceId] = useState<string | null>(null);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(
    initialInvoiceId || null
  );
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);
  const consumedInitialInvoiceIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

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
    setSelectedWorkspaceId(initialInvoiceId);
    const target = invoices.find((i) => i.id === initialInvoiceId);
    if (target) {
      setDocFilter(isQuoteDocument(target) ? 'quote' : 'invoice');
      if (initialEditInvoiceId === initialInvoiceId && target.status !== 'Cancelled') {
        setEditingInvoice(target);
        setEditorDocType(isQuoteDocument(target) ? 'quote' : 'invoice');
        setEditorOpen(true);
      } else {
        const isNarrow = typeof window !== 'undefined' && window.innerWidth < 1024;
        if (isNarrow) {
          setViewingInvoiceId(initialInvoiceId);
        }
      }
      consumedInitialInvoiceIdRef.current = initialInvoiceId;
      onClearInvoiceId?.();
    }
  }, [initialInvoiceId, initialEditInvoiceId, invoices, onClearInvoiceId]);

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
  const payInFlightRef = useRef(false);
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

  const paymentsByInvoice = useMemo(() => {
    const map = new Map<string, Payment[]>();
    const sorted = [...payments].sort((a, b) =>
      (b.paymentDate || '').localeCompare(a.paymentDate || '')
    );
    for (const p of sorted) {
      if (!p.invoiceId) continue;
      const list = map.get(p.invoiceId) ?? [];
      list.push(p);
      map.set(p.invoiceId, list);
    }
    return map;
  }, [payments]);

  const latestPaymentByInvoice = useMemo(() => {
    const map = new Map<string, Payment>();
    paymentsByInvoice.forEach((list, invId) => {
      if (list[0]) map.set(invId, list[0]);
    });
    return map;
  }, [paymentsByInvoice]);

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
          const cli = formatClientPrimaryLabel(inv.clientSnapshot).toLowerCase();
          const contact = formatClientName(
            inv.clientSnapshot.name,
            inv.clientSnapshot.salutation
          ).toLowerCase();
          return (
            inv.invoiceNumber.toLowerCase().includes(q) || cli.includes(q) || contact.includes(q)
          );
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

  const activeWorkspaceEntry = useMemo(() => {
    if (filtered.length === 0) return null;
    if (selectedWorkspaceId) {
      const hit = filtered.find((entry) => entry.inv.id === selectedWorkspaceId);
      if (hit) return hit;
    }
    return filtered[0];
  }, [filtered, selectedWorkspaceId]);

  useEffect(() => {
    if (filtered.length === 0) return;
    if (!selectedWorkspaceId || !filtered.some((e) => e.inv.id === selectedWorkspaceId)) {
      setSelectedWorkspaceId(filtered[0].inv.id);
    }
  }, [filtered, selectedWorkspaceId]);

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
    if (!payingInvoice || payBusy || payInFlightRef.current) return;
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
    payInFlightRef.current = true;
    setPayBusy(true);
    try {
      await recordPayment({
        invoiceId: payingInvoice.id,
        invoiceNumber: payingInvoice.invoiceNumber,
        clientId: payingInvoice.clientId,
        clientName: formatClientPrimaryLabel(payingInvoice.clientSnapshot),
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
      payInFlightRef.current = false;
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
    'px-3 h-[38px] text-xs rounded-[10px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]';
  const inputCls =
    'w-full px-3.5 py-2 text-sm rounded-[10px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]';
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
    <div className="space-y-6">
      <SubtleProgressBar active={Boolean(pdfBusyId)} label="Preparing A4 PDF document..." />

      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="ig-page-title">
            {docFilter === 'quote' ? 'Quotes' : 'Invoices'}
          </h1>
          <p className="ig-page-subtitle font-inter-num">
            {docsOfActiveType.length} {docFilter === 'quote' ? 'quotes' : 'invoices'} ·{' '}
            {formatMoney(primaryTypeTotal, settings.defaultCurrency)}{' '}
            {docFilter === 'quote' ? 'quoted' : 'billed'}
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div ref={moreMenuRef} className="relative">
            <button
              type="button"
              aria-label="More invoice actions"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((v) => !v)}
              className="ig-btn-secondary"
            >
              <MoreHorizontal className="w-4 h-4 text-[var(--mute)]" />
              <span className="hidden sm:inline">More</span>
            </button>
            {moreMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 w-48 bg-[var(--card)] border border-[var(--line)] rounded-[12px] shadow-[var(--sh-sm)] p-1.5 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setScannerOpen(true);
                  }}
                  className="w-full px-3 py-2 rounded-[8px] text-[13px] text-[var(--ink)] hover:bg-[var(--c2)] flex items-center gap-2.5 text-left transition-colors"
                >
                  <ScanLine className="w-4 h-4 text-[var(--pri)]" />
                  Scan document
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setImportOpen(true);
                  }}
                  className="w-full px-3 py-2 rounded-[8px] text-[13px] text-[var(--ink)] hover:bg-[var(--c2)] flex items-center gap-2.5 text-left transition-colors"
                >
                  <Upload className="w-4 h-4 text-[var(--mute)]" />
                  Import CSV
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setEditingInvoice(null);
                    setOcrDraft(null);
                    setEditorDocType(docFilter === 'quote' ? 'invoice' : 'quote');
                    setEditorOpen(true);
                  }}
                  className="w-full px-3 py-2 rounded-[8px] text-[13px] text-[var(--ink)] hover:bg-[var(--c2)] flex items-center gap-2.5 text-left transition-colors"
                >
                  <Plus className="w-4 h-4 text-[var(--mute)]" />
                  {docFilter === 'quote' ? 'New invoice' : 'New quote'}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingInvoice(null);
              setOcrDraft(null);
              setEditorDocType(docFilter);
              setEditorOpen(true);
            }}
            className="ig-btn-primary flex-1 sm:flex-none"
          >
            <Plus className="w-4 h-4" />
            {docFilter === 'quote' ? 'New quote' : 'Create invoice'}
          </button>
        </div>
      </div>

      {/* Connected Workspace Toolbar */}
      <div className="ig-card p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            className="w-full max-w-full lg:w-auto flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-1.5 pb-1 sm:pb-0"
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
                  className={`shrink-0 h-[32px] px-3 text-[12px] rounded-[8px] border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[var(--pri)] text-white border-transparent font-medium'
                      : 'bg-[var(--card)] border-[var(--line)] text-[var(--mute)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {tab.label}
                  <em
                    className={`not-italic ml-1.5 font-inter-num ${
                      active ? 'opacity-80' : 'opacity-65'
                    }`}
                  >
                    {count}
                  </em>
                </button>
              );
            })}
          </div>

          <div
            className="inline-flex items-center p-0.5 rounded-[10px] bg-[var(--c2)] border border-[var(--line)] shrink-0"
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
              className={`px-3 h-[30px] text-xs font-medium rounded-[8px] transition-colors cursor-pointer ${
                docFilter === 'invoice'
                  ? 'bg-[var(--nav-bg)] text-white dark:bg-white dark:text-[#17212d]'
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
              className={`px-3 h-[30px] text-xs font-medium rounded-[8px] transition-colors cursor-pointer ${
                docFilter === 'quote'
                  ? 'bg-[var(--nav-bg)] text-white dark:bg-white dark:text-[#17212d]'
                  : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              Quotes <span className="ml-1 font-inter-num opacity-75">{quoteCount}</span>
            </button>
          </div>
        </div>

        {/* Search + Advanced Filters Trigger */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-[var(--line)]">
          <div className="relative w-full sm:max-w-[360px]">
            <Search className="w-4 h-4 text-[var(--mute)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search invoices"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={docFilter === 'quote' ? 'Search quotes or client...' : 'Search invoice # or client...'}
              className="w-full h-[38px] pl-9 pr-3 text-[13px] rounded-[10px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] focus:bg-[var(--card)] transition-colors"
            />
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            className={`h-[38px] px-3.5 text-xs font-medium rounded-[10px] border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              filtersOpen || hasAdvancedFilters
                ? 'border-[var(--pri)] text-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_10%,transparent)]'
                : 'border-[var(--line)] bg-[var(--card)] text-[var(--mute)] hover:text-[var(--ink)] hover:border-[var(--pri-bright)]'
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
                  {formatClientSelectLabel(c)}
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

      </div>

      {/* Contrasting Split-View Invoice Workspace */}
      {filtered.length === 0 ? (
        <div className="py-2">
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
        <div className="ig-card p-3 sm:p-4 lg:p-5">
          {/* Mobile & Tablet Cards */}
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
                  className="rounded-[12px] border border-[var(--line)] bg-[var(--card)] p-4 space-y-3 flex flex-col justify-between min-w-0"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setViewingInvoiceId(inv.id)}
                        className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                      >
                        <ClientAvatar name={formatClientPrimaryLabel(inv.clientSnapshot)} className="!w-9 !h-9 !rounded-[8px]" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-inter-num text-sm font-semibold text-[var(--ink)]">
                              {inv.invoiceNumber}
                            </span>
                            <StatusBadge status={effectiveStatus} />
                          </div>
                          <p className="text-xs text-[var(--mute)] truncate mt-0.5">
                            {formatClientPrimaryLabel(inv.clientSnapshot)}
                          </p>
                        </div>
                      </button>
                      <div className="text-right shrink-0">
                        <p className="font-inter-num text-sm font-semibold text-[var(--ink)]">
                          {formatMoney(inv.grandTotal, inv.currency)}
                        </p>
                        {!rowIsQuote && inv.outstandingBalance > 0 && inv.amountPaid > 0 && (
                          <p className="font-inter-num text-[11px] text-[var(--mute)]">
                            Bal: {formatMoney(inv.outstandingBalance, inv.currency)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--mute)] font-inter-num">
                      <span>Issued: {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.issueDate)}</span>
                      <span>
                        {rowIsQuote ? 'Valid:' : 'Due:'}{' '}
                        {effectiveStatus === 'Draft' ? '—' : formatDisplayDate(inv.dueDate)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[var(--line)]">
                    <button
                      type="button"
                      onClick={() => setViewingInvoiceId(inv.id)}
                      className="ig-btn-secondary !min-h-[32px] !px-2.5 !text-[11.5px]"
                    >
                      <Eye className="w-3.5 h-3.5" /> Preview
                    </button>
                    <button
                      type="button"
                      disabled={pdfBusyId === inv.id}
                      onClick={() => void handleDownloadPdf(inv)}
                      className="ig-btn-secondary !min-h-[32px] !px-2.5 !text-[11.5px]"
                    >
                      {pdfBusyId === inv.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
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
                        className="ig-btn-secondary !min-h-[32px] !px-2.5 !text-[11.5px]"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                    )}
                    {!rowIsQuote &&
                      effectiveStatus !== 'Draft' &&
                      effectiveStatus !== 'Paid' &&
                      effectiveStatus !== 'Cancelled' && (
                        <button
                          type="button"
                          onClick={() => openPaymentModal(inv)}
                          className="ig-btn-primary !min-h-[32px] !px-2.5 !text-[11.5px]"
                        >
                          <CreditCard className="w-3.5 h-3.5" /> Pay
                        </button>
                      )}
                    {latestPay && (
                      <button
                        type="button"
                        onClick={() => setReceiptPayment(latestPay)}
                        className="min-h-[32px] px-2.5 py-1 text-[11.5px] font-medium rounded-[8px] bg-[#E9F5EE] text-[#157347] dark:bg-[#157347]/22 dark:text-[#6EE7B7] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" /> Receipt
                      </button>
                    )}
                    {canDeleteRow ? (
                      <button
                        type="button"
                        aria-label={`Delete ${inv.invoiceNumber}`}
                        onClick={() => setDeleteConfirmId(inv.id)}
                        className="ml-auto min-w-[32px] min-h-[32px] grid place-items-center rounded-[8px] text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[color-mix(in_srgb,var(--bad)_12%,transparent)] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      effectiveStatus !== 'Cancelled' && (
                        <button
                          type="button"
                          aria-label={`Cancel ${inv.invoiceNumber}`}
                          onClick={() => setCancelConfirmId(inv.id)}
                          className="ml-auto min-w-[32px] min-h-[32px] grid place-items-center rounded-[8px] text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[color-mix(in_srgb,var(--bad)_12%,transparent)] transition-colors cursor-pointer"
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

          {/* Desktop Split View */}
          <div className="hidden lg:grid lg:grid-cols-12 gap-5 items-stretch min-h-[540px]">
            {/* Left Scrollable List */}
            <div className="lg:col-span-5 flex flex-col min-w-0">
              <div className="flex items-center justify-between gap-2 px-1 pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--ink)] truncate">
                    {statusFilter === 'ALL'
                      ? docFilter === 'quote'
                        ? 'All quotes'
                        : 'All invoices'
                      : `${statusFilter} ${docFilter === 'quote' ? 'quotes' : 'invoices'}`}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--c2)] text-[11px] font-medium font-inter-num text-[var(--mute)]">
                    {filtered.length}
                  </span>
                </div>
                {totalPages > 1 && (
                  <span className="text-[11.5px] font-inter-num text-[var(--mute)] shrink-0">
                    {currentPage}/{totalPages}
                  </span>
                )}
              </div>

              <div className="flex-1 space-y-1 overflow-y-auto max-h-[560px] pr-1">
                {paged.map(({ inv, effectiveStatus }) => {
                  const rowIsQuote = isQuoteDocument(inv);
                  const isSelected = activeWorkspaceEntry?.inv.id === inv.id;
                  const clientLabel = formatClientPrimaryLabel(inv.clientSnapshot);
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => setSelectedWorkspaceId(inv.id)}
                      className={`w-full rounded-[10px] px-3 py-2.5 flex items-center gap-3 text-left transition-colors border cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--pri-soft)] border-[color-mix(in_srgb,var(--pri)_28%,transparent)]'
                          : 'bg-transparent border-transparent hover:bg-[var(--surface-soft)] hover:border-[var(--line)]'
                      }`}
                    >
                      <ClientAvatar
                        name={clientLabel}
                        className="!w-8 !h-8 !rounded-[8px] !text-[11px]"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="font-inter-num text-[13px] font-semibold text-[var(--ink)] truncate block">
                          {inv.invoiceNumber}
                        </span>
                        <p className="text-[12px] text-[var(--mute)] truncate mt-0.5">
                          {clientLabel} ·{' '}
                          {effectiveStatus === 'Draft'
                            ? 'Draft'
                            : rowIsQuote
                              ? `Valid ${formatDisplayDate(inv.dueDate)}`
                              : `Due ${formatDisplayDate(inv.dueDate)}`}
                        </p>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="font-inter-num text-[13px] font-semibold text-[var(--ink)] whitespace-nowrap">
                          {formatMoney(inv.grandTotal, inv.currency)}
                        </span>
                        <StatusBadge status={effectiveStatus} />
                      </div>
                    </button>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="pt-3 mt-2 border-t border-[var(--line)] flex items-center justify-between text-xs text-[var(--mute)] px-1">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                    className="ig-btn-secondary !min-h-[30px] !px-2.5 !text-xs"
                  >
                    Previous
                  </button>
                  <span className="font-inter-num">
                    Page {currentPage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="ig-btn-secondary !min-h-[30px] !px-2.5 !text-xs"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>

            {/* Right Muted Slate-Blue Detail Panel */}
            <div className="lg:col-span-7 flex flex-col min-w-0">
              {activeWorkspaceEntry &&
                (() => {
                  const selInv = activeWorkspaceEntry.inv;
                  const selStatus = activeWorkspaceEntry.effectiveStatus;
                  const selIsQuote = isQuoteDocument(selInv);
                  const selPay = !selIsQuote ? latestPaymentByInvoice.get(selInv.id) : undefined;
                  const selPayments = !selIsQuote ? paymentsByInvoice.get(selInv.id) ?? [] : [];
                  const selCanDelete =
                    selStatus === 'Draft' ||
                    (selIsQuote && (selStatus === 'Declined' || selStatus === 'Expired'));
                  const selClientPrimary = formatClientPrimaryLabel(selInv.clientSnapshot);
                  const selClientContact = formatClientName(
                    selInv.clientSnapshot.name,
                    selInv.clientSnapshot.salutation
                  );
                  const canRecordPay =
                    !selIsQuote &&
                    selStatus !== 'Draft' &&
                    selStatus !== 'Paid' &&
                    selStatus !== 'Cancelled';

                  return (
                    <div
                      key={selInv.id}
                      className="ig-detail-panel flex-1 p-5 xl:p-6 flex flex-col justify-between gap-5 animate-view-enter"
                    >
                      {/* Top Header: Invoice #, Client, Dates */}
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-[11.5px] font-medium text-[var(--detail-mute)]">
                              {selIsQuote ? 'Quote details' : 'Invoice details'}
                            </p>
                            <div className="flex items-center gap-2.5 flex-wrap mt-1">
                              <h3 className="font-display font-bold text-[26px] xl:text-[30px] leading-none tracking-[-0.025em] text-[var(--detail-ink)] font-inter-num">
                                {selInv.invoiceNumber}
                              </h3>
                              <StatusBadge status={selStatus} tone="detail" size="md" />
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 min-w-0">
                            <ClientAvatar
                              name={selClientPrimary}
                              className="!w-9 !h-9 !rounded-[8px]"
                            />
                            <div className="min-w-0 text-left">
                              <p className="text-[13.5px] font-semibold text-[var(--detail-ink)] truncate max-w-[220px]">
                                {selClientPrimary}
                              </p>
                              <p className="text-[11.5px] text-[var(--detail-mute)] truncate max-w-[220px]">
                                {selClientContact !== selClientPrimary
                                  ? selClientContact
                                  : selInv.clientSnapshot.email || 'Client account'}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Metadata Chips */}
                        <div className="grid grid-cols-3 gap-2.5 text-[12px]">
                          <div className="ig-detail-tile px-3.5 py-2.5">
                            <span className="block text-[11px] text-[var(--detail-mute)]">
                              Issue date
                            </span>
                            <b className="block font-inter-num font-semibold text-[var(--detail-ink)] mt-0.5">
                              {selStatus === 'Draft' ? 'Draft' : formatDisplayDate(selInv.issueDate)}
                            </b>
                          </div>
                          <div className="ig-detail-tile px-3.5 py-2.5">
                            <span className="block text-[11px] text-[var(--detail-mute)]">
                              {selIsQuote ? 'Valid until' : 'Due date'}
                            </span>
                            <b className="block font-inter-num font-semibold text-[var(--detail-ink)] mt-0.5">
                              {selStatus === 'Draft' ? '—' : formatDisplayDate(selInv.dueDate)}
                            </b>
                          </div>
                          <div className="ig-detail-tile px-3.5 py-2.5">
                            <span className="block text-[11px] text-[var(--detail-mute)]">
                              {selIsQuote ? 'Items' : 'Payment status'}
                            </span>
                            <b className="block font-inter-num font-semibold text-[var(--detail-ink)] mt-0.5 truncate">
                              {selIsQuote
                                ? `${(selInv.items ?? []).length} line items`
                                : selStatus === 'Paid'
                                  ? 'Settled in full'
                                  : selInv.amountPaid > 0
                                    ? `Paid ${formatMoney(selInv.amountPaid, selInv.currency)}`
                                    : 'Unpaid'}
                            </b>
                          </div>
                        </div>

                        {/* Line Items Grid */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-[11.5px] font-medium text-[var(--detail-mute)] px-0.5">
                            <span>Line items ({(selInv.items ?? []).length})</span>
                            <span>{selInv.currency}</span>
                          </div>
                          {(selInv.items ?? []).length === 0 ? (
                            <div className="ig-detail-tile p-4 text-[12px] text-[var(--detail-mute)]">
                              No line items added yet.
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[210px] overflow-y-auto pr-0.5">
                              {(selInv.items ?? []).map((item, idx) => (
                                <div
                                  key={item.id || idx}
                                  className="ig-detail-tile p-3.5 flex flex-col justify-between gap-2 min-w-0"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <b className="font-inter-num text-[17px] font-bold text-[var(--detail-ink)] leading-tight">
                                      {formatMoney(item.lineTotal, selInv.currency)}
                                    </b>
                                    <span className="text-[11px] font-inter-num text-[var(--detail-mute)] shrink-0">
                                      ×{item.quantity}
                                    </span>
                                  </div>
                                  <p className="text-[12.5px] font-medium text-[var(--detail-ink)] line-clamp-2 leading-snug">
                                    {item.description || `Item ${idx + 1}`}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Footer: Financial Summary + Actions */}
                      <div className="space-y-4 pt-3.5 border-t border-[var(--line)]">
                        <div className="flex flex-wrap items-end justify-between gap-4">
                          <div className="flex flex-wrap items-end gap-5 xl:gap-7">
                            <div>
                              <span className="block text-[11px] text-[var(--detail-mute)]">
                                Sub total
                              </span>
                              <b className="font-inter-num text-[18px] font-semibold text-[var(--detail-ink)]">
                                {formatMoney(selInv.subtotal, selInv.currency)}
                              </b>
                            </div>
                            {(selInv.totalTaxes > 0 || selInv.totalDiscounts > 0) && (
                              <div>
                                <span className="block text-[11px] text-[var(--detail-mute)]">
                                  {selInv.totalTaxes > 0 ? 'Tax' : 'Discount'}
                                </span>
                                <b className="font-inter-num text-[18px] font-semibold text-[var(--detail-ink)]">
                                  {selInv.totalTaxes > 0
                                    ? formatMoney(selInv.totalTaxes, selInv.currency)
                                    : `-${formatMoney(selInv.totalDiscounts, selInv.currency)}`}
                                </b>
                              </div>
                            )}
                            <div>
                              <span className="block text-[11px] text-[var(--detail-mute)]">
                                Total
                              </span>
                              <b className="font-inter-num text-[18px] font-semibold text-[var(--detail-ink)]">
                                {formatMoney(selInv.grandTotal, selInv.currency)}
                              </b>
                            </div>
                            {!selIsQuote && (
                              <div>
                                <span className="block text-[11px] text-[var(--detail-mute)]">
                                  Balance due
                                </span>
                                <b className="font-inter-num text-[22px] font-bold text-[var(--detail-ink)] leading-none">
                                  {formatMoney(selInv.outstandingBalance, selInv.currency)}
                                </b>
                              </div>
                            )}
                          </div>

                          {/* Primary Action */}
                          <div className="flex items-center gap-2 shrink-0">
                            {canRecordPay ? (
                              <button
                                type="button"
                                onClick={() => openPaymentModal(selInv)}
                                className="ig-detail-btn-solid h-[38px] px-4 rounded-[11px] text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer shadow-sm"
                              >
                                <CreditCard className="w-4 h-4" />
                                Record payment
                              </button>
                            ) : selIsQuote && selStatus !== 'Cancelled' ? (
                              <button
                                type="button"
                                disabled={convertingId === selInv.id}
                                onClick={() => void handleConvertToInvoice(selInv.id)}
                                className="ig-detail-btn-solid h-[38px] px-4 rounded-[11px] text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-60"
                              >
                                {convertingId === selInv.id ? (
                                  <InlineSpinner className="w-4 h-4" />
                                ) : (
                                  <ArrowRightLeft className="w-4 h-4" />
                                )}
                                Convert to invoice
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setViewingInvoiceId(selInv.id)}
                                className="ig-detail-btn-solid h-[38px] px-4 rounded-[11px] text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer shadow-sm"
                              >
                                <Eye className="w-4 h-4" />
                                Preview document
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Secondary Controls Bar */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(canRecordPay || (selIsQuote && selStatus !== 'Cancelled')) && (
                            <button
                              type="button"
                              onClick={() => setViewingInvoiceId(selInv.id)}
                              className="ig-detail-btn px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" /> Preview
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={pdfBusyId === selInv.id}
                            onClick={() => void handleDownloadPdf(selInv)}
                            className="ig-detail-btn px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                          >
                            {pdfBusyId === selInv.id ? (
                              <InlineSpinner className="w-3.5 h-3.5" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            PDF
                          </button>
                          {selStatus !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingInvoice(selInv);
                                setEditorDocType(selIsQuote ? 'quote' : 'invoice');
                                setEditorOpen(true);
                              }}
                              className="ig-detail-btn px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> Edit
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={actionBusyId === selInv.id}
                            onClick={() => void handleDuplicate(selInv.id)}
                            className="ig-detail-btn px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                          >
                            <Copy className="w-3.5 h-3.5" /> Copy
                          </button>
                          {selStatus === 'Draft' && (
                            <button
                              type="button"
                              disabled={actionBusyId === selInv.id}
                              onClick={() => void handleStatusUpdate(selInv.id, 'Sent')}
                              className="ig-detail-btn px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                            >
                              <Send className="w-3.5 h-3.5" /> Mark sent
                            </button>
                          )}
                          {selIsQuote && (selStatus === 'Sent' || selStatus === 'Viewed') && (
                            <>
                              <button
                                type="button"
                                disabled={actionBusyId === selInv.id}
                                onClick={() => void handleStatusUpdate(selInv.id, 'Accepted')}
                                className="ig-detail-btn px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                              </button>
                              <button
                                type="button"
                                disabled={actionBusyId === selInv.id}
                                onClick={() => void handleStatusUpdate(selInv.id, 'Declined')}
                                className="ig-detail-btn px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                              >
                                <XCircle className="w-3.5 h-3.5" /> Decline
                              </button>
                            </>
                          )}
                          {canRecordPay && onNavigate && (
                            <button
                              type="button"
                              onClick={() => onNavigate({ page: 'payments', invoiceId: selInv.id })}
                              className="ig-detail-btn px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <QrCode className="w-3.5 h-3.5" /> UPI QR
                            </button>
                          )}
                          {selPay && (
                            <button
                              type="button"
                              onClick={() => setReceiptPayment(selPay)}
                              className="ig-detail-btn px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Receipt className="w-3.5 h-3.5" /> Receipt
                            </button>
                          )}

                          {/* Destructive action separated clearly */}
                          {selCanDelete ? (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(selInv.id)}
                              className="ml-auto px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 border border-[#b4232e]/35 bg-[#b4232e]/10 text-[#8f1d27] hover:bg-[#b4232e] hover:text-white dark:text-[#ff9ea2] dark:border-[#ff7176]/35 dark:hover:bg-[#d6404a] dark:hover:text-white transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          ) : (
                            selStatus !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => setCancelConfirmId(selInv.id)}
                                className="ml-auto px-2.5 h-[32px] rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 border border-[#b4232e]/35 bg-[#b4232e]/10 text-[#8f1d27] hover:bg-[#b4232e] hover:text-white dark:text-[#ff9ea2] dark:border-[#ff7176]/35 dark:hover:bg-[#d6404a] dark:hover:text-white transition-colors cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" /> Cancel
                              </button>
                            )
                          )}
                        </div>

                        {!selIsQuote && selPayments.length > 0 && (
                          <div className="pt-3 border-t border-[var(--line)] space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--detail-mute)]">
                              <span>Payment history ({selPayments.length})</span>
                              <span className="font-inter-num">
                                Paid {formatMoney(selInv.amountPaid, selInv.currency)}
                              </span>
                            </div>
                            <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                              {selPayments.map((pay) => (
                                <div
                                  key={pay.id}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] bg-[var(--surface-soft)] border border-[var(--line)] text-[12px]"
                                >
                                  <div className="min-w-0">
                                    <span className="font-medium text-[var(--detail-ink)] font-inter-num">
                                      {formatMoney(pay.amount, pay.currency)}
                                    </span>
                                    <span className="text-[var(--detail-mute)] ml-2 text-[11px] font-inter-num">
                                      {pay.paymentDate} · {pay.method} · {getPaymentReceiptNumber(pay)}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setReceiptPayment(pay)}
                                    className="text-[11px] font-medium text-[var(--pri)] underline-offset-2 hover:underline shrink-0 cursor-pointer"
                                  >
                                    Receipt
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
            </div>
          </div>

          {/* Mobile/Tablet Pagination */}
          {totalPages > 1 && (
            <div className="lg:hidden mt-4 pt-3 border-t border-[var(--line)] flex items-center justify-between text-xs text-[var(--mute)]">
              <span className="font-inter-num">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                  className="ig-btn-secondary !min-h-[34px] !px-3.5 !text-xs"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="ig-btn-secondary !min-h-[34px] !px-3.5 !text-xs"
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

                      {onNavigate ? (
                        <button
                          type="button"
                          onClick={() => {
                            setViewingInvoiceId(null);
                            onNavigate(
                              { page: 'settings', settingsSection: 'extended' },
                              { settingsSection: 'extended' }
                            );
                          }}
                          title="Change default template in Templates & Details"
                          className="ig-btn-secondary !min-h-[34px] !px-3 !text-xs"
                        >
                          <LayoutTemplate className="w-3.5 h-3.5 text-[var(--pri)]" />
                          <span>
                            {TEMPLATE_CATALOG.find((t) => t.id === viewerTplId)?.name || 'Template'}
                          </span>
                        </button>
                      ) : (
                        <span className="min-h-[34px] px-3 text-xs font-medium rounded-[8px] border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] inline-flex items-center gap-1.5">
                          <LayoutTemplate className="w-3.5 h-3.5 text-[var(--pri)]" />
                          <span>
                            {TEMPLATE_CATALOG.find((t) => t.id === viewerTplId)?.name || 'Template'}
                          </span>
                        </span>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    disabled={pdfBusyId === viewingInvoice.id}
                    onClick={() => void handleDownloadPdf(viewingInvoice)}
                    className="ig-btn-primary !min-h-[34px] !px-3.5 !text-xs"
                  >
                    {pdfBusyId === viewingInvoice.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                    {pdfBusyId === viewingInvoice.id ? 'Exporting...' : 'Download PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="ig-btn-secondary !min-h-[34px] !px-3 !text-xs"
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
          onSaved={(saved) => {
            const nextType: DocumentType = isQuoteDocument(saved) ? 'quote' : 'invoice';
            setDocFilter(nextType);
            setStatusFilter('ALL');
            setSearch('');
            setPage(1);
            setSelectedWorkspaceId(saved.id);
          }}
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
                  className="ig-btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={payBusy}
                  className="ig-btn-primary"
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
        description={(() => {
          const target = cancelConfirmId
            ? invoices.find((i) => i.id === cancelConfirmId)
            : undefined;
          const linkedCount = cancelConfirmId
            ? (paymentsByInvoice.get(cancelConfirmId)?.length ?? 0)
            : 0;
          if (target && (target.amountPaid > 0 || linkedCount > 0)) {
            return `Cancelling ${target.invoiceNumber} removes it from active receivables and prevents further edits. Its ${linkedCount} recorded payment${linkedCount === 1 ? '' : 's'} (${formatMoney(target.amountPaid, target.currency)}) will be preserved in payment history for audit accuracy.`;
          }
          return 'Cancelled invoices remain in your history for records, cannot be edited, and are excluded from outstanding receivables.';
        })()}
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
