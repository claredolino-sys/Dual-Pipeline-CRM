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
import { GripVertical, Plus, Search, Trash2, Upload } from 'lucide-react';
import { ActivityTimeline } from '../components/ActivityTimeline';
import { Modal } from '../components/ui/Modal';
import { ErrorState, LoadingState } from '../components/ui/StateViews';
import { permitStatusColor, permitStatusLabel, priorityColor } from '../components/ui/StatusText';
import { useCrm } from '../context/CrmContext';
import {
  isOpenBlocker,
  isSafeImageUrl,
  JOB_CLOSED_STAGES,
  requiresQcSignOffModal,
  requiresScheduleModal,
} from '../data/businessRules';
import {
  canManageJobOrders,
  JobCategory,
  JobOrder,
  JobPriority,
  JobStage,
  PermitStatus,
  QcPhoto,
  RevenueType,
  SERVICE_STAGES,
} from '../types/crm';
import {
  addDaysISO,
  createId,
  formatDate,
  formatPHP,
  formatPHPCompact,
  isOverdue,
} from '../utils/format';

const JOB_CATEGORIES: { value: JobCategory; label: string }[] = [
  { value: 'hvac', label: 'HVAC / AC' },
  { value: 'pest_control', label: 'Pest Control' },
  { value: 'movers', label: 'Movers' },
  { value: 'move_in', label: 'Move-In Bundle' },
  { value: 'repair', label: 'Repair' },
  { value: 'furnishing', label: 'Furnishing' },
  { value: 'renovation', label: 'Renovation' },
];

function categoryLabel(cat: JobCategory): string {
  return JOB_CATEGORIES.find((c) => c.value === cat)?.label ?? cat;
}

async function resizeImageToDataUrl(file: File, maxWidth = 640, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Selected file is not a valid image.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas compression unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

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

  const isClosed = JOB_CLOSED_STAGES.includes(job.stage);
  const overdue = !isClosed && isOverdue(job.dueDate);
  const permitBlocked = !isClosed && Boolean(job.permitRequired && job.permitStatus !== 'approved');
  const qcCount = job.qcPhotos?.length ?? 0;

  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : undefined;

  return (
    <div
      ref={isOverlay ? undefined : setNodeRef}
      style={style}
      className={`rounded-md border bg-white p-3 transition-shadow ${
        permitBlocked || overdue ? 'border-amber-300' : 'border-slate-200'
      } ${isDragging ? 'opacity-40' : 'hover:border-slate-300'} ${
        isOverlay ? 'shadow-lg ring-1 ring-teal-600/30' : ''
      }`}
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
        <span className="truncate text-slate-500">
          {categoryLabel(job.category)} · <span className={priorityColor(job.priority)}>{job.priority}</span>
        </span>
        <span className="font-mono font-medium text-slate-900 tabular-nums">
          {formatPHPCompact(job.actualCost > 0 ? job.actualCost : job.estimate)}
        </span>
      </div>

      {(job.permitRequired || qcCount > 0 || job.chargedToOwner) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
          {job.permitRequired && (
            <span className={permitStatusColor(job.permitStatus)}>
              WPITS: {permitStatusLabel(job.permitStatus)}
            </span>
          )}
          {qcCount > 0 && (
            <>
              {job.permitRequired && <span className="text-slate-300">·</span>}
              <span className="text-teal-700">
                {qcCount} QC {qcCount === 1 ? 'photo' : 'photos'}
              </span>
            </>
          )}
          {job.chargedToOwner && (
            <>
              {(job.permitRequired || qcCount > 0) && <span className="text-slate-300">·</span>}
              <span className="text-slate-500">Owner-billed</span>
            </>
          )}
        </div>
      )}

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
  crewId: string;
  estimate: string;
  actualCost: string;
  bookedHours: string;
  dueDate: string;
  visitDate: string;
  quoteApproved: boolean;
  chargedToOwner: boolean;
  revenueType: RevenueType;
  permitRequired: boolean;
  permitStatus: PermitStatus;
  permitReferenceNo: string;
  permitValidFrom: string;
  permitValidTo: string;
  permitBuildingNotes: string;
  qcPhotos: QcPhoto[];
  qcSignOffBy: string;
  qcSignOffDate: string;
}

export function ServicePipelinePage() {
  const { data, loading, error, reload, repo, user, role, runAction, notify, resolveUnitCode } =
    useCrm();
  const canEdit = canManageJobOrders(role);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | JobCategory>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | JobPriority>('all');
  const [blockerOnly, setBlockerOnly] = useState(false);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<JobFormState | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [gateHint, setGateHint] = useState<string | null>(null);
  const [selectedJob, setSelectedJob] = useState<JobOrder | null>(null);
  const [photoUrlDraft, setPhotoUrlDraft] = useState('');

  const vendors = useMemo(
    () => (data?.contacts ?? []).filter((c) => c.types.includes('vendor')),
    [data]
  );

  const filteredJobs = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.jobOrders.filter((j) => {
      if (categoryFilter !== 'all' && j.category !== categoryFilter) return false;
      if (priorityFilter !== 'all' && j.priority !== priorityFilter) return false;
      if (blockerOnly && !isOpenBlocker(j)) return false;
      if (!q) return true;
      const unitCode = resolveUnitCode(j.unitId).toLowerCase();
      return (
        j.title.toLowerCase().includes(q) ||
        j.assignee.toLowerCase().includes(q) ||
        unitCode.includes(q) ||
        j.description.toLowerCase().includes(q) ||
        (j.permitReferenceNo ?? '').toLowerCase().includes(q)
      );
    });
  }, [data, search, categoryFilter, priorityFilter, blockerOnly, resolveUnitCode]);

  const blockerCount = useMemo(
    () => (data?.jobOrders ?? []).filter((j) => isOpenBlocker(j)).length,
    [data]
  );

  const activeJob = useMemo(
    () => data?.jobOrders.find((j) => j.id === activeDragId) ?? null,
    [data, activeDragId]
  );

  const buildFormFromJob = (job: JobOrder, stageOverride?: JobStage): JobFormState => ({
    id: job.id,
    unitId: job.unitId,
    requesterId: job.requesterId,
    title: job.title,
    description: job.description,
    category: job.category,
    priority: job.priority,
    stage: stageOverride ?? job.stage,
    assignee: job.assignee,
    crewId: job.crewId ?? '',
    estimate: String(job.estimate),
    actualCost: String(job.actualCost),
    bookedHours: job.bookedHours !== undefined ? String(job.bookedHours) : '',
    dueDate: job.dueDate,
    visitDate: job.visitDate ?? '',
    quoteApproved: Boolean(job.quoteApproved),
    chargedToOwner: Boolean(job.chargedToOwner),
    revenueType: job.revenueType ?? 'one_off',
    permitRequired: Boolean(job.permitRequired),
    permitStatus: job.permitStatus ?? 'not_filed',
    permitReferenceNo: job.permitReferenceNo ?? '',
    permitValidFrom: job.permitValidFrom ?? '',
    permitValidTo: job.permitValidTo ?? '',
    permitBuildingNotes: job.permitBuildingNotes ?? '',
    qcPhotos: job.qcPhotos ? [...job.qcPhotos] : [],
    qcSignOffBy: job.qcSignOffBy ?? '',
    qcSignOffDate: job.qcSignOffDate ?? '',
  });

  const handleMoveStage = async (job: JobOrder, targetStage: JobStage) => {
    if (!canEdit || job.stage === targetStage) return;

    if (requiresScheduleModal(job, targetStage)) {
      setForm(buildFormFromJob(job, targetStage));
      setSelectedJob(job);
      setFormErrors({});
      setPhotoUrlDraft('');
      setGateHint(
        'Before moving to Scheduled Crew, confirm quote approval, assign a vendor/crew, and ensure any required WPITS permit is Approved with a visit date inside its validity window.'
      );
      setModalOpen(true);
      return;
    }

    if (requiresQcSignOffModal(job, targetStage)) {
      setForm(buildFormFromJob(job, targetStage));
      setSelectedJob(job);
      setFormErrors({});
      setPhotoUrlDraft('');
      setGateHint(
        'Before moving to Invoice/Upsell, attach at least one QC photo and enter the sign-off name and date.'
      );
      setModalOpen(true);
      return;
    }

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
    const firstRequester =
      data.contacts.find((c) => c.types.some((t) => t !== 'vendor'))?.id ??
      data.contacts[0]?.id ??
      user.uid;
    setForm({
      unitId: data.units[0]?.id ?? '',
      requesterId: firstRequester,
      title: '',
      description: '',
      category: 'hvac',
      priority: 'medium',
      stage: 'DM/Quote Request',
      assignee: 'Unassigned',
      crewId: '',
      estimate: '4500',
      actualCost: '0',
      bookedHours: '3',
      dueDate: addDaysISO(5),
      visitDate: '',
      quoteApproved: false,
      chargedToOwner: false,
      revenueType: 'one_off',
      permitRequired: false,
      permitStatus: 'not_filed',
      permitReferenceNo: '',
      permitValidFrom: '',
      permitValidTo: '',
      permitBuildingNotes: '',
      qcPhotos: [],
      qcSignOffBy: '',
      qcSignOffDate: '',
    });
    setSelectedJob(null);
    setGateHint(null);
    setPhotoUrlDraft('');
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (job: JobOrder) => {
    setForm(buildFormFromJob(job));
    setSelectedJob(job);
    setGateHint(null);
    setPhotoUrlDraft('');
    setFormErrors({});
    setModalOpen(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !form) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      const next: QcPhoto = {
        id: createId('qc'),
        name: file.name.slice(0, 60),
        url: dataUrl,
        uploadedAt: new Date().toISOString(),
      };
      setForm({ ...form, qcPhotos: [...form.qcPhotos, next] });
    } catch (err) {
      notify({
        kind: 'error',
        title: 'Image upload failed',
        description: err instanceof Error ? err.message : 'Please try a PNG or JPEG image.',
      });
    }
  };

  const handleAddPhotoUrl = () => {
    if (!form) return;
    const trimmed = photoUrlDraft.trim();
    if (!isSafeImageUrl(trimmed)) {
      notify({
        kind: 'error',
        title: 'Invalid image URL',
        description: 'Enter a valid https:// or http:// image link.',
      });
      return;
    }
    setForm({
      ...form,
      qcPhotos: [
        ...form.qcPhotos,
        {
          id: createId('qc'),
          name: 'QC Photo',
          url: trimmed,
          uploadedAt: new Date().toISOString(),
        },
      ],
    });
    setPhotoUrlDraft('');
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
    const hrs = form.bookedHours.trim() === '' ? undefined : Number(form.bookedHours);
    if (!Number.isFinite(est) || est < 0) errs.estimate = 'Enter a valid estimate.';
    if (!Number.isFinite(act) || act < 0) errs.actualCost = 'Enter a valid actual cost.';
    if (hrs !== undefined && (!Number.isFinite(hrs) || hrs < 0)) {
      errs.bookedHours = 'Enter valid hours.';
    }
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
            crewId: form.crewId || undefined,
            estimate: est,
            actualCost: act,
            bookedHours: hrs,
            dueDate: form.dueDate,
            visitDate: form.visitDate || undefined,
            quoteApproved: form.quoteApproved,
            chargedToOwner: form.chargedToOwner,
            revenueType: form.revenueType,
            permitRequired: form.permitRequired,
            permitStatus: form.permitRequired ? form.permitStatus : undefined,
            permitReferenceNo: form.permitReferenceNo.trim() || undefined,
            permitValidFrom: form.permitValidFrom || undefined,
            permitValidTo: form.permitValidTo || undefined,
            permitBuildingNotes: form.permitBuildingNotes.trim() || undefined,
            qcPhotos: form.qcPhotos,
            qcSignOffBy: form.qcSignOffBy.trim() || undefined,
            qcSignOffDate: form.qcSignOffDate || undefined,
          },
          user.uid
        ),
      form.id ? 'Job order updated' : 'Job order created'
    );
    if (saved) setModalOpen(false);
  };

  if (loading) return <LoadingState label="Loading service & move-in pipeline…" />;
  if (error || !data)
    return <ErrorState message={error ?? 'Unable to load job orders.'} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Service &amp; Move-In Pipeline
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Scheduling requires quote approval, assigned crew, and an approved WPITS permit when required. Invoicing requires QC photo sign-off.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
          >
            <Plus className="h-4 w-4" />
            New job order
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1 lg:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, unit, crew, or WPITS ref…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | JobCategory)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 sm:w-auto"
            aria-label="Filter by category"
          >
            <option value="all">All categories</option>
            {JOB_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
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
          <label className="col-span-2 inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 sm:col-span-1">
            <input
              type="checkbox"
              checked={blockerOnly}
              onChange={(e) => setBlockerOnly(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
            />
            Blockers only ({blockerCount})
          </label>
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
            ? `${resolveUnitCode(form.unitId)} · WPITS permit & QC photo sign-off workflow`
            : 'Log an HVAC, pest control, movers, move-in bundle, or repair ticket.'
        }
        size="xl"
      >
        {form && (
          <div className="space-y-6">
            {gateHint && (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                {gateHint}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Core Details */}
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
                  {data.contacts.filter((c) => c.types.some((t) => t !== 'vendor')).length > 0 ? (
                    <select
                      value={form.requesterId}
                      onChange={(e) => setForm({ ...form, requesterId: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {data.contacts
                        .filter((c) => c.types.some((t) => t !== 'vendor'))
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      {!data.contacts.some((c) => c.id === form.requesterId) && (
                        <option value={form.requesterId}>{form.requesterId}</option>
                      )}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={form.requesterId}
                      onChange={(e) => setForm({ ...form, requesterId: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as JobCategory })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {JOB_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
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
                  <label className="block text-xs font-medium text-slate-700">
                    Assigned Vendor / Crew
                  </label>
                  <select
                    value={form.crewId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const v = vendors.find((c) => c.id === nextId);
                      setForm({
                        ...form,
                        crewId: nextId,
                        assignee: v ? v.name : form.assignee,
                      });
                    }}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Unassigned / custom</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} {v.trade ? `(${v.trade})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Assignee label</label>
                  <input
                    type="text"
                    value={form.assignee}
                    onChange={(e) => setForm({ ...form, assignee: e.target.value })}
                    placeholder="CoolBreeze HVAC Crew"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Booked hours (crew KPI)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={form.bookedHours}
                    onChange={(e) => setForm({ ...form, bookedHours: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                  {formErrors.bookedHours && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.bookedHours}</p>
                  )}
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
                <div>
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
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Scheduled visit date
                  </label>
                  <input
                    type="date"
                    value={form.visitDate}
                    onChange={(e) => setForm({ ...form, visitDate: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Revenue type</label>
                  <select
                    value={form.revenueType}
                    onChange={(e) =>
                      setForm({ ...form, revenueType: e.target.value as RevenueType })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="one_off">One-off job</option>
                    <option value="recurring">Recurring service plan</option>
                  </select>
                </div>
                <div className="flex flex-col justify-end gap-2 pb-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.quoteApproved}
                      onChange={(e) => setForm({ ...form, quoteApproved: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    Quote approved
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.chargedToOwner}
                      onChange={(e) => setForm({ ...form, chargedToOwner: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    Charge to Owner Statement
                  </label>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Description</label>
                  <textarea
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Scope of work, access instructions, or owner notes…"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* WPITS Permit / Gate Pass section */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                      WPITS Permit / Gate Pass
                    </h3>
                    <p className="text-xs text-slate-500">
                      When required, the permit must be Approved and visit date inside its validity window before scheduling crew.
                    </p>
                  </div>
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                    <input
                      type="checkbox"
                      checked={form.permitRequired}
                      onChange={(e) => setForm({ ...form, permitRequired: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    Permit required
                  </label>
                </div>

                {form.permitRequired && (
                  <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Permit status</label>
                      <select
                        value={form.permitStatus}
                        onChange={(e) =>
                          setForm({ ...form, permitStatus: e.target.value as PermitStatus })
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="not_filed">Not filed</option>
                        <option value="filed">Filed</option>
                        <option value="approved">Approved</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Reference no.</label>
                      <input
                        type="text"
                        value={form.permitReferenceNo}
                        onChange={(e) => setForm({ ...form, permitReferenceNo: e.target.value })}
                        placeholder="WPITS-BGC-2026-884"
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Valid from</label>
                      <input
                        type="date"
                        value={form.permitValidFrom}
                        onChange={(e) => setForm({ ...form, permitValidFrom: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Valid to</label>
                      <input
                        type="date"
                        value={form.permitValidTo}
                        onChange={(e) => setForm({ ...form, permitValidTo: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700">
                        Building admin notes
                      </label>
                      <input
                        type="text"
                        value={form.permitBuildingNotes}
                        onChange={(e) => setForm({ ...form, permitBuildingNotes: e.target.value })}
                        placeholder="Service elevator hours, ID deposit, PPE requirements…"
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* QC Photo Sign-off section */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                    QC Photo Sign-off
                  </h3>
                  <p className="text-xs text-slate-500">
                    At least one QC photo plus sign-off name and date are required before moving to Invoice/Upsell.
                  </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <label className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Upload className="h-3.5 w-3.5" />
                    Upload photo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePhotoUpload}
                      className="sr-only"
                    />
                  </label>
                  <div className="flex flex-1 gap-2">
                    <input
                      type="url"
                      value={photoUrlDraft}
                      onChange={(e) => setPhotoUrlDraft(e.target.value)}
                      placeholder="Or paste https:// photo URL"
                      className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddPhotoUrl}
                      className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Add
                    </button>
                  </div>
                </div>

                {form.qcPhotos.length > 0 && (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {form.qcPhotos.map((photo) => (
                      <div
                        key={photo.id}
                        className="relative overflow-hidden rounded-md border border-slate-200 bg-white"
                      >
                        <img
                          src={photo.url}
                          alt={photo.name}
                          className="h-24 w-full object-cover"
                        />
                        <div className="flex items-center justify-between gap-1 px-2 py-1 text-[11px]">
                          <span className="truncate text-slate-600">{photo.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setForm({
                                ...form,
                                qcPhotos: form.qcPhotos.filter((p) => p.id !== photo.id),
                              })
                            }
                            className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                            aria-label={`Remove ${photo.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Signed off by (name)
                    </label>
                    <input
                      type="text"
                      value={form.qcSignOffBy}
                      onChange={(e) => setForm({ ...form, qcSignOffBy: e.target.value })}
                      placeholder="Jerome Dizon"
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Sign-off date</label>
                    <input
                      type="date"
                      value={form.qcSignOffDate}
                      onChange={(e) => setForm({ ...form, qcSignOffDate: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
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
