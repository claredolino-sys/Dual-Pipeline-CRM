import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  handleFirestoreError,
  OperationType,
  requireDb,
} from '../firebase/config';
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
  TeamMember,
  Unit,
  UserRole,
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

const COLLECTION_LIMIT = 200;

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as Partial<T>;
}

export async function ensureUserProfile(firebaseUser: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}): Promise<AppUser> {
  const userRef = doc(requireDb(), 'users', firebaseUser.uid);
  const path = `users/${firebaseUser.uid}`;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data() as {
        uid: string;
        displayName: string;
        email: string;
        role: UserRole;
        photoURL?: string;
      };
      return {
        uid: data.uid,
        displayName: data.displayName,
        email: data.email,
        role: data.role,
        photoURL: data.photoURL,
      };
    }

    const email = (firebaseUser.email ?? '').toLowerCase();
    const now = new Date().toISOString();
    const displayName = (firebaseUser.displayName ?? email.split('@')[0] ?? 'Member').slice(0, 120);
    const baseProfile = stripUndefined({
      uid: firebaseUser.uid,
      displayName,
      email,
      photoURL: firebaseUser.photoURL ?? undefined,
      createdAt: now,
      updatedAt: now,
    });

    let initialRole: UserRole = 'agent';
    if (firebaseUser.emailVerified) {
      try {
        await setDoc(userRef, { ...baseProfile, role: 'admin' });
        initialRole = 'admin';
      } catch {
        // Server security rules allow 'admin' creation only for the bootstrapped admin;
        // all other verified accounts receive the least-privilege 'agent' role.
        await setDoc(userRef, { ...baseProfile, role: 'agent' });
      }
    } else {
      await setDoc(userRef, { ...baseProfile, role: 'agent' });
    }

    return {
      uid: firebaseUser.uid,
      displayName,
      email,
      role: initialRole,
      photoURL: firebaseUser.photoURL ?? undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export class FirestoreRepository implements CrmRepository {
  readonly mode = 'firebase' as const;
  private _teamMembers: TeamMember[];
  private role: UserRole;
  private actor: AppUser;
  private cache: CrmSnapshot = {
    contacts: [],
    units: [],
    deals: [],
    leases: [],
    jobOrders: [],
    activities: [],
    auditLogs: [],
  };
  private listeners = new Set<(snapshot: CrmSnapshot) => void>();

  constructor(currentUser: AppUser) {
    this.actor = currentUser;
    this.role = currentUser.role;
    this._teamMembers = [
      {
        id: currentUser.uid,
        name: currentUser.displayName,
        role: currentUser.role,
        email: currentUser.email,
      },
      ...DEMO_TEAM.filter((m) => m.id !== currentUser.uid),
    ];
  }

  setActor(actor: AppUser): void {
    this.actor = actor;
    this.role = actor.role;
  }

  get teamMembers(): TeamMember[] {
    return this._teamMembers;
  }

  private emit(): void {
    const snap: CrmSnapshot = {
      contacts: [...this.cache.contacts],
      units: [...this.cache.units],
      deals: [...this.cache.deals],
      leases: [...this.cache.leases],
      jobOrders: [...this.cache.jobOrders],
      activities: [...this.cache.activities],
      auditLogs: [...this.cache.auditLogs],
    };
    this.listeners.forEach((fn) => fn(snap));
  }

  private async fetchCollection<T>(name: string, orderByDescField?: string): Promise<T[]> {
    try {
      const col = collection(requireDb(), name);
      const q = orderByDescField
        ? query(col, orderBy(orderByDescField, 'desc'), limit(COLLECTION_LIMIT))
        : query(col, limit(COLLECTION_LIMIT));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ ...(d.data() as T) }));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, name);
    }
  }

  async loadAll(): Promise<CrmSnapshot> {
    const canSeeProperty = this.role === 'admin' || this.role === 'agent';
    const isAdminUser = this.role === 'admin';
    const [units, jobOrders, activities, contacts, deals, leases, auditLogs] = await Promise.all([
      this.fetchCollection<Unit>('units'),
      this.fetchCollection<JobOrder>('jobOrders'),
      this.fetchCollection<Activity>('activities'),
      canSeeProperty ? this.fetchCollection<Contact>('contacts') : Promise.resolve([]),
      canSeeProperty ? this.fetchCollection<Deal>('deals') : Promise.resolve([]),
      canSeeProperty ? this.fetchCollection<Lease>('leases') : Promise.resolve([]),
      isAdminUser ? this.fetchCollection<AuditLog>('auditLogs', 'createdAt') : Promise.resolve([]),
    ]);

    this.cache = { contacts, units, deals, leases, jobOrders, activities, auditLogs };
    this.emit();
    return this.cache;
  }

  subscribe(listener: (snapshot: CrmSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async seedLiveWorkspace(userId: string): Promise<void> {
    const seed = buildSeedData();
    const batch = writeBatch(requireDb());
    seed.contacts.forEach((c) => {
      batch.set(doc(requireDb(), 'contacts', c.id), stripUndefined({ ...c }));
    });
    seed.units.forEach((u) => {
      batch.set(doc(requireDb(), 'units', u.id), stripUndefined({ ...u }));
    });
    seed.deals.forEach((d) => {
      batch.set(doc(requireDb(), 'deals', d.id), stripUndefined({ ...d }));
    });
    seed.leases.forEach((l) => {
      batch.set(doc(requireDb(), 'leases', l.id), stripUndefined({ ...l }));
    });
    seed.jobOrders.forEach((j) => {
      batch.set(doc(requireDb(), 'jobOrders', j.id), stripUndefined({ ...j }));
    });
    seed.activities.forEach((a) => {
      batch.set(doc(requireDb(), 'activities', a.id), stripUndefined({ ...a, userId }));
    });
    seed.auditLogs.forEach((aud) => {
      batch.set(
        doc(requireDb(), 'auditLogs', aud.id),
        stripUndefined({
          ...aud,
          actorId: userId,
          actorName: this.actor.displayName.slice(0, 120),
          actorEmail: this.actor.email,
          actorRole: this.actor.role,
        })
      );
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'batch-seed');
    }
    await this.writeAuditLog({
      action: 'seed',
      entityType: 'system',
      entityId: 'workspace',
      entityLabel: 'Laya Estates Metro Manila',
      summary: 'Seeded sample Metro Manila dataset into Cloud Firestore.',
    });
    await this.loadAll();
  }

  private async writeAuditLog(params: {
    action: AuditAction;
    entityType: AuditEntityType;
    entityId: string;
    entityLabel: string;
    summary: string;
    details?: string;
    actor?: AppUser;
  }): Promise<void> {
    const actor = params.actor ?? this.actor;
    const entry: AuditLog = {
      id: createId('aud'),
      actorId: actor.uid,
      actorName: (actor.displayName || actor.email || 'Member').slice(0, 120),
      actorEmail: actor.email ? actor.email.slice(0, 160) : undefined,
      actorRole: actor.role,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      entityLabel: (params.entityLabel || params.entityId).slice(0, 160),
      summary: params.summary.slice(0, 500),
      details: params.details ? params.details.slice(0, 1000) : undefined,
      createdAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(requireDb(), 'auditLogs', entry.id), stripUndefined({ ...entry }));
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `auditLogs/${entry.id}`);
    }
    this.cache.auditLogs = [entry, ...this.cache.auditLogs];
  }

  async recordAudit(entry: RecordAuditInput): Promise<void> {
    await this.writeAuditLog(entry);
    this.emit();
  }

  private async logActivity(
    relatedType: ActivityRelatedType,
    relatedId: string,
    kind: ActivityKind,
    text: string,
    userId: string
  ): Promise<Activity> {
    const entry: Activity = {
      id: createId('a'),
      relatedType,
      relatedId,
      kind,
      text: text.slice(0, 1000),
      userId,
      createdAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(requireDb(), 'activities', entry.id), entry);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `activities/${entry.id}`);
    }
    this.cache.activities = [entry, ...this.cache.activities];
    return entry;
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
    const created = await this.logActivity(
      entry.relatedType,
      entry.relatedId,
      entry.kind,
      entry.text.trim(),
      userId
    );
    const label =
      entry.relatedType === 'unit'
        ? this.cache.units.find((u) => u.id === entry.relatedId)?.code ?? entry.relatedId
        : entry.relatedType === 'contact'
        ? this.cache.contacts.find((c) => c.id === entry.relatedId)?.name ?? entry.relatedId
        : entry.relatedType === 'jobOrder'
        ? this.cache.jobOrders.find((j) => j.id === entry.relatedId)?.title ?? entry.relatedId
        : `${entry.relatedType} ${entry.relatedId}`;
    await this.writeAuditLog({
      action: 'note_logged',
      entityType: entry.relatedType,
      entityId: entry.relatedId,
      entityLabel: label,
      summary: `Logged ${entry.kind.replace('_', ' ')} on ${entry.relatedType} (${label}).`,
      details: entry.text.trim(),
    });
    this.emit();
    return created;
  }

  // Contacts
  async saveContact(input: Omit<Contact, 'id'> & { id?: string }, userId: string): Promise<Contact> {
    const now = new Date().toISOString();
    const id = input.id ?? createId('c');
    const path = `contacts/${id}`;
    try {
      if (input.id) {
        const ownedUnits = this.cache.units.filter((u) => u.ownerId === id && u.ownerName !== input.name);
        const batch = writeBatch(requireDb());
        batch.update(
          doc(requireDb(), 'contacts', id),
          stripUndefined({
            name: input.name,
            phone: input.phone,
            email: input.email,
            types: input.types,
            notes: input.notes,
            updatedAt: now,
          })
        );
        ownedUnits.forEach((u) => {
          batch.update(doc(requireDb(), 'units', u.id), { ownerName: input.name, updatedAt: now });
        });
        await batch.commit();

        const updated: Contact = { ...input, id, updatedAt: now };
        this.cache.contacts = this.cache.contacts.map((c) => (c.id === id ? updated : c));
        ownedUnits.forEach((u) => {
          u.ownerName = input.name;
          u.updatedAt = now;
        });
        await this.logActivity('contact', id, 'note', `Updated contact details for ${updated.name}.`, userId);
        await this.writeAuditLog({
          action: 'update',
          entityType: 'contact',
          entityId: id,
          entityLabel: updated.name,
          summary: `Updated contact ${updated.name}.`,
          details: `Roles: ${updated.types.join(', ')} · ${updated.email}`,
        });
        this.emit();
        return updated;
      }
      const created: Contact = { ...input, id, createdAt: now, updatedAt: now };
      await setDoc(doc(requireDb(), 'contacts', id), stripUndefined({ ...created }));
      this.cache.contacts = [created, ...this.cache.contacts];
      await this.logActivity('contact', id, 'note', `Created contact ${created.name}.`, userId);
      await this.writeAuditLog({
        action: 'create',
        entityType: 'contact',
        entityId: id,
        entityLabel: created.name,
        summary: `Created contact ${created.name}.`,
        details: `Roles: ${created.types.join(', ')} · ${created.email}`,
      });
      this.emit();
      return created;
    } catch (error) {
      handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  }

  async deleteContact(id: string): Promise<void> {
    const existingContact = this.cache.contacts.find((c) => c.id === id);
    try {
      await deleteDoc(doc(requireDb(), 'contacts', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `contacts/${id}`);
    }
    this.cache.contacts = this.cache.contacts.filter((c) => c.id !== id);
    await this.writeAuditLog({
      action: 'delete',
      entityType: 'contact',
      entityId: id,
      entityLabel: existingContact?.name ?? id,
      summary: `Deleted contact ${existingContact?.name ?? id}.`,
    });
    this.emit();
  }

  // Units
  async saveUnit(input: Omit<Unit, 'id'> & { id?: string }, userId: string): Promise<Unit> {
    const now = new Date().toISOString();
    const id = input.id ?? createId('u');
    const path = `units/${id}`;
    const resolvedOwnerName =
      input.ownerName ?? this.cache.contacts.find((c) => c.id === input.ownerId)?.name;
    try {
      if (input.id) {
        const prev = this.cache.units.find((u) => u.id === id);
        if (this.role === 'service_coordinator') {
          await updateDoc(doc(requireDb(), 'units', id), { status: input.status, updatedAt: now });
        } else {
          await updateDoc(
            doc(requireDb(), 'units', id),
            stripUndefined({
              code: input.code,
              building: input.building,
              city: input.city,
              type: input.type,
              sizeSqm: input.sizeSqm,
              furnishing: input.furnishing,
              ownerId: input.ownerId,
              ownerName: resolvedOwnerName ?? prev?.ownerName,
              listingType: input.listingType,
              price: input.price,
              status: input.status,
              updatedAt: now,
            })
          );
        }
        const updated: Unit = {
          ...prev,
          ...input,
          id,
          ownerName: resolvedOwnerName ?? prev?.ownerName,
          updatedAt: now,
        };
        this.cache.units = this.cache.units.map((u) => (u.id === id ? updated : u));
        if (prev && prev.status !== updated.status) {
          await this.logActivity(
            'unit',
            id,
            'status_change',
            `Unit ${updated.code} status changed from ${prev.status} to ${updated.status}.`,
            userId
          );
          await this.writeAuditLog({
            action: 'status_change',
            entityType: 'unit',
            entityId: id,
            entityLabel: updated.code,
            summary: `Changed unit ${updated.code} status from ${prev.status} to ${updated.status}.`,
            details: `${updated.building} (${updated.city}) · ${formatPHP(updated.price)}`,
          });
        } else {
          await this.writeAuditLog({
            action: 'update',
            entityType: 'unit',
            entityId: id,
            entityLabel: updated.code,
            summary: `Updated unit ${updated.code}.`,
            details: `${updated.building} · ${updated.city} · ${formatPHP(updated.price)}`,
          });
        }
        this.emit();
        return updated;
      }
      const created: Unit = {
        ...input,
        id,
        ownerName: resolvedOwnerName,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(doc(requireDb(), 'units', id), stripUndefined({ ...created }));
      this.cache.units = [created, ...this.cache.units];
      await this.logActivity('unit', id, 'note', `Added unit ${created.code} (${created.building}).`, userId);
      await this.writeAuditLog({
        action: 'create',
        entityType: 'unit',
        entityId: id,
        entityLabel: created.code,
        summary: `Created unit ${created.code} in ${created.building}.`,
        details: `${created.city} · ${created.listingType} · ${formatPHP(created.price)} (${created.status})`,
      });
      this.emit();
      return created;
    } catch (error) {
      handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  }

  async deleteUnit(id: string): Promise<void> {
    const existingUnit = this.cache.units.find((u) => u.id === id);
    try {
      await deleteDoc(doc(requireDb(), 'units', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `units/${id}`);
    }
    this.cache.units = this.cache.units.filter((u) => u.id !== id);
    await this.writeAuditLog({
      action: 'delete',
      entityType: 'unit',
      entityId: id,
      entityLabel: existingUnit?.code ?? id,
      summary: `Deleted unit ${existingUnit?.code ?? id}.`,
    });
    this.emit();
  }

  // Deals
  async saveDeal(
    input: Omit<Deal, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
    userId: string
  ): Promise<Deal> {
    const now = new Date().toISOString();
    const id = input.id ?? createId('d');
    const nextUnit = this.cache.units.find((u) => u.id === input.unitId);

    if (input.id) {
      const prev = this.cache.deals.find((d) => d.id === input.id);
      if (!prev) throw new Error('Deal not found.');
      const unitChanged = prev.unitId !== input.unitId;

      if (unitChanged && prev.stage === 'Reserved' && input.stage === 'Reserved') {
        const candidate: Deal = { ...prev, ...input, id, stage: 'Reserved', updatedAt: now };
        assertCanReserveUnit(candidate, this.cache.deals, nextUnit);
        const prevUnit = this.cache.units.find((u) => u.id === prev.unitId);
        try {
          const batch = writeBatch(requireDb());
          if (prevUnit && prevUnit.status === 'reserved') {
            batch.update(doc(requireDb(), 'units', prevUnit.id), { status: 'listed', updatedAt: now });
          }
          if (nextUnit) {
            batch.update(doc(requireDb(), 'units', nextUnit.id), { status: 'reserved', updatedAt: now });
          }
          batch.update(
            doc(requireDb(), 'deals', id),
            stripUndefined({
              contactId: input.contactId,
              unitId: input.unitId,
              agentId: input.agentId,
              type: input.type,
              value: input.value,
              source: input.source,
              nextFollowUp: input.nextFollowUp,
              renewalForLeaseId: input.renewalForLeaseId,
              updatedAt: now,
            })
          );
          await batch.commit();
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `deals/${id}`);
        }
        if (prevUnit && prevUnit.status === 'reserved') {
          prevUnit.status = 'listed';
          await this.logActivity(
            'unit',
            prevUnit.id,
            'status_change',
            `Reservation released after Deal ${id} reassigned to ${nextUnit?.code ?? input.unitId}.`,
            userId
          );
        }
        if (nextUnit) {
          nextUnit.status = 'reserved';
          await this.logActivity(
            'unit',
            nextUnit.id,
            'status_change',
            `Unit ${nextUnit.code} set to reserved by Deal ${id}.`,
            userId
          );
        }
        const updated: Deal = { ...prev, ...input, id, updatedAt: now };
        this.cache.deals = this.cache.deals.map((d) => (d.id === id ? updated : d));
        this.emit();
        return updated;
      }

      if (prev.stage !== input.stage) {
        const candidate: Deal = { ...prev, ...input, id, stage: prev.stage, updatedAt: now };
        if (input.stage === 'Reserved') {
          assertCanReserveUnit(candidate, this.cache.deals, nextUnit);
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
          assertCanCloseSaleDeal(candidate, this.cache.deals, nextUnit);
        }
        const oldUnitId = prev.unitId;
        this.cache.deals = this.cache.deals.map((d) => (d.id === id ? candidate : d));
        if (unitChanged && prev.stage === 'Reserved') {
          const prevUnit = this.cache.units.find((u) => u.id === oldUnitId);
          if (prevUnit && prevUnit.status === 'reserved') {
            await updateDoc(doc(requireDb(), 'units', prevUnit.id), { status: 'listed', updatedAt: now });
            prevUnit.status = 'listed';
          }
        }
        await this.moveDealStage(id, input.stage, userId, { lostReason: input.lostReason });
        return { ...this.cache.deals.find((d) => d.id === id)! };
      }

      const updatedFields = stripUndefined({
        contactId: input.contactId,
        unitId: input.unitId,
        agentId: input.agentId,
        type: input.type,
        value: input.value,
        source: input.source,
        nextFollowUp: input.nextFollowUp,
        renewalForLeaseId: input.renewalForLeaseId,
        updatedAt: now,
      });
      try {
        await updateDoc(doc(requireDb(), 'deals', id), updatedFields);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `deals/${id}`);
      }
      const updated = { ...prev, ...input, id, updatedAt: now };
      this.cache.deals = this.cache.deals.map((d) => (d.id === id ? updated : d));
      const contactName =
        this.cache.contacts.find((c) => c.id === updated.contactId)?.name ?? updated.contactId;
      await this.writeAuditLog({
        action: 'update',
        entityType: 'deal',
        entityId: id,
        entityLabel: `${nextUnit?.code ?? updated.unitId} · ${contactName}`,
        summary: `Updated deal details (${updated.type} in ${updated.stage}).`,
        details: `Value: ${formatPHP(updated.value)} · Follow-up: ${updated.nextFollowUp}`,
      });
      this.emit();
      return updated;
    }

    const tempDeal: Deal = {
      ...input,
      id,
      createdAt: input.createdAt ?? now,
      updatedAt: now,
    };

    if (tempDeal.stage === 'Reserved') {
      assertCanReserveUnit(tempDeal, this.cache.deals, nextUnit);
    }
    if (tempDeal.stage === 'Lost') {
      tempDeal.lostReason = assertLostReason(tempDeal.lostReason);
    }
    if (tempDeal.stage === 'Closed' && tempDeal.type === 'lease') {
      throw new BusinessRuleError(
        'LEASE_FORM_REQUIRED',
        'Create the deal before Closing, then close it to capture the lease agreement.'
      );
    }
    if (tempDeal.stage === 'Closed' && tempDeal.type === 'sale') {
      assertCanCloseSaleDeal(tempDeal, this.cache.deals, nextUnit);
    }

    try {
      const batch = writeBatch(requireDb());
      batch.set(doc(requireDb(), 'deals', id), stripUndefined({ ...tempDeal }));
      if (tempDeal.stage === 'Reserved' && nextUnit) {
        batch.update(doc(requireDb(), 'units', nextUnit.id), { status: 'reserved', updatedAt: now });
      }
      if (tempDeal.stage === 'Closed' && tempDeal.type === 'sale' && nextUnit) {
        batch.update(doc(requireDb(), 'units', nextUnit.id), { status: 'sold', updatedAt: now });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `deals/${id}`);
    }

    this.cache.deals = [tempDeal, ...this.cache.deals];
    if (tempDeal.stage === 'Reserved' && nextUnit) nextUnit.status = 'reserved';
    if (tempDeal.stage === 'Closed' && tempDeal.type === 'sale' && nextUnit) nextUnit.status = 'sold';

    await this.logActivity(
      'deal',
      id,
      'status_change',
      `Created ${tempDeal.type} deal in ${tempDeal.stage} for ${nextUnit?.code ?? tempDeal.unitId}.`,
      userId
    );
    const contactName =
      this.cache.contacts.find((c) => c.id === tempDeal.contactId)?.name ?? tempDeal.contactId;
    await this.writeAuditLog({
      action: 'create',
      entityType: 'deal',
      entityId: id,
      entityLabel: `${nextUnit?.code ?? tempDeal.unitId} · ${contactName}`,
      summary: `Created ${tempDeal.type} deal in ${tempDeal.stage} for ${nextUnit?.code ?? tempDeal.unitId}.`,
      details: `Value: ${formatPHP(tempDeal.value)} · Source: ${tempDeal.source}`,
    });
    this.emit();
    return tempDeal;
  }

  async moveDealStage(
    dealId: string,
    targetStage: DealStage,
    userId: string,
    options?: { lostReason?: string }
  ): Promise<void> {
    const deal = this.cache.deals.find((d) => d.id === dealId);
    if (!deal || deal.stage === targetStage) return;
    const unit = this.cache.units.find((u) => u.id === deal.unitId);
    const prevStage = deal.stage;
    const now = new Date().toISOString();

    if (deal.type === 'lease' && targetStage === 'Closed') {
      throw new BusinessRuleError(
        'LEASE_FORM_REQUIRED',
        'Closing a lease deal requires completing the lease agreement form.'
      );
    }
    if (deal.type === 'sale' && targetStage === 'Closed') {
      assertCanCloseSaleDeal(deal, this.cache.deals, unit);
    }
    if (targetStage === 'Reserved') {
      assertCanReserveUnit(deal, this.cache.deals, unit);
    }

    const dealUpdate: Record<string, unknown> = { stage: targetStage, updatedAt: now };
    let unitNextStatus: Unit['status'] | null = null;

    if (targetStage === 'Lost') {
      const reason = assertLostReason(options?.lostReason);
      dealUpdate.lostReason = reason;
      deal.lostReason = reason;
      if (prevStage === 'Reserved' && unit && unit.status === 'reserved') {
        unitNextStatus = 'listed';
      }
    } else {
      if (prevStage === 'Lost') {
        dealUpdate.lostReason = deleteField();
        delete deal.lostReason;
      }
      if (prevStage === 'Reserved' && targetStage !== 'Closed' && unit && unit.status === 'reserved') {
        unitNextStatus = 'listed';
      }
    }

    if (targetStage === 'Reserved') unitNextStatus = 'reserved';
    if (targetStage === 'Closed' && deal.type === 'sale') {
      dealUpdate.closedAt = now;
      deal.closedAt = now;
      unitNextStatus = 'sold';
    }

    try {
      const batch = writeBatch(requireDb());
      batch.update(doc(requireDb(), 'deals', dealId), dealUpdate);
      if (unit && unitNextStatus) {
        batch.update(doc(requireDb(), 'units', unit.id), { status: unitNextStatus, updatedAt: now });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `deals/${dealId}`);
    }

    deal.stage = targetStage;
    deal.updatedAt = now;
    if (unit && unitNextStatus) {
      unit.status = unitNextStatus;
      unit.updatedAt = now;
      await this.logActivity(
        'unit',
        unit.id,
        'status_change',
        `Unit ${unit.code} status updated to ${unitNextStatus} (Deal ${deal.id}).`,
        userId
      );
    }
    const reasonSuffix = targetStage === 'Lost' && deal.lostReason ? ` Reason: ${deal.lostReason}` : '';
    await this.logActivity(
      'deal',
      deal.id,
      'status_change',
      `Stage changed from ${prevStage} to ${targetStage}.${reasonSuffix}`,
      userId
    );
    const contactName =
      this.cache.contacts.find((c) => c.id === deal.contactId)?.name ?? deal.contactId;
    await this.writeAuditLog({
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contactName}`,
      summary: `Moved deal from ${prevStage} to ${targetStage}.`,
      details: `${formatPHP(deal.value)}${reasonSuffix ? ` ·${reasonSuffix}` : ''}`,
    });
    this.emit();
  }

  async closeLeaseDeal(dealId: string, leaseInput: CloseLeaseInput, userId: string): Promise<Lease> {
    const deal = this.cache.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    const unit = this.cache.units.find((u) => u.id === deal.unitId);

    assertValidLeaseInput(leaseInput);
    assertCanCloseLeaseDeal(deal, this.cache.deals, unit);

    const now = new Date().toISOString();
    const prevStage = deal.stage;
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

    try {
      const batch = writeBatch(requireDb());
      batch.set(doc(requireDb(), 'leases', newLease.id), stripUndefined({ ...newLease }));
      batch.update(doc(requireDb(), 'deals', dealId), {
        stage: 'Closed',
        value: leaseInput.monthlyRent,
        closedAt: now,
        updatedAt: now,
      });
      batch.update(doc(requireDb(), 'units', unit!.id), { status: 'leased', updatedAt: now });
      if (deal.renewalForLeaseId) {
        const prevLease = this.cache.leases.find((l) => l.id === deal.renewalForLeaseId);
        if (prevLease && prevLease.status === 'active') {
          batch.update(doc(requireDb(), 'leases', prevLease.id), { status: 'renewed', updatedAt: now });
          prevLease.status = 'renewed';
        }
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `deals/${dealId}`);
    }

    this.cache.leases = [newLease, ...this.cache.leases];
    deal.stage = 'Closed';
    deal.value = leaseInput.monthlyRent;
    deal.closedAt = now;
    unit!.status = 'leased';

    await this.logActivity(
      'deal',
      deal.id,
      'status_change',
      `Stage changed from ${prevStage} to Closed. Lease ${newLease.id} created and unit ${unit!.code} set to leased.`,
      userId
    );
    await this.logActivity(
      'unit',
      unit!.id,
      'status_change',
      `Unit ${unit!.code} set to leased (Lease ${newLease.id}).`,
      userId
    );
    const contactName =
      this.cache.contacts.find((c) => c.id === deal.contactId)?.name ?? deal.contactId;
    await this.writeAuditLog({
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit!.code} · ${contactName}`,
      summary: `Closed lease deal from ${prevStage}; created Lease ${newLease.id} and leased ${unit!.code}.`,
      details: `Rent ${formatPHP(newLease.monthlyRent)}/mo · Term ${newLease.startDate} to ${newLease.endDate}`,
    });
    this.emit();
    return newLease;
  }

  async deleteDeal(id: string): Promise<void> {
    const deal = this.cache.deals.find((d) => d.id === id);
    const unit = deal ? this.cache.units.find((u) => u.id === deal.unitId) : undefined;
    const now = new Date().toISOString();
    try {
      const batch = writeBatch(requireDb());
      batch.delete(doc(requireDb(), 'deals', id));
      if (deal && deal.stage === 'Reserved') {
        if (unit && unit.status === 'reserved') {
          batch.update(doc(requireDb(), 'units', unit.id), { status: 'listed', updatedAt: now });
          unit.status = 'listed';
        }
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `deals/${id}`);
    }
    this.cache.deals = this.cache.deals.filter((d) => d.id !== id);
    await this.writeAuditLog({
      action: 'delete',
      entityType: 'deal',
      entityId: id,
      entityLabel: unit?.code ? `${unit.code} · ${id}` : id,
      summary: `Deleted deal ${id}.`,
    });
    this.emit();
  }

  // Leases
  async saveLease(input: Omit<Lease, 'id'> & { id?: string }, userId: string): Promise<Lease> {
    assertValidLeaseInput(input);
    const now = new Date().toISOString();
    const id = input.id ?? createId('l');
    const unit = this.cache.units.find((u) => u.id === input.unitId);
    try {
      if (input.id) {
        const prev = this.cache.leases.find((l) => l.id === id);
        const batch = writeBatch(requireDb());
        batch.update(
          doc(requireDb(), 'leases', id),
          stripUndefined({
            unitId: input.unitId,
            tenantId: input.tenantId,
            startDate: input.startDate,
            endDate: input.endDate,
            monthlyRent: input.monthlyRent,
            deposit: input.deposit,
            paymentDay: input.paymentDay,
            status: input.status,
            updatedAt: now,
          })
        );
        let unitStatusChangedTo: Unit['status'] | null = null;
        if (input.status === 'active' && unit) {
          batch.update(doc(requireDb(), 'units', unit.id), { status: 'leased', updatedAt: now });
          if (unit.status !== 'leased') unitStatusChangedTo = 'leased';
        } else if (prev?.status === 'active' && input.status === 'ended' && unit) {
          const anotherActive = this.cache.leases.find(
            (l) => l.id !== id && l.unitId === unit.id && l.status === 'active'
          );
          if (!anotherActive) {
            batch.update(doc(requireDb(), 'units', unit.id), { status: 'vacant', updatedAt: now });
            unitStatusChangedTo = 'vacant';
          }
        }
        await batch.commit();

        const updated: Lease = { ...input, id, updatedAt: now };
        this.cache.leases = this.cache.leases.map((l) => (l.id === id ? updated : l));
        if (prev && prev.status !== updated.status) {
          await this.logActivity(
            'lease',
            id,
            'status_change',
            `Lease status changed from ${prev.status} to ${updated.status}.`,
            userId
          );
        }
        if (unit && unitStatusChangedTo) {
          unit.status = unitStatusChangedTo;
          await this.logActivity(
            'unit',
            unit.id,
            'status_change',
            `Unit ${unit.code} status updated to ${unitStatusChangedTo} (Lease ${id}).`,
            userId
          );
        }
        const tenantName =
          this.cache.contacts.find((c) => c.id === updated.tenantId)?.name ?? updated.tenantId;
        await this.writeAuditLog({
          action: prev && prev.status !== updated.status ? 'status_change' : 'update',
          entityType: 'lease',
          entityId: id,
          entityLabel: `${unit?.code ?? updated.unitId} · ${tenantName}`,
          summary:
            prev && prev.status !== updated.status
              ? `Changed lease status from ${prev.status} to ${updated.status}.`
              : `Updated lease terms for ${unit?.code ?? updated.unitId}.`,
          details: `${formatPHP(updated.monthlyRent)}/mo · ${updated.startDate} to ${updated.endDate}`,
        });
        this.emit();
        return updated;
      }

      const created: Lease = { ...input, id, createdAt: now, updatedAt: now };
      const batch = writeBatch(requireDb());
      batch.set(doc(requireDb(), 'leases', id), stripUndefined({ ...created }));
      if (created.status === 'active' && unit) {
        batch.update(doc(requireDb(), 'units', unit.id), { status: 'leased', updatedAt: now });
      }
      await batch.commit();
      this.cache.leases = [created, ...this.cache.leases];
      if (created.status === 'active' && unit) unit.status = 'leased';
      await this.logActivity('lease', id, 'status_change', `Lease created for ${unit?.code ?? created.unitId}.`, userId);
      const tenantName =
        this.cache.contacts.find((c) => c.id === created.tenantId)?.name ?? created.tenantId;
      await this.writeAuditLog({
        action: 'create',
        entityType: 'lease',
        entityId: id,
        entityLabel: `${unit?.code ?? created.unitId} · ${tenantName}`,
        summary: `Created ${created.status} lease for ${unit?.code ?? created.unitId}.`,
        details: `${formatPHP(created.monthlyRent)}/mo · ${created.startDate} to ${created.endDate}`,
      });
      this.emit();
      return created;
    } catch (error) {
      handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, `leases/${id}`);
    }
  }

  async createRenewalFollowUp(leaseId: string, agentId: string, userId: string): Promise<Deal> {
    const lease = this.cache.leases.find((l) => l.id === leaseId);
    if (!lease) throw new Error('Lease not found.');
    assertCanCreateRenewal(lease, this.cache.deals);
    const unit = this.cache.units.find((u) => u.id === lease.unitId);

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
    try {
      await setDoc(doc(requireDb(), 'deals', renewalDeal.id), stripUndefined({ ...renewalDeal }));
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `deals/${renewalDeal.id}`);
    }
    this.cache.deals = [renewalDeal, ...this.cache.deals];
    await this.logActivity(
      'lease',
      lease.id,
      'status_change',
      `Created renewal follow-up deal (${renewalDeal.id}).`,
      userId
    );
    const tenantName =
      this.cache.contacts.find((c) => c.id === lease.tenantId)?.name ?? lease.tenantId;
    await this.writeAuditLog({
      action: 'renewal_created',
      entityType: 'lease',
      entityId: lease.id,
      entityLabel: `${unit?.code ?? lease.unitId} · ${tenantName}`,
      summary: `Created renewal follow-up deal (${renewalDeal.id}) for ${unit?.code ?? lease.unitId}.`,
      details: `Follow-up scheduled for ${renewalDeal.nextFollowUp} · ${formatPHP(renewalDeal.value)}/mo`,
    });
    this.emit();
    return renewalDeal;
  }

  async endLeaseWithoutRenewal(leaseId: string, relist: boolean, userId: string): Promise<void> {
    const lease = this.cache.leases.find((l) => l.id === leaseId);
    if (!lease) throw new Error('Lease not found.');
    assertLeaseIsActive(lease);

    const unit = this.cache.units.find((u) => u.id === lease.unitId);
    const now = new Date().toISOString();
    const nextUnitStatus = relist ? 'listed' : 'vacant';

    try {
      const batch = writeBatch(requireDb());
      batch.update(doc(requireDb(), 'leases', leaseId), { status: 'ended', updatedAt: now });
      if (unit) {
        batch.update(doc(requireDb(), 'units', unit.id), { status: nextUnitStatus, updatedAt: now });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `leases/${leaseId}`);
    }

    lease.status = 'ended';
    if (unit) {
      unit.status = nextUnitStatus;
      await this.logActivity(
        'unit',
        unit.id,
        'status_change',
        `Lease ${leaseId} ended without renewal. Unit ${unit.code} set to ${nextUnitStatus}.`,
        userId
      );
    }
    await this.logActivity(
      'lease',
      leaseId,
      'status_change',
      relist ? 'Lease ended without renewal; unit relisted.' : 'Lease ended without renewal; unit marked vacant.',
      userId
    );
    const tenantName =
      this.cache.contacts.find((c) => c.id === lease.tenantId)?.name ?? lease.tenantId;
    await this.writeAuditLog({
      action: 'lease_ended',
      entityType: 'lease',
      entityId: leaseId,
      entityLabel: `${unit?.code ?? lease.unitId} · ${tenantName}`,
      summary: relist
        ? `Ended lease without renewal and relisted ${unit?.code ?? lease.unitId}.`
        : `Ended lease without renewal and marked ${unit?.code ?? lease.unitId} vacant.`,
    });
    this.emit();
  }

  async deleteLease(id: string): Promise<void> {
    const existingLease = this.cache.leases.find((l) => l.id === id);
    const unit = existingLease ? this.cache.units.find((u) => u.id === existingLease.unitId) : undefined;
    try {
      await deleteDoc(doc(requireDb(), 'leases', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `leases/${id}`);
    }
    this.cache.leases = this.cache.leases.filter((l) => l.id !== id);
    await this.writeAuditLog({
      action: 'delete',
      entityType: 'lease',
      entityId: id,
      entityLabel: unit?.code ?? id,
      summary: `Deleted lease ${id}.`,
    });
    this.emit();
  }

  // Job Orders
  async saveJobOrder(input: Omit<JobOrder, 'id'> & { id?: string }, userId: string): Promise<JobOrder> {
    const now = new Date().toISOString();
    const id = input.id ?? createId('j');
    try {
      if (input.id) {
        const prev = this.cache.jobOrders.find((j) => j.id === id);
        if (prev && prev.stage !== input.stage) {
          assertJobOrderTransition(prev, input.stage);
        }
        await updateDoc(
          doc(requireDb(), 'jobOrders', id),
          stripUndefined({
            unitId: input.unitId,
            requesterId: input.requesterId,
            title: input.title,
            description: input.description,
            category: input.category,
            priority: input.priority,
            stage: input.stage,
            assignee: input.assignee,
            estimate: input.estimate,
            actualCost: input.actualCost,
            dueDate: input.dueDate,
            updatedAt: now,
          })
        );
        const updated: JobOrder = { ...prev, ...input, id, updatedAt: now };
        this.cache.jobOrders = this.cache.jobOrders.map((j) => (j.id === id ? updated : j));
        const unit = this.cache.units.find((u) => u.id === updated.unitId);
        if (prev && prev.stage !== updated.stage) {
          await this.logActivity(
            'jobOrder',
            id,
            'status_change',
            `Stage changed from ${prev.stage} to ${updated.stage}.`,
            userId
          );
          await this.writeAuditLog({
            action: 'stage_change',
            entityType: 'jobOrder',
            entityId: id,
            entityLabel: updated.title,
            summary: `Moved job order stage from ${prev.stage} to ${updated.stage}.`,
            details: `Unit ${unit?.code ?? updated.unitId} · Assignee: ${updated.assignee}`,
          });
        } else {
          await this.writeAuditLog({
            action: 'update',
            entityType: 'jobOrder',
            entityId: id,
            entityLabel: updated.title,
            summary: `Updated job order "${updated.title}".`,
            details: `Unit ${unit?.code ?? updated.unitId} · Stage: ${updated.stage}`,
          });
        }
        this.emit();
        return updated;
      }
      if (input.stage === 'In Progress' || input.stage === 'Completed' || input.stage === 'Billed') {
        throw new BusinessRuleError(
          'JOB_APPROVAL_REQUIRED',
          'A new job order cannot start past Approved.'
        );
      }
      const created: JobOrder = { ...input, id, createdAt: now, updatedAt: now };
      await setDoc(doc(requireDb(), 'jobOrders', id), stripUndefined({ ...created }));
      this.cache.jobOrders = [created, ...this.cache.jobOrders];
      await this.logActivity(
        'jobOrder',
        id,
        'status_change',
        `Created job order "${created.title}" in ${created.stage}.`,
        userId
      );
      const unit = this.cache.units.find((u) => u.id === created.unitId);
      await this.writeAuditLog({
        action: 'create',
        entityType: 'jobOrder',
        entityId: id,
        entityLabel: created.title,
        summary: `Created ${created.category} job order "${created.title}" in ${created.stage}.`,
        details: `Unit ${unit?.code ?? created.unitId} · Estimate ${formatPHP(created.estimate)}`,
      });
      this.emit();
      return created;
    } catch (error) {
      if (error instanceof BusinessRuleError) throw error;
      handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, `jobOrders/${id}`);
    }
  }

  async moveJobOrderStage(orderId: string, targetStage: JobStage, userId: string): Promise<void> {
    const order = this.cache.jobOrders.find((j) => j.id === orderId);
    if (!order || order.stage === targetStage) return;
    assertJobOrderTransition(order, targetStage);

    const prevStage = order.stage;
    const now = new Date().toISOString();
    try {
      await updateDoc(doc(requireDb(), 'jobOrders', orderId), { stage: targetStage, updatedAt: now });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `jobOrders/${orderId}`);
    }
    order.stage = targetStage;
    order.updatedAt = now;
    const unit = this.cache.units.find((u) => u.id === order.unitId);
    await this.logActivity(
      'jobOrder',
      orderId,
      'status_change',
      `Stage changed from ${prevStage} to ${targetStage}.`,
      userId
    );
    await this.writeAuditLog({
      action: 'stage_change',
      entityType: 'jobOrder',
      entityId: orderId,
      entityLabel: order.title,
      summary: `Moved job order stage from ${prevStage} to ${targetStage}.`,
      details: `Unit ${unit?.code ?? order.unitId} · Assignee: ${order.assignee}`,
    });
    this.emit();
  }

  async deleteJobOrder(id: string): Promise<void> {
    const existingOrder = this.cache.jobOrders.find((j) => j.id === id);
    try {
      await deleteDoc(doc(requireDb(), 'jobOrders', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `jobOrders/${id}`);
    }
    this.cache.jobOrders = this.cache.jobOrders.filter((j) => j.id !== id);
    await this.writeAuditLog({
      action: 'delete',
      entityType: 'jobOrder',
      entityId: id,
      entityLabel: existingOrder?.title ?? id,
      summary: `Deleted job order "${existingOrder?.title ?? id}".`,
    });
    this.emit();
  }
}
