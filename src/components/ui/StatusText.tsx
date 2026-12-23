import {
  DealStage,
  JobPriority,
  JobStage,
  LeaseStatus,
  UnitStatus,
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
    case 'Reserved':
      return 'text-sky-700';
    case 'Closed':
      return 'text-emerald-700';
    case 'Lost':
      return 'text-rose-700';
    case 'Negotiation':
      return 'text-teal-700';
    default:
      return 'text-slate-600';
  }
}

export function jobStageColor(stage: JobStage): string {
  switch (stage) {
    case 'Approved':
      return 'text-teal-700';
    case 'In Progress':
      return 'text-sky-700';
    case 'Completed':
    case 'Billed':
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

export function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}
