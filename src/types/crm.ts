export type UserRole = 'admin' | 'agent' | 'service_coordinator';

export type ContactType = 'owner' | 'tenant' | 'buyer' | 'lead';

export type City = 'Makati' | 'BGC' | 'Quezon City';

export type UnitFurnishing = 'Unfurnished' | 'Semi-Furnished' | 'Fully Furnished';

export type ListingType = 'rent' | 'sale';

export type UnitStatus = 'vacant' | 'listed' | 'reserved' | 'leased' | 'sold';

export type DealType = 'lease' | 'sale';

export const PROPERTY_STAGES = [
  'Inquiry',
  'Qualified',
  'Viewing',
  'Negotiation',
  'Reserved',
  'Closed',
  'Lost',
] as const;
export type DealStage = (typeof PROPERTY_STAGES)[number];

export const SERVICE_STAGES = [
  'Requested',
  'Assessment',
  'Quoted',
  'Approved',
  'In Progress',
  'Completed',
  'Billed',
  'Cancelled',
] as const;
export type JobStage = (typeof SERVICE_STAGES)[number];

export type JobCategory = 'repair' | 'furnishing' | 'renovation';

export type JobPriority = 'low' | 'medium' | 'high' | 'urgent';

export type LeaseStatus = 'active' | 'ended' | 'renewed';

export type ActivityRelatedType = 'contact' | 'unit' | 'deal' | 'lease' | 'jobOrder';

export type ActivityKind = 'call' | 'message' | 'viewing' | 'note' | 'status_change';

export type AuditEntityType =
  | 'contact'
  | 'unit'
  | 'deal'
  | 'lease'
  | 'jobOrder'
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

export interface Deal {
  id: string;
  contactId: string;
  unitId: string;
  agentId: string;
  type: DealType;
  stage: DealStage;
  value: number;
  source: string;
  nextFollowUp: string; // YYYY-MM-DD
  lostReason?: string;
  closedAt?: string; // ISO string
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
  createdAt?: string;
  updatedAt?: string;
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
  estimate: number;
  actualCost: number;
  dueDate: string; // YYYY-MM-DD
  createdAt?: string;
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
  | 'audit_trail';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  agent: 'Agent',
  service_coordinator: 'Service Coordinator',
};

export const ROLE_PERMISSIONS: Record<UserRole, CrmModule[]> = {
  admin: ['dashboard', 'property_pipeline', 'service_pipeline', 'units', 'contacts', 'leases', 'audit_trail'],
  agent: ['dashboard', 'property_pipeline', 'units', 'contacts', 'leases'],
  service_coordinator: ['dashboard', 'service_pipeline', 'units'],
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

export class BusinessRuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'BusinessRuleError';
    this.code = code;
  }
}
