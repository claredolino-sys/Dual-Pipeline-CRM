import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import {
  dealStageColor,
  jobStageColor,
  leaseStatusColor,
  paymentStatusColor,
  vendorAvailabilityColor,
} from '../components/ui/StatusText';
import { useCrm } from '../context/CrmContext';
import {
  canManageContacts,
  Contact,
  ContactType,
  FeeType,
  PaymentStatus,
  PayoutSchedule,
  PreferredChannel,
  VendorAvailability,
  VendorTrade,
} from '../types/crm';
import { formatDate, formatPHP, isValidEmail } from '../utils/format';

const CONTACT_TYPES: ContactType[] = ['owner', 'tenant', 'buyer', 'lead', 'vendor'];

const VENDOR_TRADES: VendorTrade[] = [
  'HVAC',
  'Pest Control',
  'Movers',
  'Glass & Repairs',
  'Plumbing',
  'Electrical',
  'General Maintenance',
];

const CHANNELS: PreferredChannel[] = ['SMS', 'Email', 'Messenger', 'Instagram DM'];

interface ContactFormState {
  id?: string;
  name: string;
  phone: string;
  email: string;
  types: ContactType[];
  notes: string;
  // Owner
  feeType: FeeType;
  feeRate: string;
  payoutSchedule: PayoutSchedule;
  // Tenant / Buyer
  moveInDate: string;
  moveOutDate: string;
  paymentStatus: PaymentStatus;
  preferredChannel: PreferredChannel;
  // Vendor
  trade: VendorTrade;
  availability: VendorAvailability;
  hourlyRate: string;
  availableHoursPerWeek: string;
  packageRates: string;
}

const EMPTY_FORM: ContactFormState = {
  name: '',
  phone: '+63 ',
  email: '',
  types: ['lead'],
  notes: '',
  feeType: 'percentage',
  feeRate: '8',
  payoutSchedule: 'monthly',
  moveInDate: '',
  moveOutDate: '',
  paymentStatus: 'current',
  preferredChannel: 'Messenger',
  trade: 'HVAC',
  availability: 'available',
  hourlyRate: '750',
  availableHoursPerWeek: '35',
  packageRates: '',
};

function roleLabel(t: ContactType): string {
  switch (t) {
    case 'owner':
      return 'Owner';
    case 'tenant':
      return 'Tenant';
    case 'buyer':
      return 'Buyer';
    case 'lead':
      return 'Lead';
    case 'vendor':
      return 'Vendor / Crew';
  }
}

export function ContactsPage() {
  const { data, loading, error, reload, repo, user, role, runAction, resolveUnitCode } = useCrm();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ContactFormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Contact | null>(null);
  const [detailContact, setDetailContact] = useState<Contact | null>(null);

  const allowEdit = canManageContacts(role);

  const filteredContacts = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.contacts.filter((c) => {
      if (typeFilter !== 'all' && !c.types.includes(typeFilter as ContactType)) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.notes.toLowerCase().includes(q) ||
        (c.trade ?? '').toLowerCase().includes(q)
      );
    });
  }, [data, search, typeFilter]);

  const getActiveLeaseForTenant = (contactId: string) =>
    data?.leases
      .filter((l) => l.tenantId === contactId && l.status === 'active')
      .sort((a, b) => b.endDate.localeCompare(a.endDate))[0];

  const getOwnerStats = (contactId: string) => {
    const owned = data?.units.filter((u) => u.ownerId === contactId) ?? [];
    const activeListings = owned.filter((u) => u.status === 'listed' || u.status === 'reserved').length;
    return { portfolioSize: owned.length, activeListings, units: owned };
  };

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (contact: Contact) => {
    setForm({
      id: contact.id,
      name: contact.name,
      phone: contact.phone,
      email: contact.email,
      types: [...contact.types],
      notes: contact.notes,
      feeType: contact.feeType ?? 'percentage',
      feeRate: contact.feeRate !== undefined ? String(contact.feeRate) : '8',
      payoutSchedule: contact.payoutSchedule ?? 'monthly',
      moveInDate: contact.moveInDate ?? '',
      moveOutDate: contact.moveOutDate ?? '',
      paymentStatus: contact.paymentStatus ?? 'current',
      preferredChannel: contact.preferredChannel ?? 'Messenger',
      trade: contact.trade ?? 'HVAC',
      availability: contact.availability ?? 'available',
      hourlyRate: contact.hourlyRate !== undefined ? String(contact.hourlyRate) : '',
      availableHoursPerWeek:
        contact.availableHoursPerWeek !== undefined ? String(contact.availableHoursPerWeek) : '',
      packageRates: contact.packageRates ?? '',
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const toggleType = (type: ContactType) => {
    setForm((prev) => {
      const exists = prev.types.includes(type);
      const next = exists ? prev.types.filter((t) => t !== type) : [...prev.types, type];
      return { ...prev, types: next };
    });
  };

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (form.name.trim().length < 2) errs.name = 'Full name is required.';
    if (form.phone.trim().length < 7) errs.phone = 'Enter a valid phone number.';
    if (!isValidEmail(form.email)) errs.email = 'Enter a valid email address.';
    if (form.types.length === 0) errs.types = 'Select at least one contact role.';
    if (form.types.includes('owner')) {
      const rate = Number(form.feeRate);
      if (!Number.isFinite(rate) || rate < 0) errs.feeRate = 'Enter a valid fee rate.';
    }
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    const isOwner = form.types.includes('owner');
    const isTenantOrBuyer = form.types.includes('tenant') || form.types.includes('buyer');
    const isVendor = form.types.includes('vendor');

    const saved = await runAction(
      () =>
        repo.saveContact(
          {
            id: form.id,
            name: form.name.trim(),
            phone: form.phone.trim(),
            email: form.email.trim().toLowerCase(),
            types: form.types,
            notes: form.notes.trim(),
            feeType: isOwner ? form.feeType : undefined,
            feeRate: isOwner ? Number(form.feeRate) : undefined,
            payoutSchedule: isOwner ? form.payoutSchedule : undefined,
            moveInDate: isTenantOrBuyer && form.moveInDate ? form.moveInDate : undefined,
            moveOutDate: isTenantOrBuyer && form.moveOutDate ? form.moveOutDate : undefined,
            paymentStatus: isTenantOrBuyer ? form.paymentStatus : undefined,
            preferredChannel: isTenantOrBuyer ? form.preferredChannel : undefined,
            trade: isVendor ? form.trade : undefined,
            availability: isVendor ? form.availability : undefined,
            hourlyRate: isVendor && form.hourlyRate ? Number(form.hourlyRate) : undefined,
            availableHoursPerWeek:
              isVendor && form.availableHoursPerWeek
                ? Number(form.availableHoursPerWeek)
                : undefined,
            packageRates: isVendor && form.packageRates.trim() ? form.packageRates.trim() : undefined,
          },
          user.uid
        ),
      form.id ? 'Contact updated' : 'Contact created'
    );
    setSubmitting(false);
    if (saved) setModalOpen(false);
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    await runAction(() => repo.deleteContact(confirmDelete.id, user.uid), 'Contact removed');
    setConfirmDelete(null);
  };

  if (loading) return <LoadingState label="Loading contacts…" />;
  if (error || !data) return <ErrorState message={error ?? 'No contacts available.'} onRetry={reload} />;

  const renderRoleHighlight = (contact: Contact) => {
    const bits: React.ReactNode[] = [];
    if (contact.types.includes('owner')) {
      const { portfolioSize, activeListings } = getOwnerStats(contact.id);
      bits.push(
        <span key="owner" className="text-slate-600 tabular-nums">
          {portfolioSize} owned · {activeListings} active
        </span>
      );
    }
    if (contact.types.includes('tenant')) {
      const lease = getActiveLeaseForTenant(contact.id);
      if (contact.paymentStatus) {
        bits.push(
          <span key="pay" className={`capitalize ${paymentStatusColor(contact.paymentStatus)}`}>
            {contact.paymentStatus}
          </span>
        );
      }
      if (lease) {
        bits.push(
          <span key="end" className="text-slate-600 tabular-nums">
            Lease ends {formatDate(lease.endDate)}
          </span>
        );
      }
    }
    if (contact.types.includes('vendor')) {
      bits.push(
        <span key="vendor" className="text-slate-700">
          {contact.trade ?? 'Crew'} ·{' '}
          <span className={`capitalize ${vendorAvailabilityColor(contact.availability)}`}>
            {contact.availability ?? 'available'}
          </span>
        </span>
      );
    }
    if (bits.length === 0) return <span className="text-slate-400">—</span>;
    return (
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
        {bits.map((b, i) => (
          <React.Fragment key={i}>
            {i > 0 && <span className="text-slate-300">·</span>}
            {b}
          </React.Fragment>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Contacts</h1>
          <p className="mt-1 text-sm text-slate-500">
            {data.contacts.length} unit owners, tenants, buyers, leads, and vendor crews
          </p>
        </div>
        {allowEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600"
          >
            <Plus className="h-4 w-4" />
            Add contact
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1 lg:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, phone, trade, or notes…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400"
          />
        </div>

        <div className="flex w-full max-w-full items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 sm:w-auto sm:flex-wrap">
          {(['all', ...CONTACT_TYPES] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`shrink-0 whitespace-nowrap rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                typeFilter === t
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t === 'all' ? 'All' : t === 'vendor' ? 'Vendors / Crew' : `${roleLabel(t)}s`}
            </button>
          ))}
        </div>
      </div>

      {filteredContacts.length === 0 ? (
        <EmptyState
          title="No matching contacts"
          description="Try a different search keyword or switch the contact role filter."
          actionLabel="Clear filters"
          onAction={() => {
            setSearch('');
            setTypeFilter('all');
          }}
        />
      ) : (
        <>
          {/* Mobile card list */}
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white md:hidden">
            {filteredContacts.map((contact) => (
              <article key={contact.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setDetailContact(contact)}
                    className="min-w-0 text-left"
                  >
                    <h2 className="truncate text-sm font-semibold text-teal-800 hover:underline">
                      {contact.name}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {contact.types.map(roleLabel).join(' · ')}
                    </p>
                  </button>
                  {allowEdit && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => openEdit(contact)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        aria-label={`Edit ${contact.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(contact)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        aria-label={`Delete ${contact.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-2.5 space-y-1 text-xs text-slate-600">
                  <p className="font-mono tabular-nums">{contact.phone}</p>
                  <p className="break-all">{contact.email}</p>
                </div>

                <div className="mt-2 border-t border-slate-100 pt-2">
                  {renderRoleHighlight(contact)}
                </div>
              </article>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-lg border border-slate-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Roles</th>
                    <th className="px-4 py-3">Contact Info</th>
                    <th className="px-4 py-3">Role Summary</th>
                    <th className="px-4 py-3">Notes</th>
                    {allowEdit && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredContacts.map((contact) => (
                    <tr key={contact.id} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailContact(contact)}
                          className="font-medium text-teal-800 hover:underline"
                        >
                          {contact.name}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {contact.types.map(roleLabel).join(' · ')}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <p className="font-mono tabular-nums whitespace-nowrap">{contact.phone}</p>
                        <p className="text-slate-500 whitespace-nowrap">{contact.email}</p>
                      </td>
                      <td className="px-4 py-3">{renderRoleHighlight(contact)}</td>
                      <td className="max-w-[200px] truncate px-4 py-3 text-xs text-slate-500">
                        {contact.notes || '—'}
                      </td>
                      {allowEdit && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(contact)}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              aria-label={`Edit ${contact.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(contact)}
                              className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                              aria-label={`Delete ${contact.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Create/Edit modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? 'Edit contact' : 'Add contact'}
        subtitle="Multi-role profile for unit owners, tenants, buyers, leads, and vendor crews."
        size="lg"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Full name</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Rafael Soriano"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              {formErrors.name && <p className="mt-1 text-xs text-rose-600">{formErrors.name}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Phone</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+63 917 555 0100"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              {formErrors.phone && <p className="mt-1 text-xs text-rose-600">{formErrors.phone}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="name@example.ph"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              {formErrors.email && <p className="mt-1 text-xs text-rose-600">{formErrors.email}</p>}
            </div>
            <div className="sm:col-span-2">
              <span className="block text-xs font-medium text-slate-700">Contact roles</span>
              <div className="mt-2 flex flex-wrap gap-3">
                {CONTACT_TYPES.map((t) => (
                  <label
                    key={t}
                    className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={form.types.includes(t)}
                      onChange={() => toggleType(t)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                    <span>{roleLabel(t)}</span>
                  </label>
                ))}
              </div>
              {formErrors.types && <p className="mt-1 text-xs text-rose-600">{formErrors.types}</p>}
            </div>
          </div>

          {form.types.includes('owner') && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Unit Owner Terms
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Fee type</label>
                  <select
                    value={form.feeType}
                    onChange={(e) => setForm({ ...form, feeType: e.target.value as FeeType })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed (PHP/unit)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Fee rate ({form.feeType === 'percentage' ? '%' : 'PHP'})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={form.feeRate}
                    onChange={(e) => setForm({ ...form, feeRate: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums"
                  />
                  {formErrors.feeRate && (
                    <p className="mt-1 text-xs text-rose-600">{formErrors.feeRate}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Payout schedule</label>
                  <select
                    value={form.payoutSchedule}
                    onChange={(e) =>
                      setForm({ ...form, payoutSchedule: e.target.value as PayoutSchedule })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="bi-monthly">Bi-monthly</option>
                    <option value="quarterly">Quarterly</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {(form.types.includes('tenant') || form.types.includes('buyer')) && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Tenant / Buyer Details
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Move-in date</label>
                  <input
                    type="date"
                    value={form.moveInDate}
                    onChange={(e) => setForm({ ...form, moveInDate: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Move-out date</label>
                  <input
                    type="date"
                    value={form.moveOutDate}
                    onChange={(e) => setForm({ ...form, moveOutDate: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Payment status</label>
                  <select
                    value={form.paymentStatus}
                    onChange={(e) =>
                      setForm({ ...form, paymentStatus: e.target.value as PaymentStatus })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="current">Current</option>
                    <option value="due">Due</option>
                    <option value="overdue">Overdue</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Preferred channel
                  </label>
                  <select
                    value={form.preferredChannel}
                    onChange={(e) =>
                      setForm({ ...form, preferredChannel: e.target.value as PreferredChannel })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {CHANNELS.map((ch) => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {form.types.includes('vendor') && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Vendor / Crew Details
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Trade</label>
                  <select
                    value={form.trade}
                    onChange={(e) => setForm({ ...form, trade: e.target.value as VendorTrade })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {VENDOR_TRADES.map((tr) => (
                      <option key={tr} value={tr}>
                        {tr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Availability</label>
                  <select
                    value={form.availability}
                    onChange={(e) =>
                      setForm({ ...form, availability: e.target.value as VendorAvailability })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="available">Available</option>
                    <option value="busy">Busy</option>
                    <option value="unavailable">Unavailable</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Hourly rate (PHP)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.hourlyRate}
                    onChange={(e) => setForm({ ...form, hourlyRate: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Available hours / week
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.availableHoursPerWeek}
                    onChange={(e) => setForm({ ...form, availableHoursPerWeek: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Package rates</label>
                  <input
                    type="text"
                    value={form.packageRates}
                    onChange={(e) => setForm({ ...form, packageRates: e.target.value })}
                    placeholder="e.g. Split AC clean ₱1,500/unit · Full unit deep clean ₱3,800"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Preferred contact window, bank instructions, unit preferences…"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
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
              {submitting ? 'Saving…' : form.id ? 'Save changes' : 'Create contact'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Linked Records Detail Modal */}
      <Modal
        open={Boolean(detailContact)}
        onClose={() => setDetailContact(null)}
        title={detailContact?.name ?? 'Contact'}
        subtitle={
          detailContact
            ? `${detailContact.types.map(roleLabel).join(' · ')} · ${detailContact.phone}`
            : undefined
        }
        size="lg"
      >
        {detailContact && (() => {
          const ownerStats = getOwnerStats(detailContact.id);
          const linkedDeals = data.deals.filter((d) => d.contactId === detailContact.id);
          const linkedLeases = data.leases.filter((l) => l.tenantId === detailContact.id);
          const activeLease = getActiveLeaseForTenant(detailContact.id);
          const linkedJobs = data.jobOrders.filter(
            (j) => j.requesterId === detailContact.id || j.crewId === detailContact.id
          );

          return (
            <div className="space-y-5 text-sm">
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-2">
                <div>
                  <p className="text-slate-500">Email</p>
                  <p className="mt-0.5 font-medium text-slate-900 break-all">{detailContact.email}</p>
                </div>
                {detailContact.types.includes('owner') && (
                  <div>
                    <p className="text-slate-500">Management Fee &amp; Payout</p>
                    <p className="mt-0.5 font-medium text-slate-900">
                      {detailContact.feeType === 'fixed'
                        ? formatPHP(detailContact.feeRate ?? 0)
                        : `${detailContact.feeRate ?? 8}%`}{' '}
                      · <span className="capitalize">{detailContact.payoutSchedule ?? 'monthly'}</span>
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      Portfolio: {ownerStats.portfolioSize} units · {ownerStats.activeListings} active listings
                    </p>
                  </div>
                )}
                {(detailContact.types.includes('tenant') || detailContact.types.includes('buyer')) && (
                  <div>
                    <p className="text-slate-500">Tenant / Buyer Status</p>
                    <p className="mt-0.5 font-medium text-slate-900">
                      <span className={`capitalize ${paymentStatusColor(detailContact.paymentStatus)}`}>
                        {detailContact.paymentStatus ?? 'current'}
                      </span>{' '}
                      · {detailContact.preferredChannel ?? 'Email'}
                    </p>
                    {activeLease && (
                      <p className="mt-0.5 text-slate-500">
                        Active lease ends {formatDate(activeLease.endDate)}
                      </p>
                    )}
                  </div>
                )}
                {detailContact.types.includes('vendor') && (
                  <div>
                    <p className="text-slate-500">Vendor / Crew Profile</p>
                    <p className="mt-0.5 font-medium text-slate-900">
                      {detailContact.trade ?? 'General'} ·{' '}
                      <span className={`capitalize ${vendorAvailabilityColor(detailContact.availability)}`}>
                        {detailContact.availability ?? 'available'}
                      </span>
                    </p>
                    <p className="mt-0.5 text-slate-500 tabular-nums">
                      {detailContact.hourlyRate ? `${formatPHP(detailContact.hourlyRate)}/hr` : 'Rate unset'} ·{' '}
                      {detailContact.availableHoursPerWeek ?? 0} hrs/wk
                    </p>
                    {detailContact.packageRates && (
                      <p className="mt-0.5 text-slate-600">{detailContact.packageRates}</p>
                    )}
                  </div>
                )}
              </div>

              {ownerStats.units.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Owned Units ({ownerStats.units.length})
                    </h3>
                    {detailContact.types.includes('owner') && (
                      <Link
                        to={`/owner-statements?ownerId=${detailContact.id}`}
                        className="text-xs font-medium text-teal-700 hover:underline"
                      >
                        View Owner Statement
                      </Link>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                    {ownerStats.units.map((u) => (
                      <div key={u.id} className="flex items-center justify-between px-3 py-2 text-xs">
                        <Link to={`/units/${u.id}`} className="font-mono font-medium text-teal-800 hover:underline">
                          {u.code}
                        </Link>
                        <span className="text-slate-500">
                          {u.building} · <span className="capitalize">{u.status}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {linkedLeases.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Leases ({linkedLeases.length})
                  </h3>
                  <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                    {linkedLeases.map((l) => (
                      <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span className="font-mono font-medium text-slate-800">
                          {resolveUnitCode(l.unitId)}
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          {formatDate(l.startDate)} – {formatDate(l.endDate)} ·{' '}
                          <span className={`capitalize ${leaseStatusColor(l.status)}`}>{l.status}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {linkedDeals.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Deals ({linkedDeals.length})
                  </h3>
                  <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                    {linkedDeals.map((d) => (
                      <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span className="font-mono font-medium text-slate-800">
                          {resolveUnitCode(d.unitId)} ({d.type})
                        </span>
                        <span className="tabular-nums">
                          <span className={dealStageColor(d.stage)}>{d.stage}</span> ·{' '}
                          <span className="font-mono text-slate-700">{formatPHP(d.value)}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {linkedJobs.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Job Orders ({linkedJobs.length})
                  </h3>
                  <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                    {linkedJobs.map((j) => (
                      <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span className="font-medium text-slate-800">
                          {resolveUnitCode(j.unitId)} · {j.title}
                        </span>
                        <span className={jobStageColor(j.stage)}>{j.stage}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                {allowEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailContact;
                      setDetailContact(null);
                      openEdit(target);
                    }}
                    className="rounded-md bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-600"
                  >
                    Edit contact
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailContact(null)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        title="Remove contact?"
        size="md"
      >
        <p className="text-sm text-slate-600">
          Remove <span className="font-medium text-slate-900">{confirmDelete?.name}</span> from your
          directory? Existing unit or deal IDs remain intact.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmDelete(null)}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            className="rounded-md bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-600"
          >
            Delete
          </button>
        </div>
      </Modal>
    </div>
  );
}
