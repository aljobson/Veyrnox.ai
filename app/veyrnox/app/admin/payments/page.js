'use client';
import { AppNav } from '../../../_components/NavBar';
import { Main } from '../../../_components/Main';
import { useState } from 'react';
import { compact, fillDays, usd } from '../../../_lib/adminCharts.mjs';
import { AdminPanel, AdminTable, adminControl, adminUsd } from '../_components/AdminPanel';
import { RankedBars, StatTile } from '../_components/ChartCard';
import { DayChart } from '../_components/DayChart';

const CHANNELS = { stripe: 'Website', ios: 'iPhone app', android: 'Android app' };
const SALES = [{ key: 'net_cents', label: 'Pack sales after refunds', tone: 'money' }];
const dollars = cents => `$${compact(cents / 100)}`;
const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key]), 0);
export default function Page() {
  const [days,setDays] = useState(30);
  return <><AppNav /><Main><AdminPanel title="Payments and analytics" endpoint={'/admin/revenue?days=' + days}
    description="Subscriptions and credit pack sales, in US dollars before provider fees.">
    {data => <>
      <div className="mb-4"><label className="flex flex-wrap items-center gap-3">Pack sales window
        <select className={adminControl} value={days} onChange={e => setDays(Number(e.target.value))}>{[7,30,90,365].map(d => <option key={d} value={d}>{d} days</option>)}</select>
      </label></div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Monthly recurring" value={sum(data.mrr_by_channel, 'mrr_cents')} format={usd} money />
        <StatTile label={`Pack sales, last ${data.days} days`} value={sum(data.pack_purchase_cohorts, 'net_cents')} format={usd} money />
        <StatTile label={`Packs bought, last ${data.days} days`} value={sum(data.pack_purchase_cohorts, 'purchases')} />
        <StatTile label={`Pack refunds, last ${data.days} days`} value={sum(data.pack_purchase_cohorts, 'refunded_to_date_cents')} format={usd} money />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2"><DayChart title="Pack sales per day" note="Website packs by the day of purchase, after refunds" rows={fillDays(data.pack_purchase_cohorts, 'purchase_day', data.days + 1)} series={SALES} format={usd} axis={dollars} /></div>
        <RankedBars title="Monthly recurring by channel" tone="money" format={usd} rows={data.mrr_by_channel.map(row => ({ key: row.channel, label: CHANNELS[row.channel] || row.channel, value: row.mrr_cents, detail: row.excluded_interval_count ? `${row.excluded_interval_count} left out` : '' }))} />
      </div>
      <details className="mt-6 rounded-xl border border-vx-border p-4"><summary className="cursor-pointer font-semibold">How recurring revenue is counted</summary>
        <div className="mt-3 text-sm">
      <p className="text-vx-fg-body">MRR uses each active, paid-through subscription’s snapshotted price: monthly prices as recorded, yearly prices divided by 12 and rounded half up per subscription in the database. It includes deactivated plans. Stripe, iOS and Android are shown separately; store MRR is a catalog snapshot, not a report of cash received.</p>
      <p className="mt-3 text-vx-fg-body">Only active subscriptions with a future paid-through date and a recorded successful paid invoice or store purchase grant contribute. Trial state is not stored separately: this is not a trial count or a trial-exclusive MRR. Unsupported historical weekly intervals are excluded and shown as left out.</p>
        </div>
      </details>
      <AdminTable title="Current subscriptions by recorded status" rows={data.subscriptions_by_status} columns={[
        {key:'channel',label:'Channel'},{key:'status',label:'Recorded status'},
        {key:'paid_invoice_recorded',label:'Payment evidence',render:v => v ? 'Paid invoice recorded (store: paid grant)' : 'No paid invoice recorded yet (trial or awaiting first invoice)'},
        {key:'subscriptions',label:'Subscriptions'},
      ]} />
      <p className="mt-8 text-vx-fg-body">Stripe packs: net of refunds recorded to date, by purchase date (checkout creation date, UTC). This is a purchase-cohort view, not a daily refund series. Store cash revenue is not included: no actual store payment amount is recorded. Top-ups have no dispute-state column; an account Freeze is not a per-purchase dispute amount.</p>
      <AdminTable title="Pack purchase cohorts" rows={data.pack_purchase_cohorts} columns={[
        {key:'purchase_day',label:'Purchase date (UTC)'},{key:'purchases',label:'Purchases'},
        {key:'gross_cents',label:'Gross USD',render:adminUsd},{key:'refunded_to_date_cents',label:'Refunds to date USD',render:adminUsd},
        {key:'net_cents',label:'Cohort balance USD',render:adminUsd},
      ]} />
    </>}
  </AdminPanel></Main></>;
}
