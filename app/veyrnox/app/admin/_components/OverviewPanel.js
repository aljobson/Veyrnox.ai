'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Icon } from '../../../_components/Icon';
import { gatewayFetch } from '../../../_lib/gateway';
import { number, share, usd } from '../../../_lib/adminCharts.mjs';
import { adminControl, adminError } from './AdminPanel';
import { RankedBars, StatTile } from './ChartCard';
import { DayChart } from './DayChart';

const WINDOWS = [7, 30, 90];
const SLOW_AFTER = 3000;
const KINDS = { video: 'Video', image: 'Image', audio: 'Audio', text: 'Text', other: 'Other' };
const MADE = [{ key: 'completed', label: 'Finished or running', tone: 'mint' }, { key: 'failed', label: 'Failed or refunded', tone: 'fail' }];
const PEOPLE = [{ key: 'active', label: 'Created something', tone: 'mint' }, { key: 'signups', label: 'Joined', tone: 'sky' }];
const CREDITS = [{ key: 'credits_used', label: 'Used', tone: 'money' }, { key: 'credits_returned', label: 'Returned', tone: 'sky' }];

/** Platform and customer figures over a chosen window. Loaded data stays readable while a new window is fetched, and goes if that fetch fails. */
export function OverviewPanel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null), [error, setError] = useState(null);
  const [loading, setLoading] = useState(true), [slow, setSlow] = useState(false);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const version = ++sequence.current;
    const current = () => version === sequence.current;
    setLoading(true); setError(null); setSlow(false);
    const timer = setTimeout(() => { if (current()) setSlow(true); }, SLOW_AFTER);
    try {
      const result = await gatewayFetch(`/admin/overview?days=${days}`);
      if (current()) setData(result);
    } catch (failure) {
      if (!current()) return;
      setError(failure);
      const refused = [401, 403].includes(failure?.status);
      setData(shown => (!refused && shown?.days === days ? shown : null));
    } finally { clearTimeout(timer); if (current()) setLoading(false); }
  }, [days]);
  useEffect(() => {
    let active = true;
    const requests = sequence;
    Promise.resolve().then(() => { if (active) load(); });
    return () => { active = false; requests.current++; };
  }, [load]);

  return <section aria-labelledby="overview-title" className="mt-8">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h2 id="overview-title" className="sr-only">Figures over time</h2>
      <div role="group" aria-label="Period" className="inline-flex rounded-xl border border-vx-border bg-vx-panel p-1">{WINDOWS.map(n => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}
        className={`min-h-11 rounded-lg px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-vx-accent ${days === n ? 'bg-vx-fg/10 text-vx-fg' : 'text-vx-fg-muted hover:text-vx-fg'}`}>{n} days</button>)}</div>
      <div className="flex items-center gap-4">
        <p role="status" className="text-sm text-vx-fg-muted">{loading ? (slow ? 'Still adding up the figures…' : 'Loading figures…') : data && `Updated ${new Date(data.generated_at).toISOString().slice(11, 16)} UTC`}</p>
        <button type="button" onClick={load} disabled={loading} className={adminControl}>{error ? 'Retry' : 'Refresh'}</button>
      </div>
    </div>
    {error && <p role="alert" className="mt-4 text-vx-danger">{error.status === 503 ? 'The charts are not available right now. The last 24 hours are still shown below.' : adminError(error)}</p>}
    {data ? <div aria-busy={loading} className={`mt-6 motion-safe:transition-opacity ${loading ? 'opacity-60' : ''}`}><Figures data={data} /></div> : loading && <Skeleton />}
  </section>;
}

function Skeleton() {
  return <div aria-hidden="true" className="mt-6 grid gap-4 lg:grid-cols-3">
    <div className="h-20 rounded-2xl border border-vx-border bg-vx-panel lg:col-span-3" />
    <div className="grid grid-cols-2 gap-4 lg:col-span-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-44 rounded-2xl border border-vx-border bg-vx-panel" />)}</div>
    <div className="h-88 rounded-2xl border border-vx-border bg-vx-panel lg:col-span-2" /><div className="h-88 rounded-2xl border border-vx-border bg-vx-panel" />
  </div>;
}

export function Figures({ data }) {
  const { current, previous, customers, days } = data;
  const rows = data.daily.map(row => ({ ...row, completed: row.generations - row.failed }));
  const trend = key => rows.map(row => Number(row[key]) || 0);
  const mrr = data.revenue.mrr_by_channel.reduce((sum, row) => sum + Number(row.mrr_cents), 0);
  const packs = data.revenue.pack_purchase_cohorts.reduce((sum, row) => sum + Number(row.net_cents), 0);
  const tile = { days };
  return <>
    <Waiting attention={data.attention} days={days} />
    <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
      <StatTile {...tile} label="New accounts" value={current.signups} previous={previous.signups} trend={trend('signups')} />
      <StatTile {...tile} label="Customers who created" value={current.active} previous={previous.active} trend={trend('active')} />
      <StatTile {...tile} label="Creations" value={current.generations} previous={previous.generations} trend={trend('generations')} />
      <StatTile {...tile} label="Credits used" value={current.credits_used} previous={previous.credits_used} trend={trend('credits_used')} money />
      <StatTile label="Monthly recurring" value={mrr} format={usd} money note={mrr ? 'Active subscriptions with a paid invoice' : 'No subscription has a paid invoice yet'} />
      <StatTile label="Pack sales" value={packs} format={usd} money note={`Last ${days} days, after refunds`} />
    </div>
    <div className="mt-4 grid gap-4 lg:grid-cols-3">
      <div className="min-w-0 lg:col-span-2"><DayChart title="Creations per day" note={current.generations > 0 ? `${share(current.failed, current.generations)} failed or were refunded` : undefined} rows={rows} series={MADE} /></div>
      <RankedBars title="Customer journey" note="Every account that is open today" rows={[
        { key: 'total', label: 'Joined', value: customers.total },
        { key: 'confirmed', label: 'Confirmed their email', value: customers.confirmed, detail: share(customers.confirmed, customers.total) },
        { key: 'created', label: 'Created something', value: customers.created, detail: share(customers.created, customers.total) },
        { key: 'paid', label: 'Paid', value: customers.paid, detail: share(customers.paid, customers.total) },
      ]} />
      <div className="min-w-0 lg:col-span-2"><DayChart title="Customers per day" note="Accounts, not visits" kind="lines" rows={rows} series={PEOPLE} /></div>
      <RankedBars title="What people make" note="By kind of result" rows={data.kinds.map(row => ({ key: row.kind, label: KINDS[row.kind] || row.kind, value: row.generations }))} />
      <div className="min-w-0 lg:col-span-2"><DayChart title="Credits per day" note="Expired and taken-back credits are left out" kind="lines" rows={rows} series={CREDITS} /></div>
      <RankedBars title="Busiest models" note="Top eight" rows={data.models.map(row => ({ key: row.model_id, label: row.name, value: row.generations, detail: row.failed ? `${number(row.failed)} failed` : '' }))} />
    </div>
    <p className="mt-4 text-sm text-vx-fg-muted">Counts every account, staff and test accounts included. Days are UTC and today is not finished.</p>
  </>;
}

function Waiting({ attention, days }) {
  const queues = [
    { key: 'reports', href: '/app/admin/reports', one: 'open report', many: 'open reports' },
    { key: 'appeals', href: '/app/admin/appeals', one: 'open appeal', many: 'open appeals' },
    { key: 'support', href: '/app/admin/support', one: 'open ticket', many: 'open tickets' },
    { key: 'unfinished_checkouts', href: '/app/admin/payments', one: 'unfinished checkout', many: 'unfinished checkouts', when: ` in ${days} days` },
  ].filter(queue => attention[queue.key] > 0);
  return <section aria-labelledby="waiting-title" className="flex flex-wrap items-center gap-3 rounded-2xl border border-vx-border bg-vx-panel p-5">
    <h3 id="waiting-title" className="mr-2 font-vx text-base font-bold">Needs attention</h3>
    {queues.length === 0 && <p className="text-sm text-vx-fg-body">Nothing is waiting.</p>}
    {queues.map(({ key, href, one, many, when = '' }) => <Link key={key} href={href} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-vx-border-boost px-4 text-sm text-vx-fg hover:border-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent">
      <span className="font-bold">{number(attention[key])}</span> {attention[key] === 1 ? one : many}{when}<Icon name="arrowRight" size={14} className="text-vx-accent" />
    </Link>)}
  </section>;
}
