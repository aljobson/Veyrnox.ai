'use client';
import { useState } from 'react';
import { AppNav } from '../../../_components/NavBar';
import { Main } from '../../../_components/Main';
import { fillDays, number } from '../../../_lib/adminCharts.mjs';
import { AdminPanel, AdminTable, adminControl } from '../_components/AdminPanel';
import { RankedBars } from '../_components/ChartCard';
import { DayChart } from '../_components/DayChart';

const VIEWS = [{ key: 'views', label: 'Page views', tone: 'mint' }];
const BARS = [['countries', 'Countries', 'country'], ['devices', 'Devices', 'device'], ['referrers', 'Where visits come from', 'referrer_host']];
const SHOWN = 8;
const HIDDEN_DAYS = 'Fewer than 5 views on each day so far.';
const HIDDEN_CELLS = 'Every group is still under 5 views an hour, so it is hidden for privacy.';
export default function Page() {
  const [days,setDays]=useState(30);
  return <><AppNav /><Main><AdminPanel title="Traffic" endpoint={'/admin/traffic?days='+days} description="Server-rendered page responses, aggregated hourly in UTC.">
    {data=><>
      <label className="flex flex-wrap items-center gap-3">Window<select className={adminControl} value={days} onChange={e=>setDays(Number(e.target.value))}>{[1,7,30,90].map(d=><option key={d} value={d}>{d === 1 ? '1 day' : `${d} days`}</option>)}</select></label>
      {!data.telemetry && <p role="status" className="mt-4 text-vx-warn">Telemetry off. Nothing new is being recorded.</p>}
      <div className="mt-4"><DayChart title="Page views per day" note="Days under 5 views are left blank. Pages served, not people" emptyText={data.small_hidden ? HIDDEN_DAYS : undefined} rows={fillDays(data.days,'day',data.window_days+1)} series={VIEWS} /></div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">{BARS.map(([key,title,column])=><RankedBars key={key} title={title} empty={data.small_hidden ? HIDDEN_CELLS : undefined} note={data[key].length>SHOWN?`Top ${SHOWN} of ${number(data[key].length)}`:undefined} rows={data[key].slice(0,SHOWN).map(row=>({key:String(row[column]),label:row[column]||'Not known',value:row.views}))} />)}</div>
      <AdminTable title="Most viewed pages" empty={data.small_hidden ? HIDDEN_CELLS : undefined} rows={data.paths} columns={[{key:'path_pattern',label:'Page'},{key:'views',label:'Views (cells with 5+ views)',render:number}]} />
      <details className="mt-6 rounded-xl border border-vx-border p-4"><summary className="cursor-pointer font-semibold">What these counts leave out</summary>
        <p className="mt-3 text-sm text-vx-fg-body">The daily figure counts every stored view, and a day under 5 views is left blank. The lists only count hourly cells with at least 5 views (small cells hidden for privacy), so they add up to less. A cell is one page, country, device and source. Moving between pages inside the app, prefetching and cached pages are not counted, and some counts are lost when a server restarts. These are page responses, not unique people. No cookies are used, and figures are kept for 90 days.</p>
      </details>
    </>}
  </AdminPanel></Main></>;
}
