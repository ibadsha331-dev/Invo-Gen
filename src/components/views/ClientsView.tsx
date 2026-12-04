import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Download,
  Edit3,
  FilePlus2,
  Mail,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { computeClientFinancialSummary } from '../../lib/analytics';
import { formatMoney } from '../../lib/currencies';
import { buildCsv, downloadCsv } from '../../lib/csv';
import {
  getEffectiveInvoiceStatus,
  getPaymentReceiptNumber,
  isQuoteDocument,
} from '../../lib/finance';
import { CsvImportModal } from '../modals/CsvImportModal';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, ModalPortal, StatusBadge } from '../ui/SharedUi';
import type { Client } from '../../types/models';
import type { WorkspaceNavTarget } from './DashboardView';

export const ClientsView: React.FC<{
  initialClientId?: string;
  initialOpenNew?: boolean;
  onClearOpenNew?: () => void;
  onNavigate: (target: WorkspaceNavTarget) => void;
  onQuickCreateInvoiceForClient?: (clientId: string) => void;
}> = ({
  initialClientId,
  initialOpenNew,
  onClearOpenNew,
  onNavigate,
  onQuickCreateInvoiceForClient,
}) => {
  const {
    clients,
    invoices,
    payments,
    settings,
    saveClient,
    archiveClient,
    deleteClient,
  } = useAppData();

  const [selectedClientId, setSelectedClientId] = useState<string | null>(initialClientId || null);
  useEffect(() => {
    setSelectedClientId(initialClientId || null);
  }, [initialClientId]);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'billed' | 'outstanding'>('name');
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [country, setCountry] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const openModal = (client?: Client) => {
    setFormError('');
    if (client) {
      setEditingClient(client);
      setName(client.name);
      setCompany(client.company || '');
      setEmail(client.email || '');
      setPhone(client.phone || '');
      setBillingAddress(client.billingAddress || '');
      setCountry(client.country || '');
      setTaxNumber(client.taxNumber || '');
      setNotes(client.notes || '');
    } else {
      setEditingClient(null);
      setName('');
      setCompany('');
      setEmail('');
      setPhone('');
      setBillingAddress('');
      setCountry('');
      setTaxNumber('');
      setNotes('');
    }
    setModalOpen(true);
  };

  useEffect(() => {
    if (initialOpenNew) {
      openModal();
      onClearOpenNew?.();
    }
  }, [initialOpenNew]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Client name is required.');
      return;
    }
    setSaving(true);
    try {
      const saved = await saveClient({
        id: editingClient?.id,
        name,
        company,
        email,
        phone,
        billingAddress,
        country,
        taxNumber,
        notes,
        archived: editingClient?.archived ?? false,
      });
      setModalOpen(false);
      if (selectedClientId && editingClient?.id === selectedClientId) {
        setSelectedClientId(saved.id);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save client.');
    } finally {
      setSaving(false);
    }
  };

  const enrichedClients = useMemo(() => {
    return clients
      .filter((c) => (showArchived ? true : !c.archived))
      .filter((c) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          (c.company || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q)
        );
      })
      .map((c) => ({
        client: c,
        summary: computeClientFinancialSummary(c.id, invoices, settings.defaultCurrency),
      }))
      .sort((a, b) => {
        if (sortBy === 'billed') return b.summary.primary.billed - a.summary.primary.billed;
        if (sortBy === 'outstanding')
          return b.summary.primary.outstanding - a.summary.primary.outstanding;
        return (a.client.company || a.client.name).localeCompare(b.client.company || b.client.name);
      });
  }, [clients, showArchived, search, sortBy, invoices, settings.defaultCurrency]);

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['Name', 'Company', 'Email', 'Phone', 'Country', 'Tax ID', 'Invoices', 'Status'],
      enrichedClients.map(({ client, summary }) => [
        client.name,
        client.company || '',
        client.email || '',
        client.phone || '',
        client.country || '',
        client.taxNumber || '',
        summary.invoiceCount,
        client.archived ? 'Archived' : 'Active',
      ])
    );
    downloadCsv(`invo-gen-clients-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const profileClient = selectedClientId ? clients.find((c) => c.id === selectedClientId) : null;

  const cardCls =
    'bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)]';
  const inputCls =
    'w-full px-3 py-2 text-sm rounded-lg bg-[#F8FAFC] dark:bg-[#0A0F16] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]';
  const labelCls = 'block text-xs font-medium text-[#475569] dark:text-[#CBD5E1] mb-1';

  if (profileClient) {
    const summary = computeClientFinancialSummary(
      profileClient.id,
      invoices,
      settings.defaultCurrency
    );
    const clientInvoices = invoices.filter((i) => i.clientId === profileClient.id);
    const clientPayments = payments.filter((p) => p.clientId === profileClient.id);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setSelectedClientId(null)}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-[#111827] dark:hover:text-[#F3F6FA]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Clients
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => openModal(profileClient)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] hover:bg-[#F2F5F8] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" /> Edit Client
            </button>
            <button
              type="button"
              onClick={() =>
                onQuickCreateInvoiceForClient
                  ? onQuickCreateInvoiceForClient(profileClient.id)
                  : onNavigate({ page: 'invoices', action: 'new' })
              }
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#216CAD] text-white inline-flex items-center gap-1.5 transition-colors"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> Create Invoice
            </button>
          </div>
        </div>

        {/* Client Header & Financials */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
          <div className={`lg:col-span-5 ${cardCls} p-4 sm:p-6 space-y-4 min-w-0`}>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-semibold text-[#111827] dark:text-[#F3F6FA] break-words">
                {profileClient.company || profileClient.name}
              </h2>
              {profileClient.company && (
                <p className="text-sm text-[#475569] dark:text-[#CBD5E1] break-words">
                  Primary Contact: {profileClient.name}
                </p>
              )}
            </div>
            <div className="space-y-2 text-xs text-[#475569] dark:text-[#CBD5E1]">
              {profileClient.email && (
                <p className="flex items-center gap-2 min-w-0 break-all">
                  <Mail className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#6FB7EE] shrink-0" />{' '}
                  {profileClient.email}
                </p>
              )}
              {profileClient.phone && (
                <p className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#6FB7EE]" />{' '}
                  {profileClient.phone}
                </p>
              )}
              {profileClient.billingAddress && (
                <p className="flex items-start gap-2">
                  <MapPin className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#6FB7EE] mt-0.5 shrink-0" />
                  <span>{profileClient.billingAddress}</span>
                </p>
              )}
              {profileClient.taxNumber && <p>Tax ID: {profileClient.taxNumber}</p>}
            </div>
            {profileClient.notes && (
              <div className="pt-3 border-t border-[#E5EAF0] dark:border-[#1F2A37]">
                <p className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1] mb-1">
                  Internal Notes
                </p>
                <p className="text-xs text-[#111827] dark:text-[#F3F6FA] whitespace-pre-line">
                  {profileClient.notes}
                </p>
              </div>
            )}
          </div>

          <div className={`lg:col-span-7 ${cardCls} p-4 sm:p-6 space-y-4 min-w-0`}>
            <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
              Financial Standing by Currency
            </h3>
            {summary.byCurrency.length === 0 ? (
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                No issued invoices for this client yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {summary.byCurrency.map((row) => (
                  <div
                    key={row.currency}
                    className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-[#0A0F16] border border-[#E5EAF0] dark:border-[#1F2A37] space-y-2"
                  >
                    <p className="text-xs font-semibold text-[#2B82C9] dark:text-[#6FB7EE]">
                      {row.currency}
                    </p>
                    <div className="flex justify-between text-xs">
                      <span className="text-[#475569] dark:text-[#CBD5E1]">Total Billed</span>
                      <span className="font-inter-num font-semibold">
                        {formatMoney(row.billed, row.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-[#475569] dark:text-[#CBD5E1]">Received</span>
                      <span className="font-inter-num text-[#1D8A4E] dark:text-emerald-400 font-semibold">
                        {formatMoney(row.received, row.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-[#475569] dark:text-[#CBD5E1]">Outstanding</span>
                      <span className="font-inter-num text-[#C56B19] dark:text-amber-400 font-semibold">
                        {formatMoney(row.outstanding, row.currency)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Client Invoices & Payments */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`${cardCls} p-5 space-y-3`}>
            <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
              Invoices &amp; Quotes ({clientInvoices.length})
            </h3>
            {clientInvoices.length === 0 ? (
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">No invoices or quotes yet.</p>
            ) : (
              <div className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                {clientInvoices.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => onNavigate({ page: 'invoices', invoiceId: inv.id })}
                    className="w-full py-2.5 flex items-center justify-between text-left hover:opacity-80"
                  >
                    <div>
                      <p className="text-xs font-inter-num font-semibold">
                        {inv.invoiceNumber}
                        {isQuoteDocument(inv) && (
                          <span className="ml-1.5 text-[10px] font-sans font-medium text-[#2B82C9] dark:text-[#6FB7EE]">
                            · Quote
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {isQuoteDocument(inv) ? 'Valid until' : 'Due'} {inv.dueDate}
                      </p>
                    </div>
                    <div className="text-right space-y-1">
                      <p className="text-xs font-inter-num font-semibold">
                        {formatMoney(inv.grandTotal, inv.currency)}
                      </p>
                      <StatusBadge status={getEffectiveInvoiceStatus(inv)} />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className={`${cardCls} p-5 space-y-3`}>
            <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA]">
              Payments ({clientPayments.length})
            </h3>
            {clientPayments.length === 0 ? (
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">No payments recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                {clientPayments.map((pay) => (
                  <div key={pay.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium">
                        {pay.invoiceNumber
                          ? `Payment · ${pay.invoiceNumber}`
                          : `Receipt · ${getPaymentReceiptNumber(pay)}`}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {pay.paymentDate} · {pay.method}
                      </p>
                    </div>
                    <p className="text-xs font-inter-num text-[#1D8A4E] dark:text-emerald-400 font-semibold">
                      +{formatMoney(pay.amount, pay.currency)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[28px] font-bold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight">
            Clients
          </h1>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            People and businesses you bill
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3 sm:px-3.5 py-2 text-[13px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F2F5F8] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" /> Import CSV
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3 sm:px-3.5 py-2 text-[13px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] text-[#111827] dark:text-[#F3F6FA] hover:bg-[#F2F5F8] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => openModal()}
            className="w-full sm:w-auto justify-center min-h-[40px] sm:min-h-0 px-4 py-2.5 text-[13px] font-medium rounded-lg bg-[#2B82C9] hover:bg-[#216CAD] text-white inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Add client
          </button>
        </div>
      </div>

      {/* Search & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-2.5" />
          <input
            type="search"
            aria-label="Search clients"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clients"
            className="w-full pl-8 pr-3 py-2 text-[13px] rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] placeholder-[#94A3B8] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-start gap-3 w-full sm:w-auto">
          <select
            aria-label="Sort clients"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'name' | 'billed' | 'outstanding')}
            className="flex-1 sm:flex-initial px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#475569] dark:text-[#CBD5E1]"
          >
            <option value="name">Sort: Name</option>
            <option value="billed">Sort: Highest Billed</option>
            <option value="outstanding">Sort: Highest Outstanding</option>
          </select>
          <label className="inline-flex items-center gap-2 text-xs text-[#64748B] dark:text-[#94A3B8] cursor-pointer py-1">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded accent-[#2B82C9]"
            />
            Show archived
          </label>
        </div>
      </div>

      {enrichedClients.length === 0 ? (
        <EmptyState
          title="No clients match your filter"
          description="Add a new client contact to start tracking invoices and payments."
          actionLabel="Add Client"
          onAction={() => openModal()}
          icon={<Users className="w-8 h-8" />}
        />
      ) : (
        <div className={`${cardCls} overflow-hidden`}>
          {/* Mobile Client Cards */}
          <div className="md:hidden divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
            {enrichedClients.map(({ client, summary }) => (
              <div key={client.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedClientId(client.id)}
                    className="text-left min-w-0 flex-1 group"
                  >
                    <p className="text-sm font-semibold text-[#111827] dark:text-[#F3F6FA] group-hover:text-[#2B82C9] dark:group-hover:text-[#6FB7EE] truncate">
                      {client.company || client.name}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5">
                      {[client.company ? client.name : null, client.email]
                        .filter(Boolean)
                        .join(' · ') || client.country || 'Client'}
                      {client.archived ? ' · Archived' : ''}
                    </p>
                  </button>
                  <span className="shrink-0 text-[11px] font-inter-num font-medium px-2 py-0.5 rounded-full bg-[#F4F7FA] dark:bg-[#16202C] text-[#475569] dark:text-[#CBD5E1] border border-[#E5EAF0] dark:border-[#1F2A37]">
                    {summary.invoiceCount} {summary.invoiceCount === 1 ? 'inv' : 'invs'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                  <div className="p-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C]">
                    <p className="text-[#64748B] dark:text-[#94A3B8]">Billed</p>
                    <p className="font-inter-num font-semibold text-[#111827] dark:text-[#F3F6FA] mt-0.5 truncate">
                      {formatMoney(summary.primary.billed, settings.defaultCurrency)}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C]">
                    <p className="text-[#64748B] dark:text-[#94A3B8]">Paid</p>
                    <p className="font-inter-num font-semibold text-[#1D8A4E] dark:text-emerald-400 mt-0.5 truncate">
                      {formatMoney(summary.primary.received, settings.defaultCurrency)}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C]">
                    <p className="text-[#64748B] dark:text-[#94A3B8]">Due</p>
                    <p className="font-inter-num font-semibold text-[#C56B19] dark:text-amber-400 mt-0.5 truncate">
                      {formatMoney(summary.primary.outstanding, settings.defaultCurrency)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E5EAF0]/70 dark:border-[#1F2A37]/70">
                  <button
                    type="button"
                    onClick={() => setSelectedClientId(client.id)}
                    className="text-xs font-medium text-[#2B82C9] dark:text-[#6FB7EE] py-1"
                  >
                    View Profile
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openModal(client)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C] inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void archiveClient(client.id, !client.archived)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] text-[#475569] dark:text-[#CBD5E1] hover:text-amber-600 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C] inline-flex items-center gap-1"
                    >
                      {client.archived ? (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </>
                      ) : (
                        <>
                          <Archive className="w-3.5 h-3.5" /> Archive
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${client.name}`}
                      onClick={() => setConfirmDeleteId(client.id)}
                      className="p-2 rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] text-[#64748B] dark:text-[#94A3B8] hover:text-rose-600 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F4F7FA] dark:bg-[#16202C] text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 px-4 font-medium">Client</th>
                  <th className="py-3 px-4 font-medium">Invoices</th>
                  <th className="py-3 px-4 text-right font-medium">Billed</th>
                  <th className="py-3 px-4 text-right font-medium">Paid</th>
                  <th className="py-3 px-4 text-right font-medium">Outstanding</th>
                  <th className="py-3 px-4 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                {enrichedClients.map(({ client, summary }) => (
                  <tr
                    key={client.id}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]/60 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => setSelectedClientId(client.id)}
                        className="text-left group"
                      >
                        <p className="text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA] group-hover:text-[#2B82C9] dark:group-hover:text-[#6FB7EE]">
                          {client.company || client.name}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                          {[client.company ? client.name : null, client.email]
                            .filter(Boolean)
                            .join(' · ') || client.country || 'Client'}
                          {client.archived ? ' · Archived' : ''}
                        </p>
                      </button>
                    </td>
                    <td className="py-3.5 px-4 font-inter-num text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                      {summary.invoiceCount}
                    </td>
                    <td className="py-3.5 px-4 text-right font-inter-num text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                      {formatMoney(summary.primary.billed, settings.defaultCurrency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-inter-num text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                      {formatMoney(summary.primary.received, settings.defaultCurrency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-inter-num text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                      {formatMoney(summary.primary.outstanding, settings.defaultCurrency)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          aria-label={`Edit ${client.name}`}
                          onClick={() => openModal(client)}
                          className="p-1.5 rounded-md text-[#64748B] hover:text-[#2B82C9] dark:hover:text-[#6FB7EE] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={client.archived ? `Restore ${client.name}` : `Archive ${client.name}`}
                          onClick={() => void archiveClient(client.id, !client.archived)}
                          className="p-1.5 rounded-md text-[#64748B] dark:text-[#94A3B8] hover:text-amber-600 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                        >
                          {client.archived ? (
                            <RotateCcw className="w-3.5 h-3.5" />
                          ) : (
                            <Archive className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${client.name}`}
                          onClick={() => setConfirmDeleteId(client.id)}
                          className="p-1.5 rounded-md text-[#64748B] dark:text-[#94A3B8] hover:text-rose-600 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Client Add/Edit Modal */}
      {modalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 overflow-y-auto bg-black/45 backdrop-blur-xs p-3 sm:p-4 flex items-center justify-center"
            role="dialog"
            aria-modal="true"
            aria-labelledby="client-modal-title"
          >
            <form
              onSubmit={handleSave}
              className="my-auto w-full max-w-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-5 sm:p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto text-[#111827] dark:text-[#F3F6FA]"
            >
            <h2 id="client-modal-title" className="text-base font-semibold">
              {editingClient ? 'Edit Client' : 'Add Client'}
            </h2>
            {formError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg p-2.5">
                {formError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="cli-name" className={labelCls}>
                  Contact Name *
                </label>
                <input
                  id="cli-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="cli-company" className={labelCls}>
                  Company Name
                </label>
                <input
                  id="cli-company"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="cli-email" className={labelCls}>
                  Email
                </label>
                <input
                  id="cli-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="cli-phone" className={labelCls}>
                  Phone
                </label>
                <input
                  id="cli-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="cli-country" className={labelCls}>
                  Country
                </label>
                <input
                  id="cli-country"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="India"
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="cli-tax" className={labelCls}>
                  Tax / VAT / GST Number
                </label>
                <input
                  id="cli-tax"
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
            <div>
              <label htmlFor="cli-address" className={labelCls}>
                Billing Address
              </label>
              <textarea
                id="cli-address"
                rows={2}
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="cli-notes" className={labelCls}>
                Internal Notes
              </label>
              <textarea
                id="cli-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={inputCls}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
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
                {saving ? 'Saving...' : editingClient ? 'Save Changes' : 'Create Client'}
              </button>
            </div>
            </form>
          </div>
        </ModalPortal>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteId)}
        title="Delete client?"
        description="Clients with linked invoices or payments cannot be deleted to preserve financial integrity. Clients with no records will be permanently removed."
        confirmLabel="Delete Client"
        destructive
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={async () => {
          if (confirmDeleteId) {
            try {
              await deleteClient(confirmDeleteId);
            } catch {
              // Toast already shown by deleteClient
            }
          }
          setConfirmDeleteId(null);
        }}
      />

      <CsvImportModal
        open={importOpen}
        mode="clients"
        onClose={() => setImportOpen(false)}
      />
    </div>
  );
};
