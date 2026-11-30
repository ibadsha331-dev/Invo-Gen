import React, { useMemo, useState } from 'react';
import {
  Ban,
  Copy,
  CreditCard,
  Download,
  Edit3,
  Eye,
  FileText,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { getEffectiveInvoiceStatus } from '../../lib/finance';
import {
  INVOICE_THEME_PRESETS,
  TEMPLATE_DEFAULT_THEMES,
  buildThemeFromPrimary,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
import { generateInvoicePdf } from '../../lib/pdfGenerator';
import { InvoiceTemplateRenderer, TEMPLATE_CATALOG } from '../invoices/InvoiceTemplateRenderer';
import { InlineSpinner, SubtleProgressBar } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, StatusBadge } from '../ui/SharedUi';
import { InvoiceEditorModal } from './InvoiceEditorModal';
import type {
  Invoice,
  InvoiceStatus,
  InvoiceTemplateId,
  PaymentMethod,
  Project,
} from '../../types/models';

const INVOICE_STATUSES: InvoiceStatus[] = [
  'Draft',
  'Sent',
  'Viewed',
  'Partially Paid',
  'Paid',
  'Overdue',
  'Cancelled',
];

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
  prefillClientId?: string;
  prefillProject?: Project | null;
  onClearPrefills?: () => void;
}> = ({
  initialInvoiceId,
  initialOpenNew,
  prefillClientId,
  prefillProject,
  onClearPrefills,
}) => {
  const {
    invoices,
    clients,
    settings,
    updateInvoiceStatus,
    updateInvoiceTemplate,
    updateInvoiceAppearance,
    duplicateInvoice,
    deleteDraftInvoice,
    recordPayment,
    pushToast,
  } = useAppData();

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
    Boolean(initialOpenNew || prefillProject || prefillClientId)
  );
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [viewingInvoiceId, setViewingInvoiceId] = useState<string | null>(
    initialInvoiceId || null
  );
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);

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

  const filtered = useMemo(() => {
    return invoices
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
    invoices,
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

  const controlCls =
    'px-2.5 py-1.5 text-xs rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]';

  return (
    <div className="space-y-5">
      <SubtleProgressBar active={Boolean(pdfBusyId)} label="Preparing A4 PDF document..." />
      {/* Filters & Primary CTA */}
      <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#707B73] dark:text-[#8793A1] absolute left-3 top-2.5" />
            <input
              type="search"
              aria-label="Search invoices"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search invoice # or client..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingInvoice(null);
              setEditorOpen(true);
            }}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" /> Create Invoice
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className={controlCls}
          >
            <option value="ALL">All Statuses</option>
            {INVOICE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by client"
            value={clientFilter}
            onChange={(e) => {
              setClientFilter(e.target.value);
              setPage(1);
            }}
            className={controlCls}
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
            className={controlCls}
          />
          <input
            type="date"
            aria-label="Filter issue date to"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className={controlCls}
          />
          <input
            type="number"
            aria-label="Min amount"
            placeholder="Min amt"
            value={minAmount}
            onChange={(e) => setMinAmount(e.target.value)}
            className={`w-24 ${controlCls}`}
          />
          <input
            type="number"
            aria-label="Max amount"
            placeholder="Max amt"
            value={maxAmount}
            onChange={(e) => setMaxAmount(e.target.value)}
            className={`w-24 ${controlCls}`}
          />
          <select
            aria-label="Sort invoices"
            value={`${sortField}:${sortDir}`}
            onChange={(e) => {
              const [f, d] = e.target.value.split(':');
              setSortField(f as typeof sortField);
              setSortDir(d as 'asc' | 'desc');
            }}
            className={`${controlCls} ml-auto`}
          >
            <option value="issueDate:desc">Newest Issue Date</option>
            <option value="dueDate:asc">Earliest Due Date</option>
            <option value="grandTotal:desc">Highest Amount</option>
            <option value="invoiceNumber:asc">Invoice Number</option>
          </select>
        </div>
      </div>

      {/* Invoices Table */}
      {paged.length === 0 ? (
        <EmptyState
          title="No invoices found"
          description="Create your first invoice or adjust your search and filter criteria."
          actionLabel="Create Invoice"
          onAction={() => {
            setEditingInvoice(null);
            setEditorOpen(true);
          }}
          icon={<FileText className="w-8 h-8" />}
        />
      ) : (
        <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#C9D1CA] dark:border-[#293440] bg-[#E8ECE8]/60 dark:bg-[#17212C] text-[11px] font-medium tracking-wider text-[#515B54] dark:text-[#B7C0CA]">
                  <th className="py-3 px-4">INVOICE</th>
                  <th className="py-3 px-4">CLIENT</th>
                  <th className="py-3 px-4">ISSUE / DUE</th>
                  <th className="py-3 px-4 text-right">TOTAL</th>
                  <th className="py-3 px-4 text-right">PAID</th>
                  <th className="py-3 px-4 text-right">BALANCE</th>
                  <th className="py-3 px-4">STATUS</th>
                  <th className="py-3 px-4 text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C9D1CA] dark:divide-[#293440]">
                {paged.map(({ inv, effectiveStatus }) => (
                  <tr
                    key={inv.id}
                    className="hover:bg-[#E8ECE8]/50 dark:hover:bg-[#17212C]/70 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setViewingInvoiceId(inv.id)}
                        className="font-mono-num font-semibold text-[#416F8D] dark:text-[#83B8D8] hover:underline"
                      >
                        {inv.invoiceNumber}
                      </button>
                      <p className="text-[11px] text-[#707B73] dark:text-[#8793A1]">
                        {inv.currency}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-[#202722] dark:text-[#F3F5F7]">
                      {inv.clientSnapshot.company || inv.clientSnapshot.name}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono-num text-[#707B73] dark:text-[#8793A1]">
                      <p>{inv.issueDate}</p>
                      <p>Due {inv.dueDate}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-[#202722] dark:text-[#F3F5F7]">
                      {formatMoney(inv.grandTotal, inv.currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-emerald-700 dark:text-emerald-400">
                      {formatMoney(inv.amountPaid, inv.currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-amber-700 dark:text-amber-400">
                      {formatMoney(inv.outstandingBalance, inv.currency)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={effectiveStatus} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Preview & Templates"
                          aria-label={`View ${inv.invoiceNumber}`}
                          onClick={() => setViewingInvoiceId(inv.id)}
                          className="p-1.5 rounded-md text-[#707B73] hover:text-[#416F8D] dark:hover:text-[#83B8D8] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Download PDF"
                          disabled={pdfBusyId === inv.id}
                          aria-label={`Download PDF for ${inv.invoiceNumber}`}
                          onClick={() => void handleDownloadPdf(inv)}
                          className="p-1.5 rounded-md text-[#707B73] hover:text-[#416F8D] dark:hover:text-[#83B8D8] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] disabled:opacity-40"
                        >
                          {pdfBusyId === inv.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                        </button>
                        {effectiveStatus !== 'Cancelled' && (
                          <button
                            type="button"
                            title="Edit Invoice"
                            aria-label={`Edit ${inv.invoiceNumber}`}
                            onClick={() => {
                              setEditingInvoice(inv);
                              setEditorOpen(true);
                            }}
                            className="p-1.5 rounded-md text-[#707B73] hover:text-[#202722] dark:hover:text-[#F3F5F7] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Duplicate Invoice"
                          aria-label={`Duplicate ${inv.invoiceNumber}`}
                          onClick={() => void duplicateInvoice(inv.id)}
                          className="p-1.5 rounded-md text-[#707B73] hover:text-[#202722] dark:hover:text-[#F3F5F7] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {effectiveStatus === 'Draft' && (
                          <button
                            type="button"
                            title="Mark as Sent"
                            aria-label={`Mark ${inv.invoiceNumber} as sent`}
                            onClick={() => void updateInvoiceStatus(inv.id, 'Sent')}
                            className="p-1.5 rounded-md text-[#416F8D] dark:text-[#83B8D8] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {effectiveStatus !== 'Draft' &&
                          effectiveStatus !== 'Paid' &&
                          effectiveStatus !== 'Cancelled' && (
                            <button
                              type="button"
                              title="Record Payment"
                              aria-label={`Record payment for ${inv.invoiceNumber}`}
                              onClick={() => openPaymentModal(inv)}
                              className="p-1.5 rounded-md text-emerald-700 dark:text-emerald-400 hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                            </button>
                          )}
                        {effectiveStatus === 'Draft' ? (
                          <button
                            type="button"
                            title="Delete Draft"
                            aria-label={`Delete draft ${inv.invoiceNumber}`}
                            onClick={() => setDeleteConfirmId(inv.id)}
                            className="p-1.5 rounded-md text-[#707B73] hover:text-rose-600 hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          effectiveStatus !== 'Cancelled' && (
                            <button
                              type="button"
                              title="Cancel Invoice"
                              aria-label={`Cancel ${inv.invoiceNumber}`}
                              onClick={() => setCancelConfirmId(inv.id)}
                              className="p-1.5 rounded-md text-[#707B73] hover:text-rose-600 hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-[#C9D1CA] dark:border-[#293440] flex items-center justify-between text-xs text-[#707B73] dark:text-[#8793A1]">
              <span>
                Page {page} of {totalPages} ({filtered.length} invoices)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3 py-1 rounded border border-[#C9D1CA] dark:border-[#293440] disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1 rounded border border-[#C9D1CA] dark:border-[#293440] disabled:opacity-40"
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
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex flex-col overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${viewingInvoice.invoiceNumber}`}
        >
          <div className="no-print px-6 py-3.5 bg-white dark:bg-[#111821] border-b border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Close invoice preview"
                onClick={() => setViewingInvoiceId(null)}
                className="p-1.5 rounded-md text-[#515B54] dark:text-[#B7C0CA] hover:text-[#202722] dark:hover:text-[#F3F5F7] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
              >
                <X className="w-5 h-5" />
              </button>
              <span className="font-mono-num text-sm font-semibold">
                {viewingInvoice.invoiceNumber}
              </span>
              <StatusBadge status={getEffectiveInvoiceStatus(viewingInvoice)} />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Inline Multi-Token Color Theme Picker */}
              <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]">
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
                      className={`w-4 h-4 rounded-full border ${
                        active
                          ? 'ring-2 ring-offset-1 ring-[#5489AA] dark:ring-[#83B8D8] border-white'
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
                      className={`w-4 h-4 rounded-xs border ${
                        active
                          ? 'ring-2 ring-offset-1 ring-[#5489AA] border-white'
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
                  className="w-5 h-5 p-0 border-0 rounded cursor-pointer bg-transparent"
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
                    className="text-[11px] text-[#416F8D] dark:text-[#83B8D8] hover:underline ml-0.5"
                  >
                    <RotateCcw className="w-3 h-3" />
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
                className="px-3 py-1.5 text-xs rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7]"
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
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {pdfBusyId === viewingInvoice.id ? <InlineSpinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                {pdfBusyId === viewingInvoice.id ? 'Exporting...' : 'Download PDF'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#17212C] inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
              {getEffectiveInvoiceStatus(viewingInvoice) !== 'Paid' &&
                getEffectiveInvoiceStatus(viewingInvoice) !== 'Draft' &&
                getEffectiveInvoiceStatus(viewingInvoice) !== 'Cancelled' && (
                  <button
                    type="button"
                    onClick={() => openPaymentModal(viewingInvoice)}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5"
                  >
                    <CreditCard className="w-3.5 h-3.5" /> Record Payment
                  </button>
                )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6 sm:p-10 bg-[#ECEFEC] dark:bg-[#080B0F]">
            <div className="max-w-[800px] mx-auto">
              <InvoiceTemplateRenderer invoice={viewingInvoice} />
            </div>
          </div>
        </div>
        );
      })()}

      {/* Invoice Editor Modal */}
      {editorOpen && (
        <InvoiceEditorModal
          open={editorOpen}
          editingInvoice={editingInvoice}
          prefillClientId={prefillClientId}
          prefillProject={prefillProject}
          onClose={() => {
            setEditorOpen(false);
            setEditingInvoice(null);
            onClearPrefills?.();
          }}
        />
      )}

      {/* Record Payment Modal */}
      {payingInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4 font-sans"
          role="dialog"
          aria-modal="true"
          aria-labelledby="record-pay-title"
        >
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-6 shadow-xl space-y-4 text-[#202722] dark:text-[#F3F5F7]"
          >
            <h2 id="record-pay-title" className="text-base font-semibold font-inter-num">
              Record Payment · {payingInvoice.invoiceNumber}
            </h2>
            <p className="text-xs font-normal text-[#515B54] dark:text-[#B7C0CA] font-inter-num">
              Outstanding balance:{' '}
              <span className="font-semibold text-[#202722] dark:text-[#F3F5F7]">
                {formatMoney(payingInvoice.outstandingBalance, payingInvoice.currency)}
              </span>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pay-amt"
                  className="block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1"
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
                  className="w-full px-3 py-2 text-sm font-inter-num font-semibold rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
                />
              </div>
              <div>
                <label
                  htmlFor="pay-dt"
                  className="block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1"
                >
                  Payment Date
                </label>
                <input
                  id="pay-dt"
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-inter-num font-normal rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pay-method"
                  className="block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1"
                >
                  Method
                </label>
                <select
                  id="pay-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm font-normal rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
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
                  className="block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1"
                >
                  Reference #
                </label>
                <input
                  id="pay-ref"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Optional txn ref"
                  className="w-full px-3 py-2 text-sm font-inter-num font-normal rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="pay-notes"
                className="block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1"
              >
                Notes
              </label>
              <textarea
                id="pay-notes"
                rows={2}
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm font-normal rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={payBusy}
                onClick={() => setPayingInvoice(null)}
                className="px-4 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={payBusy}
                className="px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {payBusy && <InlineSpinner />}
                {payBusy ? 'Recording...' : 'Confirm Payment'}
              </button>
            </div>
          </form>
        </div>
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
        title="Delete draft invoice?"
        description="This permanently deletes the draft invoice and its line items."
        confirmLabel="Delete Draft"
        destructive
        onCancel={() => setDeleteConfirmId(null)}
        onConfirm={async () => {
          if (deleteConfirmId) await deleteDraftInvoice(deleteConfirmId);
          setDeleteConfirmId(null);
        }}
      />
    </div>
  );
};
