import {
  Activity,
  ActivityKind,
  ActivityRelatedType,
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
import { addDaysISO, createId } from '../utils/format';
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
import { CloseLeaseInput, CrmRepository } from './repository';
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

  constructor() {
    this.state = this.readFromStorage();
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
          return parsed as CrmSnapshot;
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
      this.commit();
      return clone(updated);
    }
    const created: Contact = { ...input, id: createId('c'), createdAt: now, updatedAt: now };
    this.state.contacts = [created, ...this.state.contacts];
    this.pushActivity('contact', created.id, 'note', `Created contact ${created.name}.`, userId);
    this.commit();
    return clone(created);
  }

  async deleteContact(id: string): Promise<void> {
    this.state.contacts = this.state.contacts.filter((c) => c.id !== id);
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
      } else {
        this.pushActivity('unit', updated.id, 'note', `Updated unit ${updated.code}.`, userId);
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
    this.commit();
    return clone(created);
  }

  async deleteUnit(id: string): Promise<void> {
    this.state.units = this.state.units.filter((u) => u.id !== id);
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

    this.commit();
    return clone(newLease);
  }

  async deleteDeal(id: string): Promise<void> {
    const deal = this.state.deals.find((d) => d.id === id);
    if (deal && deal.stage === 'Reserved') {
      const unit = this.state.units.find((u) => u.id === deal.unitId);
      if (unit && unit.status === 'reserved') {
        unit.status = 'listed';
        unit.updatedAt = new Date().toISOString();
      }
    }
    this.state.deals = this.state.deals.filter((d) => d.id !== id);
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

    this.commit();
  }

  async deleteLease(id: string): Promise<void> {
    this.state.leases = this.state.leases.filter((l) => l.id !== id);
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
      } else {
        this.pushActivity('jobOrder', updated.id, 'note', `Updated job order "${updated.title}".`, userId);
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

    this.commit();
  }

  async deleteJobOrder(id: string): Promise<void> {
    this.state.jobOrders = this.state.jobOrders.filter((j) => j.id !== id);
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
    this.commit();
    return clone(created);
  }
}
