import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Search } from 'lucide-react';
import { useCrm } from '../context/CrmContext';
import {
  canCreateDeleteUnits,
  City,
  ListingType,
  Unit,
  UnitFurnishing,
  UnitStatus,
} from '../types/crm';
import { formatPHP } from '../utils/format';
import { Modal } from '../components/ui/Modal';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import { unitStatusColor, unitStatusLabel } from '../components/ui/StatusText';

interface UnitFormState {
  id?: string;
  code: string;
  building: string;
  city: City;
  type: string;
  sizeSqm: string;
  furnishing: UnitFurnishing;
  ownerId: string;
  listingType: ListingType;
  price: string;
  status: UnitStatus;
}

const CITIES: City[] = ['Makati', 'BGC', 'Quezon City'];
const FURNISHING_OPTIONS: UnitFurnishing[] = ['Unfurnished', 'Semi-Furnished', 'Fully Furnished'];
const STATUS_OPTIONS: UnitStatus[] = ['vacant', 'listed', 'reserved', 'leased', 'sold'];

function makeEmptyForm(defaultOwnerId: string): UnitFormState {
  return {
    code: '',
    building: '',
    city: 'Makati',
    type: '1BR',
    sizeSqm: '50',
    furnishing: 'Fully Furnished',
    ownerId: defaultOwnerId,
    listingType: 'rent',
    price: '45000',
    status: 'listed',
  };
}

export function UnitsPage() {
  const { data, loading, error, reload, repo, user, role, runAction, resolveContactName } = useCrm();
  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [listingFilter, setListingFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<UnitFormState>(makeEmptyForm(''));
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const allowCreateEdit = canCreateDeleteUnits(role);

  const owners = useMemo(() => {
    if (!data) return [];
    const ownerList = data.contacts.filter((c) => c.types.includes('owner'));
    return ownerList.length > 0 ? ownerList : data.contacts;
  }, [data]);

  const unitOwnerLabel = (u: Unit) => u.ownerName || resolveContactName(u.ownerId);

  const filteredUnits = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.units.filter((u) => {
      if (cityFilter !== 'all' && u.city !== cityFilter) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (listingFilter !== 'all' && u.listingType !== listingFilter) return false;
      if (!q) return true;
      const ownerName = (u.ownerName || resolveContactName(u.ownerId)).toLowerCase();
      return (
        u.code.toLowerCase().includes(q) ||
        u.building.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q) ||
        u.type.toLowerCase().includes(q) ||
        ownerName.includes(q)
      );
    });
  }, [data, search, cityFilter, statusFilter, listingFilter, resolveContactName]);

  const openCreate = () => {
    setForm(makeEmptyForm(owners[0]?.id ?? ''));
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (unit: Unit) => {
    setForm({
      id: unit.id,
      code: unit.code,
      building: unit.building,
      city: unit.city,
      type: unit.type,
      sizeSqm: String(unit.sizeSqm),
      furnishing: unit.furnishing,
      ownerId: unit.ownerId,
      listingType: unit.listingType,
      price: String(unit.price),
      status: unit.status,
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!form.code.trim()) errs.code = 'Unit code is required (e.g. MKT-SOL-14A).';
    if (!form.building.trim()) errs.building = 'Building name is required.';
    if (!form.type.trim()) errs.type = 'Unit type is required.';
    const sqm = Number(form.sizeSqm);
    if (!Number.isFinite(sqm) || sqm <= 0) errs.sizeSqm = 'Size must be greater than 0 sqm.';
    const price = Number(form.price);
    if (!Number.isFinite(price) || price <= 0) errs.price = 'Price must be greater than ₱0.';
    if (!form.ownerId) errs.ownerId = 'Please select an owner.';
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    const saved = await runAction(
      () =>
        repo.saveUnit(
          {
            id: form.id,
            code: form.code.trim().toUpperCase(),
            building: form.building.trim(),
            city: form.city,
            type: form.type.trim(),
            sizeSqm: Number(form.sizeSqm),
            furnishing: form.furnishing,
            ownerId: form.ownerId,
            listingType: form.listingType,
            price: Number(form.price),
            status: form.status,
          },
          user.uid
        ),
      form.id ? 'Unit updated' : 'Unit created'
    );
    setSubmitting(false);
    if (saved) setModalOpen(false);
  };

  if (loading) return <LoadingState label="Loading units…" />;
  if (error || !data) return <ErrorState message={error ?? 'No unit records available.'} onRetry={reload} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Property Units</h1>
          <p className="mt-1 text-sm text-slate-500">
            {data.units.length} managed units across Makati, BGC, and Quezon City
          </p>
        </div>
        {allowCreateEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-600 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add unit
          </button>
        )}
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 md:flex-row md:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by code, building, owner, or type…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 sm:w-auto"
            aria-label="Filter by city"
          >
            <option value="all">All cities</option>
            {CITIES.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 sm:w-auto"
            aria-label="Filter by status"
          >
            <option value="all">All statuses</option>
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {unitStatusLabel(status)}
              </option>
            ))}
          </select>
          <select
            value={listingFilter}
            onChange={(e) => setListingFilter(e.target.value)}
            className="col-span-2 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 sm:col-span-1 sm:w-auto"
            aria-label="Filter by listing type"
          >
            <option value="all">Rent & Sale</option>
            <option value="rent">For Rent</option>
            <option value="sale">For Sale</option>
          </select>
        </div>
      </div>

      {/* Table */}
      {filteredUnits.length === 0 ? (
        <EmptyState
          title="No units match your filters"
          description="Try adjusting your search or clearing the active city and status filters."
          actionLabel="Clear filters"
          onAction={() => {
            setSearch('');
            setCityFilter('all');
            setStatusFilter('all');
            setListingFilter('all');
          }}
        />
      ) : (
        <>
          {/* Mobile card list */}
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white md:hidden">
            {filteredUnits.map((unit) => (
              <article key={unit.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      to={`/units/${unit.id}`}
                      className="font-mono text-xs font-medium text-teal-800 hover:underline"
                    >
                      {unit.code}
                    </Link>
                    <h2 className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                      <Link to={`/units/${unit.id}`} className="hover:text-teal-700">
                        {unit.building}
                      </Link>
                    </h2>
                  </div>
                  <span className={`shrink-0 text-xs font-medium ${unitStatusColor(unit.status)}`}>
                    {unitStatusLabel(unit.status)}
                  </span>
                </div>

                <p className="mt-1.5 text-xs text-slate-600">
                  {unit.city} · {unit.type} · <span className="tabular-nums">{unit.sizeSqm} sqm</span> ·{' '}
                  {unit.furnishing}
                </p>
                <p className="mt-1 truncate text-xs text-slate-500">Owner: {unitOwnerLabel(unit)}</p>

                <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatPHP(unit.price)}
                    </span>
                    <span className="ml-1 text-xs text-slate-500 capitalize">
                      {unit.listingType === 'rent' ? '/mo · Rent' : '· Sale'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Link
                      to={`/units/${unit.id}`}
                      className="inline-flex min-h-9 items-center rounded-md px-2.5 text-xs font-medium text-teal-700 hover:bg-teal-50"
                    >
                      View
                    </Link>
                    {allowCreateEdit && (
                      <button
                        type="button"
                        onClick={() => openEdit(unit)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        aria-label={`Edit ${unit.code}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>

          {/* Tablet / Desktop table */}
          <div className="hidden overflow-hidden rounded-lg border border-slate-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3">Building & City</th>
                  <th className="px-4 py-3">Layout</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">Listing</th>
                  <th className="px-4 py-3 text-right">Price (PHP)</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUnits.map((unit) => (
                  <tr key={unit.id} className="transition-colors hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-teal-800 whitespace-nowrap">
                      <Link to={`/units/${unit.id}`} className="hover:underline">
                        {unit.code}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/units/${unit.id}`}
                        className="font-medium text-slate-900 hover:text-teal-700"
                      >
                        {unit.building}
                      </Link>
                      <p className="text-xs text-slate-500">{unit.city}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                      <span>{unit.type}</span>
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="tabular-nums">{unit.sizeSqm} sqm</span>
                      <p className="text-xs text-slate-500">{unit.furnishing}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{unitOwnerLabel(unit)}</td>
                    <td className="px-4 py-3 text-slate-600 capitalize whitespace-nowrap">
                      {unit.listingType}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {formatPHP(unit.price)}
                      {unit.listingType === 'rent' && (
                        <span className="font-sans text-slate-400"> /mo</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`text-xs font-medium ${unitStatusColor(unit.status)}`}>
                        {unitStatusLabel(unit.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to={`/units/${unit.id}`}
                          className="text-xs font-medium text-teal-700 hover:text-teal-600"
                        >
                          View
                        </Link>
                        {allowCreateEdit && (
                          <button
                            type="button"
                            onClick={() => openEdit(unit)}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit ${unit.code}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? `Edit unit ${form.code}` : 'Add new unit'}
        subtitle="Managed inventory record linked to property owner and pipelines."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Unit code</label>
              <input
                type="text"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="MKT-SOL-14A"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
              />
              {formErrors.code && <p className="mt-1 text-xs text-rose-600">{formErrors.code}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Building</label>
              <input
                type="text"
                value={form.building}
                onChange={(e) => setForm({ ...form, building: e.target.value })}
                placeholder="Solstice Residences"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              {formErrors.building && (
                <p className="mt-1 text-xs text-rose-600">{formErrors.building}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">City</label>
              <select
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value as City })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {CITIES.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Type</label>
              <input
                type="text"
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                placeholder="1BR, 2BR, Studio"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              {formErrors.type && <p className="mt-1 text-xs text-rose-600">{formErrors.type}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Size (sqm)</label>
              <input
                type="number"
                min="1"
                step="0.5"
                value={form.sizeSqm}
                onChange={(e) => setForm({ ...form, sizeSqm: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
              {formErrors.sizeSqm && (
                <p className="mt-1 text-xs text-rose-600">{formErrors.sizeSqm}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Furnishing</label>
              <select
                value={form.furnishing}
                onChange={(e) => setForm({ ...form, furnishing: e.target.value as UnitFurnishing })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {FURNISHING_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Owner</label>
              <select
                value={form.ownerId}
                onChange={(e) => setForm({ ...form, ownerId: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select owner…</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              {formErrors.ownerId && (
                <p className="mt-1 text-xs text-rose-600">{formErrors.ownerId}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Listing type</label>
              <select
                value={form.listingType}
                onChange={(e) => setForm({ ...form, listingType: e.target.value as ListingType })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="rent">For Rent</option>
                <option value="sale">For Sale</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Price (PHP{form.listingType === 'rent' ? ' / month' : ''})
              </label>
              <input
                type="number"
                min="1"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
              {formErrors.price && <p className="mt-1 text-xs text-rose-600">{formErrors.price}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as UnitStatus })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {unitStatusLabel(status)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600 disabled:opacity-50"
            >
              {submitting ? 'Saving…' : form.id ? 'Save changes' : 'Create unit'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
