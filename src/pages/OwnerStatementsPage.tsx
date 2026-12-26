import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Printer } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateViews';
import { useCrm } from '../context/CrmContext';
import { formatDate, formatPHP } from '../utils/format';

interface UnitStatementLine {
  unitId: string;
  unitCode: string;
  building: string;
  rentCollected: number;
  managementFee: number;
  jobCosts: number;
  netPayout: number;
  jobNotes: string[];
}

interface OwnerStatement {
  ownerId: string;
  ownerName: string;
  email: string;
  feeLabel: string;
  payoutSchedule: string;
  lines: UnitStatementLine[];
  totalRent: number;
  totalFee: number;
  totalJobCosts: number;
  netPayout: number;
}

function currentMonthValue(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function monthBounds(ym: string): { start: string; end: string; label: string } {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || new Date().getMonth() + 1;
  const startDate = new Date(y, m - 1, 1);
  const endDate = new Date(y, m, 0);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const end = `${y}-${String(m).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;
  const label = startDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return { start, end, label };
}

function escapeCsvCell(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export function OwnerStatementsPage() {
  const { data, loading, error, reload, repo, user, notify } = useCrm();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialOwner = searchParams.get('ownerId') || 'all';
  const [selectedOwner, setSelectedOwner] = useState<string>(initialOwner);
  const [month, setMonth] = useState<string>(currentMonthValue);

  const owners = useMemo(
    () =>
      (data?.contacts ?? [])
        .filter((c) => c.types.includes('owner'))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data]
  );

  const bounds = useMemo(() => monthBounds(month), [month]);

  const statements = useMemo<OwnerStatement[]>(() => {
    if (!data) return [];
    const targetOwners =
      selectedOwner === 'all' ? owners : owners.filter((o) => o.id === selectedOwner);

    return targetOwners.map((owner) => {
      const ownedUnits = data.units.filter((u) => u.ownerId === owner.id);
      const feeType = owner.feeType ?? 'percentage';
      const feeRate = owner.feeRate ?? 8;
      const feeLabel =
        feeType === 'fixed' ? `${formatPHP(feeRate)} fixed/unit` : `${feeRate}% of rent`;

      const lines: UnitStatementLine[] = ownedUnits.map((unit) => {
        const overlappingLeases = data.leases.filter((l) => {
          if (l.unitId !== unit.id) return false;
          if (l.startDate > bounds.end) return false;
          if (l.endDate < bounds.start) return false;
          return true;
        });
        const activeLease =
          overlappingLeases.find((l) => l.status === 'active') ?? overlappingLeases[0];
        const rentCollected = activeLease ? activeLease.monthlyRent : 0;
        const managementFee =
          rentCollected > 0
            ? feeType === 'fixed'
              ? feeRate
              : Math.round((rentCollected * feeRate) / 100)
            : 0;

        const ownerJobs = data.jobOrders.filter((j) => {
          if (j.unitId !== unit.id || !j.chargedToOwner || j.stage === 'Cancelled') return false;
          const dateRef = (j.invoicedAt ?? j.qcSignOffDate ?? j.dueDate ?? '').slice(0, 7);
          return dateRef === month;
        });
        const jobCosts = ownerJobs.reduce(
          (sum, j) => sum + (j.actualCost > 0 ? j.actualCost : j.estimate),
          0
        );
        const jobNotes = ownerJobs.map(
          (j) => `${j.title} (${formatPHP(j.actualCost > 0 ? j.actualCost : j.estimate)})`
        );

        return {
          unitId: unit.id,
          unitCode: unit.code,
          building: unit.building,
          rentCollected,
          managementFee,
          jobCosts,
          netPayout: rentCollected - managementFee - jobCosts,
          jobNotes,
        };
      });

      const totalRent = lines.reduce((s, l) => s + l.rentCollected, 0);
      const totalFee = lines.reduce((s, l) => s + l.managementFee, 0);
      const totalJobCosts = lines.reduce((s, l) => s + l.jobCosts, 0);

      return {
        ownerId: owner.id,
        ownerName: owner.name,
        email: owner.email,
        feeLabel,
        payoutSchedule: owner.payoutSchedule ?? 'monthly',
        lines,
        totalRent,
        totalFee,
        totalJobCosts,
        netPayout: totalRent - totalFee - totalJobCosts,
      };
    });
  }, [data, owners, selectedOwner, bounds, month]);

  const totals = useMemo(() => {
    return statements.reduce(
      (acc, st) => ({
        rent: acc.rent + st.totalRent,
        fee: acc.fee + st.totalFee,
        jobs: acc.jobs + st.totalJobCosts,
        net: acc.net + st.netPayout,
      }),
      { rent: 0, fee: 0, jobs: 0, net: 0 }
    );
  }, [statements]);

  const handleExportCsv = async () => {
    const headers = [
      'Month',
      'Owner',
      'Unit Code',
      'Building',
      'Rent Collected (PHP)',
      'Management Fee (PHP)',
      'Owner-Charged Job Costs (PHP)',
      'Net Payout (PHP)',
      'Job Breakdown',
    ];
    const rows: string[] = [];
    for (const st of statements) {
      for (const line of st.lines) {
        rows.push(
          [
            month,
            st.ownerName,
            line.unitCode,
            line.building,
            line.rentCollected,
            line.managementFee,
            line.jobCosts,
            line.netPayout,
            line.jobNotes.join('; '),
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
    }
    const csv = [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `laya-estates-owner-statements-${month}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    await repo.recordAudit?.({
      actor: user,
      action: 'statement_exported',
      entityType: 'system',
      entityId: `statement-${month}`,
      entityLabel: `Owner Statements (${bounds.label})`,
      summary: `Exported owner statement CSV for ${bounds.label}.`,
      details: `${statements.length} owner(s) · Net payout ${formatPHP(totals.net)}`,
    });
    notify({ kind: 'success', title: 'CSV exported', description: `Saved statements for ${bounds.label}.` });
  };

  const handleOwnerChange = (nextOwner: string) => {
    setSelectedOwner(nextOwner);
    if (nextOwner === 'all') {
      searchParams.delete('ownerId');
    } else {
      searchParams.set('ownerId', nextOwner);
    }
    setSearchParams(searchParams, { replace: true });
  };

  if (loading) return <LoadingState label="Generating owner statements…" />;
  if (error || !data) {
    return <ErrorState message={error ?? 'Unable to load owner statements.'} onRetry={reload} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Owner Statements</h1>
          <p className="mt-1 text-sm text-slate-500">
            {bounds.label} · Rent collected minus management fee and owner-charged job costs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            disabled={statements.length === 0}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-md bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-600"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Statement
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:p-4 print:hidden">
        <div className="flex-1">
          <label className="block text-xs font-medium text-slate-500">Owner</label>
          <select
            value={selectedOwner}
            onChange={(e) => handleOwnerChange(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm sm:max-w-xs"
          >
            <option value="all">All Unit Owners ({owners.length})</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Statement month</label>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
          />
        </div>
      </div>

      {/* Portfolio Totals */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 lg:grid-cols-4">
        <div className="bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Rent Collected</p>
          <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums sm:text-xl">
            {formatPHP(totals.rent)}
          </p>
        </div>
        <div className="bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Management Fees</p>
          <p className="mt-1 font-mono text-lg font-semibold text-slate-700 tabular-nums sm:text-xl">
            − {formatPHP(totals.fee)}
          </p>
        </div>
        <div className="bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Owner-Charged Jobs</p>
          <p className="mt-1 font-mono text-lg font-semibold text-amber-700 tabular-nums sm:text-xl">
            − {formatPHP(totals.jobs)}
          </p>
        </div>
        <div className="bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Net Payout</p>
          <p className="mt-1 font-mono text-lg font-semibold text-teal-700 tabular-nums sm:text-xl">
            {formatPHP(totals.net)}
          </p>
        </div>
      </div>

      {statements.length === 0 ? (
        <EmptyState
          title="No owner statements found"
          description="Add unit owners and assign units to generate monthly payout statements."
        />
      ) : (
        <div className="space-y-5">
          {statements.map((st) => (
            <section
              key={st.ownerId}
              className="overflow-hidden rounded-lg border border-slate-200 bg-white break-inside-avoid"
            >
              <div className="flex flex-col gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{st.ownerName}</h2>
                  <p className="text-xs text-slate-500">
                    {st.email} · Fee: {st.feeLabel} · Payout:{' '}
                    <span className="capitalize">{st.payoutSchedule}</span>
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Net Payout · {bounds.label}
                  </p>
                  <p className="font-mono text-lg font-semibold text-teal-700 tabular-nums">
                    {formatPHP(st.netPayout)}
                  </p>
                </div>
              </div>

              {st.lines.length === 0 ? (
                <p className="px-5 py-4 text-xs text-slate-500">No units assigned to this owner.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead className="border-b border-slate-200 bg-white text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5 sm:px-5">Unit</th>
                        <th className="px-4 py-2.5 text-right">Rent Collected</th>
                        <th className="px-4 py-2.5 text-right">Mgmt Fee</th>
                        <th className="px-4 py-2.5 text-right">Job Costs</th>
                        <th className="px-4 py-2.5 text-right sm:px-5">Net Payout</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {st.lines.map((line) => (
                        <tr key={line.unitId}>
                          <td className="px-4 py-3 sm:px-5">
                            <Link
                              to={`/units/${line.unitId}`}
                              className="font-mono text-xs font-medium text-teal-800 hover:underline print:text-slate-900"
                            >
                              {line.unitCode}
                            </Link>
                            <p className="text-xs text-slate-500">{line.building}</p>
                            {line.jobNotes.length > 0 && (
                              <p className="mt-0.5 text-[11px] text-amber-700">
                                Charged jobs: {line.jobNotes.join(', ')}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-800 tabular-nums">
                            {formatPHP(line.rentCollected)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                            {line.managementFee > 0 ? `− ${formatPHP(line.managementFee)}` : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-amber-700 tabular-nums">
                            {line.jobCosts > 0 ? `− ${formatPHP(line.jobCosts)}` : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums sm:px-5">
                            {formatPHP(line.netPayout)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-900">
                      <tr>
                        <td className="px-4 py-2.5 sm:px-5">Owner Subtotal</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatPHP(st.totalRent)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          − {formatPHP(st.totalFee)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-amber-700 tabular-nums">
                          − {formatPHP(st.totalJobCosts)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-teal-800 tabular-nums sm:px-5">
                          {formatPHP(st.netPayout)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              <p className="hidden border-t border-slate-100 px-5 py-2 text-[11px] text-slate-400 print:block">
                Generated on {formatDate(new Date().toISOString())} · Laya Estates Property Management · All amounts in PHP
              </p>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
