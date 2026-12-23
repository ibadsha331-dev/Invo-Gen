import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  X,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { computeClientFinancialSummary } from '../../lib/analytics';
import { formatMoney } from '../../lib/currencies';
import { buildCsv, downloadCsv } from '../../lib/csv';
import {
  getEffectiveInvoiceStatus,
  getPaymentReceiptNumber,
  isQuoteDocument,
  toLocalIsoDate,
} from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import {
  CLIENT_SALUTATIONS,
  DEFAULT_CLIENT_SALUTATION,
  formatClientName,
  formatClientPrimaryLabel,
  normalizeSalutation,
} from '../../lib/salutation';
import { CsvImportModal } from '../modals/CsvImportModal';
import { ClientAvatar } from '../ui/DataViz';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, ModalPortal, StatusBadge } from '../ui/SharedUi';
import type { Client, ClientSalutation } from '../../types/models';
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
    pushToast,
  } = useAppData();

  const [selectedClientId, setSelectedClientId] = useState<string | null>(initialClientId || null);
  useEffect(() => {
    setSelectedClientId(initialClientId || null);
  }, [initialClientId]);

  useEffect(() => {
    document.getElementById('workspace-main-scroll')?.scrollTo({ top: 0, behavior: 'auto' });
  }, [selectedClientId]);

  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'billed' | 'outstanding'>('name');
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingClient, setDeletingClient] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  // Form state
  const [salutation, setSalutation] = useState<ClientSalutation>(DEFAULT_CLIENT_SALUTATION);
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

  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const formSnapshotRef = useRef<string | null>(null);
  const consumedOpenNewRef = useRef(false);

  const openModal = (client?: Client) => {
    setFormError('');
    if (client) {
      const resolvedSalutation = normalizeSalutation(client.salutation);
      setEditingClient(client);
      setSalutation(resolvedSalutation);
      setName(client.name);
      setCompany(client.company || '');
      setEmail(client.email || '');
      setPhone(client.phone || '');
      setBillingAddress(client.billingAddress || '');
      setCountry(client.country || '');
      setTaxNumber(client.taxNumber || '');
      setNotes(client.notes || '');
      formSnapshotRef.current = JSON.stringify({
        salutation: resolvedSalutation,
        name: client.name,
        company: client.company || '',
        email: client.email || '',
        phone: client.phone || '',
        billingAddress: client.billingAddress || '',
        country: client.country || '',
        taxNumber: client.taxNumber || '',
        notes: client.notes || '',
      });
    } else {
      setEditingClient(null);
      setSalutation(DEFAULT_CLIENT_SALUTATION);
      setName('');
      setCompany('');
      setEmail('');
      setPhone('');
      setBillingAddress('');
      setCountry('');
      setTaxNumber('');
      setNotes('');
      formSnapshotRef.current = JSON.stringify({
        salutation: DEFAULT_CLIENT_SALUTATION,
        name: '',
        company: '',
        email: '',
        phone: '',
        billingAddress: '',
        country: '',
        taxNumber: '',
        notes: '',
      });
    }
    setModalOpen(true);
  };

  useEffect(() => {
    if (!initialOpenNew) {
      consumedOpenNewRef.current = false;
      return;
    }
    if (consumedOpenNewRef.current) return;
    consumedOpenNewRef.current = true;
    openModal();
    onClearOpenNew?.();
  }, [initialOpenNew, onClearOpenNew]);

  const currentClientFormSig = JSON.stringify({
    salutation,
    name,
    company,
    email,
    phone,
    billingAddress,
    country,
    taxNumber,
    notes,
  });
  const isClientFormDirty =
    modalOpen &&
    formSnapshotRef.current !== null &&
    currentClientFormSig !== formSnapshotRef.current;

  const requestCloseClientModal = () => {
    if (saving) return;
    if (isClientFormDirty) {
      setConfirmDiscardOpen(true);
    } else {
      setModalOpen(false);
    }
  };

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDiscardOpen) return;
        e.stopPropagation();
        requestCloseClientModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const saveInFlightRef = React.useRef(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || saveInFlightRef.current) return;
    setFormError('');
    const trimmedName = name.trim();
    const trimmedCompany = company.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName) {
      setFormError('Client name is required.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    const normalizedEmail = trimmedEmail.toLowerCase();
    const duplicateByEmail = normalizedEmail
      ? clients.find(
          (c) => c.id !== editingClient?.id && (c.email || '').trim().toLowerCase() === normalizedEmail
        )
      : undefined;
    if (duplicateByEmail) {
      setFormError(
        `A client with email "${trimmedEmail}" already exists (${formatClientPrimaryLabel(duplicateByEmail)}).`
      );
      return;
    }
    if (!editingClient) {
      const targetKey = `${trimmedCompany.toLowerCase()}::${trimmedName.toLowerCase()}`;
      const duplicateByIdentity = clients.find(
        (c) =>
          `${(c.company || '').trim().toLowerCase()}::${c.name.trim().toLowerCase()}` ===
          targetKey
      );
      if (duplicateByIdentity) {
        setFormError(
          `A client record for "${trimmedCompany || formatClientName(trimmedName, salutation)}" already exists.`
        );
        return;
      }
    }
    saveInFlightRef.current = true;
    setSaving(true);
    try {
      const saved = await saveClient({
        id: editingClient?.id,
        salutation: normalizeSalutation(salutation),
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
      setFormError(extractReadableError(err, 'Unable to save client.'));
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const handleToggleArchive = async (client: Client) => {
    setArchivingId(client.id);
    try {
      await archiveClient(client.id, !client.archived);
    } catch (err) {
      pushToast({
        title: client.archived ? 'Unable to restore client' : 'Unable to archive client',
        description: extractReadableError(err, 'Please try again.'),
        variant: 'error',
      });
    } finally {
      setArchivingId(null);
    }
  };

  const enrichedClients = useMemo(() => {
    return clients
      .filter((c) => (showArchived ? true : !c.archived))
      .filter((c) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        const formattedName = formatClientName(c.name, c.salutation).toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          formattedName.includes(q) ||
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
        return formatClientPrimaryLabel(a.client).localeCompare(
          formatClientPrimaryLabel(b.client)
        );
      });
  }, [clients, showArchived, search, sortBy, invoices, settings.defaultCurrency]);

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['Salutation', 'Name', 'Company', 'Email', 'Phone', 'Billing Address', 'Country', 'Tax ID', 'Notes', 'Invoices', 'Status'],
      enrichedClients.map(({ client, summary }) => [
        normalizeSalutation(client.salutation),
        client.name,
        client.company || '',
        client.email || '',
        client.phone || '',
        client.billingAddress || '',
        client.country || '',
        client.taxNumber || '',
        client.notes || '',
        summary.invoiceCount,
        client.archived ? 'Archived' : 'Active',
      ])
    );
    downloadCsv(`invo-gen-clients-${toLocalIsoDate()}.csv`, csv);
  };

  const profileClient = selectedClientId ? clients.find((c) => c.id === selectedClientId) : null;

  const inputCls =
    'w-full px-3.5 py-2.5 text-sm rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]';
  const labelCls = 'block text-xs font-medium text-[var(--mute)] mb-1.5';

  const renderProfileView = () => {
    if (!profileClient) return null;
    const summary = computeClientFinancialSummary(
      profileClient.id,
      invoices,
      settings.defaultCurrency
    );
    const clientInvoices = invoices.filter((i) => i.clientId === profileClient.id);
    const clientPayments = payments.filter((p) => p.clientId === profileClient.id);
    const displayName = formatClientPrimaryLabel(profileClient);
    const formattedContactName = formatClientName(profileClient.name, profileClient.salutation);

    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <button
            type="button"
            onClick={() => setSelectedClientId(null)}
            className="inline-flex items-center gap-2 text-sm font-medium text-[var(--mute)] hover:text-[var(--ink)] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Clients
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openModal(profileClient)}
              className="ig-btn-secondary"
            >
              <Edit3 className="w-3.5 h-3.5" /> Edit client
            </button>
            <button
              type="button"
              onClick={() =>
                onQuickCreateInvoiceForClient
                  ? onQuickCreateInvoiceForClient(profileClient.id)
                  : onNavigate({ page: 'invoices', action: 'new' })
              }
              className="ig-btn-primary"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> Create invoice
            </button>
          </div>
        </div>

        {/* Client Header & Financials */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 ig-card p-5 sm:p-6 space-y-4 min-w-0">
            <div className="flex items-center gap-3.5 min-w-0">
              <ClientAvatar name={displayName} />
              <div className="min-w-0">
                <h2 className="font-display text-xl font-bold text-[var(--ink)] break-words">
                  {displayName}
                </h2>
                {profileClient.company && (
                  <p className="text-xs text-[var(--mute)] break-words">
                    Primary Contact: {formattedContactName}
                  </p>
                )}
              </div>
            </div>
            <div className="space-y-2.5 text-xs text-[var(--mute)] pt-2 border-t border-[var(--line)]">
              {profileClient.email && (
                <p className="flex items-center gap-2 min-w-0 break-all">
                  <Mail className="w-3.5 h-3.5 text-[var(--pri)] shrink-0" />
                  {profileClient.email}
                </p>
              )}
              {profileClient.phone && (
                <p className="flex items-center gap-2 font-inter-num">
                  <Phone className="w-3.5 h-3.5 text-[var(--pri)] shrink-0" />
                  {profileClient.phone}
                </p>
              )}
              {profileClient.billingAddress && (
                <p className="flex items-start gap-2">
                  <MapPin className="w-3.5 h-3.5 text-[var(--pri)] mt-0.5 shrink-0" />
                  <span>{profileClient.billingAddress}</span>
                </p>
              )}
              {profileClient.taxNumber && (
                <p className="font-inter-num">Tax ID: {profileClient.taxNumber}</p>
              )}
            </div>
            {profileClient.notes && (
              <div className="pt-3 border-t border-[var(--line)]">
                <p className="text-xs font-medium text-[var(--mute)] mb-1">Internal Notes</p>
                <p className="text-xs text-[var(--ink)] whitespace-pre-line">{profileClient.notes}</p>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 ig-card p-4 sm:p-[22px] space-y-4 min-w-0">
            <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Financial standing by currency
            </h3>
            {summary.byCurrency.length === 0 ? (
              <p className="text-xs text-[var(--mute)] py-6">
                No issued invoices for this client yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {summary.byCurrency.map((row) => (
                  <div
                    key={row.currency}
                    className="p-4 rounded-[14px] bg-[var(--c2)] border border-[var(--line)] space-y-2.5"
                  >
                    <p className="text-xs font-semibold text-[var(--pri)]">{row.currency}</p>
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--mute)]">Total Billed</span>
                      <span className="font-inter-num font-medium text-[var(--ink)]">
                        {formatMoney(row.billed, row.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--mute)]">Received</span>
                      <span className="font-inter-num text-[var(--ok)] font-medium">
                        {formatMoney(row.received, row.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--mute)]">Outstanding</span>
                      <span className="font-inter-num text-[var(--warn)] font-medium">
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="ig-card p-4 sm:p-[22px] space-y-3">
            <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Invoices &amp; Quotes ({clientInvoices.length})
            </h3>
            {clientInvoices.length === 0 ? (
              <p className="text-xs text-[var(--mute)]">No invoices or quotes yet.</p>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {clientInvoices.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => onNavigate({ page: 'invoices', invoiceId: inv.id })}
                    className="w-full py-3 flex items-center justify-between text-left hover:opacity-80 transition-opacity"
                  >
                    <div>
                      <p className="text-xs font-inter-num font-medium text-[var(--ink)]">
                        {inv.invoiceNumber}
                        {isQuoteDocument(inv) && (
                          <span className="ml-1.5 text-[11px] font-sans text-[var(--pri)]">
                            · Quote
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[var(--mute)] font-inter-num">
                        {isQuoteDocument(inv) ? 'Valid until' : 'Due'} {inv.dueDate}
                      </p>
                    </div>
                    <div className="text-right space-y-1">
                      <p className="text-xs font-inter-num font-medium text-[var(--ink)]">
                        {formatMoney(inv.grandTotal, inv.currency)}
                      </p>
                      <StatusBadge status={getEffectiveInvoiceStatus(inv)} />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="ig-card p-4 sm:p-[22px] space-y-3">
            <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Payments ({clientPayments.length})
            </h3>
            {clientPayments.length === 0 ? (
              <p className="text-xs text-[var(--mute)]">No payments recorded yet.</p>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {clientPayments.map((pay) => (
                  <div key={pay.id} className="py-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-[var(--ink)]">
                        {pay.invoiceNumber
                          ? `Payment · ${pay.invoiceNumber}`
                          : `Receipt · ${getPaymentReceiptNumber(pay)}`}
                      </p>
                      <p className="text-[11px] text-[var(--mute)] font-inter-num">
                        {pay.paymentDate} · {pay.method}
                      </p>
                    </div>
                    <p className="text-xs font-inter-num text-[var(--ok)] font-medium">
                      +{formatMoney(pay.amount, pay.currency)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="space-y-6">
      {profileClient ? (
        renderProfileView()
      ) : (
        <>
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="ig-page-title">Clients</h1>
          <p className="ig-page-subtitle font-inter-num">
            {enrichedClients.length} {enrichedClients.length === 1 ? 'client' : 'clients'}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="ig-btn-secondary"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--mute)]" /> Import CSV
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="ig-btn-secondary"
          >
            <Download className="w-3.5 h-3.5 text-[var(--mute)]" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => openModal()}
            className="ig-btn-primary col-span-2 sm:col-span-1 w-full sm:w-auto"
          >
            <Plus className="w-4 h-4" /> Add client
          </button>
        </div>
      </div>

      {/* Connected Search & Sort Toolbar */}
      <div className="ig-card p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-[320px]">
          <Search className="w-4 h-4 text-[var(--mute)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            aria-label="Search clients"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clients..."
            className="w-full h-[38px] pl-9 pr-3 text-[13px] rounded-[10px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] focus:bg-[var(--card)] transition-colors"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-start gap-3 w-full sm:w-auto">
          <select
            aria-label="Sort clients"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'name' | 'billed' | 'outstanding')}
            className="flex-1 sm:flex-initial h-[38px] px-3 text-xs font-medium rounded-[10px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]"
          >
            <option value="name">Sort: Name</option>
            <option value="billed">Sort: Highest Billed</option>
            <option value="outstanding">Sort: Highest Outstanding</option>
          </select>
          <label className="inline-flex items-center gap-2 text-xs text-[var(--mute)] cursor-pointer py-1 select-none">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded accent-[var(--pri)]"
            />
            Show archived
          </label>
        </div>
      </div>

      {/* Client Directory Table (Desktop) + Compact List (Mobile) */}
      {enrichedClients.length === 0 ? (
        <EmptyState
          title="No clients match your filter"
          description={
            (search.trim() || showArchived) && clients.length > 0
              ? 'No client records match your current search or archive filter.'
              : 'Add a new client contact to start tracking invoices and payments.'
          }
          actionLabel={(search.trim() || showArchived) && clients.length > 0 ? 'Clear filters' : 'Add Client'}
          onAction={() => {
            if ((search.trim() || showArchived) && clients.length > 0) {
              setSearch('');
              setShowArchived(false);
            } else {
              openModal();
            }
          }}
          icon={<Users className="w-8 h-8" />}
        />
      ) : (
        <div className="ig-card overflow-hidden">
          {/* Mobile Compact List */}
          <div className="md:hidden divide-y divide-[var(--line)]">
            {enrichedClients.map(({ client, summary }) => {
              const displayName = formatClientPrimaryLabel(client);
              const formattedContact = formatClientName(client.name, client.salutation);
              const billed = summary.primary.billed;
              const outstanding = summary.primary.outstanding;
              const extraCurrencies = summary.byCurrency
                .map((r) => r.currency)
                .filter((code) => code !== settings.defaultCurrency);
              return (
                <div
                  key={client.id}
                  onClick={() => setSelectedClientId(client.id)}
                  className="p-4 flex items-center justify-between gap-3 active:bg-[var(--c2)]/60 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ClientAvatar name={displayName} className="!rounded-[8px]" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <b className="text-[13.5px] font-semibold text-[var(--ink)] truncate">
                          {displayName}
                        </b>
                        {extraCurrencies.length > 0 && (
                          <span
                            title={`Also billed in ${extraCurrencies.join(', ')}`}
                            className="px-1.5 py-0.5 text-[10px] font-medium rounded-full bg-[var(--pri-soft)] text-[var(--pri)] shrink-0"
                          >
                            +{extraCurrencies.join('/')}
                          </span>
                        )}
                      </div>
                      <small className="block text-[11.5px] text-[var(--mute)] truncate">
                        {client.email || (client.company ? formattedContact : client.country) || 'Client'}
                        {client.archived ? ' · Archived' : ''}
                      </small>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <b className="block font-inter-num text-[13.5px] font-semibold text-[var(--ink)]">
                      {formatMoney(billed, settings.defaultCurrency)}
                    </b>
                    <small
                      className={`block font-inter-num text-[11px] ${
                        outstanding > 0 ? 'text-[var(--bad)] font-medium' : 'text-[var(--mute)]'
                      }`}
                    >
                      {outstanding > 0
                        ? `Due ${formatMoney(outstanding, settings.defaultCurrency)}`
                        : `${summary.invoiceCount} inv`}
                    </small>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Data-Dense Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[var(--c2)]/65 border-b border-[var(--line)] text-[11.5px] font-medium text-[var(--mute)] uppercase tracking-[0.04em]">
                  <th className="px-5 py-3 font-medium">Client</th>
                  <th className="px-4 py-3 font-medium">Company / Contact</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium text-right">Invoices</th>
                  <th className="px-4 py-3 font-medium text-right">Total invoiced</th>
                  <th className="px-4 py-3 font-medium text-right">Outstanding</th>
                  <th className="px-4 py-3 font-medium w-[120px]">Collection</th>
                  <th className="px-5 py-3 font-medium text-right w-[118px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {enrichedClients.map(({ client, summary }) => {
                  const displayName = formatClientPrimaryLabel(client);
                  const formattedContact = formatClientName(client.name, client.salutation);
                  const billed = summary.primary.billed;
                  const outstanding = summary.primary.outstanding;
                  const paidPct = billed > 0 ? Math.max(0, Math.min(100, 100 - (outstanding / billed) * 100)) : 0;
                  const extraCurrencies = summary.byCurrency
                    .map((r) => r.currency)
                    .filter((code) => code !== settings.defaultCurrency);

                  return (
                    <tr
                      key={client.id}
                      tabIndex={0}
                      onClick={() => setSelectedClientId(client.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setSelectedClientId(client.id);
                      }}
                      className="group cursor-pointer hover:bg-[var(--pri-soft)]/50 transition-colors"
                    >
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-3 min-w-0">
                          <ClientAvatar name={displayName} className="!w-8 !h-8 !rounded-[8px] !text-[11px]" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[13.5px] font-semibold text-[var(--ink)] group-hover:text-[var(--pri)] transition-colors truncate max-w-[180px]">
                                {displayName}
                              </span>
                              {extraCurrencies.length > 0 && (
                                <span
                                  title={`Also billed in ${extraCurrencies.join(', ')}`}
                                  className="px-1.5 py-0.5 text-[10px] font-medium rounded-full bg-[var(--pri-soft)] text-[var(--pri)] shrink-0"
                                >
                                  +{extraCurrencies.join('/')}
                                </span>
                              )}
                            </div>
                            {client.archived && (
                              <span className="inline-block text-[10.5px] font-medium text-[var(--mute)]">
                                Archived
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[13px] text-[var(--ink)] whitespace-nowrap max-w-[180px] truncate">
                        {client.company ? formattedContact : client.country || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-[12.5px] text-[var(--mute)] whitespace-nowrap max-w-[220px] truncate">
                        {client.email || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-inter-num text-[13px] font-medium text-[var(--ink)] whitespace-nowrap">
                        {summary.invoiceCount}
                      </td>
                      <td className="px-4 py-3.5 text-right font-inter-num text-[13px] font-semibold text-[var(--ink)] whitespace-nowrap">
                        {formatMoney(billed, settings.defaultCurrency)}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-inter-num text-[13px] font-semibold whitespace-nowrap ${
                          outstanding > 0 ? 'text-[var(--bad)]' : 'text-[var(--mute)]'
                        }`}
                      >
                        {formatMoney(outstanding, settings.defaultCurrency)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-[5px] rounded-full bg-[var(--c2)] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-[width] duration-500 ease-out"
                              style={{
                                width: `${paidPct}%`,
                                backgroundColor: '#4869B2',
                              }}
                            />
                          </div>
                          <span className="font-inter-num text-[11px] text-[var(--mute)] w-7 text-right">
                            {billed > 0 ? `${Math.round(paidPct)}%` : '—'}
                          </span>
                        </div>
                      </td>
                      <td
                        className="px-5 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-0.5">
                          <button
                            type="button"
                            aria-label={`Edit ${displayName}`}
                            title="Edit client"
                            onClick={() => openModal(client)}
                            className="ig-btn-icon hover:text-[var(--pri)]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={archivingId === client.id}
                            aria-label={client.archived ? `Restore ${displayName}` : `Archive ${displayName}`}
                            title={client.archived ? 'Restore client' : 'Archive client'}
                            onClick={() => void handleToggleArchive(client)}
                            className="ig-btn-icon hover:text-[var(--warn)] disabled:opacity-45"
                          >
                            {client.archived ? (
                              <RotateCcw className="w-3.5 h-3.5" />
                            ) : (
                              <Archive className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${displayName}`}
                            title="Delete client"
                            onClick={() => setConfirmDeleteId(client.id)}
                            className="ig-btn-icon hover:text-[var(--bad)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* Client Add/Edit Modal */}
      {modalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 overflow-y-auto bg-black/55 backdrop-blur-xs p-3 sm:p-4 flex items-center justify-center"
            role="dialog"
            aria-modal="true"
            aria-labelledby="client-modal-title"
          >
            <form
              onSubmit={handleSave}
              className="my-auto w-full max-w-lg bg-[var(--card)] border border-[var(--line)] rounded-[20px] p-5 sm:p-6 shadow-[var(--sh)] space-y-4 max-h-[90vh] overflow-y-auto text-[var(--ink)]"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="client-modal-title" className="font-display text-lg font-semibold">
                  {editingClient ? 'Edit Client' : 'Add Client'}
                </h2>
                <button
                  type="button"
                  disabled={saving}
                  aria-label="Close client modal"
                  onClick={requestCloseClientModal}
                  className="w-8 h-8 grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors shrink-0 disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {formError && (
                <p className="text-xs text-[var(--bad)] bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_25%,transparent)] rounded-[12px] p-3">
                  {formError}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2 grid grid-cols-[108px_1fr] sm:grid-cols-[112px_1fr] gap-2.5">
                  <div>
                    <label htmlFor="cli-salutation" className={labelCls}>
                      Salutation
                    </label>
                    <select
                      id="cli-salutation"
                      value={salutation}
                      onChange={(e) => setSalutation(e.target.value as ClientSalutation)}
                      className={inputCls}
                    >
                      {CLIENT_SALUTATIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cli-name" className={labelCls}>
                      Client Name *
                    </label>
                    <input
                      id="cli-name"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ibrahim Badusha"
                      className={inputCls}
                    />
                  </div>
                </div>
                <div className="sm:col-span-2">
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
                  disabled={saving}
                  onClick={requestCloseClientModal}
                  className="min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="ig-btn-primary min-h-[42px] sm:min-h-0 px-5 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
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
        busy={deletingClient}
        onCancel={() => {
          if (!deletingClient) setConfirmDeleteId(null);
        }}
        onConfirm={async () => {
          if (!confirmDeleteId || deletingClient) return;
          setDeletingClient(true);
          try {
            await deleteClient(confirmDeleteId);
            if (selectedClientId === confirmDeleteId) {
              setSelectedClientId(null);
            }
            setConfirmDeleteId(null);
          } catch (err) {
            pushToast({
              title: 'Unable to delete client',
              description: extractReadableError(err, 'Client could not be removed.'),
              variant: 'error',
            });
          } finally {
            setDeletingClient(false);
          }
        }}
      />

      <CsvImportModal
        open={importOpen}
        mode="clients"
        onClose={() => setImportOpen(false)}
      />
      <ConfirmDialog
        open={confirmDiscardOpen}
        title="Discard unsaved client details?"
        description="You have unsaved changes in this client form. Closing now will discard them."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        destructive
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          setModalOpen(false);
        }}
      />
    </div>
  );
};
