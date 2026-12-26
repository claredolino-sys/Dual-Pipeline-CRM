import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppShell } from './components/layout/AppShell';
import { CrmProvider, useCrm } from './context/CrmContext';
import { AuditTrailPage } from './pages/AuditTrailPage';
import { ContactsPage } from './pages/ContactsPage';
import { DashboardPage } from './pages/DashboardPage';
import { LeasesPage } from './pages/LeasesPage';
import { OwnerStatementsPage } from './pages/OwnerStatementsPage';
import { PropertyPipelinePage } from './pages/PropertyPipelinePage';
import { RemindersPage } from './pages/RemindersPage';
import { ServicePipelinePage } from './pages/ServicePipelinePage';
import { UnitDetailPage } from './pages/UnitDetailPage';
import { UnitsPage } from './pages/UnitsPage';
import { canAccessModule, CrmModule, ROLE_LABELS } from './types/crm';

function RoleGate({
  module,
  children,
}: {
  module: CrmModule;
  children: React.ReactNode;
}) {
  const { role } = useCrm();
  if (!canAccessModule(role, module)) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
        <h2 className="text-lg font-semibold text-slate-900">Restricted section</h2>
        <p className="mt-1.5 text-sm text-slate-500">
          Your current role ({ROLE_LABELS[role]}) does not have access to this module.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <CrmProvider>
          <AppShell>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route
                path="/property-pipeline"
                element={
                  <RoleGate module="property_pipeline">
                    <PropertyPipelinePage />
                  </RoleGate>
                }
              />
              <Route
                path="/service-pipeline"
                element={
                  <RoleGate module="service_pipeline">
                    <ServicePipelinePage />
                  </RoleGate>
                }
              />
              <Route
                path="/units"
                element={
                  <RoleGate module="units">
                    <UnitsPage />
                  </RoleGate>
                }
              />
              <Route
                path="/units/:unitId"
                element={
                  <RoleGate module="units">
                    <UnitDetailPage />
                  </RoleGate>
                }
              />
              <Route
                path="/contacts"
                element={
                  <RoleGate module="contacts">
                    <ContactsPage />
                  </RoleGate>
                }
              />
              <Route
                path="/leases"
                element={
                  <RoleGate module="leases">
                    <LeasesPage />
                  </RoleGate>
                }
              />
              <Route
                path="/reminders"
                element={
                  <RoleGate module="reminders">
                    <RemindersPage />
                  </RoleGate>
                }
              />
              <Route
                path="/owner-statements"
                element={
                  <RoleGate module="owner_statements">
                    <OwnerStatementsPage />
                  </RoleGate>
                }
              />
              <Route
                path="/audit-trail"
                element={
                  <RoleGate module="audit_trail">
                    <AuditTrailPage />
                  </RoleGate>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AppShell>
        </CrmProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
