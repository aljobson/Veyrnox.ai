'use client';
import { useState } from 'react';
import { adminControl, AdminTable, adminWhen } from '../_components/AdminPanel';
import { StatTile } from '../_components/ChartCard';
import { usd } from '../../../_lib/adminCharts.mjs';
import { CreatorForm } from './CreatorForm';

const primary = adminControl + ' border-vx-accent text-vx-accent hover:bg-vx-panel-raised';
const rate = bps => bps ? bps / 100 + '%' : 'Paused';
const sum = (rows,key) => rows.reduce((n,row) => n + Number(row[key]),0);
const shortDate = date => adminWhen(date).slice(0,10);
const money = (key,label) => ({ key,label,render: cents => cents === null ? '—' : usd(cents) });
const status = { refunded:'Refunded', disputed:'Disputed', review:'Review refund', store:'Store only' };

function Metrics({ creators }) {
  const due = creators.filter(c => c.balance_cents > 0 && c.enabled);
  const held = creators.filter(c => !c.enabled && c.balance_cents > 0);
  const over = creators.filter(c => c.balance_cents < 0);
  return <>
    <div className="grid grid-cols-1 gap-3 min-[450px]:grid-cols-2 lg:grid-cols-4">
      <StatTile label="Ready to pay" value={sum(due,'balance_cents')} format={usd} money note={due.length === 1 ? '1 creator' : due.length + ' creators'} />
      <StatTile label="Pending commission" value={sum(creators,'pending_cents')} format={usd} note="14-day hold" />
      <StatTile label="Paid out" value={sum(creators,'paid_cents')} format={usd} note="Recorded transfers" />
      <StatTile label="Net website sales" value={sum(creators,'net_cents')} format={usd} note={sum(creators,'orders') + ' orders'} />
    </div>
    {!!held.length && <p className="mt-3">{usd(sum(held,'balance_cents'))} is on hold for unavailable accounts.</p>}
    {!!over.length && <p className="mt-3 text-vx-danger">Payments exceed cleared earnings by {usd(-sum(over,'balance_cents'))}. Future commissions offset each creator’s own shortfall.</p>}
  </>;
}

function Directory({ creators, open, start, writable, offline }) {
  const [query,setQuery] = useState('');
  const [due,setDue] = useState(false);
  const term = query.trim().toLowerCase();
  const rows = creators.filter(c => (!due || (c.enabled && c.balance_cents > 0))
    && [c.email,c.code].some(value => value?.toLowerCase().includes(term)));
  return <>
    <div className="mt-7 flex flex-wrap items-center gap-4">
      <input className={adminControl + ' w-full sm:w-auto'} type="search" aria-label="Find creator by email or code" placeholder="Search email or code"
        value={query} onChange={e => setQuery(e.target.value)} />
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-4" checked={due} onChange={e => setDue(e.target.checked)} />Ready to pay</label>
      {writable && <button type="button" className={primary + ' sm:ml-auto'} disabled={offline} onClick={() => start('enroll')}>+ Add creator</button>}
    </div>
    <AdminTable title={'Creators (' + rows.length + ')'} rows={rows}
      empty={creators.length ? 'No creators match these filters.' : 'No affiliate partners yet. An owner can add a creator using their Veyrnox.ai account email.'}
      columns={[
        { key:'email',label:'Creator',render:(email,c) => <button type="button" className="min-h-11 text-left text-vx-accent underline" onClick={() => open(c.user_id)}>
          {email || c.code}<span className="block font-mono text-xs text-vx-fg-muted">{c.code}</span></button> },
        { key:'rate_bps',label:'Rate',render:(bps,c) => c.enabled ? rate(bps) : 'Unavailable' },
        { key:'referrals',label:'Referrals' }, { key:'orders',label:'Web orders' }, { key:'store_orders',label:'Store orders' },
        money('net_cents','Net USD'),money('pending_cents','Pending'),money('paid_cents','Paid'),
        { key:'balance_cents',label:'Balance',render:(cents,c) => <span className={cents < 0 ? 'text-vx-danger' : 'font-semibold tabular-nums'}>
          {cents < 0 ? '−' : ''}{usd(Math.abs(cents))}{!c.enabled && ' held'}</span> },
      ]} />
  </>;
}

function LinkButton({ code }) {
  const [message,setMessage] = useState('');
  async function copy() {
    const link = window.location.origin + '/?ref=' + code;
    try { await navigator.clipboard.writeText(link); setMessage('Link copied.'); }
    catch { setMessage(link); }
  }
  return <><button className={adminControl} onClick={copy}>Copy referral link</button>
    <span role="status" className="break-all text-sm">{message}</span></>;
}

function History({ data, navigate }) {
  const { history,page,rows } = data;
  const sales = history === 'sales';
  const columns = sales ? [
    { key:'paid_at',label:'Purchased (UTC)',render:shortDate },
    { key:'product',label:'Product',render:(product,row) => <>{product}<span className="block text-xs text-vx-fg-muted">{row.channel} · {row.id.slice(0,8)}</span></> },
    { key:'state',label:'Status',render:(state,row) => status[state] ||
      (state === 'partial' ? 'Partial refund · ' : '') + (Date.parse(row.available_at) > Date.parse(data.as_of) ? 'Clears ' + shortDate(row.available_at) : 'Cleared') },
    money('gross_cents','Gross'),money('net_cents','Eligible net'),
    { key:'rate_bps',label:'Rate',render:rate }, money('commission_cents','Commission'),
  ] : [
    { key:'recorded_at',label:'Recorded',render:adminWhen }, { key:'reference',label:'Transfer reference' }, money('amount_cents','Paid USD'),
  ];
  return <>
    <div className="mt-7 flex flex-wrap gap-2">
      {['sales','payments'].map(tab => <button type="button" className={tab === history ? primary : adminControl} key={tab}
        aria-pressed={tab === history} onClick={() => navigate(tab,0)}>{tab === 'sales' ? 'Sales' : 'Payments'}</button>)}
    </div>
    <AdminTable title={sales ? 'Attributed purchases' : 'Payment history'} rows={rows.slice(0,25)} columns={columns}
      empty={sales ? 'No purchases recorded during active partnership periods.' : 'No payments recorded yet.'} />
    {(page > 0 || rows.length > 25) && <div className="mt-4 flex items-center gap-3">
      <button className={adminControl} disabled={!page} onClick={() => navigate(history,page-1)}>Previous</button>
      Page {page+1}
      <button className={adminControl} disabled={rows.length <= 25} onClick={() => navigate(history,page+1)}>Next</button>
    </div>}
  </>;
}

export function Creators({ data, refresh, offline, detail, setDetail }) {
  const [action,setAction] = useState(null);
  const [notice,setNotice] = useState('');
  const creator = data.creators.find(c => c.user_id === detail?.creator);
  const writable = data.permissions.includes('affiliates.write') && (!creator || (creator.enabled && creator.user_id !== data.actor_user_id));
  function go(next) { setAction(null); setNotice(''); setDetail(next); }
  function start(next) { setNotice(''); setAction(next); }
  async function saved() {
    setAction(null);
    setNotice({ enroll:'Creator added. Select their email to copy the referral link.', rate:'Commission rate updated.', payment:'Payment recorded.' }[action]);
    if (action === 'payment' && (data.history !== 'payments' || data.page !== 0)) setDetail({ creator:creator.user_id,history:'payments',page:0 });
    else await refresh();
  }
  const waiting = detail && (detail.creator !== data.creator || detail.page !== data.page || detail.history !== data.history);
  return <section>
    {detail && <button type="button" className="mb-4 min-h-11 text-vx-accent underline" onClick={() => go(null)}>All creators</button>}
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="break-all font-vx text-xl font-bold">{creator?.email || 'Creator partnerships'}</h2>
      <span className="text-sm text-vx-fg-muted">All time · USD</span>
    </div>
    {creator && <p className="mb-4 text-sm">{rate(creator.rate_bps)} · Joined {shortDate(creator.joined_at)} · {creator.referrals} referrals · {creator.store_orders} store orders</p>}
    <Metrics creators={creator ? [creator] : data.creators} />
    <p className="mt-3 text-sm text-vx-fg-muted">Website credit packs and credit subscriptions earn commission at the rate on the purchase date. Subscription sales use the recorded plan price. Refunds and disputes reduce eligible sales. Store orders count separately and earn no cash commission.</p>
    {notice && <p role="status" className="mt-4 text-vx-accent">{notice}</p>}
    {creator && <div className="mt-5 flex flex-wrap items-center gap-3">
      {creator.code && creator.enabled && <LinkButton code={creator.code} />}
      {writable && !action && <>
        <button className={adminControl} disabled={offline} onClick={() => start('rate')}>Change rate</button>
        <button className={primary} disabled={offline || creator.balance_cents <= 0} onClick={() => start('payment')}>Record payment</button>
      </>}
    </div>}
    {writable && action && (creator || action === 'enroll') && <CreatorForm key={action} action={action} creator={creator}
      offline={offline} cancel={() => start(null)} saved={saved} />}
    {!detail && <Directory creators={data.creators} writable={writable && !action} offline={offline} start={start}
      open={id => go({ creator:id,history:'sales',page:0 })} />}
    {creator && !waiting && <History data={data} navigate={(history,page) => go({ creator:creator.user_id,history,page })} />}
  </section>;
}
