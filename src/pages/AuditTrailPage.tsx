import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Search } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import { useCrm } from '../context/CrmContext';
import { AuditAction, AuditEntityType, AuditLog, ROLE_LABELS } from '../types/crm';
import { formatDateTime, toISODateLocal } from '../utils/format';

const ACTION_LABELS: Record<AuditAction, string> = {
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  stage_change: 'Stage Change',
  status_change: 'Status Change',
  note_logged: 'Activity Logged',
  renewal_created: 'Renewal Created',
  lease_ended: 'Lease Ended',
  reminder_action: 'Reminder Action',
  statement_exported: 'Statement Exported',
  role_switch: 'Role Switch',
  seed: 'Workspace Seed',
  auth: 'Sign In / Out',
};

const ENTITY_LABELS: Record<AuditEntityType, string> = {
  contact: 'Contact',
  unit: 'Unit',
  deal: 'Deal',
  lease: 'Lease',
  jobOrder: 'Job Order',
  reminder: 'Reminder',
  activity: 'Activity',
  user: 'User',
  system: 'System',
};

function actionToneClass(action: AuditAction): string {
  switch (action) {
    case 'create':
    case 'renewal_created':
      return 'text-teal-700';
    case 'delete':
      return 'text-rose-700';
    case 'stage_change':
    case 'status_change':
    case 'lease_ended':
      return 'text-amber-700';
    case 'auth':
    case 'role_switch':
    case 'seed':
      return 'text-slate-700';
    default:
      return 'text-slate-700';
  }
}

function escapeCsvCell(value: string | undefined): string {
  const safe = (value ?? '').replace(/"/g, '""');
  return `"${safe}"`;
}

function exportAuditCsv(logs: AuditLog[]) {
  const headers = [
    'Timestamp',
    'Actor Name',
    'Actor Email',
    'Actor Role',
    'Action',
    'Module',
    'Record Label',
    'Record ID',
    'Summary',
    'Details',
  ];
  const rows = logs.map((log) =>
    [
      log.createdAt,
      log.actorName,
      log.actorEmail ?? '',
      ROLE_LABELS[log.actorRole] ?? log.actorRole,
      ACTION_LABELS[log.action] ?? log.action,
      ENTITY_LABELS[log.entityType] ?? log.entityType,
      log.entityLabel,
      log.entityId,
      log.summary,
      log.details ?? '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csvContent = [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `laya-estates-audit-trail-${toISODateLocal(new Date())}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function AuditTrailPage() {
  const { data, loading, error, reload, mode } = useCrm();
  const [search, setSearch] = useState('');
  const [actorFilter, setActorFilter] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');

  const sortedLogs = useMemo(() => {
    if (!data) return [];
    return [...data.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [data]);

  const actorOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; role: string }>();
    for (const log of sortedLogs) {
      if (!map.has(log.actorId)) {
        map.set(log.actorId, {
          id: log.actorId,
          name: log.actorName,
          role: ROLE_LABELS[log.actorRole] ?? log.actorRole,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [sortedLogs]);

  const existingUnitIds = useMemo(() => {
    return new Set((data?.units ?? []).map((u) => u.id));
  }, [data]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedLogs.filter((log) => {
      if (actorFilter !== 'all' && log.actorId !== actorFilter) return false;
      if (entityFilter !== 'all' && log.entityType !== entityFilter) return false;
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;
      if (!q) return true;
      return (
        log.summary.toLowerCase().includes(q) ||
        (log.details ?? '').toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q) ||
        (log.actorEmail ?? '').toLowerCase().includes(q) ||
        log.entityLabel.toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q)
      );
    });
  }, [sortedLogs, search, actorFilter, entityFilter, actionFilter]);

  const stats = useMemo(() => {
    const todayPrefix = toISODateLocal(new Date());
    let todayCount = 0;
    let workflowMoves = 0;
    const actors = new Set<string>();

    for (const log of sortedLogs) {
      actors.add(log.actorId);
      const localDay = toISODateLocal(new Date(log.createdAt));
      if (localDay === todayPrefix) {
        todayCount += 1;
      }
      if (
        log.action === 'stage_change' ||
        log.action === 'status_change' ||
        log.action === 'lease_ended' ||
        log.action === 'renewal_created'
      ) {
        workflowMoves += 1;
      }
    }

    return {
      total: sortedLogs.length,
      todayCount,
      activeUsers: actors.size,
      workflowMoves,
    };
  }, [sortedLogs]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    actorFilter !== 'all' ||
    entityFilter !== 'all' ||
    actionFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setActorFilter('all');
    setEntityFilter('all');
    setActionFilter('all');
  };

  if (loading) return <LoadingState label="Loading audit trail…" />;
  if (error || !data) {
    return <ErrorState message={error ?? 'Unable to load audit trail.'} onRetry={reload} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Audit Trail</h1>
          <p className="mt-1 text-sm text-slate-500">
            Admin-only chronological record of user actions across{' '}
            {mode === 'firebase' ? 'Cloud Firestore' : 'Demo Mode'}.
          </p>
        </div>

        <button
          type="button"
          onClick={() => exportAuditCsv(filteredLogs)}
          disabled={filteredLogs.length === 0}
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total recorded actions</p>
          <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Events today</p>
          <p className="mt-1.5 font-display text-2xl font-semibold text-teal-700 tabular-nums">
            {stats.todayCount}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Users with activity</p>
          <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.activeUsers}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Stage & status shifts</p>
          <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.workflowMoves}
          </p>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1 lg:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search user, unit, deal, or action summary…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <select
            aria-label="Filter by user"
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            className="min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            <option value="all">All users</option>
            {actorOptions.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.name} ({actor.role})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by module"
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            <option value="all">All modules</option>
            {(Object.keys(ENTITY_LABELS) as AuditEntityType[]).map((key) => (
              <option key={key} value={key}>
                {ENTITY_LABELS[key]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by action"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="col-span-2 min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 sm:col-span-1"
          >
            <option value="all">All actions</option>
            {(Object.keys(ACTION_LABELS) as AuditAction[]).map((key) => (
              <option key={key} value={key}>
                {ACTION_LABELS[key]}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="col-span-2 rounded-md px-2.5 py-2 text-xs font-medium text-teal-700 hover:bg-teal-50 sm:col-span-1"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Results count */}
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span className="tabular-nums">
          Showing {filteredLogs.length} of {sortedLogs.length}{' '}
          {sortedLogs.length === 1 ? 'event' : 'events'}
        </span>
        <span>Read-only · Append-only log</span>
      </div>

      {filteredLogs.length === 0 ? (
        <EmptyState
          title="No matching audit events"
          description={
            sortedLogs.length === 0
              ? 'Actions taken by team members will appear here automatically.'
              : 'No events match your current search or filter selection.'
          }
          actionLabel={hasActiveFilters ? 'Clear filters' : undefined}
          onAction={hasActiveFilters ? clearFilters : undefined}
        />
      ) : (
        <>
          {/* Mobile card list */}
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white md:hidden">
            {filteredLogs.map((log) => {
              const linkableUnit =
                log.entityType === 'unit' &&
                log.action !== 'delete' &&
                existingUnitIds.has(log.entityId);

              return (
                <article key={log.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className={`font-semibold ${actionToneClass(log.action)}`}>
                        {ACTION_LABELS[log.action] ?? log.action}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-medium text-slate-600">
                        {ENTITY_LABELS[log.entityType] ?? log.entityType}
                      </span>
                    </div>
                    <time
                      dateTime={log.createdAt}
                      className="text-slate-400 tabular-nums whitespace-nowrap"
                    >
                      {formatDateTime(log.createdAt)}
                    </time>
                  </div>

                  <div>
                    <p className="text-sm font-medium text-slate-900 break-words">{log.summary}</p>
                    <p className="mt-0.5 text-xs text-slate-600 break-words">
                      Record:{' '}
                      {linkableUnit ? (
                        <Link
                          to={`/units/${log.entityId}`}
                          className="font-medium text-teal-700 hover:underline"
                        >
                          {log.entityLabel}
                        </Link>
                      ) : (
                        <span className="font-medium text-slate-700">{log.entityLabel}</span>
                      )}
                    </p>
                    {log.details && (
                      <p className="mt-1 text-xs text-slate-500 break-words">{log.details}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 border-t border-slate-100 pt-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{log.actorName}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span>{ROLE_LABELS[log.actorRole] ?? log.actorRole}</span>
                    {log.actorEmail && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="break-all text-slate-400">{log.actorEmail}</span>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Tablet / Desktop table */}
          <div className="hidden overflow-hidden rounded-lg border border-slate-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Module &amp; Record</th>
                    <th className="px-4 py-3">Summary &amp; Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.map((log) => {
                    const linkableUnit =
                      log.entityType === 'unit' &&
                      log.action !== 'delete' &&
                      existingUnitIds.has(log.entityId);

                    return (
                      <tr key={log.id} className="align-top transition-colors hover:bg-slate-50">
                        <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-xs font-medium text-slate-900 whitespace-nowrap">
                            {log.actorName}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 whitespace-nowrap">
                            {ROLE_LABELS[log.actorRole] ?? log.actorRole}
                          </p>
                          {log.actorEmail && (
                            <p className="mt-0.5 text-[11px] text-slate-400 break-all">
                              {log.actorEmail}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold ${actionToneClass(log.action)}`}
                          >
                            {ACTION_LABELS[log.action] ?? log.action}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                            {ENTITY_LABELS[log.entityType] ?? log.entityType}
                          </p>
                          {linkableUnit ? (
                            <Link
                              to={`/units/${log.entityId}`}
                              className="mt-0.5 inline-block text-xs font-medium text-teal-700 hover:underline"
                            >
                              {log.entityLabel}
                            </Link>
                          ) : (
                            <p className="mt-0.5 text-xs font-medium text-slate-800 break-words">
                              {log.entityLabel}
                            </p>
                          )}
                        </td>
                        <td className="max-w-md px-4 py-3">
                          <p className="text-xs font-medium text-slate-900 break-words">
                            {log.summary}
                          </p>
                          {log.details && (
                            <p className="mt-0.5 text-xs text-slate-500 break-words">
                              {log.details}
                            </p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
