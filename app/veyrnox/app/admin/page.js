'use client';

/**
 * Admin home: the platform over a chosen window, the last 24 hours, then every
 * section. The figures come from /api/v1/admin/overview and /api/v1/admin/metrics,
 * which require a verified session, users.is_admin and a role that covers them. A non-admin sees the
 * refusal and nothing else — there is no placeholder data to leak, because
 * there is no placeholder data.
 *
 * Grant access deliberately:
 *   update public.users set is_admin = true where email = '<person>';
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { gatewayFetch, GatewayError } from '../../_lib/gateway';
import { MfaPanel } from '../../_components/MfaPanel';
import { adminMetricsState, ADMIN_METRICS_COPY } from '../../_lib/adminMetricsState';
import { AdminDirectory } from './_components/AdminDirectory';
import { OverviewPanel } from './_components/OverviewPanel';
import { AdminTable, adminControl } from './_components/AdminPanel';
import { StatTile } from './_components/ChartCard';
import { number, share } from '../../_lib/adminCharts.mjs';

export default function Admin() {
  const [metrics, setMetrics] = useState(null);
  const [state, setState] = useState('loading');
  const requestSequence = useRef(0);

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setState('loading');
    setMetrics(null);
    try {
      const m = await gatewayFetch('/admin/metrics');
      if (sequence !== requestSequence.current) return;
      setMetrics(m);
      setState('ready');
    } catch (err) {
      if (sequence !== requestSequence.current) return;
      setState(err instanceof GatewayError ? adminMetricsState(err) : 'error');
    }
  }, []);

  useEffect(() => {
    let active = true;
    const requests = requestSequence;
    Promise.resolve().then(() => { if (active) load(); });
    return () => { active = false; requests.current++; };
  }, [load]);

  // Every role lands here; one without the figures still needs the way to its sections.
  const isAdmin = state === 'ready' || state === 'role';

  return (
    <div className="min-h-dvh">
      <AppNav />

      <Main className="mx-auto max-w-[1400px] px-4 pt-10 pb-32 sm:px-8">
        <h1 className="font-vx text-3xl font-bold">Overview</h1>
        <p className="mt-2 text-vx-fg-body">How the platform and its customers are doing.</p>

        {state !== 'ready' && (
          <div className="mt-6 max-w-[540px]">
            <p role="status" className="text-vx-fg-body">{ADMIN_METRICS_COPY[state]}</p>
            <button type="button" onClick={load} disabled={state === 'loading'} className={`${adminControl} mt-4`}>Retry metrics</button>
          </div>
        )}

        {state === 'ready' && metrics && <OverviewPanel />}
        {state === 'ready' && metrics && <LastDay m={metrics} />}
        {isAdmin && <AdminDirectory />}

        {/* Always shown, including to a non-admin: enrolling a factor is
            something any signed-in account should be able to do, and the
            panel reveals nothing about whether this one is an admin. It keeps
            one place in the tree, so recovery codes on screen are never lost. */}
        <div className="mt-12 max-w-[540px]">
          <MfaPanel onVerified={load} />
        </div>
      </Main>
    </div>
  );
}

function LastDay({ m }) {
  const read = new Date(m.generated_at);
  return (
    <section aria-labelledby="last-day-title" className="mt-12">
      <h2 id="last-day-title" className="font-vx text-xl font-bold">Last 24 hours</h2>
      <Kpis m={m} />
      <ModelTable rows={m.models || []} />
      {Number.isFinite(read.getTime()) && <p className="mt-4 text-sm text-vx-fg-muted">Read from jobs and the ledger at {read.toISOString().replace('T', ' ').slice(0, 16)} UTC.</p>}
    </section>
  );
}

function Kpis({ m }) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-5">
      <StatTile label="Customers who created" value={m.generating_users} />
      <StatTile label="Creations" value={m.jobs_total} />
      <StatTile label="Credits used" value={m.credits_debited} money />
      <StatTile label="Credits returned" value={m.credits_refunded} money />
      <StatTile label="Failed or refunded" value={m.jobs_failed} format={(failed) => share(failed ?? 0, m.jobs_total ?? 0)} />
    </div>
  );
}

const MODEL_COLUMNS = [
  { key: 'model_id', label: 'Model' },
  ...[['jobs', 'Creations'], ['stored', 'Finished'], ['failed', 'Failed']].map(([key, label]) => ({ key, label, render: number })),
  { key: 'p95_seconds', label: '95% finish within', render: (seconds) => (seconds == null ? '—' : `${number(seconds)}s`) },
];

function ModelTable({ rows }) {
  return <AdminTable title="By model" rows={rows} columns={MODEL_COLUMNS} empty="Nothing was created in the last 24 hours." />;
}
