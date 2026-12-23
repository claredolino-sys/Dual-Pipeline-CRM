import {
  BusinessRuleError,
  Deal,
  DealStage,
  JobOrder,
  JobStage,
  Lease,
  Unit,
} from '../types/crm';

export const JOB_PRE_APPROVAL_STAGES: JobStage[] = [
  'Requested',
  'Assessment',
  'Quoted',
  'Cancelled',
];

/**
 * Rule 1: Only one active reservation per unit.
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
    (d) => d.id !== deal.id && d.unitId === deal.unitId && d.stage === 'Reserved'
  );
  if (otherReservation) {
    throw new BusinessRuleError(
      'UNIT_ALREADY_RESERVED',
      `${unit.code} already has an active reservation (Deal ${otherReservation.id}). Release that reservation first.`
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
 * Rule 2: Validate lease fields and ensure unit is not reserved by another deal or already sold.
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

export function assertCanCloseLeaseDeal(
  deal: Deal,
  allDeals: Deal[],
  unit: Unit | undefined
): void {
  if (deal.type !== 'lease') {
    throw new BusinessRuleError('NOT_LEASE_DEAL', 'Only lease deals require a lease agreement.');
  }
  if (!unit) {
    throw new BusinessRuleError('UNIT_NOT_FOUND', 'Unit not found.');
  }
  if (unit.status === 'sold') {
    throw new BusinessRuleError('UNIT_ALREADY_SOLD', `${unit.code} is already sold and cannot be leased.`);
  }
  const otherReservation = allDeals.find(
    (d) => d.id !== deal.id && d.unitId === deal.unitId && d.stage === 'Reserved'
  );
  if (otherReservation) {
    throw new BusinessRuleError(
      'UNIT_ALREADY_RESERVED',
      `${unit.code} is reserved by Deal ${otherReservation.id}. Release that reservation before closing another lease.`
    );
  }
}

export function assertCanCloseSaleDeal(
  deal: Deal,
  allDeals: Deal[],
  unit: Unit | undefined
): void {
  if (!unit) {
    throw new BusinessRuleError('UNIT_NOT_FOUND', 'Unit not found.');
  }
  if (unit.status === 'sold' && deal.stage !== 'Closed') {
    throw new BusinessRuleError('UNIT_ALREADY_SOLD', `${unit.code} is already sold.`);
  }
  const otherReservation = allDeals.find(
    (d) => d.id !== deal.id && d.unitId === deal.unitId && d.stage === 'Reserved'
  );
  if (otherReservation) {
    throw new BusinessRuleError(
      'UNIT_ALREADY_RESERVED',
      `${unit.code} is reserved by Deal ${otherReservation.id}. Release that reservation before closing another sale.`
    );
  }
}

/**
 * Rule 3: Moving a deal to Lost requires a non-empty reason.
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
 * Rule 4: A job order cannot move to In Progress (or later execution/billing stages)
 * from any pre-approval or cancelled state.
 */
export function assertJobOrderTransition(order: JobOrder, targetStage: JobStage): void {
  if (targetStage === order.stage) return;
  if (
    (targetStage === 'In Progress' || targetStage === 'Completed' || targetStage === 'Billed') &&
    JOB_PRE_APPROVAL_STAGES.includes(order.stage)
  ) {
    throw new BusinessRuleError(
      'JOB_APPROVAL_REQUIRED',
      `A job order in ${order.stage} must be Approved before moving to ${targetStage}.`
    );
  }
}

/**
 * Rule 5: Detect if a renewal follow-up deal already exists for a lease.
 */
export function findExistingRenewalDeal(lease: Lease, allDeals: Deal[]): Deal | undefined {
  return allDeals.find(
    (d) => d.renewalForLeaseId === lease.id && d.stage !== 'Lost'
  );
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

/**
 * Rule 6: Ensure lease is active before ending it without renewal.
 */
export function assertLeaseIsActive(lease: Lease): void {
  if (lease.status !== 'active') {
    throw new BusinessRuleError(
      'LEASE_NOT_ACTIVE',
      `This lease is already ${lease.status} and cannot be ended again.`
    );
  }
}

/**
 * Helper to determine if a deal transition requires the Lease Form modal (Rule 2).
 */
export function requiresLeaseForm(deal: Deal, targetStage: DealStage): boolean {
  return deal.type === 'lease' && targetStage === 'Closed' && deal.stage !== 'Closed';
}

/**
 * Helper to determine if a deal transition requires the Lost Reason modal (Rule 3).
 */
export function requiresLostReasonModal(deal: Deal, targetStage: DealStage): boolean {
  return targetStage === 'Lost' && deal.stage !== 'Lost';
}
