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
  isDealHoldingReservation,
  requiresContractModal,
  requiresHandoverModal,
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
    deal.stage !== 'Handover' && deal.stage !== 'Lost' && isOverdue(deal.nextFollowUp);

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

      {(deal.contractLeaseId || deal.saleRecord || deal.handoverDate) && (
        <p className="mt-1.5 truncate text-[11px] text-teal-700">
          {deal.handoverDate
            ? `Handover ${formatDate(deal.handoverDate)}`
            : deal.saleRecord
            ? `Sale ${deal.saleRecord.referenceNo}`
            : 'Lease linked'}
        </p>
      )}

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
  commissionAmount: string;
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

  // Contract modal (Lease agreement for rent, Sale record for sale)
  const [contractDeal, setContractDeal] = useState<Deal | null>(null);
  const [leaseForm, setLeaseForm] = useState({
    startDate: addDaysISO(0),
    endDate: addDaysISO(365),
    monthlyRent: '',
    deposit: '',
    paymentDay: '5',
  });
  const [saleForm, setSaleForm] = useState({
    referenceNo: '',
    signedDate: addDaysISO(0),
    salePrice: '',
    paymentTerms: '',
    notes: '',
  });
  const [contractErrors, setContractErrors] = useState<Record<string, string>>({});

  // Handover date modal
  const [handoverDeal, setHandoverDeal] = useState<Deal | null>(null);
  const [handoverDate, setHandoverDate] = useState(addDaysISO(0));
  const [handoverError, setHandoverError] = useState('');

  // Lost reason modal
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
        d.source.toLowerCase().includes(q) ||
        (d.saleRecord?.referenceNo ?? '').toLowerCase().includes(q)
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

  const selectableContacts = useMemo(
    () => (data?.contacts ?? []).filter((c) => c.types.some((t) => t !== 'vendor')),
    [data]
  );

  const openContractModal = (deal: Deal) => {
    const unit = data?.units.find((u) => u.id === deal.unitId);
    if (deal.type === 'lease') {
      const rent = deal.value > 0 ? deal.value : unit?.price ?? 40000;
      setLeaseForm({
        startDate: addDaysISO(0),
        endDate: addDaysISO(365),
        monthlyRent: String(rent),
        deposit: String(rent * 2),
        paymentDay: '5',
      });
    } else {
      const price = deal.value > 0 ? deal.value : unit?.price ?? 5000000;
      setSaleForm({
        referenceNo: deal.saleRecord?.referenceNo ?? '',
        signedDate: deal.saleRecord?.signedDate ?? addDaysISO(0),
        salePrice: String(deal.saleRecord?.salePrice ?? price),
        paymentTerms: deal.saleRecord?.paymentTerms ?? '20% DP, 80% bank financing',
        notes: deal.saleRecord?.notes ?? '',
      });
    }
    setContractErrors({});
    setContractDeal(deal);
  };

  const triggerStageTransition = async (deal: Deal, targetStage: DealStage) => {
    if (!canEdit || deal.stage === targetStage) return;

    if (requiresContractModal(deal, targetStage)) {
      openContractModal(deal);
      return;
    }

    if (requiresHandoverModal(deal, targetStage)) {
      setHandoverDate(deal.handoverDate ?? addDaysISO(0));
      setHandoverError('');
      setHandoverDeal(deal);
      return;
    }

    if (requiresLostReasonModal(deal, targetStage)) {
      setLostReasonText('');
      setLostReasonError('');
      setLostTargetDeal(deal);
      return;
    }

    const msg =
      targetStage === 'Offer/Docs'
        ? `${resolveUnitCode(deal.unitId)} reserved`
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
    const defaultUnit =
      data.units.find((u) => u.status === 'listed' || u.status === 'vacant') ?? data.units[0];
    setForm({
      contactId: selectableContacts[0]?.id ?? data.contacts[0]?.id ?? '',
      unitId: defaultUnit?.id ?? '',
      agentId: agents[0]?.id ?? user.uid,
      type: defaultUnit?.listingType === 'sale' ? 'sale' : 'lease',
      stage: 'Inquiry',
      value: String(defaultUnit?.price ?? 45000),
      commissionAmount:
        defaultUnit?.listingType === 'sale'
          ? String(Math.round((defaultUnit?.price ?? 0) * 0.03))
          : String(defaultUnit?.price ?? 45000),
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
      commissionAmount: deal.commissionAmount !== undefined ? String(deal.commissionAmount) : '',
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
    const commRaw = form.commissionAmount.trim();
    const comm = commRaw === '' ? undefined : Number(commRaw);
    if (comm !== undefined && (!Number.isFinite(comm) || comm < 0)) {
      errs.commissionAmount = 'Commission must be 0 or higher.';
    }
    if (!form.nextFollowUp) errs.nextFollowUp = 'Follow-up date is required.';
    if (form.stage === 'Lost' && form.lostReason.trim().length < 3) {
      errs.lostReason = 'Enter a reason before marking this deal Lost.';
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    if (form.id && selectedDealForTimeline) {
      if (requiresContractModal({ ...selectedDealForTimeline, type: form.type }, form.stage)) {
        setDealModalOpen(false);
        openContractModal({ ...selectedDealForTimeline, type: form.type, value: val });
        return;
      }
      if (requiresHandoverModal(selectedDealForTimeline, form.stage)) {
        setDealModalOpen(false);
        setHandoverDate(selectedDealForTimeline.handoverDate ?? addDaysISO(0));
        setHandoverError('');
        setHandoverDeal(selectedDealForTimeline);
        return;
      }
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
            commissionAmount: comm,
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

  const handleSubmitContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contractDeal) return;
    const errs: Record<string, string> = {};

    if (contractDeal.type === 'lease') {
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
      setContractErrors(errs);
      if (Object.keys(errs).length > 0) return;

      const lease = await runAction(
        () =>
          repo.enterContractWithLease(
            contractDeal.id,
            {
              startDate: leaseForm.startDate,
              endDate: leaseForm.endDate,
              monthlyRent: rent,
              deposit,
              paymentDay: payDay,
            },
            user.uid
          ),
        'Lease created; deal moved to Contract & move-in reminder queued'
      );
      if (lease) setContractDeal(null);
    } else {
      const price = Number(saleForm.salePrice);
      if (saleForm.referenceNo.trim().length < 2) {
        errs.referenceNo = 'Sale contract reference number is required.';
      }
      if (!saleForm.signedDate) errs.signedDate = 'Signed date is required.';
      if (!Number.isFinite(price) || price <= 0) errs.salePrice = 'Enter a valid sale price.';
      setContractErrors(errs);
      if (Object.keys(errs).length > 0) return;

      const res = await runAction(
        () =>
          repo.enterContractWithSale(
            contractDeal.id,
            {
              referenceNo: saleForm.referenceNo.trim(),
              signedDate: saleForm.signedDate,
              salePrice: price,
              paymentTerms: saleForm.paymentTerms.trim() || undefined,
              notes: saleForm.notes.trim() || undefined,
            },
            user.uid
          ),
        'Sale record saved; deal moved to Contract & move-in reminder queued'
      );
      if (res !== null) setContractDeal(null);
    }
  };

  const handleSubmitHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoverDeal) return;
    if (!handoverDate) {
      setHandoverError('Select a move-in or turnover date.');
      return;
    }
    await runAction(
      () => repo.completeHandover(handoverDeal.id, handoverDate, user.uid),
      `Handover complete; ${resolveUnitCode(handoverDeal.unitId)} marked ${
        handoverDeal.type === 'lease' ? 'leased' : 'sold'
      }`
    );
    setHandoverDeal(null);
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
      isDealHoldingReservation(lostTargetDeal)
        ? `Deal marked Lost and reservation on ${resolveUnitCode(lostTargetDeal.unitId)} released`
        : 'Deal marked Lost'
    );
    setLostTargetDeal(null);
  };

  if (loading) return <LoadingState label="Loading leasing & sales pipeline…" />;
  if (error || !data) return <ErrorState message={error ?? 'Unable to load deals.'} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Leasing &amp; Sales Pipeline
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Inquiry to Handover. Offer/Docs reserves the unit, Contract requires a lease or sale record, and Handover requires a turnover date.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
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
            placeholder="Search by contact, unit code, source, or ref…"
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
            <option value="all">Lease &amp; Sale</option>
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
            : 'Track an inquiry, viewing, offer/docs reservation, contract, or handover.'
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
                    {selectableContacts.map((c) => (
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
                  <label className="block text-xs font-medium text-slate-700">
                    Commission (PHP · one-off KPI)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.commissionAmount}
                    onChange={(e) => setForm({ ...form, commissionAmount: e.target.value })}
                    placeholder="Optional"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                  {formErrors.commissionAmount && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.commissionAmount}</p>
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
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Source</label>
                  <input
                    type="text"
                    value={form.source}
                    onChange={(e) => setForm({ ...form, source: e.target.value })}
                    placeholder="Property Portal, Referral, Instagram DM, Walk-in"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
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

              {selectedDealForTimeline &&
                (selectedDealForTimeline.saleRecord ||
                  selectedDealForTimeline.contractLeaseId ||
                  selectedDealForTimeline.handoverDate) && (
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <p className="font-semibold text-slate-900">Contract &amp; Turnover Record</p>
                    <div className="mt-1 space-y-0.5">
                      {selectedDealForTimeline.contractLeaseId && (
                        <p>Lease ID: {selectedDealForTimeline.contractLeaseId}</p>
                      )}
                      {selectedDealForTimeline.saleRecord && (
                        <p>
                          Sale Ref: {selectedDealForTimeline.saleRecord.referenceNo} · Signed{' '}
                          {formatDate(selectedDealForTimeline.saleRecord.signedDate)} ·{' '}
                          {formatPHP(selectedDealForTimeline.saleRecord.salePrice)}
                        </p>
                      )}
                      {selectedDealForTimeline.handoverDate && (
                        <p>Handover Date: {formatDate(selectedDealForTimeline.handoverDate)}</p>
                      )}
                    </div>
                  </div>
                )}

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

      {/* Contract Modal: Lease Agreement or Sale Record */}
      <Modal
        open={Boolean(contractDeal)}
        onClose={() => setContractDeal(null)}
        title={
          contractDeal?.type === 'sale'
            ? 'Record sale contract'
            : 'Record lease agreement'
        }
        subtitle={
          contractDeal
            ? contractDeal.type === 'sale'
              ? `A signed sale record is required before moving ${resolveUnitCode(
                  contractDeal.unitId
                )} to Contract.`
              : `A lease record is required before moving ${resolveUnitCode(
                  contractDeal.unitId
                )} to Contract. A move-in bundle reminder will be queued automatically.`
            : undefined
        }
        size="md"
      >
        <form onSubmit={handleSubmitContract} className="space-y-4">
          {contractDeal?.type === 'lease' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Start date</label>
                <input
                  type="date"
                  value={leaseForm.startDate}
                  onChange={(e) => setLeaseForm({ ...leaseForm, startDate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                {contractErrors.startDate && (
                  <p className="mt-1 text-xs text-rose-600">{contractErrors.startDate}</p>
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
                {contractErrors.endDate && (
                  <p className="mt-1 text-xs text-rose-600">{contractErrors.endDate}</p>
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
                {contractErrors.monthlyRent && (
                  <p className="mt-1 text-xs text-rose-600">{contractErrors.monthlyRent}</p>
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
                {contractErrors.deposit && (
                  <p className="mt-1 text-xs text-rose-600">{contractErrors.deposit}</p>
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
                {contractErrors.paymentDay && (
                  <p className="mt-1 text-xs text-rose-600">{contractErrors.paymentDay}</p>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Contract reference no.</label>
                <input
                  type="text"
                  value={saleForm.referenceNo}
                  onChange={(e) => setSaleForm({ ...saleForm, referenceNo: e.target.value })}
                  placeholder="CTS-2026-0412"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                {contractErrors.referenceNo && (
                  <p className="mt-1 text-xs text-rose-600">{contractErrors.referenceNo}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Signed date</label>
                <input
                  type="date"
                  value={saleForm.signedDate}
                  onChange={(e) => setSaleForm({ ...saleForm, signedDate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                {contractErrors.signedDate && (
                  <p className="mt-1 text-xs text-rose-600">{contractErrors.signedDate}</p>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Agreed sale price (PHP)</label>
                <input
                  type="number"
                  min="1"
                  value={saleForm.salePrice}
                  onChange={(e) => setSaleForm({ ...saleForm, salePrice: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
                {contractErrors.salePrice && (
                  <p className="mt-1 text-xs text-rose-600">{contractErrors.salePrice}</p>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Payment terms</label>
                <input
                  type="text"
                  value={saleForm.paymentTerms}
                  onChange={(e) => setSaleForm({ ...saleForm, paymentTerms: e.target.value })}
                  placeholder="20% DP, 80% bank financing"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Notes</label>
                <textarea
                  rows={2}
                  value={saleForm.notes}
                  onChange={(e) => setSaleForm({ ...saleForm, notes: e.target.value })}
                  placeholder="Deed of Absolute Sale target date or escrow details…"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setContractDeal(null)}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
            >
              Save &amp; move to Contract
            </button>
          </div>
        </form>
      </Modal>

      {/* Handover Date Modal */}
      <Modal
        open={Boolean(handoverDeal)}
        onClose={() => setHandoverDeal(null)}
        title="Complete Handover"
        subtitle={
          handoverDeal
            ? `Record the ${
                handoverDeal.type === 'lease' ? 'move-in' : 'turnover'
              } date for ${resolveUnitCode(handoverDeal.unitId)}. Unit status will be set to ${
                handoverDeal.type === 'lease' ? 'leased' : 'sold'
              }.`
            : undefined
        }
        size="md"
      >
        <form onSubmit={handleSubmitHandover} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              {handoverDeal?.type === 'lease' ? 'Move-in date' : 'Turnover date'}
            </label>
            <input
              type="date"
              value={handoverDate}
              onChange={(e) => {
                setHandoverDate(e.target.value);
                setHandoverError('');
              }}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              autoFocus
            />
            {handoverError && <p className="mt-1 text-xs text-rose-600">{handoverError}</p>}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setHandoverDeal(null)}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
            >
              Confirm Handover
            </button>
          </div>
        </form>
      </Modal>

      {/* Lost Reason Modal */}
      <Modal
        open={Boolean(lostTargetDeal)}
        onClose={() => setLostTargetDeal(null)}
        title="Mark deal as Lost"
        subtitle={
          lostTargetDeal && isDealHoldingReservation(lostTargetDeal)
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
