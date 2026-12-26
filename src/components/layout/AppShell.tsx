import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Bell,
  Building2,
  ClipboardList,
  Database,
  FileText,
  History,
  Kanban,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Receipt,
  RotateCcw,
  Users,
  X,
} from 'lucide-react';
import { useCrm } from '../../context/CrmContext';
import {
  canAccessModule,
  CrmModule,
  ROLE_LABELS,
  UserRole,
} from '../../types/crm';
import { ToastStack } from '../ui/StateViews';

interface NavItem {
  to: string;
  label: string;
  module: CrmModule;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', module: 'dashboard', icon: LayoutDashboard },
  { to: '/property-pipeline', label: 'Leasing & Sales', module: 'property_pipeline', icon: Kanban },
  { to: '/service-pipeline', label: 'Service & Move-In', module: 'service_pipeline', icon: ClipboardList },
  { to: '/units', label: 'Units', module: 'units', icon: Building2 },
  { to: '/contacts', label: 'Contacts', module: 'contacts', icon: Users },
  { to: '/leases', label: 'Leases', module: 'leases', icon: FileText },
  { to: '/reminders', label: 'Reminders', module: 'reminders', icon: Bell },
  { to: '/owner-statements', label: 'Owner Statements', module: 'owner_statements', icon: Receipt },
  { to: '/audit-trail', label: 'Audit Trail', module: 'audit_trail', icon: History },
];

const ROUTE_TITLES: Array<{ match: (path: string) => boolean; title: string }> = [
  { match: (p) => p === '/', title: 'Dashboard' },
  { match: (p) => p.startsWith('/property-pipeline'), title: 'Leasing & Sales' },
  { match: (p) => p.startsWith('/service-pipeline'), title: 'Service & Move-In' },
  { match: (p) => p.startsWith('/units/'), title: 'Unit Detail' },
  { match: (p) => p.startsWith('/units'), title: 'Units' },
  { match: (p) => p.startsWith('/contacts'), title: 'Contacts' },
  { match: (p) => p.startsWith('/leases'), title: 'Leases' },
  { match: (p) => p.startsWith('/reminders'), title: 'Reminders' },
  { match: (p) => p.startsWith('/owner-statements'), title: 'Owner Statements' },
  { match: (p) => p.startsWith('/audit-trail'), title: 'Audit Trail' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    role,
    setDemoRole,
    mode,
    repo,
    data,
    notify,
    toasts,
    dismissToast,
    signInWithGoogle,
    signOutToDemo,
    seedLiveData,
  } = useCrm();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const visibleNav = NAV_ITEMS.filter((item) => canAccessModule(role, item.module));
  const currentTitle =
    ROUTE_TITLES.find((entry) => entry.match(location.pathname))?.title ?? 'Workspace';

  const handleResetDemo = async () => {
    if (!repo.resetDemoData) return;
    await repo.resetDemoData();
    notify({
      kind: 'info',
      title: 'Demo dataset restored',
      description: 'Contacts, units, deals, leases, job orders, and reminders reset to defaults.',
    });
  };

  const canSeedEmptyLive =
    mode === 'firebase' && role === 'admin' && data !== null && data.units.length === 0;

  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 px-5">
        <NavLink
          to="/"
          onClick={() => setMobileOpen(false)}
          className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-slate-900"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0 text-teal-700"
          >
            <rect x="2.5" y="4.5" width="9" height="15" stroke="currentColor" strokeWidth="1.75" />
            <rect x="12.5" y="9.5" width="9" height="10" stroke="currentColor" strokeWidth="1.75" />
            <line x1="5.5" y1="9" x2="8.5" y2="9" stroke="currentColor" strokeWidth="1.75" />
            <line x1="5.5" y1="13" x2="8.5" y2="13" stroke="currentColor" strokeWidth="1.75" />
            <line x1="15.5" y1="13.5" x2="18.5" y2="13.5" stroke="currentColor" strokeWidth="1.75" />
          </svg>
          <span className="font-display text-base font-semibold tracking-tight">Laya Estates</span>
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="flex h-9 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
        <ul className="space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-teal-50 text-teal-800'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="space-y-3 border-t border-slate-200 p-4">
        <div>
          <p className="text-xs text-slate-500">
            {mode === 'demo' ? 'Demo Mode' : 'Cloud Firestore'} · {ROLE_LABELS[role]}
          </p>
          <p className="mt-0.5 truncate text-sm font-medium text-slate-900">{user.displayName}</p>
          <p className="truncate text-xs text-slate-500">{user.email}</p>
        </div>

        {mode === 'demo' ? (
          <div className="space-y-2">
            <label htmlFor="demo-role-select" className="sr-only">
              Switch demo role
            </label>
            <select
              id="demo-role-select"
              value={role}
              onChange={(e) => setDemoRole(e.target.value as UserRole)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400"
            >
              <option value="admin">{ROLE_LABELS.admin}</option>
              <option value="agent">{ROLE_LABELS.agent}</option>
              <option value="service_coordinator">{ROLE_LABELS.service_coordinator}</option>
            </select>

            <button
              type="button"
              onClick={handleResetDemo}
              className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset demo data
            </button>

            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-teal-700 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-600"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign in with Google
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {canSeedEmptyLive && (
              <button
                type="button"
                onClick={() => void seedLiveData()}
                className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-teal-700 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-600"
              >
                <Database className="h-3.5 w-3.5" />
                Load sample data
              </button>
            )}
            <button
              type="button"
              onClick={() => void signOutToDemo()}
              className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out to Demo
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 text-slate-900 print:bg-white">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen print:hidden">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-64 max-w-[85vw]">{sidebarContent}</aside>
        </div>
      )}

      {/* Main viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:gap-4 sm:px-6 lg:px-8 print:hidden">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline whitespace-nowrap">Metro Manila</span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-display text-base font-semibold text-slate-900">
                {currentTitle}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 text-xs text-slate-500 sm:gap-3">
            <span className="hidden whitespace-nowrap sm:inline">
              {mode === 'firebase' ? 'Firestore' : 'Demo'}
            </span>
            <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="max-w-[100px] truncate whitespace-nowrap sm:max-w-none">
              {role === 'service_coordinator' ? 'Coordinator' : ROLE_LABELS[role]}
            </span>
            <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="hidden whitespace-nowrap sm:inline">PHP</span>
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 print:max-w-none print:p-0">
          {children}
        </main>
      </div>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
