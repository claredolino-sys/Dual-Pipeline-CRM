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
import { useCrm } from '../context/CrmContext';
import {
  requiresLeaseForm,
  requiresLostReasonModal,
} from '../data/businessRules';
import {
  canManageDeals,
  Deal,
  DealStage,
  DealType,
  PROPERTY_STAGES,
} from '../types/crm';
import {
  addDaysISO,
  formatDate,
  formatPHP,
  formatPHPCompact,
  isOverdue,
} from '../utils/format';

function DealCard({
  deal,
  unitCode,
  contactName,
  agentName,
  onSelect,
  onQuickStage,
  canEdit,
  isOverlay = false,
}: {
  deal: Deal;
  unitCode: string;
  contactName: string;
  agentName: string;
  onSelect: (deal: Deal) => void;
  onQuickStage: (deal: Deal, stage: DealStage) => void;
  canEdit: boolean;
  isOverlay?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: deal.id,
    disabled: !canEdit || isOverlay,
  });

  const overdue =
    deal.stage !== 'Closed' && deal.stage !== 'Lost' && isOverdue(deal.nextFollowUp);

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
        <button
          type="button"
          onClick={() => onSelect(deal)}
          className="min-w-0 flex-1 text-left"
        >
          <p className="truncate font-mono text-[11px] font-medium text-teal-800">{unitCode}</p>
          <p className="mt-0.5 truncate text-sm font-medium text-slate-900">{contactName}</p>
        </button>
        {canEdit && !isOverlay && (
          <button
            type="button"
            className="cursor-grab touch-none rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing"
            aria-label={`Drag deal for ${contactName}`}
            {...listeners}
            {...attributes}
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className="capitalize text-slate-500">
          {deal.type}
          {deal.renewalForLeaseId ? ' · Renewal' : ''}
        </span>
        <span className="font-mono font-medium text-slate-900 tabular-nums">
          {formatPHPCompact(deal.value)}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px]">
        <span className="truncate text-slate-500">{agentName}</span>
        <span className={`tabular-nums whitespace-nowrap ${overdue ? 'font-medium text-rose-700' : 'text-slate-500'}`}>
          {overdue ? 'Overdue · ' : ''}
          {formatDate(deal.nextFollowUp)}
        </span>
      </div>

      {canEdit && !isOverlay && (
        <div className="mt-2">
          <select
            value={deal.stage}
            onChange={(e) => onQuickStage(deal, e.target.value as DealStage)}
            className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700"
            aria-label={`Change stage for ${contactName}`}
          >
            {PROPERTY_STAGES.map((st) => (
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

function StageColumn({
  stage,
  deals,
  children,
}: {
  stage: DealStage;
  deals: Deal[];
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const totalValue = deals.reduce((sum, d) => sum + d.value, 0);

  return (
    <div
      ref={setNodeRef}
      className={`flex w-[80vw] max-w-[272px] shrink-0 snap-start flex-col rounded-lg border transition-colors sm:w-[272px] ${
        isOver ? 'border-teal-500 bg-teal-50/50' : 'border-slate-200 bg-slate-100/70'
      }`}
    >
      <div className="border-b border-slate-200 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">{stage}</h2>
          <span className="font-mono text-xs text-slate-500 tabular-nums">{deals.length}</span>
        </div>
        <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
          {formatPHPCompact(totalValue)}
        </p>
      </div>
      <div className="flex min-h-[200px] flex-1 flex-col gap-2.5 p-2.5">{children}</div>
    </div>
  );
}

interface DealFormState {
  id?: string;
  contactId: string;
  unitId: string;
  agentId: string;
  type: DealType;
  stage: DealStage;
  value: string;
  source: string;
  nextFollowUp: string;
  lostReason: string;
}

export function PropertyPipelinePage() {
  const {
    data,
    loading,
    error,
    reload,
    repo,
    user,
    role,
    teamMembers,
    runAction,
    resolveContactName,
    resolveUnitCode,
    resolveMemberName,
  } = useCrm();

  const canEdit = canManageDeals(role);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | DealType>('all');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  // Deal form modal
  const [dealModalOpen, setDealModalOpen] = useState(false);
  const [form, setForm] = useState<DealFormState | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [selectedDealForTimeline, setSelectedDealForTimeline] = useState<Deal | null>(null);

  // Rule 2: Close Lease modal
  const [closingLeaseDeal, setClosingLeaseDeal] = useState<Deal | null>(null);
  const [leaseForm, setLeaseForm] = useState({
    startDate: addDaysISO(0),
    endDate: addDaysISO(365),
    monthlyRent: '',
    deposit: '',
    paymentDay: '5',
  });
  const [leaseErrors, setLeaseErrors] = useState<Record<string, string>>({});

  // Rule 3: Lost reason modal
  const [lostTargetDeal, setLostTargetDeal] = useState<Deal | null>(null);
  const [lostReasonText, setLostReasonText] = useState('');
  const [lostReasonError, setLostReasonError] = useState('');

  const filteredDeals = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.deals.filter((d) => {
      if (typeFilter !== 'all' && d.type !== typeFilter) return false;
      if (agentFilter !== 'all' && d.agentId !== agentFilter) return false;
      if (!q) return true;
      const contact = resolveContactName(d.contactId).toLowerCase();
      const unit = resolveUnitCode(d.unitId).toLowerCase();
      return (
        contact.includes(q) ||
        unit.includes(q) ||
        d.source.toLowerCase().includes(q)
      );
    });
  }, [data, search, typeFilter, agentFilter, resolveContactName, resolveUnitCode]);

  const activeDeal = useMemo(
    () => data?.deals.find((d) => d.id === activeDragId) ?? null,
    [data, activeDragId]
  );

  const agents = useMemo(
    () => teamMembers.filter((m) => m.role === 'agent' || m.role === 'admin'),
    [teamMembers]
  );

  const triggerStageTransition = async (deal: Deal, targetStage: DealStage) => {
    if (!canEdit || deal.stage === targetStage) return;

    // Rule 2: Lease deal closing opens lease agreement form
    if (requiresLeaseForm(deal, targetStage)) {
      const unit = data?.units.find((u) => u.id === deal.unitId);
      const rent = deal.value > 0 ? deal.value : unit?.price ?? 40000;
      setLeaseForm({
        startDate: addDaysISO(0),
        endDate: addDaysISO(365),
        monthlyRent: String(rent),
        deposit: String(rent * 2),
        paymentDay: '5',
      });
      setLeaseErrors({});
      setClosingLeaseDeal(deal);
      return;
    }

    // Rule 3: Moving to Lost requires a reason
    if (requiresLostReasonModal(deal, targetStage)) {
      setLostReasonText('');
      setLostReasonError('');
      setLostTargetDeal(deal);
      return;
    }

    const msg =
      targetStage === 'Reserved'
        ? `${resolveUnitCode(deal.unitId)} reserved`
        : targetStage === 'Closed' && deal.type === 'sale'
        ? `Sale closed; ${resolveUnitCode(deal.unitId)} marked sold`
        : `Deal moved to ${targetStage}`;

    await runAction(() => repo.moveDealStage(deal.id, targetStage, user.uid), msg);
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || !data) return;
    const deal = data.deals.find((d) => d.id === String(active.id));
    if (!deal) return;
    const targetStage = String(over.id) as DealStage;
    if (PROPERTY_STAGES.includes(targetStage) && targetStage !== deal.stage) {
      void triggerStageTransition(deal, targetStage);
    }
  };

  const openCreateModal = () => {
    if (!data) return;
    const defaultUnit = data.units.find((u) => u.status === 'listed' || u.status === 'vacant') ?? data.units[0];
    setForm({
      contactId: data.contacts[0]?.id ?? '',
      unitId: defaultUnit?.id ?? '',
      agentId: agents[0]?.id ?? user.uid,
      type: defaultUnit?.listingType === 'sale' ? 'sale' : 'lease',
      stage: 'Inquiry',
      value: String(defaultUnit?.price ?? 45000),
      source: 'Property Portal',
      nextFollowUp: addDaysISO(2),
      lostReason: '',
    });
    setSelectedDealForTimeline(null);
    setFormErrors({});
    setDealModalOpen(true);
  };

  const openEditModal = (deal: Deal) => {
    setForm({
      id: deal.id,
      contactId: deal.contactId,
      unitId: deal.unitId,
      agentId: deal.agentId,
      type: deal.type,
      stage: deal.stage,
      value: String(deal.value),
      source: deal.source,
      nextFollowUp: deal.nextFollowUp,
      lostReason: deal.lostReason ?? '',
    });
    setSelectedDealForTimeline(deal);
    setFormErrors({});
    setDealModalOpen(true);
  };

  const handleSaveDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const errs: Record<string, string> = {};
    if (!form.contactId) errs.contactId = 'Select a contact.';
    if (!form.unitId) errs.unitId = 'Select a unit.';
    const val = Number(form.value);
    if (!Number.isFinite(val) || val <= 0) errs.value = 'Enter a valid PHP deal value.';
    if (!form.nextFollowUp) errs.nextFollowUp = 'Follow-up date is required.';
    if (form.stage === 'Lost' && form.lostReason.trim().length < 3) {
      errs.lostReason = 'Enter a reason before marking this deal Lost.';
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    // If editing an existing lease deal and switching stage to Closed, redirect to lease form
    if (form.id && selectedDealForTimeline && requiresLeaseForm(selectedDealForTimeline, form.stage)) {
      setDealModalOpen(false);
      await triggerStageTransition(selectedDealForTimeline, 'Closed');
      return;
    }

    const saved = await runAction(
      () =>
        repo.saveDeal(
          {
            id: form.id,
            contactId: form.contactId,
            unitId: form.unitId,
            agentId: form.agentId,
            type: form.type,
            stage: form.stage,
            value: val,
            source: form.source.trim() || 'Direct',
            nextFollowUp: form.nextFollowUp,
            lostReason: form.stage === 'Lost' ? form.lostReason.trim() : undefined,
          },
          user.uid
        ),
      form.id ? 'Deal updated' : 'Deal created'
    );
    if (saved) setDealModalOpen(false);
  };

  const handleSubmitLeaseClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingLeaseDeal) return;
    const errs: Record<string, string> = {};
    const rent = Number(leaseForm.monthlyRent);
    const deposit = Number(leaseForm.deposit);
    const payDay = Number(leaseForm.paymentDay);
    if (!leaseForm.startDate) errs.startDate = 'Start date is required.';
    if (!leaseForm.endDate) errs.endDate = 'End date is required.';
    if (leaseForm.endDate <= leaseForm.startDate) {
      errs.endDate = 'End date must be after start date.';
    }
    if (!Number.isFinite(rent) || rent <= 0) errs.monthlyRent = 'Enter a valid monthly rent.';
    if (!Number.isFinite(deposit) || deposit < 0) errs.deposit = 'Enter a valid deposit.';
    if (!Number.isInteger(payDay) || payDay < 1 || payDay > 31) {
      errs.paymentDay = 'Day must be between 1 and 31.';
    }
    setLeaseErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const lease = await runAction(
      () =>
        repo.closeLeaseDeal(
          closingLeaseDeal.id,
          {
            startDate: leaseForm.startDate,
            endDate: leaseForm.endDate,
            monthlyRent: rent,
            deposit,
            paymentDay: payDay,
          },
          user.uid
        ),
      `Lease created; ${resolveUnitCode(closingLeaseDeal.unitId)} is now leased`
    );
    if (lease) setClosingLeaseDeal(null);
  };

  const handleSubmitLostReason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lostTargetDeal) return;
    if (lostReasonText.trim().length < 3) {
      setLostReasonError('Please provide a reason (at least 3 characters).');
      return;
    }
    await runAction(
      () =>
        repo.moveDealStage(lostTargetDeal.id, 'Lost', user.uid, {
          lostReason: lostReasonText.trim(),
        }),
      lostTargetDeal.stage === 'Reserved'
        ? `Deal marked Lost and reservation on ${resolveUnitCode(lostTargetDeal.unitId)} released`
        : 'Deal marked Lost'
    );
    setLostTargetDeal(null);
  };

  if (loading) return <LoadingState label="Loading property pipeline…" />;
  if (error || !data) return <ErrorState message={error ?? 'Unable to load deals.'} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Property Pipeline</h1>
          <p className="mt-1 text-sm text-slate-500">
            Drag cards across stages. Reservations, lease closings, and lost reasons are enforced automatically.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            New deal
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
            placeholder="Search by contact, unit code, or source…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | DealType)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 sm:w-auto"
            aria-label="Filter by deal type"
          >
            <option value="all">Lease & Sale</option>
            <option value="lease">Lease</option>
            <option value="sale">Sale</option>
          </select>
          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 sm:w-auto"
            aria-label="Filter by agent"
          >
            <option value="all">All agents</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Kanban Board */}
      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <div className="kanban-scroll flex w-full max-w-full min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto pb-4 sm:snap-none">
          {PROPERTY_STAGES.map((stage) => {
            const stageDeals = filteredDeals.filter((d) => d.stage === stage);
            return (
              <StageColumn key={stage} stage={stage} deals={stageDeals}>
                {stageDeals.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-slate-400">No deals</p>
                ) : (
                  stageDeals.map((deal) => (
                    <DealCard
                      key={deal.id}
                      deal={deal}
                      unitCode={resolveUnitCode(deal.unitId)}
                      contactName={resolveContactName(deal.contactId)}
                      agentName={resolveMemberName(deal.agentId)}
                      onSelect={openEditModal}
                      onQuickStage={(d, st) => void triggerStageTransition(d, st)}
                      canEdit={canEdit}
                    />
                  ))
                )}
              </StageColumn>
            );
          })}
        </div>

        <DragOverlay>
          {activeDeal ? (
            <div className="w-[252px]">
              <DealCard
                deal={activeDeal}
                unitCode={resolveUnitCode(activeDeal.unitId)}
                contactName={resolveContactName(activeDeal.contactId)}
                agentName={resolveMemberName(activeDeal.agentId)}
                onSelect={() => {}}
                onQuickStage={() => {}}
                canEdit={false}
                isOverlay
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Deal create/edit modal */}
      <Modal
        open={dealModalOpen && Boolean(form)}
        onClose={() => setDealModalOpen(false)}
        title={form?.id ? 'Deal details' : 'New property deal'}
        subtitle={
          form?.id
            ? `Linked to ${resolveUnitCode(form.unitId)} · ${resolveContactName(form.contactId)}`
            : 'Track an inquiry, viewing, negotiation, or reservation.'
        }
        size="xl"
      >
        {form && (
          <div className="space-y-6">
            <form onSubmit={handleSaveDeal} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Contact</label>
                  <select
                    value={form.contactId}
                    onChange={(e) => setForm({ ...form, contactId: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {data.contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {formErrors.contactId && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.contactId}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Unit</label>
                  <select
                    value={form.unitId}
                    onChange={(e) => {
                      const nextUnit = data.units.find((u) => u.id === e.target.value);
                      setForm({
                        ...form,
                        unitId: e.target.value,
                        value: nextUnit ? String(nextUnit.price) : form.value,
                      });
                    }}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {data.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code} — {u.building} ({u.status})
                      </option>
                    ))}
                  </select>
                  {formErrors.unitId && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.unitId}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Deal type</label>
                  <select
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value as DealType })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="lease">Lease</option>
                    <option value="sale">Sale</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Stage</label>
                  <select
                    value={form.stage}
                    onChange={(e) => setForm({ ...form, stage: e.target.value as DealStage })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {PROPERTY_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Value (PHP{form.type === 'lease' ? ' monthly rent' : ''})
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={form.value}
                    onChange={(e) => setForm({ ...form, value: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                  {formErrors.value && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.value}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Assigned agent</label>
                  <select
                    value={form.agentId}
                    onChange={(e) => setForm({ ...form, agentId: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Source</label>
                  <input
                    type="text"
                    value={form.source}
                    onChange={(e) => setForm({ ...form, source: e.target.value })}
                    placeholder="Property Portal, Referral, Walk-in"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Next follow-up</label>
                  <input
                    type="date"
                    value={form.nextFollowUp}
                    onChange={(e) => setForm({ ...form, nextFollowUp: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                  {formErrors.nextFollowUp && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.nextFollowUp}</p>
                  )}
                </div>
                {form.stage === 'Lost' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700">Lost reason</label>
                    <textarea
                      rows={2}
                      value={form.lostReason}
                      onChange={(e) => setForm({ ...form, lostReason: e.target.value })}
                      placeholder="Explain why this deal was lost…"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                    {formErrors.lostReason && (
                      <p className="mt-1 text-xs text-rose-600">{formErrors.lostReason}</p>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setDealModalOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
                >
                  {form.id ? 'Save deal' : 'Create deal'}
                </button>
              </div>
            </form>

            {selectedDealForTimeline && (
              <div className="border-t border-slate-200 pt-5">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Activity Timeline</h3>
                <ActivityTimeline
                  relatedType="deal"
                  relatedId={selectedDealForTimeline.id}
                  activities={data.activities.filter(
                    (a) => a.relatedType === 'deal' && a.relatedId === selectedDealForTimeline.id
                  )}
                />
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Rule 2: Close Lease Deal Modal */}
      <Modal
        open={Boolean(closingLeaseDeal)}
        onClose={() => setClosingLeaseDeal(null)}
        title="Finalize lease agreement"
        subtitle={
          closingLeaseDeal
            ? `Closing this deal creates an active lease for ${resolveContactName(
                closingLeaseDeal.contactId
              )} and sets ${resolveUnitCode(closingLeaseDeal.unitId)} to leased.`
            : undefined
        }
        size="md"
      >
        <form onSubmit={handleSubmitLeaseClose} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Start date</label>
              <input
                type="date"
                value={leaseForm.startDate}
                onChange={(e) => setLeaseForm({ ...leaseForm, startDate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              {leaseErrors.startDate && (
                <p className="mt-1 text-xs text-rose-600">{leaseErrors.startDate}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">End date</label>
              <input
                type="date"
                value={leaseForm.endDate}
                onChange={(e) => setLeaseForm({ ...leaseForm, endDate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              {leaseErrors.endDate && (
                <p className="mt-1 text-xs text-rose-600">{leaseErrors.endDate}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Monthly rent (PHP)</label>
              <input
                type="number"
                min="1"
                value={leaseForm.monthlyRent}
                onChange={(e) => setLeaseForm({ ...leaseForm, monthlyRent: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
              {leaseErrors.monthlyRent && (
                <p className="mt-1 text-xs text-rose-600">{leaseErrors.monthlyRent}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Security deposit (PHP)</label>
              <input
                type="number"
                min="0"
                value={leaseForm.deposit}
                onChange={(e) => setLeaseForm({ ...leaseForm, deposit: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
              {leaseErrors.deposit && (
                <p className="mt-1 text-xs text-rose-600">{leaseErrors.deposit}</p>
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">
                Monthly payment due day (1–31)
              </label>
              <input
                type="number"
                min="1"
                max="31"
                value={leaseForm.paymentDay}
                onChange={(e) => setLeaseForm({ ...leaseForm, paymentDay: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
              {leaseErrors.paymentDay && (
                <p className="mt-1 text-xs text-rose-600">{leaseErrors.paymentDay}</p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setClosingLeaseDeal(null)}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
            >
              Save lease & close deal
            </button>
          </div>
        </form>
      </Modal>

      {/* Rule 3: Lost Reason Modal */}
      <Modal
        open={Boolean(lostTargetDeal)}
        onClose={() => setLostTargetDeal(null)}
        title="Mark deal as Lost"
        subtitle={
          lostTargetDeal?.stage === 'Reserved'
            ? `A reason is required. The reservation on ${resolveUnitCode(
                lostTargetDeal.unitId
              )} will be released immediately.`
            : 'A reason is required before moving this deal to Lost.'
        }
        size="md"
      >
        <form onSubmit={handleSubmitLostReason} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Reason</label>
            <textarea
              rows={3}
              value={lostReasonText}
              onChange={(e) => {
                setLostReasonText(e.target.value);
                setLostReasonError('');
              }}
              placeholder="e.g. Budget mismatch, selected another building, move-in postponed…"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              autoFocus
            />
            {lostReasonError && <p className="mt-1 text-xs text-rose-600">{lostReasonError}</p>}
          </div>
          {lostTargetDeal && (
            <p className="text-xs text-slate-500">
              Deal value: <span className="font-mono">{formatPHP(lostTargetDeal.value)}</span>
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setLostTargetDeal(null)}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-600"
            >
              Confirm Lost
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
