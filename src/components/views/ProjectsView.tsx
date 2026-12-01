import React, { useEffect, useMemo, useState } from 'react';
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
import { ConfirmDialog, EmptyState, ModalPortal, StatusBadge } from '../ui/SharedUi';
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
  initialOpenNew?: boolean;
  onClearOpenNew?: () => void;
  onNavigate: (target: WorkspaceNavTarget) => void;
  onCreateInvoiceFromProject: (project: Project) => void;
}> = ({ initialProjectId, initialOpenNew, onClearOpenNew, onNavigate, onCreateInvoiceFromProject }) => {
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
  useEffect(() => {
    setDetailProjectId(initialProjectId || null);
  }, [initialProjectId]);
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

  useEffect(() => {
    if (initialOpenNew) {
      openModal();
      onClearOpenNew?.();
    }
  }, [initialOpenNew]);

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

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: projects.length };
    for (const p of projects) {
      counts[p.status] = (counts[p.status] || 0) + 1;
    }
    return counts;
  }, [projects]);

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

  const formatDisplayDate = (iso?: string) => {
    if (!iso) return '—';
    const dt = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const cardCls =
    'bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)]';
  const inputCls =
    'w-full px-3 py-2 text-sm rounded-lg bg-[#F8FAFC] dark:bg-[#0A0F16] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]';
  const labelCls =
    'block text-xs font-medium text-[#475569] dark:text-[#CBD5E1] mb-1';

  const quickFilterStatuses: { value: string; label: string }[] = [
    { value: 'ALL', label: 'All' },
    { value: 'Not Started', label: 'Not started' },
    { value: 'In Progress', label: 'Working' },
    { value: 'Completed', label: 'Completed' },
    ...(statusCounts['Paid'] ? [{ value: 'Paid', label: 'Paid' }] : []),
    ...(statusCounts['Sent'] ? [{ value: 'Sent', label: 'Sent' }] : []),
    ...(statusCounts['Pending'] ? [{ value: 'Pending', label: 'Pending' }] : []),
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[28px] font-bold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight">
            Projects
          </h1>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            All work, linked to clients and invoices
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center p-1 rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'table'
                  ? 'bg-[#E5F1FA] dark:bg-[#17304A] text-[#2573B0] dark:text-[#6FB7EE]'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'kanban'
                  ? 'bg-[#E5F1FA] dark:bg-[#17304A] text-[#2573B0] dark:text-[#6FB7EE]'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" /> Kanban
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 text-[13px] font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] hover:bg-[#F2F5F8] dark:hover:bg-[#16202C] inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => openModal()}
            className="px-4 py-2.5 text-[13px] font-medium rounded-lg bg-[#2B82C9] hover:bg-[#216CAD] text-white inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> New project
          </button>
        </div>
      </div>

      {/* Filter Pills & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter projects by status">
          {quickFilterStatuses.map((tab) => {
            const active = statusFilter === tab.value;
            const count = statusCounts[tab.value] || 0;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setStatusFilter(tab.value)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#E5F1FA] dark:bg-[#17304A] border-[#7FB6E3] dark:border-[#3B96DF] text-[#1E6091] dark:text-[#6FB7EE]'
                    : 'bg-white dark:bg-[#111923] border-[#E5EAF0] dark:border-[#1F2A37] text-[#475569] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
                }`}
              >
                {tab.label} <span className="ml-0.5 opacity-75 font-inter-num">{count}</span>
              </button>
            );
          })}
          <select
            aria-label="Filter projects by all statuses"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-full bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#64748B] dark:text-[#94A3B8]"
          >
            <option value="ALL">All statuses</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-2.5" />
          <input
            type="search"
            aria-label="Search projects"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects..."
            className="w-full pl-8 pr-3 py-2 text-[13px] rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] placeholder-[#94A3B8] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
          />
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
                <tr className="border-b border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F4F7FA] dark:bg-[#16202C] text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 px-4 font-medium">Project</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Completed</th>
                  <th className="py-3 px-4 text-right font-medium">Amount</th>
                  <th className="py-3 px-4 font-medium">Invoice</th>
                  <th className="py-3 px-4 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                {filteredProjects.map((prj) => {
                  const linkedInvs = invoices.filter(
                    (i) => i.projectId === prj.id && i.status !== 'Cancelled'
                  );

                  return (
                    <tr
                      key={prj.id}
                      className="hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]/60 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => setDetailProjectId(prj.id)}
                          className="text-left group"
                        >
                          <p className="text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA] group-hover:text-[#2B82C9] dark:group-hover:text-[#6FB7EE]">
                            {prj.name}
                          </p>
                          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                            {[prj.clientName, prj.category].filter(Boolean).join(' · ') || 'Project'}
                          </p>
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="inline-flex items-center gap-2">
                          <StatusBadge status={prj.status} />
                          <select
                            aria-label={`Status for ${prj.name}`}
                            value={prj.status}
                            onChange={(e) =>
                              void updateProjectStatus(
                                prj.id,
                                e.target.value as ProjectStatus
                              )
                            }
                            className="text-xs text-[#64748B] dark:text-[#94A3B8] bg-transparent border border-transparent hover:border-[#E5EAF0] dark:hover:border-[#1F2A37] rounded px-1 py-0.5 focus:outline-none"
                          >
                            {PROJECT_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[13px] font-inter-num text-[#475569] dark:text-[#94A3B8] whitespace-nowrap">
                        {prj.deliveryDate ? formatDisplayDate(prj.deliveryDate) : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-inter-num text-[13px] font-semibold text-[#111827] dark:text-[#F3F6FA] whitespace-nowrap">
                        {formatMoney(prj.amount, prj.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        {linkedInvs.length === 0 ? (
                          <span className="text-[#94A3B8]">Not invoiced</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onNavigate({ page: 'invoices', invoiceId: linkedInvs[0].id })}
                            className="font-inter-num font-medium text-[#2B82C9] dark:text-[#6FB7EE] hover:underline"
                          >
                            {linkedInvs[0].invoiceNumber}
                          </button>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            title="Create invoice from project"
                            aria-label={`Create invoice for ${prj.name}`}
                            onClick={() => onCreateInvoiceFromProject(prj)}
                            className="p-1.5 rounded-md text-[#2B82C9] dark:text-[#6FB7EE] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                          >
                            <FilePlus2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit ${prj.name}`}
                            onClick={() => openModal(prj)}
                            className="p-1.5 rounded-md text-[#64748B] dark:text-[#94A3B8] hover:text-[#2B82C9] dark:hover:text-[#6FB7EE] hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${prj.name}`}
                            onClick={() => setConfirmDeleteId(prj.id)}
                            className="p-1.5 rounded-md text-[#64748B] dark:text-[#94A3B8] hover:text-rose-600 hover:bg-[#EEF2F6] dark:hover:bg-[#16202C]"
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
                className="w-72 shrink-0 bg-[#F2F5F8] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-3 space-y-3"
              >
                <div className="flex items-center justify-between px-1">
                  <StatusBadge status={colStatus} />
                  <span className="font-inter-num text-xs text-[#64748B] dark:text-[#94A3B8]">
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
                      className="bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-lg p-3.5 space-y-2 cursor-grab active:cursor-grabbing hover:border-[#2B82C9] dark:hover:border-[#3B96DF] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => setDetailProjectId(prj.id)}
                        className="text-left text-xs font-semibold text-[#111827] dark:text-[#F3F6FA] hover:text-[#2B82C9] dark:hover:text-[#6FB7EE]"
                      >
                        {prj.name}
                      </button>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                        {prj.clientName}
                      </p>
                      <div className="flex items-center justify-between pt-1.5 border-t border-[#E5EAF0] dark:border-[#1F2A37]">
                        <span className="font-inter-num text-xs font-semibold text-[#2B82C9] dark:text-[#6FB7EE]">
                          {formatMoney(prj.amount, prj.currency)}
                        </span>
                        <span className="text-[11px] font-inter-num text-[#64748B] dark:text-[#94A3B8]">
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
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-label="Project details"
          >
          <div className="w-full max-w-xl bg-white dark:bg-[#111923] border-l border-[#E5EAF0] dark:border-[#1F2A37] h-full overflow-y-auto p-6 space-y-6 text-[#111827] dark:text-[#F3F6FA]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-[#2B82C9] dark:text-[#60A5FA] font-medium">
                  {detailProject.category || 'Project'}
                </p>
                <h2 className="text-xl font-semibold mt-0.5">{detailProject.name}</h2>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  Client: {detailProject.clientName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close project details"
                onClick={() => setDetailProjectId(null)}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-4 text-xs">
              <div>
                <p className="text-[#64748B] dark:text-[#94A3B8]">Project Amount</p>
                <p className="font-inter-num text-base font-semibold mt-0.5 text-[#111827] dark:text-[#F3F6FA]">
                  {formatMoney(detailProject.amount, detailProject.currency)}
                </p>
              </div>
              <div>
                <p className="text-[#64748B] dark:text-[#94A3B8]">Project Status</p>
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
                    className="px-2.5 py-1 text-xs font-medium rounded-lg bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]"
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
                <p className="text-[#64748B] dark:text-[#94A3B8]">Start / Deadline</p>
                <p className="font-inter-num mt-0.5">
                  {detailProject.startDate || '—'} → {detailProject.deadline || '—'}
                </p>
              </div>
              <div>
                <p className="text-[#64748B] dark:text-[#94A3B8]">Delivery Date</p>
                <p className="font-inter-num mt-0.5">
                  {detailProject.deliveryDate || 'Pending'}
                </p>
              </div>
            </div>

            {detailProject.description && (
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                  OVERVIEW
                </h3>
                <p className="text-sm leading-relaxed">{detailProject.description}</p>
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                  LINKED INVOICES ({detailInvoices.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setDetailProjectId(null);
                    onCreateInvoiceFromProject(detailProject);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5"
                >
                  <FilePlus2 className="w-3.5 h-3.5" /> Create Invoice from Project
                </button>
              </div>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Note: Project completion status and invoice payment status are tracked independently.
              </p>
              {detailInvoices.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-3">
                  No invoices linked yet.
                </p>
              ) : (
                <div className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl overflow-hidden">
                  {detailInvoices.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => onNavigate({ page: 'invoices', invoiceId: inv.id })}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[#F8FAFC] dark:hover:bg-[#16202C]"
                    >
                      <div>
                        <p className="text-xs font-inter-num font-semibold text-[#2B82C9] dark:text-[#60A5FA]">
                          {inv.invoiceNumber}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          Due {inv.dueDate}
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

            {detailPayments.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                  PAYMENTS
                </h3>
                <div className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl overflow-hidden">
                  {detailPayments.map((pay) => (
                    <div
                      key={pay.id}
                      className="px-3.5 py-2 flex items-center justify-between text-xs"
                    >
                      <span>
                        {pay.paymentDate} · {pay.method}
                      </span>
                      <span className="font-inter-num text-[#1D8A4E] dark:text-emerald-400 font-semibold">
                        +{formatMoney(pay.amount, pay.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailProject.notes && (
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                  NOTES
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] whitespace-pre-line">
                  {detailProject.notes}
                </p>
              </div>
            )}
          </div>
          </div>
        </ModalPortal>
      )}

      {/* Project Add/Edit Modal */}
      {modalOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-modal-title"
          >
            <form
              onSubmit={handleSave}
              className="my-auto w-full max-w-xl bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto text-[#111827] dark:text-[#F3F6FA]"
            >
            <h2 id="project-modal-title" className="text-base font-semibold">
              {editingProject ? 'Edit Project' : 'Add Project'}
            </h2>
            {formError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg p-2.5">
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
                  className={`${inputCls} font-inter-num`}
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
                className="px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {saving && <InlineSpinner />}
                {saving ? 'Saving...' : editingProject ? 'Save Project' : 'Create Project'}
              </button>
            </div>
            </form>
          </div>
        </ModalPortal>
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
