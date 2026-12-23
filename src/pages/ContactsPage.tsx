import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import { useCrm } from '../context/CrmContext';
import { canManageContacts, Contact, ContactType } from '../types/crm';
import { isValidEmail } from '../utils/format';

const CONTACT_TYPES: ContactType[] = ['owner', 'tenant', 'buyer', 'lead'];

interface ContactFormState {
  id?: string;
  name: string;
  phone: string;
  email: string;
  types: ContactType[];
  notes: string;
}

const EMPTY_FORM: ContactFormState = {
  name: '',
  phone: '+63 ',
  email: '',
  types: ['lead'],
  notes: '',
};

export function ContactsPage() {
  const { data, loading, error, reload, repo, user, role, runAction } = useCrm();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ContactFormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Contact | null>(null);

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
        c.notes.toLowerCase().includes(q)
      );
    });
  }, [data, search, typeFilter]);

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
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Contacts</h1>
          <p className="mt-1 text-sm text-slate-500">
            {data.contacts.length} owners, tenants, buyers, and leads
          </p>
        </div>
        {allowEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add contact
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 md:flex-row md:items-center md:justify-between">
        <div className="relative min-w-0 flex-1 md:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, phone, or notes…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400"
          />
        </div>

        <div className="flex w-full max-w-full items-center gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 sm:w-auto sm:flex-wrap">
          {(['all', ...CONTACT_TYPES] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`shrink-0 rounded px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                typeFilter === t
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t === 'all' ? 'All' : `${t}s`}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      {filteredContacts.length === 0 ? (
        <EmptyState
          title="No matching contacts"
          description="Try a different search keyword or switch the contact type filter."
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
            {filteredContacts.map((contact) => {
              const unitCount = data.units.filter((u) => u.ownerId === contact.id).length;
              const dealCount = data.deals.filter((d) => d.contactId === contact.id).length;
              return (
                <article key={contact.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-sm font-semibold text-slate-900">
                        {contact.name}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 capitalize">
                        {contact.types.join(' · ')}
                      </p>
                    </div>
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

                  <div className="mt-2.5 flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                    <span>
                      {unitCount} {unitCount === 1 ? 'unit' : 'units'}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span>
                      {dealCount} {dealCount === 1 ? 'deal' : 'deals'}
                    </span>
                  </div>

                  {contact.notes && (
                    <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-500 break-words">
                      {contact.notes}
                    </p>
                  )}
                </article>
              );
            })}
          </div>

          {/* Tablet / Desktop table */}
          <div className="hidden overflow-hidden rounded-lg border border-slate-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3 text-right">Units</th>
                  <th className="px-4 py-3 text-right">Deals</th>
                  <th className="px-4 py-3">Notes</th>
                  {allowEdit && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredContacts.map((contact) => {
                  const unitCount = data.units.filter((u) => u.ownerId === contact.id).length;
                  const dealCount = data.deals.filter((d) => d.contactId === contact.id).length;
                  return (
                    <tr key={contact.id} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        {contact.name}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 capitalize whitespace-nowrap">
                        {contact.types.join(' · ')}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {contact.phone}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {contact.email}
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-slate-700 tabular-nums">
                        {unitCount}
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-slate-700 tabular-nums">
                        {dealCount}
                      </td>
                      <td className="max-w-[220px] truncate px-4 py-3 text-xs text-slate-500">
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
                  );
                })}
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
        subtitle="People directory across property owners, tenants, buyers, and inquiries."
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
              <span className="block text-xs font-medium text-slate-700">Contact types</span>
              <div className="mt-2 flex flex-wrap gap-3">
                {CONTACT_TYPES.map((t) => (
                  <label key={t} className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.types.includes(t)}
                      onChange={() => toggleType(t)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                    <span className="capitalize">{t}</span>
                  </label>
                ))}
              </div>
              {formErrors.types && <p className="mt-1 text-xs text-rose-600">{formErrors.types}</p>}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Notes</label>
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Preferred contact window, bank instructions, unit preferences…"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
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
              {submitting ? 'Saving…' : form.id ? 'Save changes' : 'Create contact'}
            </button>
          </div>
        </form>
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
