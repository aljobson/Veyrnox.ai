'use client';
import { useState } from 'react';
import { CopyButton } from '../../../_components/CopyButton';
import { Icon } from '../../../_components/Icon';

export const control = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-accent focus-visible:outline-vx-accent disabled:opacity-50';
const panel = 'min-w-0 rounded-2xl border border-vx-border bg-vx-panel';
const muted = 'text-sm text-vx-fg-muted';
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = cents => usd.format(cents / 100);
const percent = bps => bps / 100 + '%';
const day = (value, time = false) => new Date(value).toLocaleString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  ...(time ? { hour: 'numeric', minute: '2-digit' } : {}),
});

function Totals({ report }) {
  const { balance_cents: due, pending_cents: pending, paid_cents: paid, net_cents: sales } = report;
  return <>
    <dl className={panel + ' grid grid-cols-2 overflow-hidden lg:grid-cols-4'}>
      {[
        ['Available balance', due, 'Cleared, less payments'],
        ['Pending', pending, '14-day hold'],
        ['Paid to date', paid, 'Recorded by Veyrnox.ai'],
        ['Net sales', sales, report.orders.toLocaleString('en-US') + (report.orders === 1 ? ' website order' : ' website orders')],
      ].map(([label, value, note], index) =>
        <div key={label} className="min-w-0 bg-vx-panel p-4 sm:p-6">
          <dt className={muted}>{label}</dt>
          <dd className={'my-2 break-words font-vx text-xl font-bold tabular-nums tracking-tight sm:text-3xl ' +
            (index ? '' : due < 0 ? 'text-vx-warn' : 'text-vx-accent')}>{money(value)}</dd>
          <dd className="text-xs text-vx-fg-muted">{note}</dd>
        </div>)}
    </dl>
    {due < 0 && <p className="mt-3 text-sm text-vx-warn">Reversals left {money(-due)} more paid than cleared. New commissions will offset the difference.</p>}
  </>;
}

function PartnerLink({ report }) {
  const link = report.code && 'https://veyrnox.ai/?ref=' + report.code;
  return <section className={panel + ' flex flex-col p-5 sm:p-6 lg:order-last'}>
    <h2 className="text-lg font-bold">Your affiliate link</h2>
    <dl className="my-5 grid grid-cols-2 gap-3">
      <div><dt className={muted}>Current rate</dt><dd className="mt-1 text-xl font-bold">{report.rate_bps ? percent(report.rate_bps) : 'Paused'}</dd></div>
      <div><dt className={muted}>Referrals</dt><dd className="mt-1 text-xl font-bold">{report.referrals.toLocaleString('en-US')}</dd></div>
    </dl>
    {report.rate_bps === 0 && <p className="mb-4 text-sm text-vx-warn">New purchases do not earn commission while your rate is paused.</p>}
    {link ? <div className="mt-auto">
      <code dir="ltr" aria-label="Affiliate link"
        className="mb-3 block select-all break-all rounded-lg border border-vx-border bg-vx-base p-3 text-xs leading-5 sm:text-sm">{link}</code>
      <CopyButton value={link} label="Copy affiliate link" copiedLabel="Link copied" title="Copy your affiliate link"
        className="min-h-11 w-full justify-center gap-2 bg-vx-accent !text-sm !text-vx-accent-ink hover:bg-vx-accent-hover [&_svg]:size-4" />
    </div> : <p className={muted}>Your link is unavailable. Refresh to try again.</p>}
  </section>;
}

function Performance({ months }) {
  const [metric, setMetric] = useState('commission_cents');
  const [selected, setSelected] = useState(null);
  const active = months.find(item => item.month === selected) || months.at(-1);
  const peak = Math.max(1, ...months.map(item => item[metric]));
  const monthName = (item, long = false) => new Date(item.month).toLocaleString('en-US', {
    month: long ? 'long' : 'short', year: long ? 'numeric' : undefined, timeZone: 'UTC',
  });
  return <section className={panel + ' p-5 sm:p-6'} aria-label="Monthly performance">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">Last six months</h2>
      <div className="flex rounded-full border border-vx-border p-1">
        {['commission_cents','net_cents'].map(key =>
          <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}
            className="min-h-9 rounded-full px-3 text-sm font-semibold text-vx-fg-muted aria-pressed:bg-vx-panel-raised aria-pressed:text-vx-fg">
            {key === 'net_cents' ? 'Net sales' : 'Commission'}
          </button>)}
      </div>
    </div>
    <p aria-live="polite" className="mt-3 flex flex-wrap items-baseline gap-2">
      <strong className="text-2xl tabular-nums">{money(active[metric])}</strong>
      <span className={muted}>{monthName(active,true)}</span>
    </p>
    <div className="mt-3 grid grid-cols-6 gap-2 sm:gap-4">
      {months.map(item => <button key={item.month} type="button" onClick={() => setSelected(item.month)}
        aria-label={monthName(item,true) + ', ' + money(item[metric])} aria-pressed={item === active}
        className="group min-w-0 rounded text-xs text-vx-fg-muted aria-pressed:font-bold aria-pressed:text-vx-accent">
        <span className="mb-2 flex h-20 items-end justify-center border-b border-vx-border">
          <span className={'block w-3/4 max-w-12 rounded-t ' + (item[metric] ? 'bg-vx-accent/40 group-hover:bg-vx-accent/70 group-aria-pressed:bg-vx-accent' : 'bg-vx-border')}
            style={{ height: Math.max(3, item[metric] / peak * 100) + '%' }} />
        </span>
        {monthName(item)}
      </button>)}
    </div>
    <p className="mt-3 text-xs text-vx-fg-muted">By purchase month, including pending commission and adjusted for reversals.</p>
  </section>;
}

function Sale({ row, asOf }) {
  const store = row.state === 'store';
  const pending = Date.parse(row.available_at) > Date.parse(asOf);
  const state = { disputed: 'Disputed', refunded: 'Refunded', review: 'Refund under review', store: 'Store order' }[row.state];
  const status = state || (pending ? 'Clears ' + day(row.available_at) : 'Cleared');
  return <li className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 py-4 text-sm sm:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
    <div><p className="font-semibold">{row.kind === 'pack' ? 'Credit pack' : 'Subscription'}</p>
      <p className={muted}>{day(row.paid_at)}{store && (row.channel === 'ios' ? ' · iOS' : ' · Android')}</p></div>
    <div className="text-right tabular-nums">{store ? '—' : money(row.net_cents)}
      {!store && <span className="text-vx-fg-muted sm:hidden"> net</span>}
      {row.state === 'partial' && <p className="text-xs text-vx-fg-muted">Partial refund from {money(row.gross_cents)}</p>}</div>
    <div className="tabular-nums sm:text-right"><strong>{money(row.commission_cents)}</strong>
      {!store && <span className="ml-1 text-vx-fg-muted">({percent(row.rate_bps)})</span>}</div>
    <div className={'text-right ' + (state ? 'text-vx-fg-muted' : pending ? 'text-vx-warn' : 'text-vx-accent')}>{status}</div>
  </li>;
}

function History({ report, view, page, waiting, navigate }) {
  const sales = view === 'sales';
  const rows = report.rows;
  return <section className={panel + ' px-5 sm:px-6'} aria-label="Affiliate activity">
    <div className="flex gap-6 border-b border-vx-border">
      {['sales','payments'].map(key => <button key={key} type="button" aria-pressed={view === key}
        className="min-h-14 border-b-2 border-transparent font-bold text-vx-fg-muted aria-pressed:border-vx-accent aria-pressed:text-vx-fg"
        onClick={() => navigate({ view:key, page:0 })}>{key === 'sales' ? 'Sales' : 'Payments'}</button>)}
    </div>
    {waiting ? <p role="status" className="py-8 text-vx-fg-muted">Loading activity…</p> :
     !rows.length ? <p className="py-8 text-center text-vx-fg-muted">{sales ? 'No sales yet. Purchases from your referrals will appear here.' : 'No payments recorded yet.'}</p> :
      <>
        {sales && <div aria-hidden="true" className="mt-4 hidden grid-cols-[1.4fr_1fr_1fr_1.2fr] gap-4 text-right text-xs font-semibold text-vx-fg-muted sm:grid">
          <span className="text-left">Purchase</span><span>Net sale</span><span>Commission</span><span>Status</span>
        </div>}
        <ul className="divide-y divide-vx-border">
          {rows.map((row,i) => sales ? <Sale key={i} row={row} asOf={report.as_of} /> :
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-4">
              <div><p className="font-semibold">Payment recorded</p><p className={muted}>{day(row.recorded_at,true)} UTC</p></div>
              <strong className="tabular-nums">{money(row.amount_cents)}</strong>
            </li>)}
        </ul>
      </>}
    {(page > 0 || report.has_more) && <div className="flex items-center justify-between gap-2 border-t border-vx-border py-3">
      <button type="button" className={control} disabled={waiting || !page} onClick={() => navigate({ view, page:page-1 })}>Previous</button>
      <span className={muted}>Page {page+1}</span>
      <button type="button" className={control} disabled={waiting || !report.has_more} onClick={() => navigate({ view, page:page+1 })}>Next</button>
    </div>}
  </section>;
}

export function AffiliateReport(props) {
  const { report, refresh, waiting } = props;
  return <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div>
        <p className="font-semibold tabular-nums">{money(report.pending_cents + report.balance_cents + report.paid_cents)} total commission</p>
        <p className={muted}>All time · USD · Partner since {day(report.joined_at)}</p>
      </div>
      <button type="button" className={control} disabled={waiting} onClick={refresh}>
        <Icon name="history" />{waiting ? 'Updating…' : 'Refresh'}
      </button>
    </div>
    <Totals report={report} />
    <div className="my-5 grid gap-5 lg:grid-cols-[1.6fr_1fr]">
      <PartnerLink report={report} />
      <Performance months={report.months} />
    </div>
    <History {...props} />
    <p className="mt-4 text-sm leading-relaxed text-vx-fg-muted">
      Website credit packs and subscriptions, including renewals, earn the rate in effect on the purchase date.
      Refunds and disputes can reduce commission. Store orders ({report.store_orders}) earn no cash commission.
      Payments appear when Veyrnox.ai records a completed transfer. All dates are UTC.
    </p>
  </>;
}
