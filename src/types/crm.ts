export type UserRole = 'admin' | 'agent' | 'service_coordinator';

export type ContactType = 'owner' | 'tenant' | 'buyer' | 'lead' | 'vendor';

export type City = 'Makati' | 'BGC' | 'Quezon City';

export type UnitFurnishing = 'Unfurnished' | 'Semi-Furnished' | 'Fully Furnished';

export type ListingType = 'rent' | 'sale';

export type UnitStatus = 'vacant' | 'listed' | 'reserved' | 'leased' | 'sold';

export type DealType = 'lease' | 'sale';

// Addendum Section 2: Leasing & Sales Pipeline
export const PROPERTY_STAGES = [
  'Inquiry',
  'Viewing',
  'Offer/Docs',
  'Contract',
  'Handover',
  'Lost',
] as const;
export type DealStage = (typeof PROPERTY_STAGES)[number];

// Addendum Section 2: Service & Move-In Pipeline
export const SERVICE_STAGES = [
  'DM/Quote Request',
  'Site Check',
  'Permit/Gate Pass (WPITS)',
  'Scheduled Crew',
  'QC Photo Sign-off',
  'Invoice/Upsell',
  'Cancelled',
] as const;
export type JobStage = (typeof SERVICE_STAGES)[number];

export type JobCategory =
  | 'repair'
  | 'furnishing'
  | 'renovation'
  | 'hvac'
  | 'pest_control'
  | 'movers'
  | 'move_in';

export type JobPriority = 'low' | 'medium' | 'high' | 'urgent';

export type LeaseStatus = 'active' | 'ended' | 'renewed';

export type FeeType = 'percentage' | 'fixed';

export type PayoutSchedule = 'monthly' | 'bi-monthly' | 'quarterly';

export type PaymentStatus = 'current' | 'due' | 'overdue';

export type PreferredChannel = 'SMS' | 'Email' | 'Messenger' | 'Instagram DM';

export type VendorTrade =
  | 'HVAC'
  | 'Pest Control'
  | 'Movers'
  | 'Glass & Repairs'
  | 'Plumbing'
  | 'Electrical'
  | 'General Maintenance';

export type VendorAvailability = 'available' | 'busy' | 'unavailable';

export type PermitStatus = 'not_filed' | 'filed' | 'approved' | 'rejected';

export type RevenueType = 'recurring' | 'one_off';

export type ReminderType = 'renewal' | 'pest_control' | 'ac_cleaning' | 'move_in_bundle';

export type ReminderStatus = 'open' | 'completed' | 'snoozed' | 'dismissed' | 'cancelled';

export type ActivityRelatedType = 'contact' | 'unit' | 'deal' | 'lease' | 'jobOrder';

export type ActivityKind = 'call' | 'message' | 'viewing' | 'note' | 'status_change';

export type AuditEntityType =
  | 'contact'
  | 'unit'
  | 'deal'
  | 'lease'
  | 'jobOrder'
  | 'reminder'
  | 'activity'
  | 'user'
  | 'system';

export type AuditAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'stage_change'
  | 'status_change'
  | 'note_logged'
  | 'renewal_created'
  | 'lease_ended'
  | 'reminder_action'
  | 'statement_exported'
  | 'role_switch'
  | 'seed'
  | 'auth';

export interface AppUser {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  photoURL?: string;
}

export interface TeamMember {
  id: string;
  name: string;
  role: UserRole;
  email: string;
}

export interface Contact {
  id: string;
  name: string;
  phone: string;
  email: string;
  types: ContactType[];
  notes: string;
  // Unit Owner fields (portfolioSize & activeListings are calculated dynamically)
  feeType?: FeeType;
  feeRate?: number; // percentage (e.g. 8) or fixed PHP amount
  payoutSchedule?: PayoutSchedule;
  // Tenant / Buyer fields (leaseEndDate is stored on Lease and shown on Contact)
  moveInDate?: string; // YYYY-MM-DD
  moveOutDate?: string; // YYYY-MM-DD
  paymentStatus?: PaymentStatus;
  preferredChannel?: PreferredChannel;
  // Vendor / Crew fields
  trade?: VendorTrade;
  availability?: VendorAvailability;
  hourlyRate?: number;
  availableHoursPerWeek?: number;
  packageRates?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Unit {
  id: string;
  code: string;
  building: string;
  city: City;
  type: string;
  sizeSqm: number;
  furnishing: UnitFurnishing;
  ownerId: string;
  ownerName?: string;
  listingType: ListingType;
  price: number;
  status: UnitStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface SaleRecord {
  referenceNo: string;
  signedDate: string; // YYYY-MM-DD
  salePrice: number;
  paymentTerms?: string;
  notes?: string;
}

export interface Deal {
  id: string;
  contactId: string;
  unitId: string;
  agentId: string;
  type: DealType;
  stage: DealStage;
  value: number;
  commissionAmount?: number; // One-off revenue for Executive KPI
  source: string;
  nextFollowUp: string; // YYYY-MM-DD
  lostReason?: string;
  contractLeaseId?: string;
  contractSignedAt?: string; // ISO string
  saleRecord?: SaleRecord;
  handoverDate?: string; // YYYY-MM-DD (required for Handover)
  closedAt?: string; // ISO string (set when Contract/Handover completes)
  renewalForLeaseId?: string;
  createdAt: string; // ISO string
  updatedAt?: string;
}

export interface Lease {
  id: string;
  unitId: string;
  tenantId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  monthlyRent: number;
  deposit: number;
  paymentDay: number; // 1-31
  status: LeaseStatus;
  renewalOfLeaseId?: string;
  moveInDate?: string; // YYYY-MM-DD
  moveOutDate?: string; // YYYY-MM-DD
  endedAt?: string; // ISO string
  createdAt?: string;
  updatedAt?: string;
}

export interface QcPhoto {
  id: string;
  name: string;
  url: string; // data URL thumbnail or safe https:// URL
  uploadedAt: string; // ISO string
}

export interface JobOrder {
  id: string;
  unitId: string;
  requesterId: string;
  title: string;
  description: string;
  category: JobCategory;
  priority: JobPriority;
  stage: JobStage;
  assignee: string;
  crewId?: string; // Linked Vendor / Crew contact ID
  estimate: number;
  actualCost: number;
  bookedHours?: number; // For Crew Utilization KPI
  dueDate: string; // YYYY-MM-DD
  visitDate?: string; // YYYY-MM-DD (must fall within permit validity if permitRequired)
  // Quote & Financial classification
  quoteApproved?: boolean;
  chargedToOwner?: boolean; // Deducted on Owner Statements when true
  revenueType?: RevenueType; // 'recurring' (service plan) vs 'one_off' (single job)
  // WPITS Permit / Gate Pass fields
  permitRequired?: boolean;
  permitStatus?: PermitStatus;
  permitReferenceNo?: string;
  permitValidFrom?: string; // YYYY-MM-DD
  permitValidTo?: string; // YYYY-MM-DD
  permitBuildingNotes?: string;
  // QC Photo Sign-off fields
  qcPhotos?: QcPhoto[];
  qcSignOffBy?: string;
  qcSignOffDate?: string; // YYYY-MM-DD
  invoicedAt?: string; // ISO string (for Ticket-to-close KPI)
  createdAt?: string;
  updatedAt?: string;
}

export interface Reminder {
  id: string;
  dedupKey: string; // Guarantees created once per lease/deal and date
  type: ReminderType;
  status: ReminderStatus;
  title: string;
  messageDraft: string; // In-app draft only; nothing is auto-sent
  dueDate: string; // YYYY-MM-DD
  snoozedUntil?: string; // YYYY-MM-DD
  leaseId?: string;
  dealId?: string;
  unitId: string;
  contactId?: string;
  assignedAgentId?: string;
  triggerLabel?: string; // e.g. "90 days before end", "Every 6 months"
  createdAt: string; // ISO string
  updatedAt?: string;
}

export interface Activity {
  id: string;
  relatedType: ActivityRelatedType;
  relatedId: string;
  kind: ActivityKind;
  text: string;
  userId: string;
  createdAt: string; // ISO string
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorEmail?: string;
  actorRole: UserRole;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  entityLabel: string;
  summary: string;
  details?: string;
  createdAt: string; // ISO string
}

export interface CrmSnapshot {
  contacts: Contact[];
  units: Unit[];
  deals: Deal[];
  leases: Lease[];
  jobOrders: JobOrder[];
  reminders: Reminder[];
  activities: Activity[];
  auditLogs: AuditLog[];
}

export type CrmModule =
  | 'dashboard'
  | 'property_pipeline'
  | 'service_pipeline'
  | 'units'
  | 'contacts'
  | 'leases'
  | 'reminders'
  | 'owner_statements'
  | 'audit_trail';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  agent: 'Agent',
  service_coordinator: 'Service Coordinator',
};

export const ROLE_PERMISSIONS: Record<UserRole, CrmModule[]> = {
  admin: [
    'dashboard',
    'property_pipeline',
    'service_pipeline',
    'units',
    'contacts',
    'leases',
    'reminders',
    'owner_statements',
    'audit_trail',
  ],
  agent: [
    'dashboard',
    'property_pipeline',
    'units',
    'contacts',
    'leases',
    'reminders',
    'owner_statements',
  ],
  service_coordinator: ['dashboard', 'service_pipeline', 'units', 'reminders'],
};

export function canAccessModule(role: UserRole, module: CrmModule): boolean {
  return ROLE_PERMISSIONS[role].includes(module);
}

export function canViewAuditTrail(role: UserRole): boolean {
  return role === 'admin';
}

export function canManageContacts(role: UserRole): boolean {
  return role === 'admin' || role === 'agent';
}

export function canManageUnits(role: UserRole): boolean {
  return role === 'admin' || role === 'agent' || role === 'service_coordinator';
}

export function canCreateDeleteUnits(role: UserRole): boolean {
  return role === 'admin' || role === 'agent';
}

export function canManageDeals(role: UserRole): boolean {
  return role === 'admin' || role === 'agent';
}

export function canManageLeases(role: UserRole): boolean {
  return role === 'admin' || role === 'agent';
}

export function canManageJobOrders(role: UserRole): boolean {
  return role === 'admin' || role === 'service_coordinator';
}

export function canViewOwnerStatements(role: UserRole): boolean {
  return role === 'admin' || role === 'agent';
}

export function canManageReminders(role: UserRole): boolean {
  return role === 'admin' || role === 'agent' || role === 'service_coordinator';
}

export class BusinessRuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'BusinessRuleError';
    this.code = code;
  }
}
