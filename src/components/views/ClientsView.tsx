import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Download,
  Edit3,
  FilePlus2,
  FolderPlus,
  Mail,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { computeClientFinancialSummary } from '../../lib/analytics';
import { formatMoney } from '../../lib/currencies';
import { buildCsv, downloadCsv } from '../../lib/csv';
import { getEffectiveInvoiceStatus } from '../../lib/finance';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, StatusBadge } from '../ui/SharedUi';
import type { Client } from '../../types/models';
import type { WorkspaceNavTarget } from './DashboardView';

export const ClientsView: React.FC<{
  initialClientId?: string;
  onNavigate: (target: WorkspaceNavTarget) => void;
  onQuickCreateInvoiceForClient?: (clientId: string) => void;
  onQuickCreateProjectForClient?: (clientId: string) => void;
}> = ({
  initialClientId,
  onNavigate,
  onQuickCreateInvoiceForClient,
  onQuickCreateProjectForClient,
}) => {
  const {
    clients,
    invoices,
    projects,
    payments,
    settings,
    saveClient,
    archiveClient,
    deleteClient,
  } = useAppData();

  const [selectedClientId, setSelectedClientId] = useState<string | null>(initialClientId || null);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'billed' | 'outstanding'>('name');
  const [modalOpen, setModalOpen] = useState(false);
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
        summary: computeClientFinancialSummary(c.id, invoices, projects, settings.defaultCurrency),
      }))
      .sort((a, b) => {
        if (sortBy === 'billed') return b.summary.primary.billed - a.summary.primary.billed;
        if (sortBy === 'outstanding')
          return b.summary.primary.outstanding - a.summary.primary.outstanding;
        return (a.client.company || a.client.name).localeCompare(b.client.company || b.client.name);
      });
  }, [clients, showArchived, search, sortBy, invoices, projects, settings.defaultCurrency]);

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['Name', 'Company', 'Email', 'Phone', 'Country', 'Tax ID', 'Projects', 'Invoices', 'Status'],
      enrichedClients.map(({ client, summary }) => [
        client.name,
        client.company || '',
        client.email || '',
        client.phone || '',
        client.country || '',
        client.taxNumber || '',
        summary.projectCount,
        summary.invoiceCount,
        client.archived ? 'Archived' : 'Active',
      ])
    );
    downloadCsv(`invo-gen-clients-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const profileClient = selectedClientId ? clients.find((c) => c.id === selectedClientId) : null;

  const cardCls =
    'bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg';
  const inputCls =
    'w-full px-3 py-2 text-sm rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]';
  const labelCls = 'block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1';

  if (profileClient) {
    const summary = computeClientFinancialSummary(
      profileClient.id,
      invoices,
      projects,
      settings.defaultCurrency
    );
    const clientInvoices = invoices.filter((i) => i.clientId === profileClient.id);
    const clientProjects = projects.filter((p) => p.clientId === profileClient.id);
    const clientPayments = payments.filter((p) => p.clientId === profileClient.id);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setSelectedClientId(null)}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#515B54] dark:text-[#B7C0CA] hover:text-[#202722] dark:hover:text-[#F3F5F7]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Clients
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => openModal(profileClient)}
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" /> Edit Client
            </button>
            <button
              type="button"
              onClick={() =>
                onQuickCreateProjectForClient
                  ? onQuickCreateProjectForClient(profileClient.id)
                  : onNavigate({ page: 'projects' })
              }
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-1.5"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" /> Create Project
            </button>
            <button
              type="button"
              onClick={() =>
                onQuickCreateInvoiceForClient
                  ? onQuickCreateInvoiceForClient(profileClient.id)
                  : onNavigate({ page: 'invoices', action: 'new' })
              }
              className="px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 transition-colors"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> Create Invoice
            </button>
          </div>
        </div>

        {/* Client Header & Financials */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className={`lg:col-span-5 ${cardCls} p-6 space-y-4`}>
            <div>
              <h2 className="text-xl font-semibold text-[#202722] dark:text-[#F3F5F7]">
                {profileClient.company || profileClient.name}
              </h2>
              {profileClient.company && (
                <p className="text-sm text-[#515B54] dark:text-[#B7C0CA]">
                  Primary Contact: {profileClient.name}
                </p>
              )}
            </div>
            <div className="space-y-2 text-xs text-[#515B54] dark:text-[#B7C0CA]">
              {profileClient.email && (
                <p className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" />{' '}
                  {profileClient.email}
                </p>
              )}
              {profileClient.phone && (
                <p className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" />{' '}
                  {profileClient.phone}
                </p>
              )}
              {profileClient.billingAddress && (
                <p className="flex items-start gap-2">
                  <MapPin className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8] mt-0.5 shrink-0" />
                  <span>{profileClient.billingAddress}</span>
                </p>
              )}
              {profileClient.taxNumber && <p>Tax ID: {profileClient.taxNumber}</p>}
            </div>
            {profileClient.notes && (
              <div className="pt-3 border-t border-[#C9D1CA] dark:border-[#293440]">
                <p className="text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1">
                  Internal Notes
                </p>
                <p className="text-xs text-[#202722] dark:text-[#F3F5F7] whitespace-pre-line">
                  {profileClient.notes}
                </p>
              </div>
            )}
          </div>

          <div className={`lg:col-span-7 ${cardCls} p-6 space-y-4`}>
            <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">
              Financial Standing by Currency
            </h3>
            {summary.byCurrency.length === 0 ? (
              <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">
                No issued invoices for this client yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {summary.byCurrency.map((row) => (
                  <div
                    key={row.currency}
                    className="p-4 rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] space-y-2"
                  >
                    <p className="text-xs font-semibold text-[#416F8D] dark:text-[#83B8D8]">
                      {row.currency}
                    </p>
                    <div className="flex justify-between text-xs">
                      <span className="text-[#515B54] dark:text-[#B7C0CA]">Total Billed</span>
                      <span className="font-mono-num font-semibold">
                        {formatMoney(row.billed, row.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-[#515B54] dark:text-[#B7C0CA]">Received</span>
                      <span className="font-mono-num text-emerald-700 dark:text-emerald-400 font-semibold">
                        {formatMoney(row.received, row.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-[#515B54] dark:text-[#B7C0CA]">Outstanding</span>
                      <span className="font-mono-num text-amber-700 dark:text-amber-400 font-semibold">
                        {formatMoney(row.outstanding, row.currency)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Client Invoices, Projects, Payments */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`${cardCls} p-5 space-y-3`}>
            <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">
              Invoices ({clientInvoices.length})
            </h3>
            {clientInvoices.length === 0 ? (
              <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">No invoices yet.</p>
            ) : (
              <div className="divide-y divide-[#C9D1CA] dark:divide-[#293440]">
                {clientInvoices.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => onNavigate({ page: 'invoices', invoiceId: inv.id })}
                    className="w-full py-2.5 flex items-center justify-between text-left hover:opacity-80"
                  >
                    <div>
                      <p className="text-xs font-mono-num font-semibold">{inv.invoiceNumber}</p>
                      <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA]">
                        Due {inv.dueDate}
                      </p>
                    </div>
                    <div className="text-right space-y-1">
                      <p className="text-xs font-mono-num font-semibold">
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
            <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">
              Projects ({clientProjects.length}) & Payments ({clientPayments.length})
            </h3>
            <div className="divide-y divide-[#C9D1CA] dark:divide-[#293440]">
              {clientProjects.map((prj) => (
                <div key={prj.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold">{prj.name}</p>
                    <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA]">
                      {prj.category || 'Project'}
                    </p>
                  </div>
                  <div className="text-right space-y-1">
                    <p className="text-xs font-mono-num">
                      {formatMoney(prj.amount, prj.currency)}
                    </p>
                    <StatusBadge status={prj.status} />
                  </div>
                </div>
              ))}
              {clientPayments.map((pay) => (
                <div key={pay.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium">Payment · {pay.invoiceNumber}</p>
                    <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA]">
                      {pay.paymentDate} · {pay.method}
                    </p>
                  </div>
                  <p className="text-xs font-mono-num text-emerald-700 dark:text-emerald-400 font-semibold">
                    +{formatMoney(pay.amount, pay.currency)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#707B73] dark:text-[#8793A1] absolute left-3 top-2.5" />
            <input
              type="search"
              aria-label="Search clients"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, company, or email..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]"
            />
          </div>
          <select
            aria-label="Sort clients"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'name' | 'billed' | 'outstanding')}
            className="px-3 py-2 text-xs rounded-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440]"
          >
            <option value="name">Sort: Name</option>
            <option value="billed">Sort: Highest Billed</option>
            <option value="outstanding">Sort: Highest Outstanding</option>
          </select>
          <label className="inline-flex items-center gap-2 text-xs text-[#515B54] dark:text-[#B7C0CA] cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded accent-[#5489AA]"
            />
            Show archived
          </label>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => openModal()}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" /> Add Client
          </button>
        </div>
      </div>

      {enrichedClients.length === 0 ? (
        <EmptyState
          title="No clients match your filter"
          description="Add a new client contact to start tracking projects, invoices, and payments."
          actionLabel="Add Client"
          onAction={() => openModal()}
          icon={<Users className="w-8 h-8" />}
        />
      ) : (
        <div className={`${cardCls} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#C9D1CA] dark:border-[#293440] bg-[#E8ECE8]/60 dark:bg-[#17212C] text-[11px] font-medium tracking-wider text-[#515B54] dark:text-[#B7C0CA]">
                  <th className="py-3 px-4">CLIENT / COMPANY</th>
                  <th className="py-3 px-4">CONTACT</th>
                  <th className="py-3 px-4 text-right">PROJECTS / INVOICES</th>
                  <th className="py-3 px-4 text-right">BILLED ({settings.defaultCurrency})</th>
                  <th className="py-3 px-4 text-right">RECEIVED</th>
                  <th className="py-3 px-4 text-right">OUTSTANDING</th>
                  <th className="py-3 px-4 text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C9D1CA] dark:divide-[#293440]">
                {enrichedClients.map(({ client, summary }) => (
                  <tr
                    key={client.id}
                    className="hover:bg-[#F5F6F3] dark:hover:bg-[#17212C]/50 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setSelectedClientId(client.id)}
                        className="text-left group"
                      >
                        <p className="font-semibold text-[#202722] dark:text-[#F3F5F7] group-hover:text-[#416F8D] dark:group-hover:text-[#83B8D8]">
                          {client.company || client.name}
                        </p>
                        <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">
                          {client.company ? client.name : client.country || 'Client'}
                          {client.archived ? ' · Archived' : ''}
                        </p>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#515B54] dark:text-[#B7C0CA]">
                      <p>{client.email || '—'}</p>
                      <p>{client.phone || ''}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-[#515B54] dark:text-[#B7C0CA]">
                      {summary.projectCount} / {summary.invoiceCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs font-medium text-[#202722] dark:text-[#F3F5F7]">
                      {formatMoney(summary.primary.billed, settings.defaultCurrency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                      {formatMoney(summary.primary.received, settings.defaultCurrency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-amber-700 dark:text-amber-400 font-medium">
                      {formatMoney(summary.primary.outstanding, settings.defaultCurrency)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Edit ${client.name}`}
                          onClick={() => openModal(client)}
                          className="p-1.5 rounded-md text-[#707B73] hover:text-[#416F8D] dark:hover:text-[#83B8D8] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={client.archived ? `Restore ${client.name}` : `Archive ${client.name}`}
                          onClick={() => void archiveClient(client.id, !client.archived)}
                          className="p-1.5 rounded-md text-[#707B73] dark:text-[#8793A1] hover:text-amber-600 hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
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
                          className="p-1.5 rounded-md text-[#707B73] dark:text-[#8793A1] hover:text-rose-600 hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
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
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="client-modal-title"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto text-[#202722] dark:text-[#F3F5F7]"
          >
            <h2 id="client-modal-title" className="text-base font-semibold">
              {editingClient ? 'Edit Client' : 'Add Client'}
            </h2>
            {formError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-md p-2.5">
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
                {saving ? 'Saving...' : editingClient ? 'Save Changes' : 'Create Client'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteId)}
        title="Delete client?"
        description="Clients with linked invoices, projects, or payments cannot be deleted to preserve financial integrity. Clients with no records will be permanently removed."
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
    </div>
  );
};
