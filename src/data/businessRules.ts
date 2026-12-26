import {
  BusinessRuleError,
  Deal,
  DealStage,
  JobOrder,
  JobStage,
  Lease,
  QcPhoto,
  SaleRecord,
  Unit,
} from '../types/crm';

// Deals holding an active reservation on a unit
export const DEAL_RESERVATION_STAGES: DealStage[] = ['Offer/Docs', 'Contract'];

// Service stages that require quote approval, assigned crew, and valid WPITS permit (when required)
export const JOB_SCHEDULED_OR_LATER_STAGES: JobStage[] = [
  'Scheduled Crew',
  'QC Photo Sign-off',
  'Invoice/Upsell',
];

export const JOB_CLOSED_STAGES: JobStage[] = ['Invoice/Upsell', 'Cancelled'];

/**
 * Helper: does a deal hold the reservation on its unit?
 */
export function isDealHoldingReservation(deal: Deal): boolean {
  return DEAL_RESERVATION_STAGES.includes(deal.stage);
}

/**
 * Leasing Rule 1: Offer/Docs (or Contract) reserves the unit. Only one active reservation per unit.
 */
export function assertCanReserveUnit(
  deal: Deal,
  allDeals: Deal[],
  unit: Unit | undefined
): void {
  if (!unit) {
    throw new BusinessRuleError('UNIT_NOT_FOUND', 'The unit linked to this deal no longer exists.');
  }
  const otherReservation = allDeals.find(
    (d) => d.id !== deal.id && d.unitId === deal.unitId && isDealHoldingReservation(d)
  );
  if (otherReservation) {
    throw new BusinessRuleError(
      'UNIT_ALREADY_RESERVED',
      `${unit.code} already has an active reservation (Deal ${otherReservation.id} in ${otherReservation.stage}). Release it first.`
    );
  }
  if (unit.status === 'sold') {
    throw new BusinessRuleError(
      'UNIT_ALREADY_SOLD',
      `${unit.code} is already sold and cannot be reserved.`
    );
  }
  if (unit.status === 'leased' && deal.type === 'lease' && !deal.renewalForLeaseId) {
    throw new BusinessRuleError(
      'UNIT_ALREADY_LEASED',
      `${unit.code} is currently leased. End the existing lease or open a renewal deal first.`
    );
  }
}

/**
 * Lease field validation.
 */
export function assertValidLeaseInput(leaseInput: {
  startDate: string;
  endDate: string;
  monthlyRent: number;
  deposit: number;
  paymentDay: number;
}): void {
  if (!leaseInput.startDate || !leaseInput.endDate) {
    throw new BusinessRuleError('INVALID_LEASE_DATES', 'Lease start date and end date are required.');
  }
  if (leaseInput.endDate <= leaseInput.startDate) {
    throw new BusinessRuleError(
      'INVALID_LEASE_DATES',
      'Lease end date must be after the start date.'
    );
  }
  if (!Number.isFinite(leaseInput.monthlyRent) || leaseInput.monthlyRent <= 0) {
    throw new BusinessRuleError('INVALID_RENT', 'Monthly rent must be greater than ₱0.');
  }
  if (!Number.isFinite(leaseInput.deposit) || leaseInput.deposit < 0) {
    throw new BusinessRuleError('INVALID_DEPOSIT', 'Security deposit cannot be negative.');
  }
  if (!Number.isInteger(leaseInput.paymentDay) || leaseInput.paymentDay < 1 || leaseInput.paymentDay > 31) {
    throw new BusinessRuleError('INVALID_PAYMENT_DAY', 'Payment day must be an integer from 1 to 31.');
  }
}

/**
 * Sale record validation for Contract stage.
 */
export function assertValidSaleRecord(saleRecord: SaleRecord): void {
  if (!saleRecord.referenceNo || saleRecord.referenceNo.trim().length < 2) {
    throw new BusinessRuleError(
      'SALE_REF_REQUIRED',
      'Sale contract reference number is required before entering Contract.'
    );
  }
  if (!saleRecord.signedDate) {
    throw new BusinessRuleError(
      'SALE_DATE_REQUIRED',
      'Sale signing date is required before entering Contract.'
    );
  }
  if (!Number.isFinite(saleRecord.salePrice) || saleRecord.salePrice <= 0) {
    throw new BusinessRuleError('INVALID_SALE_PRICE', 'Sale price must be greater than ₱0.');
  }
}

/**
 * Leasing Rule 2: Contract requires a lease record (rent) or sale record (sale).
 */
export function assertCanEnterContract(
  deal: Deal,
  allDeals: Deal[],
  unit: Unit | undefined
): void {
  assertCanReserveUnit(deal, allDeals, unit);
}

/**
 * Leasing Rule 3: Handover requires a move-in or turnover date, and a contract record (lease or sale).
 */
export function assertCanHandover(
  deal: Deal,
  unit: Unit | undefined,
  handoverDate: string
): void {
  if (!unit) {
    throw new BusinessRuleError('UNIT_NOT_FOUND', 'Unit not found.');
  }
  if (!handoverDate || !/^\d{4}-\d{2}-\d{2}$/.test(handoverDate)) {
    throw new BusinessRuleError(
      'HANDOVER_DATE_REQUIRED',
      'A move-in or turnover date is required before completing Handover.'
    );
  }
  if (deal.type === 'lease' && !deal.contractLeaseId) {
    throw new BusinessRuleError(
      'CONTRACT_RECORD_REQUIRED',
      'Complete the Contract stage with a lease record before moving to Handover.'
    );
  }
  if (deal.type === 'sale' && !deal.saleRecord) {
    throw new BusinessRuleError(
      'CONTRACT_RECORD_REQUIRED',
      'Complete the Contract stage with a sale record before moving to Handover.'
    );
  }
}

/**
 * Leasing Rule 4: Moving a deal to Lost requires a non-empty reason.
 */
export function assertLostReason(reason?: string): string {
  const trimmed = (reason ?? '').trim();
  if (trimmed.length < 3) {
    throw new BusinessRuleError(
      'LOST_REASON_REQUIRED',
      'Please enter a clear reason before marking this deal as Lost.'
    );
  }
  return trimmed;
}

/**
 * Service Rule: Validate scheduling gate for Scheduled Crew (and later stages).
 * Requires: quote approval, assigned crew, and approved permit (with visitDate inside validity) when required.
 */
export function assertCanScheduleCrew(order: JobOrder): void {
  if (!order.quoteApproved) {
    throw new BusinessRuleError(
      'QUOTE_APPROVAL_REQUIRED',
      'Quote must be approved before moving this job to Scheduled Crew.'
    );
  }
  const hasCrew =
    Boolean(order.crewId && order.crewId.trim().length > 0) ||
    Boolean(order.assignee && order.assignee.trim().length > 0 && order.assignee.trim() !== 'Unassigned');
  if (!hasCrew) {
    throw new BusinessRuleError(
      'CREW_REQUIRED',
      'Assign a vendor/crew before moving this job to Scheduled Crew.'
    );
  }
  if (order.permitRequired) {
    if (order.permitStatus !== 'approved') {
      throw new BusinessRuleError(
        'PERMIT_NOT_APPROVED',
        'A building permit/gate pass (WPITS) is required and must be Approved before scheduling crew.'
      );
    }
    if (!order.visitDate) {
      throw new BusinessRuleError(
        'VISIT_DATE_REQUIRED',
        'A visit date is required to verify it falls within the approved permit validity.'
      );
    }
    if (!order.permitValidFrom || !order.permitValidTo) {
      throw new BusinessRuleError(
        'PERMIT_DATES_REQUIRED',
        'Permit valid-from and valid-to dates must be recorded before scheduling crew.'
      );
    }
    if (order.visitDate < order.permitValidFrom || order.visitDate > order.permitValidTo) {
      throw new BusinessRuleError(
        'VISIT_OUTSIDE_PERMIT',
        `Visit date (${order.visitDate}) must fall within the permit validity window (${order.permitValidFrom} to ${order.permitValidTo}).`
      );
    }
  }
}

/**
 * Service Rule: Invoice/Upsell requires at least one QC photo and a sign-off by name and date.
 */
export function assertCanInvoiceJob(order: JobOrder): void {
  assertCanScheduleCrew(order);
  const photos: QcPhoto[] = order.qcPhotos ?? [];
  if (photos.length === 0) {
    throw new BusinessRuleError(
      'QC_PHOTO_REQUIRED',
      'At least one QC photo is required before moving to Invoice/Upsell.'
    );
  }
  if (!order.qcSignOffBy || order.qcSignOffBy.trim().length < 2) {
    throw new BusinessRuleError(
      'QC_SIGNOFF_REQUIRED',
      'QC sign-off name is required before moving to Invoice/Upsell.'
    );
  }
  if (!order.qcSignOffDate || !/^\d{4}-\d{2}-\d{2}$/.test(order.qcSignOffDate)) {
    throw new BusinessRuleError(
      'QC_SIGNOFF_DATE_REQUIRED',
      'QC sign-off date is required before moving to Invoice/Upsell.'
    );
  }
}

/**
 * Unified job order transition validator.
 */
export function assertJobOrderTransition(order: JobOrder, targetStage: JobStage): void {
  if (targetStage === order.stage) return;
  if (order.stage === 'Cancelled' && JOB_SCHEDULED_OR_LATER_STAGES.includes(targetStage)) {
    throw new BusinessRuleError(
      'JOB_CANCELLED',
      'Re-open this cancelled job through DM/Quote Request or Permit/Gate Pass before scheduling.'
    );
  }
  if (targetStage === 'Scheduled Crew' || targetStage === 'QC Photo Sign-off') {
    assertCanScheduleCrew(order);
  }
  if (targetStage === 'Invoice/Upsell') {
    assertCanInvoiceJob(order);
  }
}

/**
 * Renewal Rule: Detect if an open/active renewal follow-up deal already exists for a lease.
 */
export function findExistingRenewalDeal(lease: Lease, allDeals: Deal[]): Deal | undefined {
  return allDeals.find((d) => d.renewalForLeaseId === lease.id && d.stage !== 'Lost');
}

export function assertCanCreateRenewal(lease: Lease, allDeals: Deal[]): void {
  if (lease.status !== 'active') {
    throw new BusinessRuleError(
      'LEASE_NOT_ACTIVE',
      `Cannot create a renewal follow-up for a lease that is already ${lease.status}.`
    );
  }
  const existing = findExistingRenewalDeal(lease, allDeals);
  if (existing) {
    throw new BusinessRuleError(
      'DUPLICATE_RENEWAL',
      `A renewal follow-up already exists for this lease (Deal ${existing.id} in ${existing.stage}).`
    );
  }
}

export function assertLeaseIsActive(lease: Lease): void {
  if (lease.status !== 'active') {
    throw new BusinessRuleError(
      'LEASE_NOT_ACTIVE',
      `This lease is already ${lease.status} and cannot be ended again.`
    );
  }
}

/**
 * Pipeline modal trigger helpers.
 */
export function requiresContractModal(deal: Deal, targetStage: DealStage): boolean {
  if (targetStage !== 'Contract' || deal.stage === 'Contract') return false;
  if (deal.type === 'lease') return !deal.contractLeaseId;
  return !deal.saleRecord;
}

export function requiresHandoverModal(deal: Deal, targetStage: DealStage): boolean {
  return targetStage === 'Handover' && deal.stage !== 'Handover';
}

export function requiresLostReasonModal(deal: Deal, targetStage: DealStage): boolean {
  return targetStage === 'Lost' && deal.stage !== 'Lost';
}

export function requiresScheduleModal(order: JobOrder, targetStage: JobStage): boolean {
  if (targetStage !== 'Scheduled Crew' || order.stage === 'Scheduled Crew') return false;
  try {
    assertCanScheduleCrew(order);
    return false;
  } catch {
    return true;
  }
}

export function requiresQcSignOffModal(order: JobOrder, targetStage: JobStage): boolean {
  if (targetStage !== 'Invoice/Upsell' || order.stage === 'Invoice/Upsell') return false;
  try {
    assertCanInvoiceJob(order);
    return false;
  } catch {
    return true;
  }
}

/**
 * Helper to detect if a job order is an open blocker (permit not approved OR past due date).
 */
export function isOpenBlocker(order: JobOrder): boolean {
  if (JOB_CLOSED_STAGES.includes(order.stage)) return false;
  const permitBlocked = Boolean(order.permitRequired && order.permitStatus !== 'approved');
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate()
  ).padStart(2, '0')}`;
  const overdue = Boolean(order.dueDate && order.dueDate < todayStr);
  return permitBlocked || overdue;
}

/**
 * Validate whether an image URL or data URL is safe to render in <img>.
 */
export function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^https:\/\//i.test(trimmed)) return true;
  if (/^http:\/\//i.test(trimmed)) return true;
  if (/^data:image\/(png|jpe?g|webp|svg\+xml);base64,/i.test(trimmed)) return true;
  return false;
}
