import React, { useMemo, useState } from 'react';
import {
  Columns3,
  Download,
  Edit3,
  FilePlus2,
  FolderKanban,
  Plus,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCY_LIST, formatMoney } from '../../lib/currencies';
import { buildCsv, downloadCsv } from '../../lib/csv';
import { getEffectiveInvoiceStatus } from '../../lib/finance';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, EmptyState, StatusBadge } from '../ui/SharedUi';
import type { CurrencyCode, Project, ProjectStatus } from '../../types/models';
import type { WorkspaceNavTarget } from './DashboardView';

export const PROJECT_STATUSES: ProjectStatus[] = [
  'Not Started',
  'In Progress',
  'Completed',
  'Sent',
  'Paid',
  'Pending',
  'Ghosted',
  'On Hold',
  'Cancelled',
];

export const ProjectsView: React.FC<{
  initialProjectId?: string;
  onNavigate: (target: WorkspaceNavTarget) => void;
  onCreateInvoiceFromProject: (project: Project) => void;
}> = ({ initialProjectId, onNavigate, onCreateInvoiceFromProject }) => {
  const {
    projects,
    clients,
    invoices,
    payments,
    settings,
    saveProject,
    updateProjectStatus,
    deleteProject,
  } = useAppData();

  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('table');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [detailProjectId, setDetailProjectId] = useState<string | null>(
    initialProjectId || null
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draggedProjectId, setDraggedProjectId] = useState<string | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [clientId, setClientId] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('0');
  const [currency, setCurrency] = useState<CurrencyCode>(settings.defaultCurrency);
  const [status, setStatus] = useState<ProjectStatus>('Not Started');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [deadline, setDeadline] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState(settings.defaultPaymentTerms);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const openModal = (prj?: Project) => {
    setFormError('');
    if (prj) {
      setEditingProject(prj);
      setName(prj.name);
      setClientId(prj.clientId);
      setCategory(prj.category || '');
      setDescription(prj.description || '');
      setAmount(String(prj.amount));
      setCurrency(prj.currency);
      setStatus(prj.status);
      setStartDate(prj.startDate || '');
      setDeadline(prj.deadline || '');
      setDeliveryDate(prj.deliveryDate || '');
      setPaymentTerms(prj.paymentTerms || '');
      setNotes(prj.notes || '');
    } else {
      setEditingProject(null);
      setName('');
      setClientId(clients[0]?.id || '');
      setCategory('');
      setDescription('');
      setAmount('0');
      setCurrency(settings.defaultCurrency);
      setStatus('Not Started');
      setStartDate(new Date().toISOString().slice(0, 10));
      setDeadline('');
      setDeliveryDate('');
      setPaymentTerms(settings.defaultPaymentTerms);
      setNotes('');
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Project name is required.');
      return;
    }
    if (!clientId) {
      setFormError('Please select a client first.');
      return;
    }
    setSaving(true);
    try {
      const client = clients.find((c) => c.id === clientId);
      await saveProject({
        id: editingProject?.id,
        clientId,
        clientName: client?.company || client?.name || '',
        name,
        category,
        description,
        amount: Math.max(0, Number(amount) || 0),
        currency,
        status,
        startDate,
        deadline,
        deliveryDate,
        paymentTerms,
        notes,
      });
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save project.');
    } finally {
      setSaving(false);
    }
  };

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        (p.clientName || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q)
      );
    });
  }, [projects, statusFilter, search]);

  const dashboardSummary = useMemo(() => {
    const active = projects.filter((p) =>
      ['Not Started', 'In Progress', 'Sent'].includes(p.status)
    ).length;
    const completed = projects.filter((p) =>
      ['Completed', 'Paid'].includes(p.status)
    ).length;
    const pending = projects.filter((p) =>
      ['Pending', 'On Hold'].includes(p.status)
    ).length;

    const primaryCurrency = settings.defaultCurrency;
    const primaryProjects = projects.filter(
      (p) => p.currency === primaryCurrency && p.status !== 'Cancelled'
    );
    const totalVal = primaryProjects.reduce((acc, p) => acc + p.amount, 0);

    const primaryLinkedInv = invoices.filter(
      (i) =>
        i.projectId &&
        i.currency === primaryCurrency &&
        i.status !== 'Draft' &&
        i.status !== 'Cancelled'
    );
    const received = primaryLinkedInv.reduce((acc, i) => acc + i.amountPaid, 0);
    const outstanding = primaryLinkedInv.reduce(
      (acc, i) => acc + i.outstandingBalance,
      0
    );

    return {
      total: projects.length,
      active,
      completed,
      pending,
      totalVal,
      received,
      outstanding,
      primaryCurrency,
    };
  }, [projects, invoices, settings.defaultCurrency]);

  const handleExportCsv = () => {
    const csv = buildCsv(
      [
        'Project',
        'Client',
        'Category',
        'Status',
        'Currency',
        'Amount',
        'Start Date',
        'Deadline',
        'Delivery Date',
      ],
      filteredProjects.map((p) => [
        p.name,
        p.clientName || '',
        p.category || '',
        p.status,
        p.currency,
        p.amount,
        p.startDate || '',
        p.deadline || '',
        p.deliveryDate || '',
      ])
    );
    downloadCsv(`invo-gen-projects-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const detailProject = detailProjectId
    ? projects.find((p) => p.id === detailProjectId)
    : null;
  const detailInvoices = detailProject
    ? invoices.filter((i) => i.projectId === detailProject.id)
    : [];
  const detailInvoiceIds = new Set(detailInvoices.map((i) => i.id));
  const detailPayments = payments.filter((pay) =>
    detailInvoiceIds.has(pay.invoiceId)
  );

  const cardCls =
    'bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg';
  const inputCls =
    'w-full px-3 py-2 text-sm rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]';
  const labelCls =
    'block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1';

  return (
    <div className="space-y-5">
      {/* Compact Project Summary Strip */}
      <div className={`${cardCls} grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#C9D1CA] dark:divide-[#293440]`}>
        {[
          { label: 'Total Projects', value: dashboardSummary.total },
          { label: 'Active', value: dashboardSummary.active },
          { label: 'Completed', value: dashboardSummary.completed },
          {
            label: `Value (${dashboardSummary.primaryCurrency})`,
            value: formatMoney(
              dashboardSummary.totalVal,
              dashboardSummary.primaryCurrency
            ),
          },
          {
            label: 'Invoiced Paid',
            value: formatMoney(
              dashboardSummary.received,
              dashboardSummary.primaryCurrency
            ),
          },
          {
            label: 'Invoice Balance',
            value: formatMoney(
              dashboardSummary.outstanding,
              dashboardSummary.primaryCurrency
            ),
          },
        ].map((stat) => (
          <div key={stat.label} className="p-3.5 sm:p-4">
            <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA] truncate">
              {stat.label}
            </p>
            <p className="font-mono-num text-base font-semibold text-[#202722] dark:text-[#F3F5F7] mt-1">
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-4 h-4 text-[#707B73] dark:text-[#8793A1] absolute left-3 top-2.5" />
            <input
              type="search"
              aria-label="Search projects"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects or clients..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]"
            />
          </div>
          <select
            aria-label="Filter projects by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440]"
          >
            <option value="ALL">All Statuses</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center p-1 rounded-md bg-[#E8ECE8] dark:bg-[#17212C] border border-[#C9D1CA] dark:border-[#293440]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 text-xs font-medium rounded inline-flex items-center gap-1.5 ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-[#111821] text-[#202722] dark:text-[#F3F5F7] shadow-xs'
                  : 'text-[#515B54] dark:text-[#B7C0CA]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 text-xs font-medium rounded inline-flex items-center gap-1.5 ${
                viewMode === 'kanban'
                  ? 'bg-white dark:bg-[#111821] text-[#202722] dark:text-[#F3F5F7] shadow-xs'
                  : 'text-[#515B54] dark:text-[#B7C0CA]'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" /> Kanban
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => openModal()}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" /> Add Project
          </button>
        </div>
      </div>

      {filteredProjects.length === 0 ? (
        <EmptyState
          title="No projects found"
          description="Create a freelance project linked to a client to track milestones independently of invoice payment status."
          actionLabel="Add Project"
          onAction={() => openModal()}
          icon={<FolderKanban className="w-8 h-8" />}
        />
      ) : viewMode === 'table' ? (
        <div className={`${cardCls} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#C9D1CA] dark:border-[#293440] bg-[#E8ECE8]/60 dark:bg-[#17212C] text-[11px] font-medium tracking-wider text-[#515B54] dark:text-[#B7C0CA]">
                  <th className="py-3 px-4">PROJECT</th>
                  <th className="py-3 px-4">CLIENT</th>
                  <th className="py-3 px-4 text-right">VALUE</th>
                  <th className="py-3 px-4">PROJECT STATUS</th>
                  <th className="py-3 px-4">TIMELINE</th>
                  <th className="py-3 px-4">INVOICE PAYMENT</th>
                  <th className="py-3 px-4 text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C9D1CA] dark:divide-[#293440]">
                {filteredProjects.map((prj) => {
                  const linkedInvs = invoices.filter(
                    (i) => i.projectId === prj.id && i.status !== 'Cancelled'
                  );
                  const paidSum = linkedInvs.reduce((acc, i) => acc + i.amountPaid, 0);
                  const totalInvSum = linkedInvs.reduce(
                    (acc, i) => acc + i.grandTotal,
                    0
                  );

                  return (
                    <tr
                      key={prj.id}
                      className="hover:bg-[#F5F6F3] dark:hover:bg-[#17212C]/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => setDetailProjectId(prj.id)}
                          className="text-left group"
                        >
                          <p className="font-semibold text-[#202722] dark:text-[#F3F5F7] group-hover:text-[#416F8D] dark:group-hover:text-[#83B8D8]">
                            {prj.name}
                          </p>
                          <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">
                            {prj.category || 'Freelance Deliverable'}
                          </p>
                        </button>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#515B54] dark:text-[#B7C0CA]">
                        {prj.clientName || 'Client'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold">
                        {formatMoney(prj.amount, prj.currency)}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          aria-label={`Status for ${prj.name}`}
                          value={prj.status}
                          onChange={(e) =>
                            void updateProjectStatus(
                              prj.id,
                              e.target.value as ProjectStatus
                            )
                          }
                          className="px-2.5 py-1 text-xs font-medium rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]"
                        >
                          {PROJECT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono-num text-[#515B54] dark:text-[#B7C0CA]">
                        {prj.startDate || '—'} → {prj.deadline || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {linkedInvs.length === 0 ? (
                          <span className="text-[#707B73] dark:text-[#8793A1]">Not invoiced</span>
                        ) : (
                          <div className="space-y-0.5">
                            <span className="font-mono-num font-medium text-[#202722] dark:text-[#F3F5F7]">
                              {formatMoney(paidSum, linkedInvs[0].currency)} /{' '}
                              {formatMoney(totalInvSum, linkedInvs[0].currency)}
                            </span>
                            <div>
                              <StatusBadge
                                status={getEffectiveInvoiceStatus(linkedInvs[0])}
                              />
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Create invoice from project"
                            aria-label={`Create invoice for ${prj.name}`}
                            onClick={() => onCreateInvoiceFromProject(prj)}
                            className="p-1.5 rounded-md text-[#416F8D] dark:text-[#83B8D8] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                          >
                            <FilePlus2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit ${prj.name}`}
                            onClick={() => openModal(prj)}
                            className="p-1.5 rounded-md text-[#707B73] dark:text-[#8793A1] hover:text-[#416F8D] dark:hover:text-[#83B8D8] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${prj.name}`}
                            onClick={() => setConfirmDeleteId(prj.id)}
                            className="p-1.5 rounded-md text-[#707B73] dark:text-[#8793A1] hover:text-rose-600 hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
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
      ) : (
        /* Drag-and-Drop 9-Column Kanban Board */
        <div className="flex gap-4 overflow-x-auto pb-4" data-testid="projects-kanban">
          {PROJECT_STATUSES.map((colStatus) => {
            const colProjects = filteredProjects.filter(
              (p) => p.status === colStatus
            );
            return (
              <div
                key={colStatus}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggedProjectId) {
                    void updateProjectStatus(draggedProjectId, colStatus);
                    setDraggedProjectId(null);
                  }
                }}
                className="w-72 shrink-0 bg-[#E8ECE8]/70 dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-3 space-y-3"
              >
                <div className="flex items-center justify-between px-1">
                  <StatusBadge status={colStatus} />
                  <span className="font-mono-num text-xs text-[#515B54] dark:text-[#B7C0CA]">
                    {colProjects.length}
                  </span>
                </div>
                <div className="space-y-2.5 min-h-[120px]">
                  {colProjects.map((prj) => (
                    <div
                      key={prj.id}
                      draggable
                      onDragStart={() => setDraggedProjectId(prj.id)}
                      onDragEnd={() => setDraggedProjectId(null)}
                      className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-md p-3.5 space-y-2 cursor-grab active:cursor-grabbing hover:border-[#5489AA] dark:hover:border-[#83B8D8] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => setDetailProjectId(prj.id)}
                        className="text-left text-xs font-semibold text-[#202722] dark:text-[#F3F5F7] hover:text-[#416F8D] dark:hover:text-[#83B8D8]"
                      >
                        {prj.name}
                      </button>
                      <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA] truncate">
                        {prj.clientName}
                      </p>
                      <div className="flex items-center justify-between pt-1.5 border-t border-[#C9D1CA] dark:border-[#293440]">
                        <span className="font-mono-num text-xs font-semibold text-[#416F8D] dark:text-[#83B8D8]">
                          {formatMoney(prj.amount, prj.currency)}
                        </span>
                        <span className="text-[11px] font-mono-num text-[#707B73] dark:text-[#8793A1]">
                          {prj.deadline || 'No due date'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Project Detail Drawer */}
      {detailProject && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Project details"
        >
          <div className="w-full max-w-xl bg-white dark:bg-[#111821] border-l border-[#C9D1CA] dark:border-[#293440] h-full overflow-y-auto p-6 space-y-6 text-[#202722] dark:text-[#F3F5F7]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-[#416F8D] dark:text-[#83B8D8] font-medium">
                  {detailProject.category || 'Project'}
                </p>
                <h2 className="text-xl font-semibold mt-0.5">{detailProject.name}</h2>
                <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] mt-1">
                  Client: {detailProject.clientName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close project details"
                onClick={() => setDetailProjectId(null)}
                className="p-1.5 rounded-md text-[#707B73] dark:text-[#8793A1] hover:text-[#202722] dark:hover:text-[#F3F5F7] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-4 text-xs">
              <div>
                <p className="text-[#515B54] dark:text-[#B7C0CA]">Project Amount</p>
                <p className="font-mono-num text-base font-semibold mt-0.5">
                  {formatMoney(detailProject.amount, detailProject.currency)}
                </p>
              </div>
              <div>
                <p className="text-[#515B54] dark:text-[#B7C0CA]">Project Status</p>
                <div className="mt-1">
                  <select
                    aria-label="Update detail project status"
                    value={detailProject.status}
                    onChange={(e) =>
                      void updateProjectStatus(
                        detailProject.id,
                        e.target.value as ProjectStatus
                      )
                    }
                    className="px-2.5 py-1 text-xs font-medium rounded-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440]"
                  >
                    {PROJECT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <p className="text-[#515B54] dark:text-[#B7C0CA]">Start / Deadline</p>
                <p className="font-mono-num mt-0.5">
                  {detailProject.startDate || '—'} → {detailProject.deadline || '—'}
                </p>
              </div>
              <div>
                <p className="text-[#515B54] dark:text-[#B7C0CA]">Delivery Date</p>
                <p className="font-mono-num mt-0.5">
                  {detailProject.deliveryDate || 'Pending'}
                </p>
              </div>
            </div>

            {detailProject.description && (
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-[#515B54] dark:text-[#B7C0CA]">
                  OVERVIEW
                </h3>
                <p className="text-sm leading-relaxed">{detailProject.description}</p>
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#515B54] dark:text-[#B7C0CA]">
                  LINKED INVOICES ({detailInvoices.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setDetailProjectId(null);
                    onCreateInvoiceFromProject(detailProject);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-1.5"
                >
                  <FilePlus2 className="w-3.5 h-3.5" /> Create Invoice from Project
                </button>
              </div>
              <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA]">
                Note: Project completion status and invoice payment status are tracked independently.
              </p>
              {detailInvoices.length === 0 ? (
                <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] py-3">
                  No invoices linked yet.
                </p>
              ) : (
                <div className="divide-y divide-[#C9D1CA] dark:divide-[#293440] border border-[#C9D1CA] dark:border-[#293440] rounded-md">
                  {detailInvoices.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => onNavigate({ page: 'invoices', invoiceId: inv.id })}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[#F5F6F3] dark:hover:bg-[#17212C]"
                    >
                      <div>
                        <p className="text-xs font-mono-num font-semibold">
                          {inv.invoiceNumber}
                        </p>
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

            {detailPayments.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#515B54] dark:text-[#B7C0CA]">
                  PAYMENTS
                </h3>
                <div className="divide-y divide-[#C9D1CA] dark:divide-[#293440] border border-[#C9D1CA] dark:border-[#293440] rounded-md">
                  {detailPayments.map((pay) => (
                    <div
                      key={pay.id}
                      className="px-3.5 py-2 flex items-center justify-between text-xs"
                    >
                      <span>
                        {pay.paymentDate} · {pay.method}
                      </span>
                      <span className="font-mono-num text-emerald-700 dark:text-emerald-400 font-semibold">
                        +{formatMoney(pay.amount, pay.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailProject.notes && (
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-[#515B54] dark:text-[#B7C0CA]">
                  NOTES
                </h3>
                <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] whitespace-pre-line">
                  {detailProject.notes}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Project Add/Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-modal-title"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-xl bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto text-[#202722] dark:text-[#F3F5F7]"
          >
            <h2 id="project-modal-title" className="text-base font-semibold">
              {editingProject ? 'Edit Project' : 'Add Project'}
            </h2>
            {formError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-md p-2.5">
                {formError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label htmlFor="prj-name" className={labelCls}>
                  Project Name *
                </label>
                <input
                  id="prj-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="prj-client" className={labelCls}>
                  Client *
                </label>
                <select
                  id="prj-client"
                  required
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  className={inputCls}
                >
                  <option value="">Select client...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.company || c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="prj-cat" className={labelCls}>
                  Category
                </label>
                <input
                  id="prj-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g. Brand Identity, Motion Design"
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="prj-amount" className={labelCls}>
                  Project Amount
                </label>
                <input
                  id="prj-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={`${inputCls} font-mono-num`}
                />
              </div>
              <div>
                <label htmlFor="prj-currency" className={labelCls}>
                  Currency
                </label>
                <select
                  id="prj-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className={inputCls}
                >
                  {CURRENCY_LIST.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="prj-status" className={labelCls}>
                  Status
                </label>
                <select
                  id="prj-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                  className={inputCls}
                >
                  {PROJECT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="prj-terms" className={labelCls}>
                  Payment Terms
                </label>
                <input
                  id="prj-terms"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="prj-start" className={labelCls}>
                  Start Date
                </label>
                <input
                  id="prj-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="prj-deadline" className={labelCls}>
                  Deadline
                </label>
                <input
                  id="prj-deadline"
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
            <div>
              <label htmlFor="prj-desc" className={labelCls}>
                Description
              </label>
              <textarea
                id="prj-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="prj-notes" className={labelCls}>
                Notes
              </label>
              <textarea
                id="prj-notes"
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
                {saving ? 'Saving...' : editingProject ? 'Save Project' : 'Create Project'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteId)}
        title="Delete project?"
        description="This removes the project record. Existing invoices remain preserved."
        confirmLabel="Delete Project"
        destructive
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={async () => {
          if (confirmDeleteId) await deleteProject(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
};
