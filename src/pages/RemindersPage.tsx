import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Clock, Copy, RefreshCw, X } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import { reminderStatusColor, reminderTypeLabel } from '../components/ui/StatusText';
import { useCrm } from '../context/CrmContext';
import { DEFAULT_AC_INTERVAL_MONTHS } from '../data/reminderEngine';
import { canManageReminders, Reminder, ReminderStatus, ReminderType } from '../types/crm';
import { addDaysISO, formatDate } from '../utils/format';

const AC_INTERVAL_KEY = 'laya_estates_ac_interval_months_v1';

const STATUS_TABS: { id: 'all' | ReminderStatus; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'snoozed', label: 'Snoozed' },
  { id: 'completed', label: 'Completed' },
  { id: 'dismissed', label: 'Dismissed' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'all', label: 'All' },
];

const TYPE_OPTIONS: { id: 'all' | ReminderType; label: string }[] = [
  { id: 'all', label: 'All triggers' },
  { id: 'renewal', label: 'Renewal (90/60/30d)' },
  { id: 'pest_control', label: 'Pest Control (3m)' },
  { id: 'ac_cleaning', label: 'AC Cleaning' },
  { id: 'move_in_bundle', label: 'Move-in Bundle' },
];

export function RemindersPage() {
  const {
    data,
    loading,
    error,
    reload,
    repo,
    user,
    role,
    notify,
    runAction,
    resolveUnitCode,
    resolveContactName,
  } = useCrm();

  const canEdit = canManageReminders(role);
  const [statusTab, setStatusTab] = useState<'all' | ReminderStatus>('open');
  const [typeFilter, setTypeFilter] = useState<'all' | ReminderType>('all');
  const [syncing, setSyncing] = useState(false);
  const [acInterval, setAcInterval] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem(AC_INTERVAL_KEY));
      if (Number.isFinite(saved) && saved >= 1 && saved <= 24) return Math.round(saved);
    } catch {
      // ignore
    }
    return DEFAULT_AC_INTERVAL_MONTHS;
  });

  const handleIntervalChange = (val: string) => {
    const parsed = Math.max(1, Math.min(24, Math.round(Number(val) || DEFAULT_AC_INTERVAL_MONTHS)));
    setAcInterval(parsed);
    try {
      window.localStorage.setItem(AC_INTERVAL_KEY, String(parsed));
    } catch {
      // ignore
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    const added = await runAction(
      () => repo.syncReminders(acInterval, user.uid),
      undefined
    );
    setSyncing(false);
    if (added !== null) {
      notify({
        kind: 'success',
        title: added > 0 ? `${added} new reminder${added === 1 ? '' : 's'} queued` : 'Reminders are up to date',
        description: `Checked active leases and signed contracts (AC interval: ${acInterval} months).`,
      });
    }
  };

  const handleCopyDraft = async (reminder: Reminder) => {
    try {
      await navigator.clipboard.writeText(reminder.messageDraft);
      notify({
        kind: 'success',
        title: 'Message draft copied',
        description: 'Ready to paste into SMS, Email, Messenger, or Instagram DM.',
      });
    } catch {
      notify({
        kind: 'info',
        title: 'Copy unavailable',
        description: 'Select and copy the message draft text directly from the card.',
      });
    }
  };

  const counts = useMemo(() => {
    const list = data?.reminders ?? [];
    return {
      open: list.filter((r) => r.status === 'open').length,
      snoozed: list.filter((r) => r.status === 'snoozed').length,
      completed: list.filter((r) => r.status === 'completed').length,
    };
  }, [data]);

  const filtered = useMemo(() => {
    if (!data) return [];
    return [...data.reminders]
      .filter((r) => {
        if (statusTab !== 'all' && r.status !== statusTab) return false;
        if (typeFilter !== 'all' && r.type !== typeFilter) return false;
        return true;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [data, statusTab, typeFilter]);

  if (loading) return <LoadingState label="Loading renewal & upsell reminders…" />;
  if (error || !data) {
    return <ErrorState message={error ?? 'Unable to load reminders.'} onRetry={reload} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Renewal &amp; Upsell Engine
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            In-app tasks and message drafts only — nothing is automatically sent.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700">
              <span className="whitespace-nowrap">AC interval (mos)</span>
              <input
                type="number"
                min={1}
                max={24}
                value={acInterval}
                onChange={(e) => handleIntervalChange(e.target.value)}
                className="w-12 rounded border border-slate-300 px-1.5 py-0.5 text-center font-mono text-xs tabular-nums"
                aria-label="AC cleaning interval in months"
              />
            </label>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSync()}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-md bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-600 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync reminders
            </button>
          </div>
        )}
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200">
        <div className="bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Open tasks</p>
          <p className="mt-1 font-mono text-xl font-semibold text-teal-700 tabular-nums">
            {counts.open}
          </p>
        </div>
        <div className="bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Snoozed</p>
          <p className="mt-1 font-mono text-xl font-semibold text-amber-700 tabular-nums">
            {counts.snoozed}
          </p>
        </div>
        <div className="bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Completed</p>
          <p className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
            {counts.completed}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex w-full max-w-full items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 sm:w-auto sm:flex-wrap">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusTab(tab.id)}
              className={`shrink-0 whitespace-nowrap rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                statusTab === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'all' | ReminderType)}
          aria-label="Filter by trigger type"
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
        >
          {TYPE_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Reminders list */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No matching reminders"
          description="Try switching the status tab or run Sync reminders to check active leases and signed contracts."
          actionLabel="View all reminders"
          onAction={() => {
            setStatusTab('all');
            setTypeFilter('all');
          }}
        />
      ) : (
        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {filtered.map((reminder) => (
            <article key={reminder.id} className="space-y-3 p-4 sm:p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="font-semibold text-teal-800">
                      {reminderTypeLabel(reminder.type)}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <Link
                      to={`/units/${reminder.unitId}`}
                      className="font-mono font-medium text-slate-700 hover:text-teal-700 hover:underline"
                    >
                      {resolveUnitCode(reminder.unitId)}
                    </Link>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className={`capitalize ${reminderStatusColor(reminder.status)}`}>
                      {reminder.status}
                    </span>
                    {reminder.triggerLabel && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500">{reminder.triggerLabel}</span>
                      </>
                    )}
                  </div>
                  <h2 className="mt-1 text-sm font-semibold text-slate-900">{reminder.title}</h2>
                  {reminder.contactId && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      Recipient: {resolveContactName(reminder.contactId)}
                    </p>
                  )}
                </div>

                <div className="shrink-0 text-left text-xs text-slate-500 tabular-nums sm:text-right">
                  <p>Due {formatDate(reminder.dueDate)}</p>
                  {reminder.snoozedUntil && (
                    <p className="mt-0.5 text-amber-700">
                      Snoozed until {formatDate(reminder.snoozedUntil)}
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
                {reminder.messageDraft}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopyDraft(reminder)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy draft
                </button>

                {canEdit && (reminder.status === 'open' || reminder.status === 'snoozed') && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () => repo.updateReminderStatus(reminder.id, 'completed', user.uid),
                          'Reminder completed'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-600"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Complete
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () =>
                            repo.updateReminderStatus(
                              reminder.id,
                              'snoozed',
                              user.uid,
                              addDaysISO(7)
                            ),
                          'Reminder snoozed for 7 days'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Snooze +7d
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () => repo.updateReminderStatus(reminder.id, 'dismissed', user.uid),
                          'Reminder dismissed'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      Dismiss
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
