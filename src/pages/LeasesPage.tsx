import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Pencil, Plus, Search } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import { leaseStatusColor } from '../components/ui/StatusText';
import { useCrm } from '../context/CrmContext';
import { findExistingRenewalDeal } from '../data/businessRules';
import { canManageLeases, Lease, LeaseStatus } from '../types/crm';
import {
  addDaysISO,
  daysFromToday,
  formatDate,
  formatPHP,
  isExpiringWithinDays,
} from '../utils/format';

interface LeaseFormState {
  id?: string;
  unitId: string;
  tenantId: string;
  startDate: string;
  endDate: string;
  monthlyRent: string;
  deposit: string;
  paymentDay: string;
  status: LeaseStatus;
}

export function LeasesPage() {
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
  } = useCrm();

  const canEdit = canManageLeases(role);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'expiring' | LeaseStatus>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<LeaseFormState | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [endingLease, setEndingLease] = useState<Lease | null>(null);

  const expiringLeases = useMemo(() => {
    if (!data) return [];
    return data.leases
      .filter((l) => l.status === 'active' && isExpiringWithinDays(l.endDate, 60))
      .sort((a, b) => (daysFromToday(a.endDate) ?? 999) - (daysFromToday(b.endDate) ?? 999));
  }, [data]);

  const filteredLeases = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.leases.filter((l) => {
      if (filter === 'expiring') {
        if (!(l.status === 'active' && isExpiringWithinDays(l.endDate, 60))) return false;
      } else if (filter !== 'all' && l.status !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        resolveUnitCode(l.unitId).toLowerCase().includes(q) ||
        resolveContactName(l.tenantId).toLowerCase().includes(q)
      );
    });
  }, [data, search, filter, resolveUnitCode, resolveContactName]);

  const defaultAgentId =
    teamMembers.find((m) => m.role === 'agent')?.id ?? user.uid;

  const openCreate = () => {
    if (!data) return;
    const defaultUnit =
      data.units.find((u) => u.status === 'vacant' || u.status === 'listed') ?? data.units[0];
    const defaultTenant =
      data.contacts.find((c) => c.types.includes('tenant')) ?? data.contacts[0];
    const rent = defaultUnit?.listingType === 'rent' ? defaultUnit.price : 45000;
    setForm({
      unitId: defaultUnit?.id ?? '',
      tenantId: defaultTenant?.id ?? '',
      startDate: addDaysISO(0),
      endDate: addDaysISO(365),
      monthlyRent: String(rent),
      deposit: String(rent * 2),
      paymentDay: '5',
      status: 'active',
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (lease: Lease) => {
    setForm({
      id: lease.id,
      unitId: lease.unitId,
      tenantId: lease.tenantId,
      startDate: lease.startDate,
      endDate: lease.endDate,
      monthlyRent: String(lease.monthlyRent),
      deposit: String(lease.deposit),
      paymentDay: String(lease.paymentDay),
      status: lease.status,
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const errs: Record<string, string> = {};
    const rent = Number(form.monthlyRent);
    const deposit = Number(form.deposit);
    const payDay = Number(form.paymentDay);
    if (!form.unitId) errs.unitId = 'Select a unit.';
    if (!form.tenantId) errs.tenantId = 'Select a tenant.';
    if (!form.startDate) errs.startDate = 'Start date is required.';
    if (!form.endDate || form.endDate <= form.startDate) {
      errs.endDate = 'End date must be after start date.';
    }
    if (!Number.isFinite(rent) || rent <= 0) errs.monthlyRent = 'Enter a valid monthly rent.';
    if (!Number.isFinite(deposit) || deposit < 0) errs.deposit = 'Enter a valid deposit.';
    if (!Number.isInteger(payDay) || payDay < 1 || payDay > 31) {
      errs.paymentDay = 'Payment day must be 1–31.';
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const saved = await runAction(
      () =>
        repo.saveLease(
          {
            id: form.id,
            unitId: form.unitId,
            tenantId: form.tenantId,
            startDate: form.startDate,
            endDate: form.endDate,
            monthlyRent: rent,
            deposit,
            paymentDay: payDay,
            status: form.status,
          },
          user.uid
        ),
      form.id ? 'Lease updated' : 'Lease created'
    );
    if (saved) setModalOpen(false);
  };

  const handleCreateRenewal = (lease: Lease) => {
    runAction(
      () => repo.createRenewalFollowUp(lease.id, defaultAgentId, user.uid),
      `Renewal follow-up created for ${resolveUnitCode(lease.unitId)}`
    );
  };

  const handleConfirmEndLease = async (relist: boolean) => {
    if (!endingLease) return;
    await runAction(
      () => repo.endLeaseWithoutRenewal(endingLease.id, relist, user.uid),
      relist
        ? `Lease ended and ${resolveUnitCode(endingLease.unitId)} relisted`
        : `Lease ended; ${resolveUnitCode(endingLease.unitId)} set to vacant`
    );
    setEndingLease(null);
  };

  if (loading) return <LoadingState label="Loading leases…" />;
  if (error || !data) return <ErrorState message={error ?? 'Unable to load leases.'} onRetry={reload} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Leases</h1>
          <p className="mt-1 text-sm text-slate-500">
            {data.leases.length} lease records · {expiringLeases.length} expiring within 60 days
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/reminders"
            className="inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            View renewal reminders
          </Link>
          {canEdit && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
            >
              <Plus className="h-4 w-4" />
              Add lease
            </button>
          )}
        </div>
      </div>

      {/* Rule 5: Expiring lease alert panel */}
      {expiringLeases.length > 0 && (
        <section
          aria-label="Leases expiring within 60 days"
          className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 sm:p-5"
        >
          <div className="flex items-center gap-2 text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <h2 className="text-sm font-semibold">
              {expiringLeases.length} {expiringLeases.length === 1 ? 'lease expires' : 'leases expire'} within 60 days
            </h2>
          </div>
          <ul className="mt-3 divide-y divide-amber-200/70">
            {expiringLeases.map((lease) => {
              const daysLeft = daysFromToday(lease.endDate) ?? 0;
              const existingRenewal = findExistingRenewalDeal(lease, data.deals);
              return (
                <li
                  key={lease.id}
                  className="flex flex-col gap-2.5 py-3 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 text-sm break-words">
                    <Link
                      to={`/units/${lease.unitId}`}
                      className="font-mono text-xs font-semibold text-teal-800 hover:underline"
                    >
                      {resolveUnitCode(lease.unitId)}
                    </Link>
                    <span className="mx-2 text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-medium text-slate-900">
                      {resolveContactName(lease.tenantId)}
                    </span>
                    <span className="mx-2 text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-amber-800 tabular-nums">
                      Ends {formatDate(lease.endDate)} ({daysLeft} days left)
                    </span>
                  </div>
                  {canEdit && (
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:shrink-0 sm:flex-row sm:flex-wrap sm:items-center">
                      <button
                        type="button"
                        onClick={() => handleCreateRenewal(lease)}
                        disabled={Boolean(existingRenewal)}
                        className="w-full rounded-md bg-teal-700 px-3 py-2 text-center text-xs font-medium text-white hover:bg-teal-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600 sm:w-auto sm:py-1.5 sm:whitespace-nowrap"
                      >
                        {existingRenewal
                          ? `Renewal open (${existingRenewal.stage})`
                          : 'Create renewal follow-up'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEndingLease(lease)}
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-center text-xs font-medium text-slate-700 hover:bg-slate-50 sm:w-auto sm:py-1.5 sm:whitespace-nowrap"
                      >
                        End lease
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Search & filter bar */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 md:flex-row md:items-center md:justify-between">
        <div className="relative min-w-0 flex-1 md:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by unit code or tenant…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <div className="flex w-full max-w-full items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 sm:w-auto sm:flex-wrap">
          {[
            { id: 'all', label: 'All' },
            { id: 'expiring', label: 'Expiring ≤ 60d' },
            { id: 'active', label: 'Active' },
            { id: 'renewed', label: 'Renewed' },
            { id: 'ended', label: 'Ended' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as 'all' | 'expiring' | LeaseStatus)}
              className={`shrink-0 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      {filteredLeases.length === 0 ? (
        <EmptyState
          title="No leases found"
          description="Try clearing the search query or choosing a different status tab."
          actionLabel="Clear filters"
          onAction={() => {
            setSearch('');
            setFilter('all');
          }}
        />
      ) : (
        <>
          {/* Mobile card list */}
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white md:hidden">
            {filteredLeases.map((lease) => {
              const daysLeft = daysFromToday(lease.endDate);
              const expiringSoon =
                lease.status === 'active' && isExpiringWithinDays(lease.endDate, 60);
              const existingRenewal = findExistingRenewalDeal(lease, data.deals);
              return (
                <article key={lease.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/units/${lease.unitId}`}
                        className="font-mono text-xs font-medium text-teal-800 hover:underline"
                      >
                        {resolveUnitCode(lease.unitId)}
                      </Link>
                      <h2 className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                        {resolveContactName(lease.tenantId)}
                      </h2>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-medium capitalize ${leaseStatusColor(lease.status)}`}
                    >
                      {lease.status}
                    </span>
                  </div>

                  <p className="mt-1.5 text-xs text-slate-600 tabular-nums">
                    {formatDate(lease.startDate)} – {formatDate(lease.endDate)}
                    {expiringSoon && (
                      <span className="ml-2 font-medium text-amber-700">({daysLeft} days left)</span>
                    )}
                  </p>

                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    <span className="font-mono font-medium text-slate-900">
                      {formatPHP(lease.monthlyRent)}
                    </span>
                    /mo · Deposit{' '}
                    <span className="font-mono text-slate-700">{formatPHP(lease.deposit)}</span> · Day{' '}
                    {lease.paymentDay}
                  </p>

                  {canEdit && (
                    <div className="mt-3 flex items-center justify-end gap-1 border-t border-slate-100 pt-2.5">
                      {expiringSoon && !existingRenewal && (
                        <button
                          type="button"
                          onClick={() => handleCreateRenewal(lease)}
                          className="inline-flex min-h-9 items-center rounded-md px-2.5 text-xs font-medium text-teal-700 hover:bg-teal-50"
                        >
                          Renew
                        </button>
                      )}
                      {lease.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => setEndingLease(lease)}
                          className="inline-flex min-h-9 items-center rounded-md px-2.5 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                        >
                          End
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEdit(lease)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        aria-label={`Edit lease ${lease.id}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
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
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3">Tenant</th>
                  <th className="px-4 py-3">Term</th>
                  <th className="px-4 py-3 text-right">Monthly Rent</th>
                  <th className="px-4 py-3 text-right">Deposit</th>
                  <th className="px-4 py-3 text-right">Pay Day</th>
                  <th className="px-4 py-3">Status</th>
                  {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLeases.map((lease) => {
                  const daysLeft = daysFromToday(lease.endDate);
                  const expiringSoon =
                    lease.status === 'active' && isExpiringWithinDays(lease.endDate, 60);
                  const existingRenewal = findExistingRenewalDeal(lease, data.deals);
                  return (
                    <tr key={lease.id} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-teal-800 whitespace-nowrap">
                        <Link to={`/units/${lease.unitId}`} className="hover:underline">
                          {resolveUnitCode(lease.unitId)}
                        </Link>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        {resolveContactName(lease.tenantId)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDate(lease.startDate)} – {formatDate(lease.endDate)}
                        {expiringSoon && (
                          <p className="font-medium text-amber-700">{daysLeft} days left</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatPHP(lease.monthlyRent)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatPHP(lease.deposit)}
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-slate-600 tabular-nums">
                        {lease.paymentDay}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`text-xs font-medium capitalize ${leaseStatusColor(lease.status)}`}>
                          {lease.status}
                        </span>
                      </td>
                      {canEdit && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {expiringSoon && !existingRenewal && (
                              <button
                                type="button"
                                onClick={() => handleCreateRenewal(lease)}
                                className="text-xs font-medium text-teal-700 hover:underline"
                              >
                                Renew
                              </button>
                            )}
                            {lease.status === 'active' && (
                              <button
                                type="button"
                                onClick={() => setEndingLease(lease)}
                                className="text-xs font-medium text-slate-600 hover:text-rose-700"
                              >
                                End
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEdit(lease)}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              aria-label={`Edit lease ${lease.id}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}

      {/* Create/Edit Lease Modal */}
      <Modal
        open={modalOpen && Boolean(form)}
        onClose={() => setModalOpen(false)}
        title={form?.id ? 'Edit lease' : 'Add lease'}
        subtitle="Active leases automatically mark their assigned unit as leased."
      >
        {form && (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Unit</label>
                <select
                  value={form.unitId}
                  onChange={(e) => setForm({ ...form, unitId: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {data.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.building}
                    </option>
                  ))}
                </select>
                {formErrors.unitId && <p className="mt-1 text-xs text-rose-600">{formErrors.unitId}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Tenant</label>
                <select
                  value={form.tenantId}
                  onChange={(e) => setForm({ ...form, tenantId: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {data.contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {formErrors.tenantId && (
                  <p className="mt-1 text-xs text-rose-600">{formErrors.tenantId}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Start date</label>
                <input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                {formErrors.startDate && (
                  <p className="mt-1 text-xs text-rose-600">{formErrors.startDate}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">End date</label>
                <input
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                {formErrors.endDate && (
                  <p className="mt-1 text-xs text-rose-600">{formErrors.endDate}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Monthly rent (PHP)</label>
                <input
                  type="number"
                  min="1"
                  value={form.monthlyRent}
                  onChange={(e) => setForm({ ...form, monthlyRent: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
                {formErrors.monthlyRent && (
                  <p className="mt-1 text-xs text-rose-600">{formErrors.monthlyRent}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Deposit (PHP)</label>
                <input
                  type="number"
                  min="0"
                  value={form.deposit}
                  onChange={(e) => setForm({ ...form, deposit: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
                {formErrors.deposit && (
                  <p className="mt-1 text-xs text-rose-600">{formErrors.deposit}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Payment day (1–31)</label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={form.paymentDay}
                  onChange={(e) => setForm({ ...form, paymentDay: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
                {formErrors.paymentDay && (
                  <p className="mt-1 text-xs text-rose-600">{formErrors.paymentDay}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Status</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as LeaseStatus })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="active">Active</option>
                  <option value="renewed">Renewed</option>
                  <option value="ended">Ended</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
              >
                {form.id ? 'Save lease' : 'Create lease'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Rule 6: End lease without renewal modal */}
      <Modal
        open={Boolean(endingLease)}
        onClose={() => setEndingLease(null)}
        title="End lease without renewal"
        subtitle={
          endingLease
            ? `${resolveUnitCode(endingLease.unitId)} (${resolveContactName(endingLease.tenantId)})`
            : undefined
        }
        size="md"
      >
        <p className="text-sm text-slate-600">
          Ending this lease marks it ended and releases the unit immediately. Choose whether to leave
          the unit vacant for turnover or relist it right away.
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <button
            type="button"
            onClick={() => setEndingLease(null)}
            className="w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:w-auto"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleConfirmEndLease(false)}
            className="w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-100 sm:w-auto"
          >
            Set unit vacant
          </button>
          <button
            type="button"
            onClick={() => handleConfirmEndLease(true)}
            className="w-full rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600 sm:w-auto"
          >
            End & relist unit
          </button>
        </div>
      </Modal>
    </div>
  );
}
