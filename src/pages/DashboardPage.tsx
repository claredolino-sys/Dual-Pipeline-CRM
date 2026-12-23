import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ErrorState, LoadingState } from '../components/ui/StateViews';
import { useCrm } from '../context/CrmContext';
import { findExistingRenewalDeal } from '../data/businessRules';
import {
  canManageLeases,
  DealStage,
  JobStage,
} from '../types/crm';
import {
  daysFromToday,
  formatDate,
  formatDateTime,
  formatPHP,
  formatPHPCompact,
  isExpiringWithinDays,
  isOverdue,
  isThisMonth,
} from '../utils/format';

const OPEN_DEAL_STAGES: DealStage[] = ['Inquiry', 'Qualified', 'Viewing', 'Negotiation', 'Reserved'];
const OPEN_JOB_STAGES: JobStage[] = ['Requested', 'Assessment', 'Quoted', 'Approved', 'In Progress'];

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

  const metrics = useMemo(() => {
    if (!data) return null;

    const vacantUnits = data.units.filter((u) => u.status === 'vacant');
    const openDeals = data.deals.filter(
      (d) => d.stage !== 'Closed' && d.stage !== 'Lost'
    );
    const openJobs = data.jobOrders.filter(
      (j) => j.stage !== 'Completed' && j.stage !== 'Billed' && j.stage !== 'Cancelled'
    );
    const expiringLeases = data.leases
      .filter((l) => l.status === 'active' && isExpiringWithinDays(l.endDate, 60))
      .sort((a, b) => (daysFromToday(a.endDate) ?? 999) - (daysFromToday(b.endDate) ?? 999));
    const overdueFollowUps = openDeals
      .filter((d) => isOverdue(d.nextFollowUp))
      .sort((a, b) => (daysFromToday(a.nextFollowUp) ?? 0) - (daysFromToday(b.nextFollowUp) ?? 0));
    const closedThisMonth = data.deals.filter(
      (d) => d.stage === 'Closed' && isThisMonth(d.closedAt ?? d.updatedAt)
    );
    const closedValueThisMonth = closedThisMonth.reduce((sum, d) => sum + d.value, 0);

    const dealChart = OPEN_DEAL_STAGES.map((stage) => ({
      stage,
      count: openDeals.filter((d) => d.stage === stage).length,
    }));

    const jobChart = OPEN_JOB_STAGES.map((stage) => ({
      stage: stage === 'In Progress' ? 'In Prog.' : stage,
      fullStage: stage,
      count: openJobs.filter((j) => j.stage === stage).length,
    }));

    return {
      vacantUnits,
      openDeals,
      openJobs,
      expiringLeases,
      overdueFollowUps,
      closedThisMonth,
      closedValueThisMonth,
      dealChart,
      jobChart,
    };
  }, [data]);

  if (loading) return <LoadingState label="Loading dashboard metrics…" />;
  if (error || !data || !metrics) {
    return <ErrorState message={error ?? 'Unable to load dashboard.'} onRetry={reload} />;
  }

  const defaultAgentId = teamMembers.find((m) => m.role === 'agent')?.id ?? user.uid;
  const recentActivities = [...data.activities]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 6);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Portfolio Overview</h1>
          <p className="text-sm text-slate-500">
            Snapshot across Makati, BGC, and Quezon City · All amounts in PHP
          </p>
        </div>
        <p className="text-xs text-slate-500 tabular-nums">
          Today · {formatDate(new Date().toISOString())}
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 lg:grid-cols-3 xl:grid-cols-6">
        <Link to="/units" className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5">
          <p className="truncate text-xs font-medium text-slate-500">Vacant Units</p>
          <p className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums sm:text-2xl">
            {metrics.vacantUnits.length}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">of {data.units.length} total</p>
        </Link>

        <Link to="/property-pipeline" className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5">
          <p className="truncate text-xs font-medium text-slate-500">Open Deals</p>
          <p className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums sm:text-2xl">
            {metrics.openDeals.length}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {metrics.openDeals.filter((d) => d.stage === 'Reserved').length} reserved
          </p>
        </Link>

        <Link to="/service-pipeline" className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5">
          <p className="truncate text-xs font-medium text-slate-500">Open Jobs</p>
          <p className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums sm:text-2xl">
            {metrics.openJobs.length}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {metrics.openJobs.filter((j) => j.stage === 'In Progress').length} in progress
          </p>
        </Link>

        <Link to="/leases" className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5">
          <p className="truncate text-xs font-medium text-slate-500">Expiring in 60d</p>
          <p
            className={`mt-2 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
              metrics.expiringLeases.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {metrics.expiringLeases.length}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">active leases</p>
        </Link>

        <Link to="/property-pipeline" className="min-w-0 bg-white p-4 transition-colors hover:bg-slate-50 sm:p-5">
          <p className="truncate text-xs font-medium text-slate-500">Overdue</p>
          <p
            className={`mt-2 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
              metrics.overdueFollowUps.length > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {metrics.overdueFollowUps.length}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">follow-ups</p>
        </Link>

        <div className="min-w-0 bg-white p-4 sm:p-5">
          <p className="truncate text-xs font-medium text-slate-500">Closed (Month)</p>
          <p className="mt-2 truncate font-mono text-xl font-semibold text-teal-700 tabular-nums sm:text-2xl">
            {formatPHPCompact(metrics.closedValueThisMonth)}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500 tabular-nums">
            {metrics.closedThisMonth.length}{' '}
            {metrics.closedThisMonth.length === 1 ? 'deal' : 'deals'}
          </p>
        </div>
      </div>

      {/* Pipeline charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900">Open Deals by Stage</h2>
              <p className="text-xs text-slate-500">Property pipeline volume</p>
            </div>
            <Link to="/property-pipeline" className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline">
              View board
            </Link>
          </div>
          <div className="h-56 w-full min-w-0 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.dealChart} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="stage"
                  interval={0}
                  tick={{ fontSize: 10, fill: '#475569' }}
                  tickFormatter={(v: string) => (v.length > 7 ? `${v.slice(0, 5)}.` : v)}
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
                  contentStyle={{
                    borderRadius: '6px',
                    borderColor: '#cbd5e1',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Deals" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900">Open Job Orders by Stage</h2>
              <p className="text-xs text-slate-500">Service workflow queue</p>
            </div>
            <Link to="/service-pipeline" className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline">
              View board
            </Link>
          </div>
          <div className="h-56 w-full min-w-0 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.jobChart} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="stage"
                  interval={0}
                  tick={{ fontSize: 10, fill: '#475569' }}
                  tickFormatter={(v: string) => (v.length > 7 ? `${v.slice(0, 5)}.` : v)}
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
                  contentStyle={{
                    borderRadius: '6px',
                    borderColor: '#cbd5e1',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Jobs" fill="#334155" radius={[4, 4, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Actionable Queues */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">Leases Expiring Soon</h2>
            {canManageLeases(role) && (
              <Link to="/leases" className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline">
                Manage leases
              </Link>
            )}
          </div>
          {metrics.expiringLeases.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">No leases expiring within the next 60 days.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {metrics.expiringLeases.map((lease) => {
                const daysLeft = daysFromToday(lease.endDate) ?? 0;
                const existing = findExistingRenewalDeal(lease, data.deals);
                return (
                  <li
                    key={lease.id}
                    className="flex flex-col items-start gap-2.5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <Link
                        to={`/units/${lease.unitId}`}
                        className="font-mono text-xs font-medium text-teal-800 hover:underline"
                      >
                        {resolveUnitCode(lease.unitId)}
                      </Link>
                      <p className="truncate font-medium text-slate-900">
                        {resolveContactName(lease.tenantId)}
                      </p>
                      <p className="text-xs text-amber-700 tabular-nums">
                        Ends {formatDate(lease.endDate)} · {daysLeft} days left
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
                        className="w-full shrink-0 whitespace-nowrap rounded-md bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600 sm:w-auto sm:py-1.5"
                      >
                        {existing ? `Open (${existing.stage})` : 'Create renewal'}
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
            <Link to="/property-pipeline" className="shrink-0 whitespace-nowrap text-xs font-medium text-teal-700 hover:underline">
              Open pipeline
            </Link>
          </div>
          {metrics.overdueFollowUps.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">All deal follow-ups are on schedule.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {metrics.overdueFollowUps.slice(0, 6).map((deal) => (
                <li key={deal.id} className="flex items-start justify-between gap-3 py-3 text-sm sm:items-center">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">
                      {resolveContactName(deal.contactId)}
                    </p>
                    <p className="break-words text-xs text-slate-500">
                      <span className="font-mono text-teal-800">{resolveUnitCode(deal.unitId)}</span> ·{' '}
                      {deal.stage} · {resolveMemberName(deal.agentId)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xs font-medium text-rose-700 tabular-nums">
                      {formatDate(deal.nextFollowUp)}
                    </p>
                    <p className="font-mono text-xs text-slate-600 tabular-nums">
                      {formatPHP(deal.value)}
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
              <li key={entry.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between">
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
