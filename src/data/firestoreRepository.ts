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
  where,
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
  Reminder,
  ReminderStatus,
  SaleRecord,
  TeamMember,
  Unit,
  UserRole,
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
    reminders: [],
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
      reminders: [...this.cache.reminders],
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

  private async fetchVendorContacts(): Promise<Contact[]> {
    try {
      const col = collection(requireDb(), 'contacts');
      const q = query(col, where('types', 'array-contains', 'vendor'), limit(COLLECTION_LIMIT));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ ...(d.data() as Contact) }));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'contacts');
    }
  }

  async loadAll(): Promise<CrmSnapshot> {
    const canSeeProperty = this.role === 'admin' || this.role === 'agent';
    const isAdminUser = this.role === 'admin';
    const [units, jobOrders, reminders, activities, contacts, deals, leases, auditLogs] =
      await Promise.all([
        this.fetchCollection<Unit>('units'),
        this.fetchCollection<JobOrder>('jobOrders'),
        this.fetchCollection<Reminder>('reminders'),
        this.fetchCollection<Activity>('activities'),
        canSeeProperty
          ? this.fetchCollection<Contact>('contacts')
          : this.fetchVendorContacts(),
        canSeeProperty ? this.fetchCollection<Deal>('deals') : Promise.resolve([]),
        canSeeProperty ? this.fetchCollection<Lease>('leases') : Promise.resolve([]),
        isAdminUser ? this.fetchCollection<AuditLog>('auditLogs', 'createdAt') : Promise.resolve([]),
      ]);

    this.cache = { contacts, units, deals, leases, jobOrders, reminders, activities, auditLogs };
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
    const db = requireDb();
    const batch = writeBatch(db);
    seed.contacts.forEach((c) => {
      batch.set(doc(db, 'contacts', c.id), stripUndefined({ ...c }));
    });
    seed.units.forEach((u) => {
      batch.set(doc(db, 'units', u.id), stripUndefined({ ...u }));
    });
    seed.deals.forEach((d) => {
      batch.set(doc(db, 'deals', d.id), stripUndefined({ ...d }));
    });
    seed.leases.forEach((l) => {
      batch.set(doc(db, 'leases', l.id), stripUndefined({ ...l }));
    });
    seed.jobOrders.forEach((j) => {
      batch.set(doc(db, 'jobOrders', j.id), stripUndefined({ ...j }));
    });
    seed.reminders.forEach((r) => {
      batch.set(doc(db, 'reminders', r.id), stripUndefined({ ...r }));
    });
    seed.activities.forEach((a) => {
      batch.set(doc(db, 'activities', a.id), stripUndefined({ ...a, userId }));
    });
    seed.auditLogs.forEach((aud) => {
      batch.set(
        doc(db, 'auditLogs', aud.id),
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
      summary: 'Seeded SPCE addendum Metro Manila dataset into Cloud Firestore.',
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

  private async cancelOpenRemindersForLease(leaseId: string, nowISO: string): Promise<number> {
    const targets = this.cache.reminders.filter(
      (r) => r.leaseId === leaseId && (r.status === 'open' || r.status === 'snoozed')
    );
    if (targets.length === 0) return 0;
    const db = requireDb();
    const batch = writeBatch(db);
    targets.forEach((r) => {
      batch.update(doc(db, 'reminders', r.id), { status: 'cancelled', updatedAt: nowISO });
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'reminders');
    }
    const targetIds = new Set(targets.map((t) => t.id));
    this.cache.reminders = this.cache.reminders.map((r) =>
      targetIds.has(r.id) ? { ...r, status: 'cancelled' as ReminderStatus, updatedAt: nowISO } : r
    );
    return targets.length;
  }

  private async persistMissingReminders(defaultAgentId: string, acIntervalMonths = DEFAULT_AC_INTERVAL_MONTHS): Promise<number> {
    const missing = computeMissingReminders({
      leases: this.cache.leases,
      deals: this.cache.deals,
      units: this.cache.units,
      contacts: this.cache.contacts,
      existingReminders: this.cache.reminders,
      acIntervalMonths,
      defaultAgentId,
    });
    if (missing.length === 0) return 0;
    const db = requireDb();
    const batch = writeBatch(db);
    missing.forEach((r) => {
      batch.set(doc(db, 'reminders', r.id), stripUndefined({ ...r }));
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'reminders');
    }
    this.cache.reminders = [...missing, ...this.cache.reminders];
    return missing.length;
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
        : entry.relatedId;

    await this.writeAuditLog({
      action: 'note_logged',
      entityType: entry.relatedType,
      entityId: entry.relatedId,
      entityLabel: label,
      summary: `Logged ${entry.kind} note on ${entry.relatedType}.`,
      details: entry.text.trim(),
    });
    this.emit();
    return created;
  }

  // Contacts
  async saveContact(input: Omit<Contact, 'id'> & { id?: string }, userId: string): Promise<Contact> {
    const now = new Date().toISOString();
    const db = requireDb();

    if (input.id) {
      const idx = this.cache.contacts.findIndex((c) => c.id === input.id);
      if (idx === -1) throw new Error('Contact not found.');
      const prev = this.cache.contacts[idx];
      const updated: Contact = {
        ...prev,
        ...input,
        id: input.id,
        createdAt: prev.createdAt ?? now,
        updatedAt: now,
      };
      const payload = stripUndefined({ ...updated });
      try {
        await setDoc(doc(db, 'contacts', updated.id), payload);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `contacts/${updated.id}`);
      }
      this.cache.contacts[idx] = updated;

      if (prev.name !== updated.name) {
        const unitsToUpdate = this.cache.units.filter((u) => u.ownerId === updated.id);
        for (const u of unitsToUpdate) {
          u.ownerName = updated.name;
          u.updatedAt = now;
          try {
            await updateDoc(doc(db, 'units', u.id), { ownerName: updated.name, updatedAt: now });
          } catch {
            // non-fatal denormalized display sync
          }
        }
      }

      await this.logActivity('contact', updated.id, 'note', `Updated contact details for ${updated.name}.`, userId);
      await this.writeAuditLog({
        action: 'update',
        entityType: 'contact',
        entityId: updated.id,
        entityLabel: updated.name,
        summary: `Updated contact ${updated.name}.`,
        details: `Roles: ${updated.types.join(', ')} · ${updated.email}`,
      });
      this.emit();
      return { ...updated };
    }

    const created: Contact = {
      ...input,
      id: createId('c'),
      createdAt: now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, 'contacts', created.id), stripUndefined({ ...created }));
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `contacts/${created.id}`);
    }
    this.cache.contacts = [created, ...this.cache.contacts];
    await this.logActivity('contact', created.id, 'note', `Created contact ${created.name}.`, userId);
    await this.writeAuditLog({
      action: 'create',
      entityType: 'contact',
      entityId: created.id,
      entityLabel: created.name,
      summary: `Created contact ${created.name}.`,
      details: `Roles: ${created.types.join(', ')} · ${created.email}`,
    });
    this.emit();
    return { ...created };
  }

  async deleteContact(id: string): Promise<void> {
    const existing = this.cache.contacts.find((c) => c.id === id);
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
      entityLabel: existing?.name ?? id,
      summary: `Deleted contact ${existing?.name ?? id}.`,
    });
    this.emit();
  }

  // Units
  async saveUnit(input: Omit<Unit, 'id'> & { id?: string }, userId: string): Promise<Unit> {
    const now = new Date().toISOString();
    const db = requireDb();
    const ownerName =
      input.ownerName ?? this.cache.contacts.find((c) => c.id === input.ownerId)?.name;

    if (input.id) {
      const idx = this.cache.units.findIndex((u) => u.id === input.id);
      if (idx === -1) throw new Error('Unit not found.');
      const prev = this.cache.units[idx];
      const updated: Unit = {
        ...prev,
        ...input,
        id: input.id,
        ownerName,
        createdAt: prev.createdAt ?? now,
        updatedAt: now,
      };
      try {
        await setDoc(doc(db, 'units', updated.id), stripUndefined({ ...updated }));
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `units/${updated.id}`);
      }
      this.cache.units[idx] = updated;
      if (prev.status !== updated.status) {
        await this.logActivity(
          'unit',
          updated.id,
          'status_change',
          `Unit status changed from ${prev.status} to ${updated.status}.`,
          userId
        );
        await this.writeAuditLog({
          action: 'status_change',
          entityType: 'unit',
          entityId: updated.id,
          entityLabel: updated.code,
          summary: `Changed unit ${updated.code} status from ${prev.status} to ${updated.status}.`,
        });
      } else {
        await this.logActivity('unit', updated.id, 'note', `Updated unit ${updated.code}.`, userId);
        await this.writeAuditLog({
          action: 'update',
          entityType: 'unit',
          entityId: updated.id,
          entityLabel: updated.code,
          summary: `Updated unit ${updated.code} (${updated.building}).`,
        });
      }
      this.emit();
      return { ...updated };
    }

    const created: Unit = {
      ...input,
      id: createId('u'),
      ownerName,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, 'units', created.id), stripUndefined({ ...created }));
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `units/${created.id}`);
    }
    this.cache.units = [created, ...this.cache.units];
    await this.logActivity('unit', created.id, 'note', `Added unit ${created.code} (${created.building}).`, userId);
    await this.writeAuditLog({
      action: 'create',
      entityType: 'unit',
      entityId: created.id,
      entityLabel: created.code,
      summary: `Added unit ${created.code} in ${created.city}.`,
    });
    this.emit();
    return { ...created };
  }

  async deleteUnit(id: string): Promise<void> {
    const existing = this.cache.units.find((u) => u.id === id);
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
      entityLabel: existing?.code ?? id,
      summary: `Deleted unit ${existing?.code ?? id}.`,
    });
    this.emit();
  }

  // Deals
  async saveDeal(
    input: Omit<Deal, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
    userId: string
  ): Promise<Deal> {
    const now = new Date().toISOString();
    const db = requireDb();

    if (input.id) {
      const idx = this.cache.deals.findIndex((d) => d.id === input.id);
      if (idx === -1) throw new Error('Deal not found.');
      const prev = this.cache.deals[idx];
      const nextUnit = this.cache.units.find((u) => u.id === input.unitId);
      const prevUnit = this.cache.units.find((u) => u.id === prev.unitId);
      const candidate: Deal = {
        ...prev,
        ...input,
        id: input.id,
        createdAt: prev.createdAt,
        updatedAt: now,
      };

      const batch = writeBatch(db);
      if (input.stage === 'Offer/Docs' || input.stage === 'Contract') {
        assertCanReserveUnit(candidate, this.cache.deals, nextUnit);
        if (input.stage === 'Contract') {
          if (candidate.type === 'lease' && !candidate.contractLeaseId) {
            throw new BusinessRuleError('LEASE_REQUIRED', 'Lease record is required before entering Contract.');
          }
          if (candidate.type === 'sale' && !candidate.saleRecord) {
            throw new BusinessRuleError('SALE_REQUIRED', 'Sale record is required before entering Contract.');
          }
        }
        if (prevUnit && prevUnit.id !== nextUnit?.id && isDealHoldingReservation(prev) && prevUnit.status === 'reserved') {
          prevUnit.status = 'listed';
          prevUnit.updatedAt = now;
          batch.update(doc(db, 'units', prevUnit.id), { status: 'listed', updatedAt: now });
        }
        if (nextUnit && nextUnit.status !== 'sold') {
          nextUnit.status = 'reserved';
          nextUnit.updatedAt = now;
          batch.update(doc(db, 'units', nextUnit.id), { status: 'reserved', updatedAt: now });
        }
      } else if (input.stage === 'Handover') {
        assertCanHandover(candidate, nextUnit, candidate.handoverDate ?? '');
        if (nextUnit) {
          const nextStatus = candidate.type === 'lease' ? 'leased' : 'sold';
          nextUnit.status = nextStatus;
          nextUnit.updatedAt = now;
          batch.update(doc(db, 'units', nextUnit.id), { status: nextStatus, updatedAt: now });
        }
        candidate.closedAt = candidate.closedAt ?? now;
      } else if (input.stage === 'Lost') {
        candidate.lostReason = assertLostReason(input.lostReason);
        if (isDealHoldingReservation(prev) && prevUnit && prevUnit.status === 'reserved') {
          prevUnit.status = 'listed';
          prevUnit.updatedAt = now;
          batch.update(doc(db, 'units', prevUnit.id), { status: 'listed', updatedAt: now });
        }
      } else if (isDealHoldingReservation(prev) && prevUnit && prevUnit.status === 'reserved') {
        prevUnit.status = 'listed';
        prevUnit.updatedAt = now;
        batch.update(doc(db, 'units', prevUnit.id), { status: 'listed', updatedAt: now });
      }

      batch.set(doc(db, 'deals', candidate.id), stripUndefined({ ...candidate }));
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `deals/${candidate.id}`);
      }
      this.cache.deals[idx] = candidate;

      const unitCode = nextUnit?.code ?? candidate.unitId;
      const contactName = this.cache.contacts.find((c) => c.id === candidate.contactId)?.name ?? candidate.contactId;
      if (prev.stage !== candidate.stage) {
        await this.logActivity(
          'deal',
          candidate.id,
          'status_change',
          `Stage changed from ${prev.stage} to ${candidate.stage}${candidate.lostReason && candidate.stage === 'Lost' ? `. Reason: ${candidate.lostReason}` : '.'}`,
          userId
        );
        await this.writeAuditLog({
          action: 'stage_change',
          entityType: 'deal',
          entityId: candidate.id,
          entityLabel: `${unitCode} · ${contactName}`,
          summary: `Moved deal stage from ${prev.stage} to ${candidate.stage}.`,
          details: candidate.lostReason ? `Reason: ${candidate.lostReason}` : formatPHP(candidate.value),
        });
      } else {
        await this.writeAuditLog({
          action: 'update',
          entityType: 'deal',
          entityId: candidate.id,
          entityLabel: `${unitCode} · ${contactName}`,
          summary: `Updated deal for ${unitCode} (${contactName}).`,
          details: `${candidate.type} · ${candidate.stage} · ${formatPHP(candidate.value)}`,
        });
      }
      this.emit();
      return { ...candidate };
    }

    const created: Deal = {
      ...input,
      id: createId('d'),
      createdAt: input.createdAt ?? now,
      updatedAt: now,
    };
    const nextUnit = this.cache.units.find((u) => u.id === created.unitId);
    const batch = writeBatch(db);
    if (created.stage === 'Offer/Docs') {
      assertCanReserveUnit(created, this.cache.deals, nextUnit);
      if (nextUnit) {
        nextUnit.status = 'reserved';
        nextUnit.updatedAt = now;
        batch.update(doc(db, 'units', nextUnit.id), { status: 'reserved', updatedAt: now });
      }
    } else if (created.stage === 'Lost') {
      created.lostReason = assertLostReason(created.lostReason);
    }
    batch.set(doc(db, 'deals', created.id), stripUndefined({ ...created }));
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `deals/${created.id}`);
    }
    this.cache.deals = [created, ...this.cache.deals];
    const unitCode = nextUnit?.code ?? created.unitId;
    const contactName = this.cache.contacts.find((c) => c.id === created.contactId)?.name ?? created.contactId;
    await this.logActivity(
      'deal',
      created.id,
      'note',
      `Created ${created.type} deal for ${unitCode} in ${created.stage}.`,
      userId
    );
    await this.writeAuditLog({
      action: 'create',
      entityType: 'deal',
      entityId: created.id,
      entityLabel: `${unitCode} · ${contactName}`,
      summary: `Created ${created.type} deal for ${unitCode} (${contactName}).`,
      details: `${created.stage} · ${formatPHP(created.value)}`,
    });
    this.emit();
    return { ...created };
  }

  async moveDealStage(
    dealId: string,
    targetStage: DealStage,
    userId: string,
    options?: { lostReason?: string; handoverDate?: string }
  ): Promise<void> {
    const deal = this.cache.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    if (deal.stage === targetStage) return;
    if (targetStage === 'Handover') {
      await this.completeHandover(dealId, options?.handoverDate ?? '', userId);
      return;
    }

    const db = requireDb();
    const unit = this.cache.units.find((u) => u.id === deal.unitId);
    const contact = this.cache.contacts.find((c) => c.id === deal.contactId);
    const prevStage = deal.stage;
    const now = new Date().toISOString();
    const batch = writeBatch(db);

    if (targetStage === 'Offer/Docs') {
      assertCanReserveUnit(deal, this.cache.deals, unit);
      if (unit) {
        unit.status = 'reserved';
        unit.updatedAt = now;
        batch.update(doc(db, 'units', unit.id), { status: 'reserved', updatedAt: now });
      }
      deal.stage = 'Offer/Docs';
    } else if (targetStage === 'Contract') {
      assertCanEnterContract(deal, this.cache.deals, unit);
      if (deal.type === 'lease' && !deal.contractLeaseId) {
        throw new BusinessRuleError('LEASE_REQUIRED', 'Lease record is required before moving to Contract.');
      }
      if (deal.type === 'sale' && !deal.saleRecord) {
        throw new BusinessRuleError('SALE_REQUIRED', 'Sale record is required before moving to Contract.');
      }
      if (unit && unit.status !== 'sold') {
        unit.status = 'reserved';
        unit.updatedAt = now;
        batch.update(doc(db, 'units', unit.id), { status: 'reserved', updatedAt: now });
      }
      deal.stage = 'Contract';
      deal.contractSignedAt = deal.contractSignedAt ?? now;
    } else if (targetStage === 'Lost') {
      const reason = assertLostReason(options?.lostReason);
      const wasReserving = isDealHoldingReservation(deal);
      deal.stage = 'Lost';
      deal.lostReason = reason;
      if (wasReserving && unit && unit.status === 'reserved') {
        unit.status = 'listed';
        unit.updatedAt = now;
        batch.update(doc(db, 'units', unit.id), { status: 'listed', updatedAt: now });
      }
    } else {
      if (isDealHoldingReservation(deal) && unit && unit.status === 'reserved') {
        unit.status = 'listed';
        unit.updatedAt = now;
        batch.update(doc(db, 'units', unit.id), { status: 'listed', updatedAt: now });
      }
      deal.stage = targetStage;
    }

    deal.updatedAt = now;
    batch.set(doc(db, 'deals', deal.id), stripUndefined({ ...deal }));
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `deals/${deal.id}`);
    }

    await this.logActivity(
      'deal',
      deal.id,
      'status_change',
      `Stage changed from ${prevStage} to ${targetStage}${options?.lostReason && targetStage === 'Lost' ? `. Reason: ${options.lostReason}` : '.'}`,
      userId
    );
    await this.writeAuditLog({
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contact?.name ?? deal.contactId}`,
      summary: `Moved deal from ${prevStage} to ${targetStage}.`,
      details: options?.lostReason ? `Reason: ${options.lostReason}` : undefined,
    });
    this.emit();
  }

  async enterContractWithLease(
    dealId: string,
    leaseInput: CloseLeaseInput,
    userId: string
  ): Promise<Lease> {
    const deal = this.cache.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    const unit = this.cache.units.find((u) => u.id === deal.unitId);
    assertCanEnterContract(deal, this.cache.deals, unit);
    assertValidLeaseInput(leaseInput);

    const db = requireDb();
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

    deal.stage = 'Contract';
    deal.contractLeaseId = lease.id;
    deal.contractSignedAt = now;
    deal.value = leaseInput.monthlyRent;
    deal.updatedAt = now;

    const batch = writeBatch(db);
    batch.set(doc(db, 'leases', lease.id), stripUndefined({ ...lease }));
    batch.set(doc(db, 'deals', deal.id), stripUndefined({ ...deal }));
    if (unit && unit.status !== 'sold') {
      unit.status = 'reserved';
      unit.updatedAt = now;
      batch.update(doc(db, 'units', unit.id), { status: 'reserved', updatedAt: now });
    }
    if (deal.renewalForLeaseId) {
      const oldLease = this.cache.leases.find((l) => l.id === deal.renewalForLeaseId);
      if (oldLease) {
        oldLease.status = 'renewed';
        oldLease.endedAt = now;
        oldLease.updatedAt = now;
        batch.update(doc(db, 'leases', oldLease.id), {
          status: 'renewed',
          endedAt: now,
          updatedAt: now,
        });
      }
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `deals/${deal.id}`);
    }

    this.cache.leases = [lease, ...this.cache.leases];
    if (deal.renewalForLeaseId) {
      await this.cancelOpenRemindersForLease(deal.renewalForLeaseId, now);
    }
    await this.persistMissingReminders(deal.agentId);

    const contact = this.cache.contacts.find((c) => c.id === deal.contactId);
    await this.logActivity(
      'deal',
      deal.id,
      'status_change',
      `Moved from ${prevStage} to Contract with lease ${lease.id} (${formatPHP(lease.monthlyRent)}/mo).`,
      userId
    );
    await this.writeAuditLog({
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contact?.name ?? deal.contactId}`,
      summary: `Entered Contract with lease agreement (${formatPHP(lease.monthlyRent)}/mo).`,
      details: 'Move-in bundle reminder queued automatically.',
    });
    this.emit();
    return { ...lease };
  }

  async enterContractWithSale(
    dealId: string,
    saleRecord: SaleRecord,
    userId: string
  ): Promise<void> {
    const deal = this.cache.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    const unit = this.cache.units.find((u) => u.id === deal.unitId);
    assertCanEnterContract(deal, this.cache.deals, unit);
    assertValidSaleRecord(saleRecord);

    const db = requireDb();
    const now = new Date().toISOString();
    const prevStage = deal.stage;
    deal.stage = 'Contract';
    deal.saleRecord = { ...saleRecord, referenceNo: saleRecord.referenceNo.trim() };
    deal.contractSignedAt = now;
    deal.value = saleRecord.salePrice;
    deal.updatedAt = now;

    const batch = writeBatch(db);
    batch.set(doc(db, 'deals', deal.id), stripUndefined({ ...deal }));
    if (unit && unit.status !== 'sold') {
      unit.status = 'reserved';
      unit.updatedAt = now;
      batch.update(doc(db, 'units', unit.id), { status: 'reserved', updatedAt: now });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `deals/${deal.id}`);
    }

    await this.persistMissingReminders(deal.agentId);

    const contact = this.cache.contacts.find((c) => c.id === deal.contactId);
    await this.logActivity(
      'deal',
      deal.id,
      'status_change',
      `Moved from ${prevStage} to Contract with sale ref ${deal.saleRecord.referenceNo} (${formatPHP(saleRecord.salePrice)}).`,
      userId
    );
    await this.writeAuditLog({
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contact?.name ?? deal.contactId}`,
      summary: `Entered Contract with sale record ${deal.saleRecord.referenceNo}.`,
      details: `${formatPHP(saleRecord.salePrice)} · Move-in bundle reminder queued.`,
    });
    this.emit();
  }

  async completeHandover(
    dealId: string,
    handoverDate: string,
    userId: string
  ): Promise<void> {
    const deal = this.cache.deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found.');
    const unit = this.cache.units.find((u) => u.id === deal.unitId);
    assertCanHandover(deal, unit, handoverDate);

    const db = requireDb();
    const now = new Date().toISOString();
    const prevStage = deal.stage;
    const nextUnitStatus = deal.type === 'lease' ? 'leased' : 'sold';
    deal.stage = 'Handover';
    deal.handoverDate = handoverDate;
    deal.closedAt = now;
    deal.updatedAt = now;

    const batch = writeBatch(db);
    batch.set(doc(db, 'deals', deal.id), stripUndefined({ ...deal }));
    if (unit) {
      unit.status = nextUnitStatus;
      unit.updatedAt = now;
      batch.update(doc(db, 'units', unit.id), { status: nextUnitStatus, updatedAt: now });
    }
    const contact = this.cache.contacts.find((c) => c.id === deal.contactId);
    if (contact && deal.type === 'lease') {
      contact.moveInDate = handoverDate;
      contact.updatedAt = now;
      batch.update(doc(db, 'contacts', contact.id), { moveInDate: handoverDate, updatedAt: now });
    }
    if (deal.contractLeaseId) {
      const lease = this.cache.leases.find((l) => l.id === deal.contractLeaseId);
      if (lease) {
        lease.moveInDate = handoverDate;
        lease.updatedAt = now;
        batch.update(doc(db, 'leases', lease.id), { moveInDate: handoverDate, updatedAt: now });
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `deals/${deal.id}`);
    }

    await this.logActivity(
      'deal',
      deal.id,
      'status_change',
      `Handover completed (${handoverDate}) from ${prevStage}. Unit ${unit?.code ?? deal.unitId} marked ${nextUnitStatus}.`,
      userId
    );
    await this.writeAuditLog({
      action: 'stage_change',
      entityType: 'deal',
      entityId: deal.id,
      entityLabel: `${unit?.code ?? deal.unitId} · ${contact?.name ?? deal.contactId}`,
      summary: `Completed Handover on ${handoverDate}; unit marked ${nextUnitStatus}.`,
    });
    this.emit();
  }

  async deleteDeal(id: string): Promise<void> {
    const existing = this.cache.deals.find((d) => d.id === id);
    const db = requireDb();
    const batch = writeBatch(db);
    if (existing && isDealHoldingReservation(existing)) {
      const unit = this.cache.units.find((u) => u.id === existing.unitId);
      if (unit && unit.status === 'reserved') {
        unit.status = 'listed';
        unit.updatedAt = new Date().toISOString();
        batch.update(doc(db, 'units', unit.id), { status: 'listed', updatedAt: unit.updatedAt });
      }
    }
    batch.delete(doc(db, 'deals', id));
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `deals/${id}`);
    }
    this.cache.deals = this.cache.deals.filter((d) => d.id !== id);
    await this.writeAuditLog({
      action: 'delete',
      entityType: 'deal',
      entityId: id,
      entityLabel: id,
      summary: `Deleted deal ${id}.`,
    });
    this.emit();
  }

  // Leases
  async saveLease(input: Omit<Lease, 'id'> & { id?: string }, userId: string): Promise<Lease> {
    assertValidLeaseInput(input);
    const db = requireDb();
    const now = new Date().toISOString();
    const unit = this.cache.units.find((u) => u.id === input.unitId);

    if (input.id) {
      const idx = this.cache.leases.findIndex((l) => l.id === input.id);
      if (idx === -1) throw new Error('Lease not found.');
      const prev = this.cache.leases[idx];
      const updated: Lease = {
        ...prev,
        ...input,
        id: input.id,
        endedAt:
          input.status !== 'active' && prev.status === 'active'
            ? prev.endedAt ?? now
            : prev.endedAt,
        createdAt: prev.createdAt ?? now,
        updatedAt: now,
      };
      const batch = writeBatch(db);
      batch.set(doc(db, 'leases', updated.id), stripUndefined({ ...updated }));
      if (unit && updated.status === 'active') {
        unit.status = 'leased';
        unit.updatedAt = now;
        batch.update(doc(db, 'units', unit.id), { status: 'leased', updatedAt: now });
      } else if (unit && prev.status === 'active' && updated.status === 'ended') {
        const anotherActive = this.cache.leases.find(
          (l) => l.id !== updated.id && l.unitId === updated.unitId && l.status === 'active'
        );
        if (!anotherActive) {
          unit.status = 'vacant';
          unit.updatedAt = now;
          batch.update(doc(db, 'units', unit.id), { status: 'vacant', updatedAt: now });
        }
      }
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `leases/${updated.id}`);
      }
      this.cache.leases[idx] = updated;
      if (updated.status !== 'active' && prev.status === 'active') {
        await this.cancelOpenRemindersForLease(updated.id, now);
      }
      await this.logActivity('lease', updated.id, 'note', `Updated lease for ${unit?.code ?? updated.unitId} (${updated.status}).`, userId);
      await this.writeAuditLog({
        action: 'update',
        entityType: 'lease',
        entityId: updated.id,
        entityLabel: unit?.code ?? updated.id,
        summary: `Updated lease ${updated.id} (${updated.status}).`,
      });
      this.emit();
      return { ...updated };
    }

    const created: Lease = {
      ...input,
      id: createId('l'),
      createdAt: now,
      updatedAt: now,
    };
    const batch = writeBatch(db);
    batch.set(doc(db, 'leases', created.id), stripUndefined({ ...created }));
    if (unit && created.status === 'active') {
      unit.status = 'leased';
      unit.updatedAt = now;
      batch.update(doc(db, 'units', unit.id), { status: 'leased', updatedAt: now });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `leases/${created.id}`);
    }
    this.cache.leases = [created, ...this.cache.leases];
    await this.logActivity('lease', created.id, 'note', `Created lease for ${unit?.code ?? created.unitId}.`, userId);
    await this.writeAuditLog({
      action: 'create',
      entityType: 'lease',
      entityId: created.id,
      entityLabel: unit?.code ?? created.id,
      summary: `Created lease for ${unit?.code ?? created.unitId} (${formatPHP(created.monthlyRent)}/mo).`,
    });
    this.emit();
    return { ...created };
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
      commissionAmount: lease.monthlyRent,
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
    await this.logActivity('lease', lease.id, 'status_change', `Renewal follow-up deal (${renewalDeal.id}) created.`, userId);
    await this.writeAuditLog({
      action: 'renewal_created',
      entityType: 'lease',
      entityId: lease.id,
      entityLabel: unit?.code ?? lease.id,
      summary: `Created renewal follow-up deal for ${unit?.code ?? lease.unitId}.`,
    });
    this.emit();
    return { ...renewalDeal };
  }

  async endLeaseWithoutRenewal(leaseId: string, relist: boolean, userId: string): Promise<void> {
    const lease = this.cache.leases.find((l) => l.id === leaseId);
    if (!lease) throw new Error('Lease not found.');
    assertLeaseIsActive(lease);
    const unit = this.cache.units.find((u) => u.id === lease.unitId);
    const db = requireDb();
    const now = new Date().toISOString();
    const moveOutDate = addDaysISO(0);
    const nextUnitStatus = relist ? 'listed' : 'vacant';

    lease.status = 'ended';
    lease.endedAt = now;
    lease.moveOutDate = moveOutDate;
    lease.updatedAt = now;

    const batch = writeBatch(db);
    batch.update(doc(db, 'leases', lease.id), {
      status: 'ended',
      endedAt: now,
      moveOutDate,
      updatedAt: now,
    });
    if (unit) {
      unit.status = nextUnitStatus;
      unit.updatedAt = now;
      batch.update(doc(db, 'units', unit.id), { status: nextUnitStatus, updatedAt: now });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `leases/${lease.id}`);
    }

    await this.cancelOpenRemindersForLease(lease.id, now);
    await this.logActivity(
      'lease',
      lease.id,
      'status_change',
      `Lease ended without renewal. Unit set to ${nextUnitStatus}.`,
      userId
    );
    await this.writeAuditLog({
      action: 'lease_ended',
      entityType: 'lease',
      entityId: lease.id,
      entityLabel: unit?.code ?? lease.id,
      summary: `Ended lease for ${unit?.code ?? lease.unitId}; unit set to ${nextUnitStatus}.`,
    });
    this.emit();
  }

  async deleteLease(id: string): Promise<void> {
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
      entityLabel: id,
      summary: `Deleted lease ${id}.`,
    });
    this.emit();
  }

  // Job Orders (Service & Move-In)
  async saveJobOrder(input: Omit<JobOrder, 'id'> & { id?: string }, userId: string): Promise<JobOrder> {
    const db = requireDb();
    const now = new Date().toISOString();

    if (input.id) {
      const idx = this.cache.jobOrders.findIndex((j) => j.id === input.id);
      if (idx === -1) throw new Error('Job order not found.');
      const prev = this.cache.jobOrders[idx];
      const next: JobOrder = {
        ...prev,
        ...input,
        id: input.id,
        createdAt: prev.createdAt ?? now,
        updatedAt: now,
      };
      if (prev.stage !== next.stage) {
        if (next.stage !== 'Cancelled') {
          assertJobOrderTransition({ ...next, stage: prev.stage }, next.stage);
        }
        if (next.stage === 'Invoice/Upsell' && !next.invoicedAt) {
          next.invoicedAt = now;
        }
      }
      try {
        await setDoc(doc(db, 'jobOrders', next.id), stripUndefined({ ...next }));
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `jobOrders/${next.id}`);
      }
      this.cache.jobOrders[idx] = next;
      await this.logActivity(
        'jobOrder',
        next.id,
        prev.stage !== next.stage ? 'status_change' : 'note',
        prev.stage !== next.stage
          ? `Stage changed from ${prev.stage} to ${next.stage}.`
          : `Updated job order "${next.title}".`,
        userId
      );
      await this.writeAuditLog({
        action: prev.stage !== next.stage ? 'stage_change' : 'update',
        entityType: 'jobOrder',
        entityId: next.id,
        entityLabel: next.title,
        summary:
          prev.stage !== next.stage
            ? `Moved job order from ${prev.stage} to ${next.stage}.`
            : `Updated job order "${next.title}".`,
      });
      this.emit();
      return { ...next };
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
    try {
      await setDoc(doc(db, 'jobOrders', created.id), stripUndefined({ ...created }));
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `jobOrders/${created.id}`);
    }
    this.cache.jobOrders = [created, ...this.cache.jobOrders];
    await this.logActivity('jobOrder', created.id, 'note', `Created job order "${created.title}".`, userId);
    await this.writeAuditLog({
      action: 'create',
      entityType: 'jobOrder',
      entityId: created.id,
      entityLabel: created.title,
      summary: `Created job order "${created.title}" in ${created.stage}.`,
    });
    this.emit();
    return { ...created };
  }

  async moveJobOrderStage(orderId: string, targetStage: JobStage, userId: string): Promise<void> {
    const order = this.cache.jobOrders.find((j) => j.id === orderId);
    if (!order) throw new Error('Job order not found.');
    if (order.stage === targetStage) return;
    assertJobOrderTransition(order, targetStage);

    const prevStage = order.stage;
    const now = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      stage: targetStage,
      updatedAt: now,
    };
    order.stage = targetStage;
    order.updatedAt = now;
    if (targetStage === 'Invoice/Upsell' && !order.invoicedAt) {
      order.invoicedAt = now;
      updatePayload.invoicedAt = now;
    }
    try {
      await updateDoc(doc(requireDb(), 'jobOrders', order.id), updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `jobOrders/${order.id}`);
    }
    await this.logActivity(
      'jobOrder',
      order.id,
      'status_change',
      `Stage changed from ${prevStage} to ${targetStage}.`,
      userId
    );
    await this.writeAuditLog({
      action: 'stage_change',
      entityType: 'jobOrder',
      entityId: order.id,
      entityLabel: order.title,
      summary: `Moved job order from ${prevStage} to ${targetStage}.`,
    });
    this.emit();
  }

  async deleteJobOrder(id: string): Promise<void> {
    const existing = this.cache.jobOrders.find((j) => j.id === id);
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
      entityLabel: existing?.title ?? id,
      summary: `Deleted job order "${existing?.title ?? id}".`,
    });
    this.emit();
  }

  // Renewal & Upsell Engine
  async syncReminders(acIntervalMonths = DEFAULT_AC_INTERVAL_MONTHS, userId: string): Promise<number> {
    const count = await this.persistMissingReminders(userId, acIntervalMonths);
    if (count > 0) {
      await this.writeAuditLog({
        action: 'reminder_action',
        entityType: 'reminder',
        entityId: 'engine',
        entityLabel: 'Renewal & Upsell Engine',
        summary: `Generated ${count} new reminder${count === 1 ? '' : 's'} (AC interval: ${acIntervalMonths} mos).`,
      });
      this.emit();
    }
    return count;
  }

  async updateReminderStatus(
    reminderId: string,
    status: ReminderStatus,
    _userId: string,
    snoozedUntil?: string
  ): Promise<Reminder> {
    const idx = this.cache.reminders.findIndex((r) => r.id === reminderId);
    if (idx === -1) throw new Error('Reminder not found.');
    const now = new Date().toISOString();
    const resolvedSnooze = status === 'snoozed' ? snoozedUntil ?? addDaysISO(7) : undefined;
    const updated: Reminder = {
      ...this.cache.reminders[idx],
      status,
      snoozedUntil: resolvedSnooze,
      updatedAt: now,
    };
    try {
      await updateDoc(doc(requireDb(), 'reminders', reminderId), {
        status,
        snoozedUntil: resolvedSnooze ?? deleteField(),
        updatedAt: now,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reminders/${reminderId}`);
    }
    this.cache.reminders[idx] = updated;
    await this.writeAuditLog({
      action: 'reminder_action',
      entityType: 'reminder',
      entityId: updated.id,
      entityLabel: updated.title,
      summary: `Marked reminder "${updated.title}" as ${status}${resolvedSnooze ? ` until ${resolvedSnooze}` : ''}.`,
    });
    this.emit();
    return { ...updated };
  }
}
