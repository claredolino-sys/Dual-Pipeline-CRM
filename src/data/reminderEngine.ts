import {
  Contact,
  Deal,
  Lease,
  Reminder,
  Unit,
} from '../types/crm';
import { addDaysISO, createId, formatDate, parseDateInput, toISODateLocal } from '../utils/format';

export const DEFAULT_AC_INTERVAL_MONTHS = 6;
export const PEST_INTERVAL_MONTHS = 3;
export const RENEWAL_OFFSETS_DAYS = [90, 60, 30] as const;

function addMonthsISO(isoDate: string, months: number): string {
  const d = parseDateInput(isoDate) ?? new Date();
  const next = new Date(d.getFullYear(), d.getMonth() + months, d.getDate());
  return toISODateLocal(next);
}

/**
 * Build deterministic in-app renewal and upsell reminders for active leases and signed contracts.
 * Guarantees each reminder is created at most once per lease/deal and trigger date via `dedupKey`.
 */
export function computeMissingReminders(params: {
  leases: Lease[];
  deals: Deal[];
  units: Unit[];
  contacts: Contact[];
  existingReminders: Reminder[];
  acIntervalMonths?: number;
  defaultAgentId?: string;
}): Reminder[] {
  const {
    leases,
    deals,
    units,
    contacts,
    existingReminders,
    acIntervalMonths = DEFAULT_AC_INTERVAL_MONTHS,
    defaultAgentId = 'usr-agent-1',
  } = params;

  const existingKeys = new Set(existingReminders.map((r) => r.dedupKey));
  const unitMap = new Map(units.map((u) => [u.id, u]));
  const contactMap = new Map(contacts.map((c) => [c.id, c]));
  const todayISO = addDaysISO(0);
  const horizonISO = addDaysISO(95);
  const nowISO = new Date().toISOString();
  const created: Reminder[] = [];

  const pushIfNew = (item: Omit<Reminder, 'id' | 'createdAt' | 'updatedAt'>) => {
    if (existingKeys.has(item.dedupKey)) return;
    existingKeys.add(item.dedupKey);
    created.push({
      ...item,
      id: createId('rem'),
      createdAt: nowISO,
      updatedAt: nowISO,
    });
  };

  for (const lease of leases) {
    if (lease.status !== 'active') continue;
    const unit = unitMap.get(lease.unitId);
    const tenant = contactMap.get(lease.tenantId);
    const unitCode = unit?.code ?? lease.unitId;
    const tenantName = tenant?.name ?? 'Tenant';
    const linkedDeal = deals.find((d) => d.contractLeaseId === lease.id || d.renewalForLeaseId === lease.id);
    const assignedAgentId = linkedDeal?.agentId ?? defaultAgentId;
    const channelHint = tenant?.preferredChannel ? ` via ${tenant.preferredChannel}` : '';

    // 1. Lease Renewal triggers: 90, 60, and 30 days before lease end
    for (const offset of RENEWAL_OFFSETS_DAYS) {
      const triggerDate = addDaysISO(-offset, parseDateInput(lease.endDate) ?? new Date());
      // Surface reminders whose trigger date is within the next 15 days or already reached (before lease ends)
      if (triggerDate <= addDaysISO(15) && lease.endDate >= todayISO) {
        pushIfNew({
          dedupKey: `lease:${lease.id}:renewal:${offset}d:${triggerDate}`,
          type: 'renewal',
          status: 'open',
          title: `${offset}-day renewal check · ${unitCode}`,
          messageDraft: `Hi ${tenantName}, your lease for ${unitCode} ends on ${formatDate(
            lease.endDate
          )} (${offset}-day notice). Would you like to discuss renewal terms or schedule a turnover check? Reply${channelHint} anytime.`,
          dueDate: triggerDate,
          leaseId: lease.id,
          unitId: lease.unitId,
          contactId: lease.tenantId,
          assignedAgentId,
          triggerLabel: `${offset} days before lease end`,
        });
      }
    }

    // 2. Recurring Pest Control suggestion (every 3 months from lease start)
    let cyclePest = 1;
    while (cyclePest <= 12) {
      const dueDate = addMonthsISO(lease.startDate, cyclePest * PEST_INTERVAL_MONTHS);
      if (dueDate > lease.endDate || dueDate > horizonISO) break;
      if (dueDate >= addDaysISO(-14)) {
        pushIfNew({
          dedupKey: `lease:${lease.id}:pest:${dueDate}`,
          type: 'pest_control',
          status: 'open',
          title: `Pest control suggestion · ${unitCode}`,
          messageDraft: `Hi ${tenantName}, it's been ${cyclePest * PEST_INTERVAL_MONTHS} months into your stay at ${unitCode}. Would you like to book our partner pest control crew package? We can handle the building gate pass (WPITS) for you.`,
          dueDate,
          leaseId: lease.id,
          unitId: lease.unitId,
          contactId: lease.tenantId,
          assignedAgentId,
          triggerLabel: `Every ${PEST_INTERVAL_MONTHS} months`,
        });
      }
      cyclePest += 1;
    }

    // 3. Recurring AC Cleaning suggestion (editable interval, default 6 months)
    const safeAcMonths = Math.max(1, Math.min(24, Math.round(acIntervalMonths)));
    let cycleAc = 1;
    while (cycleAc <= 12) {
      const dueDate = addMonthsISO(lease.startDate, cycleAc * safeAcMonths);
      if (dueDate > lease.endDate || dueDate > horizonISO) break;
      if (dueDate >= addDaysISO(-14)) {
        pushIfNew({
          dedupKey: `lease:${lease.id}:ac:${safeAcMonths}m:${dueDate}`,
          type: 'ac_cleaning',
          status: 'open',
          title: `AC cleaning suggestion · ${unitCode}`,
          messageDraft: `Hi ${tenantName}, we recommend scheduling your split-type AC deep cleaning at ${unitCode} every ${safeAcMonths} months to keep cooling efficient and lower power bills. Reply${channelHint} to reserve a crew slot.`,
          dueDate,
          leaseId: lease.id,
          unitId: lease.unitId,
          contactId: lease.tenantId,
          assignedAgentId,
          triggerLabel: `Every ${safeAcMonths} months`,
        });
      }
      cycleAc += 1;
    }
  }

  // 4. Contract signed -> Move-in bundle offer
  for (const deal of deals) {
    if ((deal.stage !== 'Contract' && deal.stage !== 'Handover') || !deal.contractSignedAt) continue;
    const unit = unitMap.get(deal.unitId);
    const contact = contactMap.get(deal.contactId);
    const unitCode = unit?.code ?? deal.unitId;
    const contactName = contact?.name ?? 'Client';
    const signedDate = toISODateLocal(parseDateInput(deal.contractSignedAt) ?? new Date());
    pushIfNew({
      dedupKey: `deal:${deal.id}:movein:${signedDate}`,
      type: 'move_in_bundle',
      status: 'open',
      title: `Move-in bundle offer · ${unitCode}`,
      messageDraft: `Congratulations on signing for ${unitCode}, ${contactName}! Ask us about our Move-In Bundle (accredited movers, deep clean, AC check, and WPITS gate pass coordination) before your turnover date.`,
      dueDate: signedDate,
      leaseId: deal.contractLeaseId,
      dealId: deal.id,
      unitId: deal.unitId,
      contactId: deal.contactId,
      assignedAgentId: deal.agentId,
      triggerLabel: 'Contract signed',
    });
  }

  return created;
}
