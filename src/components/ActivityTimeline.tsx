import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { useCrm } from '../context/CrmContext';
import { Activity, ActivityKind, ActivityRelatedType } from '../types/crm';
import { formatDateTime } from '../utils/format';

const KIND_LABELS: Record<ActivityKind, string> = {
  call: 'Call',
  message: 'Message',
  viewing: 'Viewing',
  note: 'Note',
  status_change: 'Status change',
};

interface ActivityTimelineProps {
  relatedType: ActivityRelatedType;
  relatedId: string;
  activities: Activity[];
  canLog?: boolean;
}

export function ActivityTimeline({
  relatedType,
  relatedId,
  activities,
  canLog = true,
}: ActivityTimelineProps) {
  const { repo, user, runAction, resolveMemberName } = useCrm();
  const [kind, setKind] = useState<ActivityKind>('note');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);

  const sorted = [...activities].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    const saved = await runAction(
      () => repo.addActivity({ relatedType, relatedId, kind, text: text.trim() }, user.uid),
      'Activity logged'
    );
    if (saved) setText('');
    setSaving(false);
  };

  return (
    <div className="space-y-4">
      {canLog && (
        <form onSubmit={handleSubmit} className="space-y-2.5 border-b border-slate-200 pb-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as ActivityKind)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 sm:w-36"
              aria-label="Activity type"
            >
              <option value="note">Note</option>
              <option value="call">Call</option>
              <option value="message">Message</option>
              <option value="viewing">Viewing</option>
            </select>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Log a call summary, viewing note, or follow-up update…"
              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={saving || !text.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-600 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              Log
            </button>
          </div>
        </form>
      )}

      {sorted.length === 0 ? (
        <p className="py-4 text-sm text-slate-500">No activity recorded yet.</p>
      ) : (
        <ol className="divide-y divide-slate-100">
          {sorted.map((entry) => (
            <li key={entry.id} className="min-w-0 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span
                  className={`font-medium ${
                    entry.kind === 'status_change' ? 'text-teal-700' : 'text-slate-700'
                  }`}
                >
                  {KIND_LABELS[entry.kind]}
                </span>
                <span aria-hidden="true">·</span>
                <span>{resolveMemberName(entry.userId)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatDateTime(entry.createdAt)}</span>
              </div>
              <p className="mt-1 break-words text-sm leading-relaxed text-slate-800">{entry.text}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
