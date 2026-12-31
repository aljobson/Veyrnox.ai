'use client';
import { useState } from 'react';
import { AppNav } from '../../../_components/NavBar';
import { Main } from '../../../_components/Main';
import { AdminPanel, AdminTable, adminControl, adminWhen } from '../_components/AdminPanel';
import { Creators } from './Creators';

export default function Page() {
  const [days,setDays] = useState(30);
  const [detail,setDetail] = useState(null);
  const params = new URLSearchParams({ days, limit: 50, ...detail });
  return <><AppNav /><Main><AdminPanel title="Affiliates" endpoint={'/admin/affiliates?' + params}
    description="Track creator sales, check commissions and record payments sent outside Veyrnox.ai.">
    {(data,refresh,offline) => <>
      {Array.isArray(data.creators)
        ? <Creators data={data} refresh={refresh} offline={offline} detail={detail} setDetail={setDetail} />
        : <p role="status">Creator balances are unavailable. Refresh before recording payments.</p>}
      <details open={!Array.isArray(data.creators)} className="mt-10 border-t border-vx-border pt-5">
        <summary className="mb-5 cursor-pointer font-vx text-lg font-bold">Referral credit reports</summary>
      <label className="flex flex-wrap items-center gap-3">Credit reporting window
        <select className={adminControl} value={days} onChange={e => setDays(Number(e.target.value))}>{[7,30,90,365].map(d => <option key={d} value={d}>{d} days</option>)}</select>
      </label>
      <p className="mt-3 text-sm text-vx-fg-muted">Totals use records created in this window, with reward and reversal state recorded to date. Top referrers use the signup cohort.</p>
      <AdminTable title="Totals" rows={[data.totals]} columns={[
        {key:'codes',label:'Codes created'},{key:'signups',label:'Referred signups'},{key:'rewarded',label:'Rewarded'},
        {key:'clawed_back',label:'Clawed back'},{key:'credits_granted',label:'Credits granted'},
        {key:'credits_reversed',label:'Credits reversed'},{key:'clawback_shortfall',label:'Clawback shortfall (credits)'},
      ]} />
      <AdminTable title="Top referrers" rows={data.top_referrers} columns={[
        {key:'email',label:'Referrer'},{key:'signups',label:'Signups'},{key:'rewarded',label:'Rewarded'},
        {key:'credits',label:'Credits granted'},{key:'reversed',label:'Credits reversed'},
      ]} />
      <AdminTable title="Recent rewards" rows={data.recent_rewards} columns={[
        {key:'referrer_email',label:'Referrer'},{key:'status',label:'State'},{key:'credits',label:'Reward credits'},
        {key:'clawed_back_credits',label:'Reversed'},{key:'clawback_shortfall',label:'Shortfall'},
        {key:'cancel_reason',label:'Cancellation reason'},{key:'created_at',label:'Created (UTC)',render:adminWhen},
      ]} />
      </details>
    </>}
  </AdminPanel></Main></>;
}
