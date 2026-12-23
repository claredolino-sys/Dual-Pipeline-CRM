import React from 'react';
import { AlertCircle, CheckCircle2, Info, RefreshCw, X } from 'lucide-react';
import { ToastMessage } from '../../context/CrmContext';

export function LoadingState({ label = 'Loading workspace records…' }: { label?: string }) {
  return (
    <div className="space-y-4" role="status" aria-label={label}>
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <RefreshCw className="h-4 w-4 animate-spin text-teal-700" />
        <span>{label}</span>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white p-5">
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="mt-4 h-7 w-32 rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white p-5">
        <div className="space-y-3">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="h-8 rounded bg-slate-100" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-rose-200 bg-white p-6">
      <div className="flex items-center gap-2 text-rose-700">
        <AlertCircle className="h-5 w-5 shrink-0" />
        <h3 className="text-base font-semibold">Unable to load data</h3>
      </div>
      <p className="max-w-xl text-sm text-slate-600">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 inline-flex items-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-600"
        >
          <RefreshCw className="h-4 w-4" />
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-500">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-600 whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="pointer-events-none fixed bottom-3 left-3 right-3 z-50 flex flex-col gap-2 sm:bottom-4 sm:left-auto sm:right-4 sm:w-full sm:max-w-sm"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const borderClass =
          toast.kind === 'error'
            ? 'border-rose-200'
            : toast.kind === 'success'
            ? 'border-teal-200'
            : 'border-slate-200';
        const Icon =
          toast.kind === 'error' ? AlertCircle : toast.kind === 'success' ? CheckCircle2 : Info;
        const iconClass =
          toast.kind === 'error'
            ? 'text-rose-700'
            : toast.kind === 'success'
            ? 'text-teal-700'
            : 'text-slate-600';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-lg border bg-white p-3.5 shadow-md ${borderClass}`}
            role={toast.kind === 'error' ? 'alert' : 'status'}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconClass}`} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-900">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{toast.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
