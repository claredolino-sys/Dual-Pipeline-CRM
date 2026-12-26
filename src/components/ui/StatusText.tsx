import {
  DealStage,
  JobPriority,
  JobStage,
  LeaseStatus,
  PaymentStatus,
  PermitStatus,
  ReminderStatus,
  ReminderType,
  UnitStatus,
  VendorAvailability,
} from '../../types/crm';

export function unitStatusLabel(status: UnitStatus): string {
  switch (status) {
    case 'vacant':
      return 'Vacant';
    case 'listed':
      return 'Listed';
    case 'reserved':
      return 'Reserved';
    case 'leased':
      return 'Leased';
    case 'sold':
      return 'Sold';
  }
}

export function unitStatusColor(status: UnitStatus): string {
  switch (status) {
    case 'vacant':
      return 'text-amber-700';
    case 'listed':
      return 'text-teal-700';
    case 'reserved':
      return 'text-sky-700';
    case 'leased':
      return 'text-emerald-700';
    case 'sold':
      return 'text-slate-600';
  }
}

export function dealStageColor(stage: DealStage): string {
  switch (stage) {
    case 'Offer/Docs':
      return 'text-sky-700';
    case 'Contract':
      return 'text-teal-700';
    case 'Handover':
      return 'text-emerald-700';
    case 'Lost':
      return 'text-rose-700';
    default:
      return 'text-slate-600';
  }
}

export function jobStageColor(stage: JobStage): string {
  switch (stage) {
    case 'Permit/Gate Pass (WPITS)':
      return 'text-amber-700';
    case 'Scheduled Crew':
      return 'text-sky-700';
    case 'QC Photo Sign-off':
      return 'text-teal-700';
    case 'Invoice/Upsell':
      return 'text-emerald-700';
    case 'Cancelled':
      return 'text-rose-700';
    default:
      return 'text-slate-600';
  }
}

export function priorityColor(priority: JobPriority): string {
  switch (priority) {
    case 'urgent':
      return 'text-rose-700 font-semibold';
    case 'high':
      return 'text-amber-700 font-medium';
    case 'medium':
      return 'text-slate-700';
    case 'low':
      return 'text-slate-500';
  }
}

export function leaseStatusColor(status: LeaseStatus): string {
  switch (status) {
    case 'active':
      return 'text-emerald-700';
    case 'renewed':
      return 'text-teal-700';
    case 'ended':
      return 'text-slate-500';
  }
}

export function paymentStatusColor(status?: PaymentStatus): string {
  switch (status) {
    case 'current':
      return 'text-emerald-700';
    case 'due':
      return 'text-amber-700';
    case 'overdue':
      return 'text-rose-700 font-medium';
    default:
      return 'text-slate-500';
  }
}

export function vendorAvailabilityColor(availability?: VendorAvailability): string {
  switch (availability) {
    case 'available':
      return 'text-emerald-700';
    case 'busy':
      return 'text-amber-700';
    case 'unavailable':
      return 'text-rose-700';
    default:
      return 'text-slate-500';
  }
}

export function permitStatusLabel(status?: PermitStatus): string {
  switch (status) {
    case 'not_filed':
      return 'Not filed';
    case 'filed':
      return 'Filed';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    default:
      return 'Not filed';
  }
}

export function permitStatusColor(status?: PermitStatus): string {
  switch (status) {
    case 'approved':
      return 'text-emerald-700';
    case 'filed':
      return 'text-amber-700';
    case 'rejected':
      return 'text-rose-700 font-medium';
    default:
      return 'text-slate-500';
  }
}

export function reminderTypeLabel(type: ReminderType): string {
  switch (type) {
    case 'renewal':
      return 'Renewal';
    case 'pest_control':
      return 'Pest Control';
    case 'ac_cleaning':
      return 'AC Cleaning';
    case 'move_in_bundle':
      return 'Move-in Bundle';
  }
}

export function reminderStatusColor(status: ReminderStatus): string {
  switch (status) {
    case 'open':
      return 'text-teal-700 font-medium';
    case 'snoozed':
      return 'text-amber-700';
    case 'completed':
      return 'text-emerald-700';
    case 'dismissed':
    case 'cancelled':
      return 'text-slate-500';
  }
}

export function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}
