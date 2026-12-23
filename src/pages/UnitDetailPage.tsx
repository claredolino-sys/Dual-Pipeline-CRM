import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Mail, Phone } from 'lucide-react';
import { ActivityTimeline } from '../components/ActivityTimeline';
import { ErrorState, LoadingState } from '../components/ui/StateViews';
import {
  dealStageColor,
  jobStageColor,
  leaseStatusColor,
  priorityColor,
  unitStatusColor,
  unitStatusLabel,
} from '../components/ui/StatusText';
import { useCrm } from '../context/CrmContext';
import { findExistingRenewalDeal } from '../data/businessRules';
import {
  canCreateDeleteUnits,
  canManageLeases,
} from '../types/crm';
import { daysFromToday, formatDate, formatPHP } from '../utils/format';

export function UnitDetailPage() {
  const { unitId } = useParams<{ unitId: string }>();
  const { data, loading, error, reload, repo, user, role, runAction, resolveContactName } = useCrm();

  if (loading) return <LoadingState label="Loading unit record…" />;
  if (error || !data) return <ErrorState message={error ?? 'Unable to load unit.'} onRetry={reload} />;

  const unit = data.units.find((u) => u.id === unitId);
  if (!unit) {
    return (
      <div className="space-y-4">
        <Link to="/units" className="inline-flex items-center gap-1.5 text-sm text-teal-700 hover:underline">
          <ArrowLeft className="h-4 w-4" />
          Back to units
        </Link>
        <ErrorState message="This unit could not be found." />
      </div>
    );
  }

  const owner = data.contacts.find((c) => c.id === unit.ownerId);
  const unitLeases = data.leases
    .filter((l) => l.unitId === unit.id)
    .sort((a, b) => (a.status === 'active' ? -1 : b.status === 'active' ? 1 : 0));
  const activeLease = unitLeases.find((l) => l.status === 'active');
  const tenant = activeLease ? data.contacts.find((c) => c.id === activeLease.tenantId) : undefined;
  const unitDeals = data.deals.filter((d) => d.unitId === unit.id);
  const unitJobs = data.jobOrders.filter((j) => j.unitId === unit.id);
  const unitActivities = data.activities.filter(
    (a) =>
      (a.relatedType === 'unit' && a.relatedId === unit.id) ||
      (activeLease && a.relatedType === 'lease' && a.relatedId === activeLease.id) ||
      (a.relatedType === 'deal' && unitDeals.some((d) => d.id === a.relatedId)) ||
      (a.relatedType === 'jobOrder' && unitJobs.some((j) => j.id === a.relatedId))
  );

  const daysLeft = activeLease ? daysFromToday(activeLease.endDate) : null;
  const expiringSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 60;
  const existingRenewal = activeLease ? findExistingRenewalDeal(activeLease, data.deals) : undefined;

  const handleRelist = () => {
    runAction(
      () => repo.saveUnit({ ...unit, status: 'listed' }, user.uid),
      `${unit.code} relisted`
    );
  };

  const handleCreateRenewal = () => {
    if (!activeLease) return;
    runAction(
      () => repo.createRenewalFollowUp(activeLease.id, user.uid, user.uid),
      'Renewal follow-up created in Property Pipeline'
    );
  };

  const handleEndLease = (relist: boolean) => {
    if (!activeLease) return;
    runAction(
      () => repo.endLeaseWithoutRenewal(activeLease.id, relist, user.uid),
      relist ? `Lease ended and ${unit.code} relisted` : `Lease ended; ${unit.code} set to vacant`
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/units"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-teal-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to units
        </Link>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-medium text-teal-800">{unit.code}</span>
              <span aria-hidden="true">·</span>
              <span>{unit.city}</span>
              <span aria-hidden="true">·</span>
              <span className={unitStatusColor(unit.status) + ' font-medium'}>
                {unitStatusLabel(unit.status)}
              </span>
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
              {unit.building}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {unit.type} · <span className="tabular-nums">{unit.sizeSqm} sqm</span> ·{' '}
              {unit.furnishing} ·{' '}
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {formatPHP(unit.price)}
                {unit.listingType === 'rent' ? ' /mo' : ''}
              </span>
            </p>
          </div>

          {unit.status === 'vacant' && canCreateDeleteUnits(role) && (
            <button
              type="button"
              onClick={handleRelist}
              className="w-full rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600 whitespace-nowrap sm:w-auto"
            >
              Relist unit
            </button>
          )}
        </div>
      </div>

      {/* Owner & Active Tenant */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-slate-900">Owner</h2>
          {owner ? (
            <div className="mt-3 space-y-1.5">
              <p className="text-base font-medium text-slate-900">{owner.name}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {owner.phone}
                </span>
                <span className="inline-flex min-w-0 items-center gap-1.5 break-all">
                  <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {owner.email}
                </span>
              </div>
              {owner.notes && <p className="break-words pt-1 text-xs leading-relaxed text-slate-500">{owner.notes}</p>}
            </div>
          ) : unit.ownerName ? (
            <div className="mt-3 space-y-1">
              <p className="text-base font-medium text-slate-900">{unit.ownerName}</p>
              <p className="text-xs text-slate-500">
                Contact phone, email, and notes are visible to Admin and Agent roles only.
              </p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">No owner assigned.</p>
          )}
        </section>

        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Current Lease & Tenant</h2>
            {activeLease && (
              <span className={`text-xs font-medium ${leaseStatusColor(activeLease.status)}`}>
                Active
              </span>
            )}
          </div>
          {activeLease ? (
            <div className="mt-3 space-y-2">
              <p className="text-base font-medium text-slate-900">
                {tenant?.name ?? resolveContactName(activeLease.tenantId)}
              </p>
              <p className="text-sm text-slate-600 tabular-nums">
                {formatDate(activeLease.startDate)} – {formatDate(activeLease.endDate)} ·{' '}
                <span className="font-mono font-medium text-slate-900">
                  {formatPHP(activeLease.monthlyRent)}
                </span>{' '}
                /mo
              </p>
              <p className="text-xs text-slate-500 tabular-nums">
                Deposit: {formatPHP(activeLease.deposit)} · Due day {activeLease.paymentDay}
              </p>

              {expiringSoon && (
                <p className="pt-1 text-xs font-medium text-amber-700">
                  Expiring in {daysLeft} {daysLeft === 1 ? 'day' : 'days'}
                </p>
              )}

              {canManageLeases(role) && (
                <div className="flex flex-wrap gap-2 pt-2">
                  {expiringSoon && (
                    <button
                      type="button"
                      onClick={handleCreateRenewal}
                      disabled={Boolean(existingRenewal)}
                      className="rounded-md bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600 sm:py-1.5"
                    >
                      {existingRenewal
                        ? `Renewal in ${existingRenewal.stage}`
                        : 'Create renewal follow-up'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleEndLease(false)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:py-1.5"
                  >
                    End lease (vacant)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEndLease(true)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:py-1.5"
                  >
                    End & relist
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">
              No active lease on this unit.
            </p>
          )}
        </section>
      </div>

      {/* Deals & Job Orders */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Deals ({unitDeals.length})</h2>
            <Link to="/property-pipeline" className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline">
              Open pipeline
            </Link>
          </div>
          {unitDeals.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No deals linked to this unit.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {unitDeals.map((deal) => (
                <li key={deal.id} className="flex items-start justify-between gap-3 py-2.5 text-sm sm:items-center">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">
                      {resolveContactName(deal.contactId)}
                    </p>
                    <p className="text-xs text-slate-500 capitalize">
                      {deal.type} · Follow-up {formatDate(deal.nextFollowUp)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={`text-xs font-medium ${dealStageColor(deal.stage)}`}>{deal.stage}</p>
                    <p className="font-mono text-xs text-slate-700 tabular-nums">
                      {formatPHP(deal.value)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Job Orders ({unitJobs.length})</h2>
            <Link to="/service-pipeline" className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline">
              Open pipeline
            </Link>
          </div>
          {unitJobs.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No service requests for this unit.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {unitJobs.map((job) => (
                <li key={job.id} className="flex items-start justify-between gap-3 py-2.5 text-sm sm:items-center">
                  <div className="min-w-0">
                    <p className="break-words font-medium text-slate-900">{job.title}</p>
                    <p className="text-xs text-slate-500 capitalize">
                      {job.category} ·{' '}
                      <span className={priorityColor(job.priority)}>{job.priority}</span> · Due{' '}
                      {formatDate(job.dueDate)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={`text-xs font-medium ${jobStageColor(job.stage)}`}>{job.stage}</p>
                    <p className="font-mono text-xs text-slate-700 tabular-nums">
                      {formatPHP(job.actualCost > 0 ? job.actualCost : job.estimate)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Timeline */}
      <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="mb-4 text-sm font-semibold text-slate-900">Activity Timeline</h2>
        <ActivityTimeline
          relatedType="unit"
          relatedId={unit.id}
          activities={unitActivities}
        />
      </section>
    </div>
  );
}
