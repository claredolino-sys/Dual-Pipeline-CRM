import {
  Activity,
  ActivityKind,
  ActivityRelatedType,
  AppUser,
  AuditAction,
  AuditEntityType,
  AuditLog,
  Contact,
  CrmSnapshot,
  Deal,
  DealStage,
  JobOrder,
  JobStage,
  Lease,
  PROPERTY_STAGES,
  Reminder,
  ReminderStatus,
  SaleRecord,
  SERVICE_STAGES,
  TeamMember,
  Unit,
} from '../types/crm';
import { addDaysISO, createId, formatPHP } from '../utils/format';
import {
  assertCanCreateRenewal,
  assertCanEnterContract,
  assertCanHandover,
  assertCanReserveUnit,
  assertJobOrderTransition,
  assertLeaseIsActive,
  assertLostReason,
  assertValidLeaseInput,
  assertValidSaleRecord,
  isDealHoldingReservation,
} from './businessRules';
import { computeMissingReminders, DEFAULT_AC_INTERVAL_MONTHS } from './reminderEngine';
import { CloseLeaseInput, CrmRepository, RecordAuditInput } from './repository';
import { buildSeedData, DEMO_TEAM } from './seed';

// Bump storage key cleanly so returning demo users immediately receive the SPCE addendum dataset
const STORAGE_KEY = 'laya_estates_crm_demo_v2_spce';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isValidSnapshot(raw: Partial<CrmSnapshot> | null): raw is CrmSnapshot {
  if (!raw || !Array.isArray(raw.units) || !Array.isArray(raw.deals) || !Array.isArray(raw.jobOrders)) {
    return false;
  }
  const hasNewDealStages = raw.deals.every((d) =>
    (PROPERTY_STAGES as readonly string[]).includes(d.stage)
  );
  const hasNewJobStages = raw.jobOrders.every((j) =>
    (SERVICE_STAGES as readonly string[]).includes(j.stage)
  );
  return hasNewDealStages && hasNewJobStages && Array.isArray(raw.reminders);
}

export class LocalDemoRepository implements CrmRepository {
  readonly mode = 'demo' as const;
  readonly teamMembers: TeamMember[] = DEMO_TEAM;
  private state: CrmSnapshot;
  private listeners = new Set<(snapshot: CrmSnapshot) => void>();
  private actor: AppUser = {
    uid: DEMO_TEAM[0].id,
    displayName: DEMO_TEAM[0].name,
    email: DEMO_TEAM[0].email,
    role: DEMO_TEAM[0].role,
  };

  constructor() {
    this.state = this.readFromStorage();
  }

  setActor(actor: AppUser): void {
    this.actor = actor;
  }

  private readFromStorage(): CrmSnapshot {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CrmSnapshot>;
        if (isValidSnapshot(parsed)) {
          return {
            contacts: parsed.contacts ?? [],
            units: parsed.units ?? [],
            deals: parsed.deals ?? [],
            leases: parsed.leases ?? [],
            jobOrders: parsed.jobOrders ?? [],
            reminders: parsed.reminders ?? [],
            activities: parsed.activities ?? [],
            auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          };
        }
      }
    } catch {
      // Fallback to fresh seed data if localStorage is unavailable or corrupted
    }
    const seed = buildSeedData();
    this.writeToStorage(seed);
    return seed;
  }

  private writeToStorage(snapshot: CrmSnapshot): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore quota errors in restricted browsing contexts
    }
  }

  private commit(): void {
    this.writeToStorage(this.state);
    const snap = clone(this.state);
    this.listeners.forEach((fn) => fn(snap));
  }

  private resolveActor(userId?: string, explicitActor?: AppUser) {
    if (explicitActor) {
      return {
        actorId: explicitActor.uid,
        actorName: explicitActor.displayName,
        actorEmail: explicitActor.email,
        actorRole: explicitActor.role,
      };
    }
    if (userId) {
      const member = this.teamMembers.find((m) => m.id === userId);
      if (member) {
        return {
          actorId: member.id,
          actorName: member.name,
          actorEmail: member.email,
          actorRole: member.role,
        };
      }
    }
    return {
      actorId: this.actor.uid,
      actorName: this.actor.displayName,
      actorEmail: this.actor.email,
      actorRole: this.actor.role,
    };
  }

  private pushActivity(
    relatedType: ActivityRelatedType,
    relatedId: string,
    kind: ActivityKind,
    text: string,
    userId: string
  ): Activity {
    const entry: Activity = {
      id: createId('act'),
      relatedType,
      relatedId,
      kind,
      text: text.slice(0, 1000),
      userId,
      createdAt: new Date().toISOString(),
    };
    this.state.activities = [entry, ...this.state.activities];
    return entry;
  }

  private pushAuditLog(params: {
    userId?: string;
    actor?: AppUser;
    action: AuditAction;
    entityType: AuditEntityType;
    entityId: string;
    entityLabel: string;
    summary: string;
    details?: string;
  }): AuditLog {
    const actor = this.resolveActor(params.userId, params.actor);
    const entry: AuditLog = {
      id: createId('aud'),
      actorId: actor.actorId,
      actorName: actor.actorName.slice(0, 120),
      actorEmail: actor.actorEmail,
      actorRole: actor.actorRole,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      entityLabel: params.entityLabel.slice(0, 160) || params.entityId,
      summary: params.summary.slice(0, 500),
      details: params.details ? params.details.slice(0, 1000) : undefined,
      createdAt: new Date().toISOString(),
    };
    this.state.auditLogs = [entry, ...this.state.auditLogs];
    return entry;
  }

  private cancelOpenRemindersForLease(leaseId: string, nowISO: string): number {
    let cancelled = 0;
    this.state.reminders = this.state.reminders.map((r) => {
      if (r.leaseId === leaseId && (r.status === 'open' || r.status === 'snoozed')) {
        cancelled += 1;
        return { ...r, status: 'cancelled' as ReminderStatus, updatedAt: nowISO };
      }
      return r;
    });
    return cancelled;
  }

  async recordAudit(entry: RecordAuditInput): Promise<void> {
    this.pushAuditLog({
      actor: entry.actor,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      entityLabel: entry.entityLabel,
      summary: entry.summary,
      details: entry.details,
    });
    this.commit();
  }

  async loadAll(): Promise<CrmSnapshot> {
    await new Promise((r) => setTimeout(r, 80));
    return clone(this.state);
  }

  subscribe(listener: (snapshot: CrmSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async resetDemoData(): Promise<void> {
    this.state = buildSeedData();
    this.pushAuditLog({
      action: 'seed',
      entityType: 'system',
      entityId: 'workspace',
      entityLabel: 'Laya Estates Demo Dataset',
      summary: 'Reset demo dataset back to default SPCE addendum records.',
    });
    this.commit();
  }

  // Contacts
  async saveContact(input: Omit<Contact, 'id'> & { id?: string }, userId: string): Promise<Contact> {
    const now = new Date().toISOString();
    if (input.id) {
      const idx = this.state.contacts.findIndex((c) => c.id === input.id);
      if (idx === -1) throw new Error('Contact not found.');
      const updated: Contact = { ...this.state.contacts[idx], ...input, id: input.id, updatedAt: now };
      this.state.contacts[idx] = updated;
      this.state.units.forEach((u) => {
        if (u.ownerId === updated.id && u.ownerName !== updated.name) {
          u.ownerName = updated.name;
          u.updatedAt = now;
        }
      });
      this.pushActivity('contact', updated.id, 'note', `Updated contact details for ${updated.name}.`, userId);
      this.pushAuditLog({
        userId,
        action: 'update',
        entityType: 'contact',
        entityId: updated.id,
        entityLabel: updated.name,
        summary: `Updated contact ${updated.name}.`,
        details: `Roles: ${updated.types.join(', ')} · ${updated.email}`,
      });
      this.commit();
      return clone(updated);
    }
    const created: Contact = { ...input, id: createId('c'), createdAt: now, updatedAt: now };
    this.state.contacts = [created, ...this.state.contacts];
    this.pushActivity('contact', created.id, 'note', `Created contact ${created.name}.`, userId);
    this.pushAuditLog({
      userId,
      action: 'create',
      entityType: 'contact',
      entityId: created.id,
      entityLabel: created.name,
      summary: `Created contact ${created.name}.`,
      details: `Roles: ${created.types.join(', ')} · ${created.email}`,
    });
    this.commit();
    return clone(created);
  }

  async deleteContact(id: string, userId?: string): Promise<void> {
    const existing = this.state.contacts.find((c) => c.id === id);
    this.state.contacts = this.state.contacts.filter((c) => c.id !== id);
    this.pushAuditLog({
      userId,
      action: 'delete',
      entityType: 'contact',
      entityId: id,
      entityLabel: existing?.name ?? id,
      summary: `Deleted contact ${existing?.name ?? id}.`,
    });
    this.commit();
  }

  // Units
  async saveUnit(input: Omit<Unit, 'id'> & { id?: string }, userId: string): Promise<Unit> {
    const now = new Date().toISOString();
    const ownerName =
      input.ownerName ?? this.state.contacts.find((c) => c.id === input.ownerId)?.name;
    if (input.id) {
      const idx = this.state.units.findIndex((u) => u.id === input.id);
      if (idx === -1) throw new Error('Unit not found.');
      const prev = this.state.units[idx];
      const updated: Unit = { ...prev, ...input, id: input.id, ownerName, updatedAt: now };
      this.state.units[idx] = updated;
      if (prev.status !== updated.status) {
        this.pushActivity(
          'unit',
          updated.id,
          'status_change',
          `Unit status changed from ${prev.status} to ${updated.status}.`,
          userId
        );
        this.pushAuditLog({
          userId,
          action: 'status_change',
          entityType: 'unit',
          entityId: updated.id,
          entityLabel: updated.code,
          summary: `Changed unit ${updated.code} status from ${prev.status} to ${updated.status}.`,
        });
      } else {
        this.pushActivity('unit', updated.id, 'note', `Updated unit ${updated.code}.`, userId);
        this.pushAuditLog({
          userId,
          action: 'update',
          entityType: 'unit',
          entityId: updated.id,
          entityLabel: updated.code,
          summary: `Updated unit ${updated.code} (${updated.building}).`,
        });
      }
      this.commit();
      return clone(updated);
    }
    const created: Unit = { ...input, id: createId('u'), ownerName, createdAt: now, updatedAt: now };
    this.state.units = [created, ...this.state.units];
    this.pushActivity('unit', created.id, 'note', `Added unit ${created.code} (${created.building}).`, userId);
    this.pushAuditLog({
      userId,
      action: 'create',
      entityType: 'unit',
      entityId: created.id,
      entityLabel: created.code,
      summary: `Added unit ${created.code} in ${created.city}.`,
    });
    this.commit();
    return clone(created);
  }

  async deleteUnit(id: string, userId?: string): Promise<void> {
    const existing = this.state.units.find((u) => u.id === id);
    this.state.units = this.state.units.filter((u) => u.id !== id);
    this.pushAuditLog({
      userId,
      action: 'delete',
      entityType: 'unit',
      entityId: id,
      entityLabel: existing?.code ?? id,
      summary: `Deleted unit ${existing?.code ?? id}.`,
    });
    this.commit();
  }

  // Deals
  async saveDeal(
    input: Omit<Deal, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
    userId: string
  ): Promise<Deal> {
    const now = new Date().toISOString();
    if (input.id) {
      const idx = this.state.deals.findIndex((d) => d.id === input.id);
      if (idx === -1) throw new Error('Deal not found.');
      const prev = this.state.deals[idx];
      const nextUnit = this.state.units.find((u) => u.id === input.unitId);
      const prevUnit = this.state.units.find((u) => u.id === prev.unitId);
      const candidate: Deal = { ...prev, ...input, id: input.id, createdAt: prev.createdAt, updatedAt: now };

      if (input.stage === 'Offer/Docs' || input.stage === 'Contract') {
        assertCanReserveUnit(candidate, this.state.deals, nextUnit);
        if (input.stage === 'Contract') {
          if (candidate.type === 'lease' && !candidate.contractLeaseId) {
            throw new Error('Lease record is required before entering Contract.');
          }
          if (candidate.type === 'sale' && !candidate.saleRecord) {
            throw new Error('Sale record is required before entering Contract.');
          }
        }
        if (prevUnit && prevUnit.id !== nextUnit?.id && isDealHoldingReservation(prev) && prevUnit.status === 'reserved') {
          prevUnit.status = 'listed';
          prevUnit.updatedAt = now;
        }
        if (nextUnit && nextUnit.status !== 'sold') {
          nextUnit.status = 'reserved';
          nextUnit.updatedAt = now;
        }
      } else if (input.stage === 'Handover') {
        assertCanHandover(candidate, nextUnit, candidate.handoverDate ?? '');
        if (nextUnit) {
          nextUnit.status = candidate.type === 'lease' ? 'leased' : 'sold';
          nextUnit.updatedAt = now;
        }
        candidate.closedAt = candidate.closedAt ?? now;
      } else if (input.stage === 'Lost') {
        candidate.lostReason = assertLostReason(input.lostReason);
        if (isDealHoldingReservation(prev) && prevUnit && prevUnit.status === 'reserved') {
          prevUnit.status = 'listed';
          prevUnit.updatedAt = now;
        }
      } else if (isDealHoldingReservation(prev) && prevUnit && prevUnit.status === 'reserved') {
        prevUnit.status = 'listed';
        prevUnit.updatedAt = now;
      }

      this.state.deals[idx] = candidate;
      const unitCode = nextUnit?.code ?? candidate.unitId;
      const contactName = this.state.contacts.find((c) => c.id === candidate.contactId)?.name ?? candidate.contactId;

      if (prev.stage !== candidate.stage) {
        this.pushActivity(
          'deal',
          candidate.id,
          'status_change',
          `Stage changed from ${prev.stage} to ${candidate.stage}${candidate.lostReason && candidate.stage === 'Lost' ? `. Reason: ${candidate.lostReason}` : '.'}`,
          userId
        );
        this.pushAuditLog({
          userId,
          action: 'stage_change',
          entityType: 'deal',
          entityId: candidate.id,
          entityLabel: `${unitCode} · ${contactName}`,
          summary: `Moved deal stage from ${prev.stage} to ${candidate.stage}.`,
          details: candidate.lostReason ? `Reason: ${candidate.lostReason}` : formatPHP(candidate.value),
        });
      } else {
        this.pushAuditLog({
          userId,
          action: 'update',
          entityType: 'deal',
          entityId: candidate.id,
          entityLabel: `${unitCode} · ${contactName}`,
          summary: `Updated deal for ${unitCode} (${contactName}).`,
          details: `${candidate.type} · ${candidate.stage} · ${formatPHP(candidate.value)}`,
        });
      }
      this.commit();
      return clone(candidate);
    }

    const id = createId('d');
    const created: Deal = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: now,
    };
    const nextUnit = this.state.units.find((u) => u.id === created.unitId);
    if (created.stage === 'Offer/Docs') {
      assertCanReserveUnit(created, this.state.deals, nextUnit);
      if (nextUnit) {
        nextUnit.status = 'reserved';
        nextUnit.updatedAt = now;
      }
    } else if (created.stage === 'Lost') {
      created.lostReason = assertLostReason(created.lostReason);
    }

    this.state.deals = [created, ...this.state.deals];
    const unitCode = nextUnit?.code ?? created.unitId;
    const contactName = this.state.contacts.find((c) => c.id === created.contactId)?.name ?? created.contactId;
    this.pushActivity(
      'deal',
      created.id,
      'note',
      `Created ${created.type} deal for ${unitCode} in ${created.stage}.`,
      userId
    );
    this.pushAuditLog({
      userId,
      action: 'create',
      entityType: 'deal',
      entityId: created.id,
      entityLabel: `${unitCode} · ${contactName}`,
      summary: `Created ${created.type} deal for ${unitCode} (${contactName}).`,
      details: `${created.stage} · ${formatPHP(created.value)}`,
    });
    this.commit();
    return clone(created);
  }

  async moveDealStage(
    dealId: string,
    targetStage: DealStage,
    userId: string,
    options?: { lostReason?: string; handoverDate?: string }
  ): Promise<void> {
    const deal = this.state.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    if (deal.stage === targetStage) return;
    const unit = this.state.units.find((u) => u.id === deal.unitId);
    const contact = this.state.contacts.find((c) => c.id === deal.contactId);
    const prevStage = deal.stage;
    const now = new Date().toISOString();

    if (targetStage === 'Offer/Docs') {
      assertCanReserveUnit(deal, this.state.deals, unit);
      if (unit) {
        unit.status = 'reserved';
        unit.updatedAt = now;
      }
      deal.stage = 'Offer/Docs';
      this.pushActivity('deal', deal.id, 'status_change', `Moved from ${prevStage} to Offer/Docs. Unit ${unit?.code ?? deal.unitId} reserved.`, userId);
      if (unit) {
        this.pushActivity('unit', unit.id, 'status_change', `Unit status set to reserved via Offer/Docs (${contact?.name ?? deal.contactId}).`, userId);
      }
    } else if (targetStage === 'Contract') {
      assertCanEnterContract(deal, this.state.deals, unit);
      if (deal.type === 'lease' && !deal.contractLeaseId) {
        throw new Error('Lease record is required before moving to Contract.');
      }
      if (deal.type === 'sale' && !deal.saleRecord) {
        throw new Error('Sale record is required before moving to Contract.');
      }
      if (unit && unit.status !== 'sold') {
        unit.status = 'reserved';
        unit.updatedAt = now;
      }
      deal.stage = 'Contract';
      deal.contractSignedAt = deal.contractSignedAt ?? now;
    } else if (targetStage === 'Handover') {
      await this.completeHandover(dealId, options?.handoverDate ?? '', userId);
      return;
    } else if (targetStage === 'Lost') {
      const reason = assertLostReason(options?.lostReason);
      const wasReserving = isDealHoldingReservation(deal);
      deal.stage = 'Lost';
      deal.lostReason = reason;
      if (wasReserving && unit && unit.status === 'reserved') {
        unit.status = 'listed';
        unit.updatedAt = now;
        this.pushActivity('unit', unit.id, 'status_change', `Reservation released after Deal ${deal.id} marked Lost. Unit returned to listed.`, userId);
      }
      this.pushActivity('deal', deal.id, 'status_change', `Moved from ${prevStage} to Lost. Reason: ${reason}`, userId);
    } else {
      // Moving back to Inquiry / Viewing releases reservation if previously held
      if (isDealHoldingReservation(deal) && unit && unit.status === 'reserved') {
        unit.status = 'listed';
        unit.updatedAt = now;
        this.pushActivity('unit', unit.id, 'status_change', `Reservation released; unit returned to listed.`, userId);
      }
      deal.stage = targetStage;
      this.pushActivity('deal', deal.id, 'status_change', `Stage changed from ${prevStage} to ${targetStage}.`, userId);
    }

    deal.updatedAt = now;
    this.pushAuditLog({
      userId,
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contact?.name ?? deal.contactId}`,
      summary: `Moved deal from ${prevStage} to ${targetStage}.`,
      details: options?.lostReason ? `Reason: ${options.lostReason}` : undefined,
    });
    this.commit();
  }

  async enterContractWithLease(
    dealId: string,
    leaseInput: CloseLeaseInput,
    userId: string
  ): Promise<Lease> {
    const deal = this.state.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    const unit = this.state.units.find((u) => u.id === deal.unitId);
    assertCanEnterContract(deal, this.state.deals, unit);
    assertValidLeaseInput(leaseInput);

    const now = new Date().toISOString();
    const prevStage = deal.stage;
    const lease: Lease = {
      id: createId('l'),
      unitId: deal.unitId,
      tenantId: deal.contactId,
      startDate: leaseInput.startDate,
      endDate: leaseInput.endDate,
      monthlyRent: leaseInput.monthlyRent,
      deposit: leaseInput.deposit,
      paymentDay: leaseInput.paymentDay,
      status: 'active',
      renewalOfLeaseId: deal.renewalForLeaseId,
      createdAt: now,
      updatedAt: now,
    };
    this.state.leases = [lease, ...this.state.leases];
    deal.stage = 'Contract';
    deal.contractLeaseId = lease.id;
    deal.contractSignedAt = now;
    deal.value = leaseInput.monthlyRent;
    deal.updatedAt = now;
    if (unit && unit.status !== 'sold') {
      unit.status = 'reserved';
      unit.updatedAt = now;
    }

    const contact = this.state.contacts.find((c) => c.id === deal.contactId);
    // Cancel open reminders on the old lease if this is a renewal
    if (deal.renewalForLeaseId) {
      const oldLease = this.state.leases.find((l) => l.id === deal.renewalForLeaseId);
      if (oldLease) {
        oldLease.status = 'renewed';
        oldLease.endedAt = now;
        oldLease.updatedAt = now;
      }
      this.cancelOpenRemindersForLease(deal.renewalForLeaseId, now);
    }

    // Generate Move-in Bundle + Renewal/Upsell reminders automatically
    const newReminders = computeMissingReminders({
      leases: this.state.leases,
      deals: this.state.deals,
      units: this.state.units,
      contacts: this.state.contacts,
      existingReminders: this.state.reminders,
      defaultAgentId: deal.agentId,
    });
    if (newReminders.length > 0) {
      this.state.reminders = [...newReminders, ...this.state.reminders];
    }

    this.pushActivity(
      'deal',
      deal.id,
      'status_change',
      `Moved from ${prevStage} to Contract with lease ${lease.id} (${formatPHP(lease.monthlyRent)}/mo). Ready for Handover.`,
      userId
    );
    this.pushAuditLog({
      userId,
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contact?.name ?? deal.contactId}`,
      summary: `Entered Contract with lease agreement (${formatPHP(lease.monthlyRent)}/mo).`,
      details: `Move-in bundle reminder queued automatically.`,
    });
    this.commit();
    return clone(lease);
  }

  async enterContractWithSale(
    dealId: string,
    saleRecord: SaleRecord,
    userId: string
  ): Promise<void> {
    const deal = this.state.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    const unit = this.state.units.find((u) => u.id === deal.unitId);
    assertCanEnterContract(deal, this.state.deals, unit);
    assertValidSaleRecord(saleRecord);

    const now = new Date().toISOString();
    const prevStage = deal.stage;
    deal.stage = 'Contract';
    deal.saleRecord = { ...saleRecord, referenceNo: saleRecord.referenceNo.trim() };
    deal.contractSignedAt = now;
    deal.value = saleRecord.salePrice;
    deal.updatedAt = now;
    if (unit && unit.status !== 'sold') {
      unit.status = 'reserved';
      unit.updatedAt = now;
    }

    const contact = this.state.contacts.find((c) => c.id === deal.contactId);
    const newReminders = computeMissingReminders({
      leases: this.state.leases,
      deals: this.state.deals,
      units: this.state.units,
      contacts: this.state.contacts,
      existingReminders: this.state.reminders,
      defaultAgentId: deal.agentId,
    });
    if (newReminders.length > 0) {
      this.state.reminders = [...newReminders, ...this.state.reminders];
    }

    this.pushActivity(
      'deal',
      deal.id,
      'status_change',
      `Moved from ${prevStage} to Contract with sale ref ${deal.saleRecord.referenceNo} (${formatPHP(saleRecord.salePrice)}). Ready for Handover.`,
      userId
    );
    this.pushAuditLog({
      userId,
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contact?.name ?? deal.contactId}`,
      summary: `Entered Contract with sale record ${deal.saleRecord.referenceNo}.`,
      details: `${formatPHP(saleRecord.salePrice)} · Move-in bundle reminder queued.`,
    });
    this.commit();
  }

  async completeHandover(
    dealId: string,
    handoverDate: string,
    userId: string
  ): Promise<void> {
    const deal = this.state.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    const unit = this.state.units.find((u) => u.id === deal.unitId);
    assertCanHandover(deal, unit, handoverDate);

    const now = new Date().toISOString();
    const prevStage = deal.stage;
    deal.stage = 'Handover';
    deal.handoverDate = handoverDate;
    deal.closedAt = now;
    deal.updatedAt = now;

    if (unit) {
      unit.status = deal.type === 'lease' ? 'leased' : 'sold';
      unit.updatedAt = now;
    }

    // Update linked lease / tenant move-in date
    const contact = this.state.contacts.find((c) => c.id === deal.contactId);
    if (contact && deal.type === 'lease') {
      contact.moveInDate = handoverDate;
      contact.updatedAt = now;
    }
    if (deal.contractLeaseId) {
      const lease = this.state.leases.find((l) => l.id === deal.contractLeaseId);
      if (lease) {
        lease.moveInDate = handoverDate;
        lease.updatedAt = now;
      }
    }

    this.pushActivity(
      'deal',
      deal.id,
      'status_change',
      `Handover completed (${handoverDate}) from ${prevStage}. Unit ${unit?.code ?? deal.unitId} marked ${unit?.status}.`,
      userId
    );
    if (unit) {
      this.pushActivity(
        'unit',
        unit.id,
        'status_change',
        `Unit turned over on ${handoverDate} and marked ${unit.status}.`,
        userId
      );
    }
    this.pushAuditLog({
      userId,
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contact?.name ?? deal.contactId}`,
      summary: `Completed Handover on ${handoverDate}; unit marked ${unit?.status ?? 'updated'}.`,
    });
    this.commit();
  }

  async deleteDeal(id: string, userId?: string): Promise<void> {
    const existing = this.state.deals.find((d) => d.id === id);
    if (existing && isDealHoldingReservation(existing)) {
      const unit = this.state.units.find((u) => u.id === existing.unitId);
      if (unit && unit.status === 'reserved') {
        unit.status = 'listed';
        unit.updatedAt = new Date().toISOString();
      }
    }
    this.state.deals = this.state.deals.filter((d) => d.id !== id);
    this.pushAuditLog({
      userId,
      action: 'delete',
      entityType: 'deal',
      entityId: id,
      entityLabel: id,
      summary: `Deleted deal ${id}.`,
    });
    this.commit();
  }

  // Leases
  async saveLease(input: Omit<Lease, 'id'> & { id?: string }, userId: string): Promise<Lease> {
    assertValidLeaseInput(input);
    const now = new Date().toISOString();
    const unit = this.state.units.find((u) => u.id === input.unitId);

    if (input.id) {
      const idx = this.state.leases.findIndex((l) => l.id === input.id);
      if (idx === -1) throw new Error('Lease not found.');
      const prev = this.state.leases[idx];
      const updated: Lease = {
        ...prev,
        ...input,
        id: input.id,
        endedAt:
          input.status !== 'active' && prev.status === 'active'
            ? prev.endedAt ?? now
            : prev.endedAt,
        updatedAt: now,
      };
      this.state.leases[idx] = updated;
      if (updated.status === 'renewed' && prev.status !== 'renewed') {
        this.cancelOpenRemindersForLease(updated.id, now);
      }
      if (unit && updated.status === 'active') {
        unit.status = 'leased';
        unit.updatedAt = now;
      } else if (unit && prev.status === 'active' && updated.status === 'ended') {
        const anotherActive = this.state.leases.find(
          (l) => l.id !== updated.id && l.unitId === updated.unitId && l.status === 'active'
        );
        if (!anotherActive) {
          unit.status = 'vacant';
          unit.updatedAt = now;
        }
      }
      this.pushActivity('lease', updated.id, 'note', `Updated lease for ${unit?.code ?? updated.unitId} (${updated.status}).`, userId);
      this.pushAuditLog({
        userId,
        action: 'update',
        entityType: 'lease',
        entityId: updated.id,
        entityLabel: unit?.code ?? updated.id,
        summary: `Updated lease ${updated.id} (${updated.status}).`,
      });
      this.commit();
      return clone(updated);
    }

    const created: Lease = { ...input, id: createId('l'), createdAt: now, updatedAt: now };
    this.state.leases = [created, ...this.state.leases];
    if (unit && created.status === 'active') {
      unit.status = 'leased';
      unit.updatedAt = now;
    }
    this.pushActivity('lease', created.id, 'note', `Created lease for ${unit?.code ?? created.unitId}.`, userId);
    this.pushAuditLog({
      userId,
      action: 'create',
      entityType: 'lease',
      entityId: created.id,
      entityLabel: unit?.code ?? created.id,
      summary: `Created lease for ${unit?.code ?? created.unitId} (${formatPHP(created.monthlyRent)}/mo).`,
    });
    this.commit();
    return clone(created);
  }

  async createRenewalFollowUp(leaseId: string, agentId: string, userId: string): Promise<Deal> {
    const lease = this.state.leases.find((l) => l.id === leaseId);
    if (!lease) throw new Error('Lease not found.');
    assertCanCreateRenewal(lease, this.state.deals);
    const unit = this.state.units.find((u) => u.id === lease.unitId);
    const now = new Date().toISOString();

    const renewalDeal: Deal = {
      id: createId('d'),
      contactId: lease.tenantId,
      unitId: lease.unitId,
      agentId,
      type: 'lease',
      stage: 'Inquiry',
      value: lease.monthlyRent,
      commissionAmount: lease.monthlyRent,
      source: 'Lease Renewal',
      nextFollowUp: addDaysISO(2),
      renewalForLeaseId: lease.id,
      createdAt: now,
      updatedAt: now,
    };
    this.state.deals = [renewalDeal, ...this.state.deals];
    this.pushActivity('lease', lease.id, 'status_change', `Renewal follow-up deal (${renewalDeal.id}) created.`, userId);
    this.pushAuditLog({
      userId,
      action: 'renewal_created',
      entityType: 'lease',
      entityId: lease.id,
      entityLabel: unit?.code ?? lease.id,
      summary: `Created renewal follow-up deal for ${unit?.code ?? lease.unitId}.`,
    });
    this.commit();
    return clone(renewalDeal);
  }

  async endLeaseWithoutRenewal(leaseId: string, relist: boolean, userId: string): Promise<void> {
    const lease = this.state.leases.find((l) => l.id === leaseId);
    if (!lease) throw new Error('Lease not found.');
    assertLeaseIsActive(lease);
    const unit = this.state.units.find((u) => u.id === lease.unitId);
    const now = new Date().toISOString();
    lease.status = 'ended';
    lease.endedAt = now;
    lease.moveOutDate = addDaysISO(0);
    lease.updatedAt = now;
    if (unit) {
      unit.status = relist ? 'listed' : 'vacant';
      unit.updatedAt = now;
    }
    this.cancelOpenRemindersForLease(lease.id, now);
    this.pushActivity(
      'lease',
      lease.id,
      'status_change',
      `Lease ended without renewal. Unit set to ${unit?.status ?? (relist ? 'listed' : 'vacant')}.`,
      userId
    );
    this.pushAuditLog({
      userId,
      action: 'lease_ended',
      entityType: 'lease',
      entityId: lease.id,
      entityLabel: unit?.code ?? lease.id,
      summary: `Ended lease for ${unit?.code ?? lease.unitId}; unit set to ${relist ? 'listed' : 'vacant'}.`,
    });
    this.commit();
  }

  async deleteLease(id: string, userId?: string): Promise<void> {
    this.state.leases = this.state.leases.filter((l) => l.id !== id);
    this.pushAuditLog({
      userId,
      action: 'delete',
      entityType: 'lease',
      entityId: id,
      entityLabel: id,
      summary: `Deleted lease ${id}.`,
    });
    this.commit();
  }

  // Job Orders (Service & Move-In)
  async saveJobOrder(input: Omit<JobOrder, 'id'> & { id?: string }, userId: string): Promise<JobOrder> {
    const now = new Date().toISOString();
    if (input.id) {
      const idx = this.state.jobOrders.findIndex((j) => j.id === input.id);
      if (idx === -1) throw new Error('Job order not found.');
      const prev = this.state.jobOrders[idx];
      const next: JobOrder = { ...prev, ...input, id: input.id, updatedAt: now };
      if (prev.stage !== next.stage) {
        assertJobOrderTransition(prev, next.stage);
        // Re-check with updated fields
        if (next.stage !== 'Cancelled') {
          assertJobOrderTransition({ ...next, stage: prev.stage }, next.stage);
        }
        if (next.stage === 'Invoice/Upsell' && !next.invoicedAt) {
          next.invoicedAt = now;
        }
      }
      this.state.jobOrders[idx] = next;
      this.pushActivity(
        'jobOrder',
        next.id,
        prev.stage !== next.stage ? 'status_change' : 'note',
        prev.stage !== next.stage
          ? `Stage changed from ${prev.stage} to ${next.stage}.`
          : `Updated job order "${next.title}".`,
        userId
      );
      this.pushAuditLog({
        userId,
        action: prev.stage !== next.stage ? 'stage_change' : 'update',
        entityType: 'jobOrder',
        entityId: next.id,
        entityLabel: next.title,
        summary:
          prev.stage !== next.stage
            ? `Moved job order from ${prev.stage} to ${next.stage}.`
            : `Updated job order "${next.title}".`,
      });
      this.commit();
      return clone(next);
    }

    const created: JobOrder = {
      ...input,
      id: createId('j'),
      createdAt: input.createdAt ?? now,
      updatedAt: now,
    };
    if (
      created.stage === 'Scheduled Crew' ||
      created.stage === 'QC Photo Sign-off' ||
      created.stage === 'Invoice/Upsell'
    ) {
      assertJobOrderTransition({ ...created, stage: 'DM/Quote Request' }, created.stage);
    }
    if (created.stage === 'Invoice/Upsell' && !created.invoicedAt) {
      created.invoicedAt = now;
    }
    this.state.jobOrders = [created, ...this.state.jobOrders];
    this.pushActivity('jobOrder', created.id, 'note', `Created job order "${created.title}".`, userId);
    this.pushAuditLog({
      userId,
      action: 'create',
      entityType: 'jobOrder',
      entityId: created.id,
      entityLabel: created.title,
      summary: `Created job order "${created.title}" in ${created.stage}.`,
    });
    this.commit();
    return clone(created);
  }

  async moveJobOrderStage(orderId: string, targetStage: JobStage, userId: string): Promise<void> {
    const order = this.state.jobOrders.find((j) => j.id === orderId);
    if (!order) throw new Error('Job order not found.');
    if (order.stage === targetStage) return;
    assertJobOrderTransition(order, targetStage);
    const prevStage = order.stage;
    const now = new Date().toISOString();
    order.stage = targetStage;
    order.updatedAt = now;
    if (targetStage === 'Invoice/Upsell' && !order.invoicedAt) {
      order.invoicedAt = now;
    }
    this.pushActivity(
      'jobOrder',
      order.id,
      'status_change',
      `Stage changed from ${prevStage} to ${targetStage}.`,
      userId
    );
    this.pushAuditLog({
      userId,
      action: 'stage_change',
      entityType: 'jobOrder',
      entityId: order.id,
      entityLabel: order.title,
      summary: `Moved job order from ${prevStage} to ${targetStage}.`,
    });
    this.commit();
  }

  async deleteJobOrder(id: string, userId?: string): Promise<void> {
    const existing = this.state.jobOrders.find((j) => j.id === id);
    this.state.jobOrders = this.state.jobOrders.filter((j) => j.id !== id);
    this.pushAuditLog({
      userId,
      action: 'delete',
      entityType: 'jobOrder',
      entityId: id,
      entityLabel: existing?.title ?? id,
      summary: `Deleted job order "${existing?.title ?? id}".`,
    });
    this.commit();
  }

  // Renewal & Upsell Engine
  async syncReminders(acIntervalMonths = DEFAULT_AC_INTERVAL_MONTHS, userId: string): Promise<number> {
    const missing = computeMissingReminders({
      leases: this.state.leases,
      deals: this.state.deals,
      units: this.state.units,
      contacts: this.state.contacts,
      existingReminders: this.state.reminders,
      acIntervalMonths,
      defaultAgentId: userId,
    });
    if (missing.length > 0) {
      this.state.reminders = [...missing, ...this.state.reminders];
      this.pushAuditLog({
        userId,
        action: 'reminder_action',
        entityType: 'reminder',
        entityId: 'engine',
        entityLabel: 'Renewal & Upsell Engine',
        summary: `Generated ${missing.length} new reminder${missing.length === 1 ? '' : 's'} (AC interval: ${acIntervalMonths} mos).`,
      });
      this.commit();
    }
    return missing.length;
  }

  async updateReminderStatus(
    reminderId: string,
    status: ReminderStatus,
    userId: string,
    snoozedUntil?: string
  ): Promise<Reminder> {
    const idx = this.state.reminders.findIndex((r) => r.id === reminderId);
    if (idx === -1) throw new Error('Reminder not found.');
    const now = new Date().toISOString();
    const updated: Reminder = {
      ...this.state.reminders[idx],
      status,
      snoozedUntil: status === 'snoozed' ? snoozedUntil ?? addDaysISO(7) : undefined,
      updatedAt: now,
    };
    this.state.reminders[idx] = updated;
    this.pushAuditLog({
      userId,
      action: 'reminder_action',
      entityType: 'reminder',
      entityId: updated.id,
      entityLabel: updated.title,
      summary: `Marked reminder "${updated.title}" as ${status}${updated.snoozedUntil ? ` until ${updated.snoozedUntil}` : ''}.`,
    });
    this.commit();
    return clone(updated);
  }

  async addActivity(
    entry: {
      relatedType: ActivityRelatedType;
      relatedId: string;
      kind: ActivityKind;
      text: string;
    },
    userId: string
  ): Promise<Activity> {
    const created = this.pushActivity(
      entry.relatedType,
      entry.relatedId,
      entry.kind,
      entry.text,
      userId
    );
    this.pushAuditLog({
      userId,
      action: 'note_logged',
      entityType: entry.relatedType,
      entityId: entry.relatedId,
      entityLabel: entry.relatedId,
      summary: `Logged ${entry.kind} on ${entry.relatedType} ${entry.relatedId}.`,
      details: entry.text,
    });
    this.commit();
    return clone(created);
  }
}
