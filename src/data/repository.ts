import {
  Activity,
  ActivityKind,
  ActivityRelatedType,
  AppUser,
  AuditAction,
  AuditEntityType,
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
} from '../types/crm';

export interface CloseLeaseInput {
  startDate: string;
  endDate: string;
  monthlyRent: number;
  deposit: number;
  paymentDay: number;
}

export interface RecordAuditInput {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  entityLabel: string;
  summary: string;
  details?: string;
  actor?: AppUser;
}

export interface CrmRepository {
  readonly mode: 'demo' | 'firebase';
  readonly teamMembers: TeamMember[];

  setActor?(actor: AppUser): void;
  loadAll(): Promise<CrmSnapshot>;
  subscribe(listener: (snapshot: CrmSnapshot) => void): () => void;

  // Contacts (Multi-role: Owner, Tenant/Buyer, Lead, Vendor/Crew)
  saveContact(contact: Omit<Contact, 'id'> & { id?: string }, userId: string): Promise<Contact>;
  deleteContact(id: string, userId?: string): Promise<void>;

  // Units
  saveUnit(unit: Omit<Unit, 'id'> & { id?: string }, userId: string): Promise<Unit>;
  deleteUnit(id: string, userId?: string): Promise<void>;

  // Leasing & Sales Deals
  saveDeal(
    deal: Omit<Deal, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
    userId: string
  ): Promise<Deal>;
  moveDealStage(
    dealId: string,
    targetStage: DealStage,
    userId: string,
    options?: { lostReason?: string; handoverDate?: string }
  ): Promise<void>;
  enterContractWithLease(dealId: string, leaseInput: CloseLeaseInput, userId: string): Promise<Lease>;
  enterContractWithSale(dealId: string, saleRecord: SaleRecord, userId: string): Promise<void>;
  completeHandover(dealId: string, handoverDate: string, userId: string): Promise<void>;
  deleteDeal(id: string, userId?: string): Promise<void>;

  // Leases
  saveLease(lease: Omit<Lease, 'id'> & { id?: string }, userId: string): Promise<Lease>;
  createRenewalFollowUp(leaseId: string, agentId: string, userId: string): Promise<Deal>;
  endLeaseWithoutRenewal(leaseId: string, relist: boolean, userId: string): Promise<void>;
  deleteLease(id: string, userId?: string): Promise<void>;

  // Service & Move-In Job Orders
  saveJobOrder(order: Omit<JobOrder, 'id'> & { id?: string }, userId: string): Promise<JobOrder>;
  moveJobOrderStage(orderId: string, targetStage: JobStage, userId: string): Promise<void>;
  deleteJobOrder(id: string, userId?: string): Promise<void>;

  // Renewal & Upsell Engine Reminders
  syncReminders(acIntervalMonths: number, userId: string): Promise<number>;
  updateReminderStatus(
    reminderId: string,
    status: ReminderStatus,
    userId: string,
    snoozedUntil?: string
  ): Promise<Reminder>;

  // Activities
  addActivity(
    entry: {
      relatedType: ActivityRelatedType;
      relatedId: string;
      kind: ActivityKind;
      text: string;
    },
    userId: string
  ): Promise<Activity>;

  // Admin Audit Trail
  recordAudit?(entry: RecordAuditInput): Promise<void>;

  // Demo helper
  resetDemoData?(): Promise<void>;
}
