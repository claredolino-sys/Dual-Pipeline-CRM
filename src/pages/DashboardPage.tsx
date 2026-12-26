import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ErrorState, LoadingState } from '../components/ui/StateViews';
import { reminderTypeLabel } from '../components/ui/StatusText';
import { useCrm } from '../context/CrmContext';
import { findExistingRenewalDeal, isOpenBlocker, JOB_CLOSED_STAGES } from '../data/businessRules';
import { canManageLeases, DealStage, JobStage } from '../types/crm';
import {
  addDaysISO,
  daysFromToday,
  formatDate,
  formatDateTime,
  formatPHP,
  formatPHPCompact,
  isExpiringWithinDays,
  isOverdue,
  isThisMonth,
} from '../utils/format';

const OPEN_DEAL_STAGES: DealStage[] = ['Inquiry', 'Viewing', 'Offer/Docs', 'Contract'];
const OPEN_JOB_STAGES: JobStage[] = [
  'DM/Quote Request',
  'Site Check',
  'Permit/Gate Pass (WPITS)',
  'Scheduled Crew',
  'QC Photo Sign-off',
];

type RenewalPeriod = 'all' | '90d' | 'month';

function shortJobStage(stage: JobStage): string {
  switch (stage) {
    case 'DM/Quote Request':
      return 'Quote';
    case 'Site Check':
      return 'Site';
    case 'Permit/Gate Pass (WPITS)':
      return 'WPITS';
    case 'Scheduled Crew':
      return 'Crew';
    case 'QC Photo Sign-off':
      return 'QC';
    default:
      return stage;
  }
}

export function DashboardPage() {
  const {
    data,
    loading,
    error,
    reload,
    repo,
    user,
    role,
    teamMembers,
    runAction,
    resolveContactName,
    resolveUnitCode,
    resolveMemberName,
  } = useCrm();

  const [renewalPeriod, setRenewalPeriod] = useState<RenewalPeriod>('all');

  const metrics = useMemo(() => {
    if (!data) return null;

    // 1. Occupancy rate: leased units ÷ managed rental units
    const rentalUnits = data.units.filter((u) => u.listingType === 'rent');
    const leasedUnits = rentalUnits.filter((u) => u.status === 'leased');
    const occupancyRate =
      rentalUnits.length > 0 ? Math.round((leasedUnits.length / rentalUnits.length) * 100) : null;

    // 2. Lease renewal rate: renewed ÷ (renewed + ended in period)
    const cutoff90d = addDaysISO(-90);
    const closedLeasesInPeriod = data.leases.filter((l) => {
      if (l.status !== 'renewed' && l.status !== 'ended') return false;
      if (renewalPeriod === 'all') return true;
      const refDate = l.endedAt ?? l.updatedAt ?? l.endDate;
      if (renewalPeriod === 'month') return isThisMonth(refDate);
      return refDate.slice(0, 10) >= cutoff90d;
    });
    const renewedCount = closedLeasesInPeriod.filter((l) => l.status === 'renewed').length;
    const renewalRate =
      closedLeasesInPeriod.length > 0
        ? Math.round((renewedCount / closedLeasesInPeriod.length) * 100)
        : null;

    // 3. Open blockers (permit not approved OR past due date)
    const openBlockers = data.jobOrders.filter((j) => isOpenBlocker(j));

    // 4. Ticket-to-close time (avg days from createdAt to invoicedAt for Invoice/Upsell jobs)
    const invoicedWithTimes = data.jobOrders.filter(
      (j) => j.stage === 'Invoice/Upsell' && j.createdAt && j.invoicedAt
    );
    const avgCloseDays =
      invoicedWithTimes.length > 0
        ? invoicedWithTimes.reduce((sum, j) => {
            const diffMs =
              new Date(j.invoicedAt!).getTime() - new Date(j.createdAt!).getTime();
            return sum + Math.max(0, diffMs / (1000 * 60 * 60 * 24));
          }, 0) / invoicedWithTimes.length
        : null;

    // 5. Crew utilization: bookedHours ÷ availableHoursPerWeek across active vendors
    const activeVendors = data.contacts.filter(
      (c) => c.types.includes('vendor') && c.availability !== 'unavailable'
    );
    const availableHours = activeVendors.reduce(
      (sum, v) => sum + (v.availableHoursPerWeek ?? 0),
      0
    );
    const bookedHours = data.jobOrders
      .filter((j) => j.stage !== 'Cancelled')
      .reduce((sum, j) => sum + (j.bookedHours ?? 0), 0);
    const crewUtilization =
      availableHours > 0 ? Math.round((bookedHours / availableHours) * 100) : null;

    // 6. Revenue mix: recurring (management fees + recurring jobs) vs one-off (commissions + one-off jobs)
    const ownerMap = new Map(data.contacts.map((c) => [c.id, c]));
    const unitMap = new Map(data.units.map((u) => [u.id, u]));
    const mgmtFees = data.leases
      .filter((l) => l.status === 'active')
      .reduce((sum, l) => {
        const unit = unitMap.get(l.unitId);
        const owner = unit ? ownerMap.get(unit.ownerId) : undefined;
        if (!owner) return sum + Math.round(l.monthlyRent * 0.08);
        return (
          sum +
          (owner.feeType === 'fixed'
            ? owner.feeRate ?? 0
            : Math.round((l.monthlyRent * (owner.feeRate ?? 8)) / 100))
        );
      }, 0);
    const recurringJobs = data.jobOrders
      .filter((j) => j.stage !== 'Cancelled' && j.revenueType === 'recurring')
      .reduce((sum, j) => sum + (j.actualCost > 0 ? j.actualCost : j.estimate), 0);
    const recurringRevenue = mgmtFees + recurringJobs;

    const dealCommissions = data.deals
      .filter((d) => d.stage === 'Contract' || d.stage === 'Handover')
      .reduce((sum, d) => sum + (d.commissionAmount ?? 0), 0);
    const oneOffJobs = data.jobOrders
      .filter((j) => j.stage !== 'Cancelled' && j.revenueType !== 'recurring')
      .reduce((sum, j) => sum + (j.actualCost > 0 ? j.actualCost : j.estimate), 0);
    const oneOffRevenue = dealCommissions + oneOffJobs;
    const totalRevenue = recurringRevenue + oneOffRevenue;
    const recurringShare =
      totalRevenue > 0 ? Math.round((recurringRevenue / totalRevenue) * 100) : null;

    const revenueMixChart = [
      { name: 'Recurring', amount: recurringRevenue, fill: '#0f766e' },
      { name: 'One-off', amount: oneOffRevenue, fill: '#475569' },
    ];

    // Pipeline & queue metrics
    const openDeals = data.deals.filter((d) => d.stage !== 'Handover' && d.stage !== 'Lost');
    const openJobs = data.jobOrders.filter((j) => !JOB_CLOSED_STAGES.includes(j.stage));
    const expiringLeases = data.leases
      .filter((l) => l.status === 'active' && isExpiringWithinDays(l.endDate, 60))
      .sort((a, b) => (daysFromToday(a.endDate) ?? 999) - (daysFromToday(b.endDate) ?? 999));
    const overdueFollowUps = openDeals
      .filter((d) => isOverdue(d.nextFollowUp))
      .sort((a, b) => (daysFromToday(a.nextFollowUp) ?? 0) - (daysFromToday(b.nextFollowUp) ?? 0));
    const openReminders = data.reminders
      .filter((r) => r.status === 'open')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const dealChart = OPEN_DEAL_STAGES.map((stage) => ({
      stage,
      count: openDeals.filter((d) => d.stage === stage).length,
    }));

    const jobChart = OPEN_JOB_STAGES.map((stage) => ({
      stage: shortJobStage(stage),
      fullStage: stage,
      count: openJobs.filter((j) => j.stage === stage).length,
    }));

    return {
      occupancyRate,
      leasedCount: leasedUnits.length,
      rentalCount: rentalUnits.length,
      renewalRate,
      renewedCount,
      endedTotal: closedLeasesInPeriod.length,
      openBlockers,
      avgCloseDays,
      invoicedCount: invoicedWithTimes.length,
      crewUtilization,
      bookedHours,
      availableHours,
      recurringRevenue,
      oneOffRevenue,
      totalRevenue,
      recurringShare,
      revenueMixChart,
      openDeals,
      openJobs,
      expiringLeases,
      overdueFollowUps,
      openReminders,
      dealChart,
      jobChart,
    };
  }, [data, renewalPeriod]);

  if (loading) return <LoadingState label="Loading executive dashboard…" />;
  if (error || !data || !metrics) {
    return <ErrorState message={error ?? 'Unable to load dashboard.'} onRetry={reload} />;
  }

  const defaultAgentId = teamMembers.find((m) => m.role === 'agent')?.id ?? user.uid;
  const recentActivities = [...data.activities]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 6);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Executive Dashboard
          </h1>
          <p className="text-sm text-slate-500">
            Snapshot across Makati, BGC, and Quezon City · All amounts in PHP
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500">
          <label className="inline-flex items-center gap-1.5">
            <span>Renewal window:</span>
            <select
              value={renewalPeriod}
              onChange={(e) => setRenewalPeriod(e.target.value as RenewalPeriod)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700"
            >
              <option value="all">All time</option>
              <option value="90d">Last 90d</option>
              <option value="month">This month</option>
            </select>
          </label>
          <span className="hidden tabular-nums sm:inline">
            Today · {formatDate(new Date().toISOString())}
          </span>
        </div>
      </div>

      {/* 6 Executive KPIs (show — when denominator is zero) */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 lg:grid-cols-3 xl:grid-cols-6">
        <Link to="/units" className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5">
          <p className="truncate text-xs font-medium text-slate-500">Occupancy Rate</p>
          <p className="mt-2 font-mono text-xl font-semibold text-teal-700 tabular-nums sm:text-2xl">
            {metrics.occupancyRate !== null ? `${metrics.occupancyRate}%` : '—'}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500 tabular-nums">
            {metrics.leasedCount} / {metrics.rentalCount} rentals
          </p>
        </Link>

        <Link to="/leases" className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5">
          <p className="truncate text-xs font-medium text-slate-500">Renewal Rate</p>
          <p className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums sm:text-2xl">
            {metrics.renewalRate !== null ? `${metrics.renewalRate}%` : '—'}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500 tabular-nums">
            {metrics.renewedCount} / {metrics.endedTotal} closed leases
          </p>
        </Link>

        <Link
          to="/service-pipeline"
          className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5"
        >
          <p className="truncate text-xs font-medium text-slate-500">Open Blockers</p>
          <p
            className={`mt-2 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
              metrics.openBlockers.length > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {metrics.openBlockers.length}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">permit or overdue</p>
        </Link>

        <Link
          to="/service-pipeline"
          className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5"
        >
          <p className="truncate text-xs font-medium text-slate-500">Ticket-to-Close</p>
          <p className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums sm:text-2xl">
            {metrics.avgCloseDays !== null ? `${metrics.avgCloseDays.toFixed(1)}d` : '—'}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500 tabular-nums">
            avg ({metrics.invoicedCount} invoiced)
          </p>
        </Link>

        <Link
          to="/contacts"
          className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5"
        >
          <p className="truncate text-xs font-medium text-slate-500">Crew Utilization</p>
          <p className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums sm:text-2xl">
            {metrics.crewUtilization !== null ? `${metrics.crewUtilization}%` : '—'}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500 tabular-nums">
            {metrics.bookedHours}h / {metrics.availableHours}h wk
          </p>
        </Link>

        <div className="min-w-0 bg-white p-4 sm:p-5">
          <p className="truncate text-xs font-medium text-slate-500">Revenue Mix</p>
          <p className="mt-2 truncate font-mono text-xl font-semibold text-teal-700 tabular-nums sm:text-2xl">
            {metrics.recurringShare !== null ? `${metrics.recurringShare}%` : '—'}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            recurring ({formatPHPCompact(metrics.totalRevenue)})
          </p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900">
                Leasing &amp; Sales Pipeline
              </h2>
              <p className="text-xs text-slate-500">{metrics.openDeals.length} open deals</p>
            </div>
            <Link
              to="/property-pipeline"
              className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline"
            >
              View board
            </Link>
          </div>
          <div className="h-52 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.dealChart} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="stage"
                  interval={0}
                  tick={{ fontSize: 10, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  contentStyle={{ borderRadius: '6px', borderColor: '#cbd5e1', fontSize: '12px' }}
                />
                <Bar dataKey="count" name="Deals" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={40} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900">
                Service &amp; Move-In Queue
              </h2>
              <p className="text-xs text-slate-500">{metrics.openJobs.length} open jobs</p>
            </div>
            <Link
              to="/service-pipeline"
              className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline"
            >
              View board
            </Link>
          </div>
          <div className="h-52 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.jobChart} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="stage"
                  interval={0}
                  tick={{ fontSize: 10, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  contentStyle={{ borderRadius: '6px', borderColor: '#cbd5e1', fontSize: '12px' }}
                />
                <Bar dataKey="count" name="Jobs" fill="#334155" radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900">Revenue Mix</h2>
              <p className="text-xs text-slate-500">Recurring vs one-off (PHP)</p>
            </div>
            <Link
              to="/owner-statements"
              className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline"
            >
              Statements
            </Link>
          </div>
          <div className="h-40 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={metrics.revenueMixChart}
                layout="vertical"
                margin={{ top: 4, right: 12, left: 6, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 10, fill: '#475569' }}
                  tickFormatter={(v: number) => formatPHPCompact(v)}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={68}
                  tick={{ fontSize: 11, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value) => formatPHP(Number(value))}
                  contentStyle={{ borderRadius: '6px', borderColor: '#cbd5e1', fontSize: '12px' }}
                />
                <Bar dataKey="amount" radius={[0, 4, 4, 0]} maxBarSize={28}>
                  {metrics.revenueMixChart.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-xs tabular-nums">
            <span className="text-teal-700 font-medium">
              Recurring: {formatPHPCompact(metrics.recurringRevenue)}
            </span>
            <span className="text-slate-600 font-medium">
              One-off: {formatPHPCompact(metrics.oneOffRevenue)}
            </span>
          </div>
        </section>
      </div>

      {/* Actionable Queues */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Active Reminders ({metrics.openReminders.length})
            </h2>
            <Link
              to="/reminders"
              className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline"
            >
              Open queue
            </Link>
          </div>
          {metrics.openReminders.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">All reminders are handled.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {metrics.openReminders.slice(0, 5).map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 py-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{r.title}</p>
                    <p className="mt-0.5 text-slate-500">
                      {reminderTypeLabel(r.type)} · {resolveUnitCode(r.unitId)}
                    </p>
                  </div>
                  <span className="shrink-0 text-slate-500 tabular-nums whitespace-nowrap">
                    {formatDate(r.dueDate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">Leases Expiring Soon</h2>
            {canManageLeases(role) && (
              <Link
                to="/leases"
                className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline"
              >
                Manage leases
              </Link>
            )}
          </div>
          {metrics.expiringLeases.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">No leases expiring within the next 60 days.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {metrics.expiringLeases.slice(0, 5).map((lease) => {
                const daysLeft = daysFromToday(lease.endDate) ?? 0;
                const existing = findExistingRenewalDeal(lease, data.deals);
                return (
                  <li
                    key={lease.id}
                    className="flex flex-col items-start gap-2 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <Link
                        to={`/units/${lease.unitId}`}
                        className="font-mono font-medium text-teal-800 hover:underline"
                      >
                        {resolveUnitCode(lease.unitId)}
                      </Link>
                      <p className="truncate text-sm font-medium text-slate-900">
                        {resolveContactName(lease.tenantId)}
                      </p>
                      <p className="text-amber-700 tabular-nums">
                        Ends {formatDate(lease.endDate)} · {daysLeft}d left
                      </p>
                    </div>
                    {canManageLeases(role) && (
                      <button
                        type="button"
                        disabled={Boolean(existing)}
                        onClick={() =>
                          runAction(
                            () => repo.createRenewalFollowUp(lease.id, defaultAgentId, user.uid),
                            `Renewal follow-up created for ${resolveUnitCode(lease.unitId)}`
                          )
                        }
                        className="shrink-0 whitespace-nowrap rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600"
                      >
                        {existing ? `Open (${existing.stage})` : 'Renew'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">Overdue Follow-ups</h2>
            <Link
              to="/property-pipeline"
              className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline"
            >
              Open pipeline
            </Link>
          </div>
          {metrics.overdueFollowUps.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">All deal follow-ups are on schedule.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {metrics.overdueFollowUps.slice(0, 5).map((deal) => (
                <li
                  key={deal.id}
                  className="flex items-start justify-between gap-3 py-3 text-xs sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {resolveContactName(deal.contactId)}
                    </p>
                    <p className="break-words text-slate-500">
                      <span className="font-mono text-teal-800">{resolveUnitCode(deal.unitId)}</span>{' '}
                      · {deal.stage}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-medium text-rose-700 tabular-nums">
                      {formatDate(deal.nextFollowUp)}
                    </p>
                    <p className="font-mono text-slate-600 tabular-nums">
                      {formatPHPCompact(deal.value)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recent Activity */}
      <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
        <h2 className="border-b border-slate-100 pb-3 text-sm font-semibold text-slate-900">
          Recent Activity
        </h2>
        {recentActivities.length === 0 ? (
          <p className="py-6 text-sm text-slate-500">No activity recorded yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {recentActivities.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between"
              >
                <p className="break-words text-sm text-slate-800">{entry.text}</p>
                <p className="shrink-0 text-xs text-slate-500 tabular-nums sm:ml-4">
                  {resolveMemberName(entry.userId)} · {formatDateTime(entry.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
