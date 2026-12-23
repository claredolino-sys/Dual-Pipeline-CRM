import {
  Activity,
  ActivityKind,
  ActivityRelatedType,
  AppUser,
  AuditAction,
  AuditEntityType,
  AuditLog,
  BusinessRuleError,
  Contact,
  CrmSnapshot,
  Deal,
  DealStage,
  JobOrder,
  JobStage,
  Lease,
  Unit,
} from '../types/crm';
import { addDaysISO, createId, formatPHP } from '../utils/format';
import {
  assertCanCloseLeaseDeal,
  assertCanCloseSaleDeal,
  assertCanCreateRenewal,
  assertCanReserveUnit,
  assertJobOrderTransition,
  assertLeaseIsActive,
  assertLostReason,
  assertValidLeaseInput,
} from './businessRules';
import { CloseLeaseInput, CrmRepository, RecordAuditInput } from './repository';
import { buildSeedData, DEMO_TEAM } from './seed';

const STORAGE_KEY = 'laya_estates_crm_demo_v1';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class LocalDemoRepository implements CrmRepository {
  readonly mode = 'demo' as const;
  readonly teamMembers = DEMO_TEAM;

  private state: CrmSnapshot;
  private listeners = new Set<(snapshot: CrmSnapshot) => void>();
  private currentActor: AppUser | null = null;

  constructor() {
    this.state = this.readFromStorage();
  }

  setActor(actor: AppUser): void {
    this.currentActor = actor;
  }

  private resolveActor(userId?: string, overrideActor?: AppUser): {
    actorId: string;
    actorName: string;
    actorEmail?: string;
    actorRole: AppUser['role'];
  } {
    if (overrideActor) {
      return {
        actorId: overrideActor.uid,
        actorName: overrideActor.displayName,
        actorEmail: overrideActor.email,
        actorRole: overrideActor.role,
      };
    }
    if (userId && this.currentActor && this.currentActor.uid === userId) {
      return {
        actorId: this.currentActor.uid,
        actorName: this.currentActor.displayName,
        actorEmail: this.currentActor.email,
        actorRole: this.currentActor.role,
      };
    }
    const member = userId ? DEMO_TEAM.find((m) => m.id === userId) : undefined;
    if (member) {
      return {
        actorId: member.id,
        actorName: member.name,
        actorEmail: member.email,
        actorRole: member.role,
      };
    }
    if (this.currentActor) {
      return {
        actorId: userId ?? this.currentActor.uid,
        actorName: this.currentActor.displayName,
        actorEmail: this.currentActor.email,
        actorRole: this.currentActor.role,
      };
    }
    return {
      actorId: userId ?? DEMO_TEAM[0].id,
      actorName: DEMO_TEAM[0].name,
      actorEmail: DEMO_TEAM[0].email,
      actorRole: DEMO_TEAM[0].role,
    };
  }

  private readFromStorage(): CrmSnapshot {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CrmSnapshot>;
        if (
          Array.isArray(parsed.contacts) &&
          Array.isArray(parsed.units) &&
          Array.isArray(parsed.deals) &&
          Array.isArray(parsed.leases) &&
          Array.isArray(parsed.jobOrders) &&
          Array.isArray(parsed.activities)
        ) {
          const auditLogs = Array.isArray(parsed.auditLogs)
            ? parsed.auditLogs
            : buildSeedData().auditLogs;
          return {
            contacts: parsed.contacts,
            units: parsed.units,
            deals: parsed.deals,
            leases: parsed.leases,
            jobOrders: parsed.jobOrders,
            activities: parsed.activities,
            auditLogs,
          };
        }
      }
    } catch {
      // ignore corrupted storage and fall back to fresh seed
    }
    const fresh = buildSeedData();
    this.writeToStorage(fresh);
    return fresh;
  }

  private writeToStorage(snapshot: CrmSnapshot): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore storage quota errors in demo mode
    }
  }

  private commit(): void {
    this.writeToStorage(this.state);
    const snap = clone(this.state);
    this.listeners.forEach((fn) => fn(snap));
  }

  private pushActivity(
    relatedType: ActivityRelatedType,
    relatedId: string,
    kind: ActivityKind,
    text: string,
    userId: string
  ): Activity {
    const entry: Activity = {
      id: createId('a'),
      relatedType,
      relatedId,
      kind,
      text,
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
    await new Promise((r) => setTimeout(r, 120));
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
      summary: 'Reset demo dataset back to default Metro Manila seed records.',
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
      // Keep non-PII ownerName on owned units in sync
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
    const existingContact = this.state.contacts.find((c) => c.id === id);
    this.state.contacts = this.state.contacts.filter((c) => c.id !== id);
    this.pushAuditLog({
      userId,
      action: 'delete',
      entityType: 'contact',
      entityId: id,
      entityLabel: existingContact?.name ?? id,
      summary: `Deleted contact ${existingContact?.name ?? id}.`,
    });
    this.commit();
  }

  // Units
  async saveUnit(input: Omit<Unit, 'id'> & { id?: string }, userId: string): Promise<Unit> {
    const now = new Date().toISOString();
    const resolvedOwnerName =
      input.ownerName ?? this.state.contacts.find((c) => c.id === input.ownerId)?.name;
    if (input.id) {
      const idx = this.state.units.findIndex((u) => u.id === input.id);
      if (idx === -1) throw new Error('Unit not found.');
      const prev = this.state.units[idx];
      const updated: Unit = {
        ...prev,
        ...input,
        id: input.id,
        ownerName: resolvedOwnerName ?? prev.ownerName,
        updatedAt: now,
      };
      this.state.units[idx] = updated;
      if (prev.status !== updated.status) {
        this.pushActivity(
          'unit',
          updated.id,
          'status_change',
          `Unit ${updated.code} status changed from ${prev.status} to ${updated.status}.`,
          userId
        );
        this.pushAuditLog({
          userId,
          action: 'status_change',
          entityType: 'unit',
          entityId: updated.id,
          entityLabel: updated.code,
          summary: `Changed unit ${updated.code} status from ${prev.status} to ${updated.status}.`,
          details: `${updated.building} (${updated.city}) · ${formatPHP(updated.price)}`,
        });
      } else {
        this.pushActivity('unit', updated.id, 'note', `Updated unit ${updated.code}.`, userId);
        this.pushAuditLog({
          userId,
          action: 'update',
          entityType: 'unit',
          entityId: updated.id,
          entityLabel: updated.code,
          summary: `Updated unit ${updated.code}.`,
          details: `${updated.building} · ${updated.city} · ${formatPHP(updated.price)}`,
        });
      }
      this.commit();
      return clone(updated);
    }
    const created: Unit = {
      ...input,
      id: createId('u'),
      ownerName: resolvedOwnerName,
      createdAt: now,
      updatedAt: now,
    };
    this.state.units = [created, ...this.state.units];
    this.pushActivity('unit', created.id, 'note', `Added unit ${created.code} (${created.building}).`, userId);
    this.pushAuditLog({
      userId,
      action: 'create',
      entityType: 'unit',
      entityId: created.id,
      entityLabel: created.code,
      summary: `Created unit ${created.code} in ${created.building}.`,
      details: `${created.city} · ${created.listingType} · ${formatPHP(created.price)} (${created.status})`,
    });
    this.commit();
    return clone(created);
  }

  async deleteUnit(id: string, userId?: string): Promise<void> {
    const existingUnit = this.state.units.find((u) => u.id === id);
    this.state.units = this.state.units.filter((u) => u.id !== id);
    this.pushAuditLog({
      userId,
      action: 'delete',
      entityType: 'unit',
      entityId: id,
      entityLabel: existingUnit?.code ?? id,
      summary: `Deleted unit ${existingUnit?.code ?? id}.`,
    });
    this.commit();
  }

  // Deals
  async saveDeal(
    input: Omit<Deal, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
    userId: string
  ): Promise<Deal> {
    const now = new Date().toISOString();
    const nextUnit = this.state.units.find((u) => u.id === input.unitId);

    if (input.id) {
      const idx = this.state.deals.findIndex((d) => d.id === input.id);
      if (idx === -1) throw new Error('Deal not found.');
      const prev = this.state.deals[idx];
      const unitChanged = prev.unitId !== input.unitId;

      // Validate unit switch BEFORE mutating state
      if (unitChanged && prev.stage === 'Reserved' && input.stage === 'Reserved') {
        const candidate: Deal = { ...prev, ...input, id: input.id, stage: 'Reserved', updatedAt: now };
        assertCanReserveUnit(candidate, this.state.deals, nextUnit);

        const prevUnit = this.state.units.find((u) => u.id === prev.unitId);
        if (prevUnit && prevUnit.status === 'reserved') {
          prevUnit.status = 'listed';
          prevUnit.updatedAt = now;
          this.pushActivity(
            'unit',
            prevUnit.id,
            'status_change',
            `Reservation released after Deal ${prev.id} reassigned to ${nextUnit?.code ?? input.unitId}.`,
            userId
          );
        }
        if (nextUnit) {
          nextUnit.status = 'reserved';
          nextUnit.updatedAt = now;
          this.pushActivity(
            'unit',
            nextUnit.id,
            'status_change',
            `Unit ${nextUnit.code} set to reserved by Deal ${prev.id}.`,
            userId
          );
        }
      }

      if (prev.stage !== input.stage) {
        // Validate transition before committing unitId change so failed rules leave no partial mutation
        const candidate: Deal = { ...prev, ...input, id: input.id, stage: prev.stage, updatedAt: now };
        if (input.stage === 'Reserved') {
          assertCanReserveUnit(candidate, this.state.deals, nextUnit);
        }
        if (input.stage === 'Lost') {
          assertLostReason(input.lostReason);
        }
        if (input.stage === 'Closed' && candidate.type === 'lease') {
          throw new BusinessRuleError(
            'LEASE_FORM_REQUIRED',
            'Closing a lease deal requires completing the lease agreement form.'
          );
        }
        if (input.stage === 'Closed' && candidate.type === 'sale') {
          assertCanCloseSaleDeal(candidate, this.state.deals, nextUnit);
        }

        // If moving out of Reserved AND switching unit, release the old unit first
        if (unitChanged && prev.stage === 'Reserved') {
          const prevUnit = this.state.units.find((u) => u.id === prev.unitId);
          if (prevUnit && prevUnit.status === 'reserved') {
            prevUnit.status = 'listed';
            prevUnit.updatedAt = now;
            this.pushActivity(
              'unit',
              prevUnit.id,
              'status_change',
              `Reservation released after Deal ${prev.id} changed unit and stage.`,
              userId
            );
          }
        }

        this.state.deals[idx] = candidate;
        await this.moveDealStage(input.id, input.stage, userId, { lostReason: input.lostReason });
        return clone(this.state.deals[idx]);
      }

      const updated: Deal = { ...prev, ...input, id: input.id, updatedAt: now };
      this.state.deals[idx] = updated;
      const contactName = this.state.contacts.find((c) => c.id === updated.contactId)?.name ?? updated.contactId;
      this.pushAuditLog({
        userId,
        action: 'update',
        entityType: 'deal',
        entityId: updated.id,
        entityLabel: `${nextUnit?.code ?? updated.unitId} · ${contactName}`,
        summary: `Updated deal details (${updated.type} in ${updated.stage}).`,
        details: `Value: ${formatPHP(updated.value)} · Follow-up: ${updated.nextFollowUp}`,
      });
      this.commit();
      return clone(updated);
    }

    const tempDeal: Deal = {
      ...input,
      id: createId('d'),
      createdAt: input.createdAt ?? now,
      updatedAt: now,
    };

    if (tempDeal.stage === 'Reserved') {
      assertCanReserveUnit(tempDeal, this.state.deals, nextUnit);
    }
    if (tempDeal.stage === 'Lost') {
      tempDeal.lostReason = assertLostReason(tempDeal.lostReason);
    }
    if (tempDeal.stage === 'Closed' && tempDeal.type === 'lease') {
      throw new BusinessRuleError(
        'LEASE_FORM_REQUIRED',
        'Create the deal in Negotiation or Reserved first, then close it to capture the lease agreement.'
      );
    }
    if (tempDeal.stage === 'Closed' && tempDeal.type === 'sale') {
      assertCanCloseSaleDeal(tempDeal, this.state.deals, nextUnit);
    }

    this.state.deals = [tempDeal, ...this.state.deals];
    this.pushActivity(
      'deal',
      tempDeal.id,
      'status_change',
      `Created ${tempDeal.type} deal in ${tempDeal.stage} for ${nextUnit?.code ?? tempDeal.unitId}.`,
      userId
    );
    this.pushActivity(
      'unit',
      tempDeal.unitId,
      'note',
      `New ${tempDeal.type} deal opened in ${tempDeal.stage}.`,
      userId
    );

    if (tempDeal.stage === 'Reserved' && nextUnit) {
      nextUnit.status = 'reserved';
      nextUnit.updatedAt = now;
      this.pushActivity(
        'unit',
        nextUnit.id,
        'status_change',
        `Unit ${nextUnit.code} set to reserved by Deal ${tempDeal.id}.`,
        userId
      );
    }
    if (tempDeal.stage === 'Closed' && tempDeal.type === 'sale' && nextUnit) {
      tempDeal.closedAt = now;
      nextUnit.status = 'sold';
      nextUnit.updatedAt = now;
      this.pushActivity(
        'unit',
        nextUnit.id,
        'status_change',
        `Unit ${nextUnit.code} marked sold via Deal ${tempDeal.id}.`,
        userId
      );
    }

    const contactName =
      this.state.contacts.find((c) => c.id === tempDeal.contactId)?.name ?? tempDeal.contactId;
    this.pushAuditLog({
      userId,
      action: 'create',
      entityType: 'deal',
      entityId: tempDeal.id,
      entityLabel: `${nextUnit?.code ?? tempDeal.unitId} · ${contactName}`,
      summary: `Created ${tempDeal.type} deal in ${tempDeal.stage} for ${nextUnit?.code ?? tempDeal.unitId}.`,
      details: `Value: ${formatPHP(tempDeal.value)} · Source: ${tempDeal.source}`,
    });

    this.commit();
    return clone(tempDeal);
  }

  async moveDealStage(
    dealId: string,
    targetStage: DealStage,
    userId: string,
    options?: { lostReason?: string }
  ): Promise<void> {
    const deal = this.state.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    if (deal.stage === targetStage) return;

    const unit = this.state.units.find((u) => u.id === deal.unitId);
    const prevStage = deal.stage;
    const now = new Date().toISOString();

    // Rule 2: lease deals must go through closeLeaseDeal to create the lease record
    if (deal.type === 'lease' && targetStage === 'Closed') {
      throw new BusinessRuleError(
        'LEASE_FORM_REQUIRED',
        'Closing a lease deal requires completing the lease agreement form.'
      );
    }
    if (deal.type === 'sale' && targetStage === 'Closed') {
      assertCanCloseSaleDeal(deal, this.state.deals, unit);
    }

    // Rule 1: only one active reservation per unit
    if (targetStage === 'Reserved') {
      assertCanReserveUnit(deal, this.state.deals, unit);
    }

    // Rule 3: moving to Lost requires reason & releases reservation made by this deal
    if (targetStage === 'Lost') {
      const reason = assertLostReason(options?.lostReason);
      deal.lostReason = reason;
      if (prevStage === 'Reserved' && unit && unit.status === 'reserved') {
        unit.status = 'listed';
        unit.updatedAt = now;
        this.pushActivity(
          'unit',
          unit.id,
          'status_change',
          `Reservation released after Deal ${deal.id} was marked Lost. Unit ${unit.code} returned to listed.`,
          userId
        );
      }
    } else {
      if (prevStage === 'Reserved' && targetStage !== 'Closed' && unit && unit.status === 'reserved') {
        unit.status = 'listed';
        unit.updatedAt = now;
        this.pushActivity(
          'unit',
          unit.id,
          'status_change',
          `Reservation released as Deal ${deal.id} moved back to ${targetStage}. Unit ${unit.code} returned to listed.`,
          userId
        );
      }
      if (prevStage === 'Lost') {
        delete deal.lostReason;
      }
    }

    // Apply Rule 1 unit side-effect
    if (targetStage === 'Reserved' && unit) {
      unit.status = 'reserved';
      unit.updatedAt = now;
      this.pushActivity(
        'unit',
        unit.id,
        'status_change',
        `Unit ${unit.code} set to reserved by Deal ${deal.id}.`,
        userId
      );
    }

    // Apply Rule 2 sale close side-effect
    if (targetStage === 'Closed' && deal.type === 'sale') {
      deal.closedAt = now;
      if (unit) {
        unit.status = 'sold';
        unit.updatedAt = now;
        this.pushActivity(
          'unit',
          unit.id,
          'status_change',
          `Unit ${unit.code} marked sold as Deal ${deal.id} closed.`,
          userId
        );
      }
    }

    deal.stage = targetStage;
    deal.updatedAt = now;

    // Rule 7: log stage change
    const reasonSuffix = targetStage === 'Lost' && deal.lostReason ? ` Reason: ${deal.lostReason}` : '';
    this.pushActivity(
      'deal',
      deal.id,
      'status_change',
      `Stage changed from ${prevStage} to ${targetStage}.${reasonSuffix}`,
      userId
    );
    if (unit) {
      this.pushActivity(
        'unit',
        unit.id,
        'status_change',
        `Deal ${deal.id} moved from ${prevStage} to ${targetStage}.${reasonSuffix}`,
        userId
      );
    }
    const contactName =
      this.state.contacts.find((c) => c.id === deal.contactId)?.name ?? deal.contactId;
    this.pushAuditLog({
      userId,
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contactName}`,
      summary: `Moved deal from ${prevStage} to ${targetStage}.`,
      details: `${formatPHP(deal.value)}${reasonSuffix ? ` ·${reasonSuffix}` : ''}`,
    });

    this.commit();
  }

  async closeLeaseDeal(dealId: string, leaseInput: CloseLeaseInput, userId: string): Promise<Lease> {
    const deal = this.state.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    const unit = this.state.units.find((u) => u.id === deal.unitId);

    // Rule 2: validate lease inputs & reservation conflicts before mutating anything
    assertValidLeaseInput(leaseInput);
    assertCanCloseLeaseDeal(deal, this.state.deals, unit);

    const now = new Date().toISOString();
    const prevStage = deal.stage;

    if (deal.renewalForLeaseId) {
      const prevLease = this.state.leases.find((l) => l.id === deal.renewalForLeaseId);
      if (prevLease && prevLease.status === 'active') {
        prevLease.status = 'renewed';
        prevLease.updatedAt = now;
        this.pushActivity(
          'lease',
          prevLease.id,
          'status_change',
          `Lease marked renewed via Deal ${deal.id}.`,
          userId
        );
      }
    }

    const newLease: Lease = {
      id: createId('l'),
      unitId: deal.unitId,
      tenantId: deal.contactId,
      startDate: leaseInput.startDate,
      endDate: leaseInput.endDate,
      monthlyRent: leaseInput.monthlyRent,
      deposit: leaseInput.deposit,
      paymentDay: leaseInput.paymentDay,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    this.state.leases = [newLease, ...this.state.leases];

    const contact = this.state.contacts.find((c) => c.id === deal.contactId);
    if (contact && !contact.types.includes('tenant')) {
      contact.types = [...contact.types, 'tenant'];
      contact.updatedAt = now;
    }

    deal.stage = 'Closed';
    deal.value = leaseInput.monthlyRent;
    deal.closedAt = now;
    deal.updatedAt = now;

    unit!.status = 'leased';
    unit!.updatedAt = now;

    // Rule 7: log activities
    this.pushActivity(
      'deal',
      deal.id,
      'status_change',
      `Stage changed from ${prevStage} to Closed. Lease ${newLease.id} created and unit ${unit!.code} set to leased.`,
      userId
    );
    this.pushActivity(
      'unit',
      unit!.id,
      'status_change',
      `Unit ${unit!.code} set to leased (Lease ${newLease.id} active until ${newLease.endDate}).`,
      userId
    );
    this.pushActivity(
      'lease',
      newLease.id,
      'status_change',
      `Lease created from Deal ${deal.id}.`,
      userId
    );

    this.pushAuditLog({
      userId,
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit!.code} · ${contact?.name ?? deal.contactId}`,
      summary: `Closed lease deal from ${prevStage}; created Lease ${newLease.id} and leased ${unit!.code}.`,
      details: `Rent ${formatPHP(newLease.monthlyRent)}/mo · Term ${newLease.startDate} to ${newLease.endDate}`,
    });

    this.commit();
    return clone(newLease);
  }

  async deleteDeal(id: string, userId?: string): Promise<void> {
    const deal = this.state.deals.find((d) => d.id === id);
    const unit = deal ? this.state.units.find((u) => u.id === deal.unitId) : undefined;
    if (deal && deal.stage === 'Reserved') {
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
      entityLabel: unit?.code ? `${unit.code} · ${id}` : id,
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
      const updated: Lease = { ...prev, ...input, id: input.id, updatedAt: now };
      this.state.leases[idx] = updated;
      if (prev.status !== updated.status) {
        this.pushActivity(
          'lease',
          updated.id,
          'status_change',
          `Lease status changed from ${prev.status} to ${updated.status}.`,
          userId
        );
      }
      if (updated.status === 'active' && unit) {
        unit.status = 'leased';
        unit.updatedAt = now;
      } else if (prev.status === 'active' && updated.status === 'ended' && unit) {
        const anotherActiveLease = this.state.leases.find(
          (l) => l.id !== updated.id && l.unitId === unit.id && l.status === 'active'
        );
        if (!anotherActiveLease) {
          unit.status = 'vacant';
          unit.updatedAt = now;
          this.pushActivity(
            'unit',
            unit.id,
            'status_change',
            `Lease ${updated.id} ended. Unit ${unit.code} set to vacant and ready to relist.`,
            userId
          );
        }
      }
      const tenantName =
        this.state.contacts.find((c) => c.id === updated.tenantId)?.name ?? updated.tenantId;
      this.pushAuditLog({
        userId,
        action: prev.status !== updated.status ? 'status_change' : 'update',
        entityType: 'lease',
        entityId: updated.id,
        entityLabel: `${unit?.code ?? updated.unitId} · ${tenantName}`,
        summary:
          prev.status !== updated.status
            ? `Changed lease status from ${prev.status} to ${updated.status}.`
            : `Updated lease terms for ${unit?.code ?? updated.unitId}.`,
        details: `${formatPHP(updated.monthlyRent)}/mo · ${updated.startDate} to ${updated.endDate}`,
      });
      this.commit();
      return clone(updated);
    }

    const created: Lease = { ...input, id: createId('l'), createdAt: now, updatedAt: now };
    this.state.leases = [created, ...this.state.leases];
    if (created.status === 'active' && unit) {
      unit.status = 'leased';
      unit.updatedAt = now;
      this.pushActivity(
        'unit',
        unit.id,
        'status_change',
        `Unit ${unit.code} set to leased (new Lease ${created.id}).`,
        userId
      );
    }
    this.pushActivity('lease', created.id, 'status_change', `Lease created for ${unit?.code ?? created.unitId}.`, userId);
    const tenantName =
      this.state.contacts.find((c) => c.id === created.tenantId)?.name ?? created.tenantId;
    this.pushAuditLog({
      userId,
      action: 'create',
      entityType: 'lease',
      entityId: created.id,
      entityLabel: `${unit?.code ?? created.unitId} · ${tenantName}`,
      summary: `Created ${created.status} lease for ${unit?.code ?? created.unitId}.`,
      details: `${formatPHP(created.monthlyRent)}/mo · ${created.startDate} to ${created.endDate}`,
    });
    this.commit();
    return clone(created);
  }

  // Rule 5: create renewal follow-up without duplicates and only for active leases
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
      source: 'Lease Renewal',
      nextFollowUp: addDaysISO(2),
      renewalForLeaseId: lease.id,
      createdAt: now,
      updatedAt: now,
    };

    this.state.deals = [renewalDeal, ...this.state.deals];
    this.pushActivity(
      'lease',
      lease.id,
      'status_change',
      `Created renewal follow-up deal (${renewalDeal.id}) for ${unit?.code ?? lease.unitId}.`,
      userId
    );
    this.pushActivity(
      'deal',
      renewalDeal.id,
      'status_change',
      `Renewal follow-up created in Inquiry from expiring lease ${lease.id}.`,
      userId
    );
    if (unit) {
      this.pushActivity(
        'unit',
        unit.id,
        'note',
        `Renewal follow-up deal opened for expiring lease ${lease.id}.`,
        userId
      );
    }

    const tenantName =
      this.state.contacts.find((c) => c.id === lease.tenantId)?.name ?? lease.tenantId;
    this.pushAuditLog({
      userId,
      action: 'renewal_created',
      entityType: 'lease',
      entityId: lease.id,
      entityLabel: `${unit?.code ?? lease.unitId} · ${tenantName}`,
      summary: `Created renewal follow-up deal (${renewalDeal.id}) for ${unit?.code ?? lease.unitId}.`,
      details: `Follow-up scheduled for ${renewalDeal.nextFollowUp} · ${formatPHP(renewalDeal.value)}/mo`,
    });

    this.commit();
    return clone(renewalDeal);
  }

  // Rule 6: end active lease without renewal -> unit becomes vacant and can be relisted
  async endLeaseWithoutRenewal(leaseId: string, relist: boolean, userId: string): Promise<void> {
    const lease = this.state.leases.find((l) => l.id === leaseId);
    if (!lease) throw new Error('Lease not found.');
    assertLeaseIsActive(lease);

    const unit = this.state.units.find((u) => u.id === lease.unitId);
    const now = new Date().toISOString();

    lease.status = 'ended';
    lease.updatedAt = now;

    if (unit) {
      unit.status = relist ? 'listed' : 'vacant';
      unit.updatedAt = now;
      this.pushActivity(
        'unit',
        unit.id,
        'status_change',
        relist
          ? `Lease ${lease.id} ended without renewal. Unit ${unit.code} vacated and relisted.`
          : `Lease ${lease.id} ended without renewal. Unit ${unit.code} set to vacant and ready to relist.`,
        userId
      );
    }

    this.pushActivity(
      'lease',
      lease.id,
      'status_change',
      relist
        ? `Lease ended without renewal; unit relisted.`
        : `Lease ended without renewal; unit marked vacant.`,
      userId
    );
    const tenantName =
      this.state.contacts.find((c) => c.id === lease.tenantId)?.name ?? lease.tenantId;
    this.pushAuditLog({
      userId,
      action: 'lease_ended',
      entityType: 'lease',
      entityId: lease.id,
      entityLabel: `${unit?.code ?? lease.unitId} · ${tenantName}`,
      summary: relist
        ? `Ended lease without renewal and relisted ${unit?.code ?? lease.unitId}.`
        : `Ended lease without renewal and marked ${unit?.code ?? lease.unitId} vacant.`,
    });

    this.commit();
  }

  async deleteLease(id: string, userId?: string): Promise<void> {
    const lease = this.state.leases.find((l) => l.id === id);
    const unit = lease ? this.state.units.find((u) => u.id === lease.unitId) : undefined;
    this.state.leases = this.state.leases.filter((l) => l.id !== id);
    this.pushAuditLog({
      userId,
      action: 'delete',
      entityType: 'lease',
      entityId: id,
      entityLabel: unit?.code ?? id,
      summary: `Deleted lease ${id}.`,
    });
    this.commit();
  }

  // Job Orders
  async saveJobOrder(input: Omit<JobOrder, 'id'> & { id?: string }, userId: string): Promise<JobOrder> {
    const now = new Date().toISOString();
    if (input.id) {
      const idx = this.state.jobOrders.findIndex((j) => j.id === input.id);
      if (idx === -1) throw new Error('Job order not found.');
      const prev = this.state.jobOrders[idx];
      if (prev.stage !== input.stage) {
        assertJobOrderTransition(prev, input.stage);
      }
      const updated: JobOrder = { ...prev, ...input, id: input.id, updatedAt: now };
      this.state.jobOrders[idx] = updated;
      const unit = this.state.units.find((u) => u.id === updated.unitId);
      if (prev.stage !== updated.stage) {
        this.pushActivity(
          'jobOrder',
          updated.id,
          'status_change',
          `Stage changed from ${prev.stage} to ${updated.stage}.`,
          userId
        );
        this.pushActivity(
          'unit',
          updated.unitId,
          'status_change',
          `Job order "${updated.title}" moved from ${prev.stage} to ${updated.stage}.`,
          userId
        );
        this.pushAuditLog({
          userId,
          action: 'stage_change',
          entityType: 'jobOrder',
          entityId: updated.id,
          entityLabel: updated.title,
          summary: `Moved job order stage from ${prev.stage} to ${updated.stage}.`,
          details: `Unit ${unit?.code ?? updated.unitId} · Assignee: ${updated.assignee}`,
        });
      } else {
        this.pushActivity('jobOrder', updated.id, 'note', `Updated job order "${updated.title}".`, userId);
        this.pushAuditLog({
          userId,
          action: 'update',
          entityType: 'jobOrder',
          entityId: updated.id,
          entityLabel: updated.title,
          summary: `Updated job order "${updated.title}".`,
          details: `Unit ${unit?.code ?? updated.unitId} · Stage: ${updated.stage}`,
        });
      }
      this.commit();
      return clone(updated);
    }

    if (input.stage === 'In Progress' || input.stage === 'Completed' || input.stage === 'Billed') {
      throw new BusinessRuleError(
        'JOB_APPROVAL_REQUIRED',
        'A new job order cannot start past Approved. Create it in Requested, Assessment, Quoted, or Approved.'
      );
    }

    const created: JobOrder = { ...input, id: createId('j'), createdAt: now, updatedAt: now };
    this.state.jobOrders = [created, ...this.state.jobOrders];
    const unit = this.state.units.find((u) => u.id === created.unitId);
    this.pushActivity(
      'jobOrder',
      created.id,
      'status_change',
      `Created job order "${created.title}" in ${created.stage}.`,
      userId
    );
    this.pushActivity(
      'unit',
      created.unitId,
      'note',
      `New ${created.category} job order opened: "${created.title}".`,
      userId
    );
    this.pushAuditLog({
      userId,
      action: 'create',
      entityType: 'jobOrder',
      entityId: created.id,
      entityLabel: created.title,
      summary: `Created ${created.category} job order "${created.title}" in ${created.stage}.`,
      details: `Unit ${unit?.code ?? created.unitId} · Estimate ${formatPHP(created.estimate)}`,
    });
    this.commit();
    return clone(created);
  }

  async moveJobOrderStage(orderId: string, targetStage: JobStage, userId: string): Promise<void> {
    const order = this.state.jobOrders.find((j) => j.id === orderId);
    if (!order) throw new Error('Job order not found.');
    if (order.stage === targetStage) return;

    // Rule 4: enforce approval gate (including Cancelled)
    assertJobOrderTransition(order, targetStage);

    const prevStage = order.stage;
    const now = new Date().toISOString();
    order.stage = targetStage;
    order.updatedAt = now;
    const unit = this.state.units.find((u) => u.id === order.unitId);

    // Rule 7: log stage change
    this.pushActivity(
      'jobOrder',
      order.id,
      'status_change',
      `Stage changed from ${prevStage} to ${targetStage}.`,
      userId
    );
    this.pushActivity(
      'unit',
      order.unitId,
      'status_change',
      `Job order "${order.title}" moved from ${prevStage} to ${targetStage}.`,
      userId
    );
    this.pushAuditLog({
      userId,
      action: 'stage_change',
      entityType: 'jobOrder',
      entityId: order.id,
      entityLabel: order.title,
      summary: `Moved job order stage from ${prevStage} to ${targetStage}.`,
      details: `Unit ${unit?.code ?? order.unitId} · Assignee: ${order.assignee}`,
    });

    this.commit();
  }

  async deleteJobOrder(id: string, userId?: string): Promise<void> {
    const existingOrder = this.state.jobOrders.find((j) => j.id === id);
    this.state.jobOrders = this.state.jobOrders.filter((j) => j.id !== id);
    this.pushAuditLog({
      userId,
      action: 'delete',
      entityType: 'jobOrder',
      entityId: id,
      entityLabel: existingOrder?.title ?? id,
      summary: `Deleted job order "${existingOrder?.title ?? id}".`,
    });
    this.commit();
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
    const created = this.pushActivity(entry.relatedType, entry.relatedId, entry.kind, entry.text.trim(), userId);
    const label =
      entry.relatedType === 'unit'
        ? this.state.units.find((u) => u.id === entry.relatedId)?.code ?? entry.relatedId
        : entry.relatedType === 'contact'
        ? this.state.contacts.find((c) => c.id === entry.relatedId)?.name ?? entry.relatedId
        : entry.relatedType === 'jobOrder'
        ? this.state.jobOrders.find((j) => j.id === entry.relatedId)?.title ?? entry.relatedId
        : `${entry.relatedType} ${entry.relatedId}`;
    this.pushAuditLog({
      userId,
      action: 'note_logged',
      entityType: entry.relatedType,
      entityId: entry.relatedId,
      entityLabel: label,
      summary: `Logged ${entry.kind.replace('_', ' ')} on ${entry.relatedType} (${label}).`,
      details: entry.text.trim(),
    });
    this.commit();
    return clone(created);
  }
}
