import React, { useMemo, useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { GripVertical, Plus, Search } from 'lucide-react';
import { ActivityTimeline } from '../components/ActivityTimeline';
import { Modal } from '../components/ui/Modal';
import { ErrorState, LoadingState } from '../components/ui/StateViews';
import { priorityColor } from '../components/ui/StatusText';
import { useCrm } from '../context/CrmContext';
import {
  canManageJobOrders,
  JobCategory,
  JobOrder,
  JobPriority,
  JobStage,
  SERVICE_STAGES,
} from '../types/crm';
import {
  addDaysISO,
  formatDate,
  formatPHP,
  formatPHPCompact,
  isOverdue,
} from '../utils/format';

function JobCard({
  job,
  unitCode,
  onSelect,
  onQuickStage,
  canEdit,
  isOverlay = false,
}: {
  job: JobOrder;
  unitCode: string;
  onSelect: (job: JobOrder) => void;
  onQuickStage: (job: JobOrder, stage: JobStage) => void;
  canEdit: boolean;
  isOverlay?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: job.id,
    disabled: !canEdit || isOverlay,
  });

  const overdue =
    job.stage !== 'Completed' &&
    job.stage !== 'Billed' &&
    job.stage !== 'Cancelled' &&
    isOverdue(job.dueDate);

  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : undefined;

  return (
    <div
      ref={isOverlay ? undefined : setNodeRef}
      style={style}
      className={`rounded-md border border-slate-200 bg-white p-3 transition-shadow ${
        isDragging ? 'opacity-40' : 'hover:border-slate-300'
      } ${isOverlay ? 'shadow-lg ring-1 ring-teal-600/30' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <button type="button" onClick={() => onSelect(job)} className="min-w-0 flex-1 text-left">
          <p className="truncate font-mono text-[11px] font-medium text-teal-800">{unitCode}</p>
          <p className="mt-0.5 line-clamp-2 text-sm font-medium text-slate-900">{job.title}</p>
        </button>
        {canEdit && !isOverlay && (
          <button
            type="button"
            className="cursor-grab touch-none rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing"
            aria-label={`Drag job order ${job.title}`}
            {...listeners}
            {...attributes}
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className="capitalize text-slate-500">
          {job.category} · <span className={priorityColor(job.priority)}>{job.priority}</span>
        </span>
        <span className="font-mono font-medium text-slate-900 tabular-nums">
          {formatPHPCompact(job.actualCost > 0 ? job.actualCost : job.estimate)}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px]">
        <span className="truncate text-slate-500">{job.assignee || 'Unassigned'}</span>
        <span className={`tabular-nums whitespace-nowrap ${overdue ? 'font-medium text-rose-700' : 'text-slate-500'}`}>
          {overdue ? 'Overdue · ' : ''}
          {formatDate(job.dueDate)}
        </span>
      </div>

      {canEdit && !isOverlay && (
        <div className="mt-2">
          <select
            value={job.stage}
            onChange={(e) => onQuickStage(job, e.target.value as JobStage)}
            className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
            aria-label={`Change stage for ${job.title}`}
          >
            {SERVICE_STAGES.map((st) => (
              <option key={st} value={st}>
                Move to {st}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

function ServiceColumn({
  stage,
  jobs,
  children,
}: {
  stage: JobStage;
  jobs: JobOrder[];
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const total = jobs.reduce((sum, j) => sum + (j.actualCost > 0 ? j.actualCost : j.estimate), 0);

  return (
    <div
      ref={setNodeRef}
      className={`flex w-[80vw] max-w-[268px] shrink-0 snap-start flex-col rounded-lg border transition-colors sm:w-[268px] ${
        isOver ? 'border-teal-500 bg-teal-50/50' : 'border-slate-200 bg-slate-100/70'
      }`}
    >
      <div className="border-b border-slate-200 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">{stage}</h2>
          <span className="font-mono text-xs text-slate-500 tabular-nums">{jobs.length}</span>
        </div>
        <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
          {formatPHP(total)}
        </p>
      </div>
      <div className="flex min-h-[200px] flex-1 flex-col gap-2.5 p-2.5">{children}</div>
    </div>
  );
}

interface JobFormState {
  id?: string;
  unitId: string;
  requesterId: string;
  title: string;
  description: string;
  category: JobCategory;
  priority: JobPriority;
  stage: JobStage;
  assignee: string;
  estimate: string;
  actualCost: string;
  dueDate: string;
}

export function ServicePipelinePage() {
  const { data, loading, error, reload, repo, user, role, runAction, resolveUnitCode } = useCrm();
  const canEdit = canManageJobOrders(role);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | JobCategory>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | JobPriority>('all');
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<JobFormState | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [selectedJob, setSelectedJob] = useState<JobOrder | null>(null);

  const filteredJobs = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.jobOrders.filter((j) => {
      if (categoryFilter !== 'all' && j.category !== categoryFilter) return false;
      if (priorityFilter !== 'all' && j.priority !== priorityFilter) return false;
      if (!q) return true;
      const unitCode = resolveUnitCode(j.unitId).toLowerCase();
      return (
        j.title.toLowerCase().includes(q) ||
        j.assignee.toLowerCase().includes(q) ||
        unitCode.includes(q) ||
        j.description.toLowerCase().includes(q)
      );
    });
  }, [data, search, categoryFilter, priorityFilter, resolveUnitCode]);

  const activeJob = useMemo(
    () => data?.jobOrders.find((j) => j.id === activeDragId) ?? null,
    [data, activeDragId]
  );

  const handleMoveStage = async (job: JobOrder, targetStage: JobStage) => {
    if (!canEdit || job.stage === targetStage) return;
    await runAction(
      () => repo.moveJobOrderStage(job.id, targetStage, user.uid),
      `Job order moved to ${targetStage}`
    );
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || !data) return;
    const job = data.jobOrders.find((j) => j.id === String(active.id));
    if (!job) return;
    const targetStage = String(over.id) as JobStage;
    if (SERVICE_STAGES.includes(targetStage) && targetStage !== job.stage) {
      void handleMoveStage(job, targetStage);
    }
  };

  const openCreate = () => {
    if (!data) return;
    setForm({
      unitId: data.units[0]?.id ?? '',
      requesterId: data.contacts[0]?.id ?? '',
      title: '',
      description: '',
      category: 'repair',
      priority: 'medium',
      stage: 'Requested',
      assignee: 'Unassigned',
      estimate: '5000',
      actualCost: '0',
      dueDate: addDaysISO(5),
    });
    setSelectedJob(null);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (job: JobOrder) => {
    setForm({
      id: job.id,
      unitId: job.unitId,
      requesterId: job.requesterId,
      title: job.title,
      description: job.description,
      category: job.category,
      priority: job.priority,
      stage: job.stage,
      assignee: job.assignee,
      estimate: String(job.estimate),
      actualCost: String(job.actualCost),
      dueDate: job.dueDate,
    });
    setSelectedJob(job);
    setFormErrors({});
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const errs: Record<string, string> = {};
    if (form.title.trim().length < 3) errs.title = 'Enter a short job order title.';
    if (!form.unitId) errs.unitId = 'Select a unit.';
    if (!form.requesterId) errs.requesterId = 'Select a requester.';
    const est = Number(form.estimate);
    const act = Number(form.actualCost);
    if (!Number.isFinite(est) || est < 0) errs.estimate = 'Enter a valid estimate.';
    if (!Number.isFinite(act) || act < 0) errs.actualCost = 'Enter a valid actual cost.';
    if (!form.dueDate) errs.dueDate = 'Due date is required.';
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const saved = await runAction(
      () =>
        repo.saveJobOrder(
          {
            id: form.id,
            unitId: form.unitId,
            requesterId: form.requesterId,
            title: form.title.trim(),
            description: form.description.trim(),
            category: form.category,
            priority: form.priority,
            stage: form.stage,
            assignee: form.assignee.trim() || 'Unassigned',
            estimate: est,
            actualCost: act,
            dueDate: form.dueDate,
          },
          user.uid
        ),
      form.id ? 'Job order updated' : 'Job order created'
    );
    if (saved) setModalOpen(false);
  };

  if (loading) return <LoadingState label="Loading service pipeline…" />;
  if (error || !data) return <ErrorState message={error ?? 'Unable to load job orders.'} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Service Pipeline</h1>
          <p className="mt-1 text-sm text-slate-500">
            Repairs, furnishing, and renovations. Jobs cannot move to In Progress before Approved.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            New job order
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 md:flex-row md:items-center">
        <div className="relative flex-1 md:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, unit code, or vendor…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | JobCategory)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 sm:w-auto"
            aria-label="Filter by category"
          >
            <option value="all">All categories</option>
            <option value="repair">Repair</option>
            <option value="furnishing">Furnishing</option>
            <option value="renovation">Renovation</option>
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | JobPriority)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 sm:w-auto"
            aria-label="Filter by priority"
          >
            <option value="all">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </div>

      {/* Kanban board */}
      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <div className="kanban-scroll flex w-full max-w-full min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto pb-4 sm:snap-none">
          {SERVICE_STAGES.map((stage) => {
            const stageJobs = filteredJobs.filter((j) => j.stage === stage);
            return (
              <ServiceColumn key={stage} stage={stage} jobs={stageJobs}>
                {stageJobs.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-slate-400">No jobs</p>
                ) : (
                  stageJobs.map((job) => (
                    <JobCard
                      key={job.id}
                      job={job}
                      unitCode={resolveUnitCode(job.unitId)}
                      onSelect={openEdit}
                      onQuickStage={(j, st) => void handleMoveStage(j, st)}
                      canEdit={canEdit}
                    />
                  ))
                )}
              </ServiceColumn>
            );
          })}
        </div>

        <DragOverlay>
          {activeJob ? (
            <div className="w-[248px]">
              <JobCard
                job={activeJob}
                unitCode={resolveUnitCode(activeJob.unitId)}
                onSelect={() => {}}
                onQuickStage={() => {}}
                canEdit={false}
                isOverlay
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Create/Edit Modal */}
      <Modal
        open={modalOpen && Boolean(form)}
        onClose={() => setModalOpen(false)}
        title={form?.id ? 'Job order details' : 'New job order'}
        subtitle={
          form?.id
            ? `${resolveUnitCode(form.unitId)} · Workflow requires Approved before In Progress`
            : 'Log a repair, furnishing, or renovation ticket.'
        }
        size="xl"
      >
        {form && (
          <div className="space-y-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Title</label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Aircon deep cleaning & freon check"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                  {formErrors.title && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.title}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Unit</label>
                  <select
                    value={form.unitId}
                    onChange={(e) => setForm({ ...form, unitId: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {data.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code} — {u.building}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Requester</label>
                  <select
                    value={form.requesterId}
                    onChange={(e) => setForm({ ...form, requesterId: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {data.contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as JobCategory })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="repair">Repair</option>
                    <option value="furnishing">Furnishing</option>
                    <option value="renovation">Renovation</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Priority</label>
                  <select
                    value={form.priority}
                    onChange={(e) => setForm({ ...form, priority: e.target.value as JobPriority })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Stage</label>
                  <select
                    value={form.stage}
                    onChange={(e) => setForm({ ...form, stage: e.target.value as JobStage })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {SERVICE_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Assignee / Vendor</label>
                  <input
                    type="text"
                    value={form.assignee}
                    onChange={(e) => setForm({ ...form, assignee: e.target.value })}
                    placeholder="Benito Cruz (Plumbing)"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Estimate (PHP)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.estimate}
                    onChange={(e) => setForm({ ...form, estimate: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                  {formErrors.estimate && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.estimate}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Actual cost (PHP)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.actualCost}
                    onChange={(e) => setForm({ ...form, actualCost: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                  {formErrors.actualCost && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.actualCost}</p>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Due date</label>
                  <input
                    type="date"
                    value={form.dueDate}
                    onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                  {formErrors.dueDate && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.dueDate}</p>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Description</label>
                  <textarea
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Scope of work, access instructions, or owner notes…"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
                >
                  {form.id ? 'Save changes' : 'Create job order'}
                </button>
              </div>
            </form>

            {selectedJob && (
              <div className="border-t border-slate-200 pt-5">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Activity Timeline</h3>
                <ActivityTimeline
                  relatedType="jobOrder"
                  relatedId={selectedJob.id}
                  activities={data.activities.filter(
                    (a) => a.relatedType === 'jobOrder' && a.relatedId === selectedJob.id
                  )}
                />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
