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
export default function Page() {
  const [days,setDays]=useState(30);
  return <><AppNav /><Main><AdminPanel title="Traffic" endpoint={'/admin/traffic?days='+days} description="Server-rendered page responses, aggregated hourly in UTC.">
    {data=><>
      <label className="flex flex-wrap items-center gap-3">Window<select className={adminControl} value={days} onChange={e=>setDays(Number(e.target.value))}>{[1,7,30,90].map(d=><option key={d} value={d}>{d === 1 ? '1 day' : `${d} days`}</option>)}</select></label>
      {!data.telemetry && <p role="status" className="mt-4 text-vx-warn">Counting is off, so nothing new is being recorded.</p>}
      <div className="mt-4"><DayChart title="Page views per day" note="Pages served, not people" rows={fillDays(data.days,'day',data.window_days+1)} series={VIEWS} /></div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">{BARS.map(([key,title,column])=><RankedBars key={key} title={title} note={data[key].length>SHOWN?`Top ${SHOWN} of ${number(data[key].length)}`:undefined} rows={data[key].slice(0,SHOWN).map(row=>({key:String(row[column]),label:row[column]||'Not known',value:row.views}))} />)}</div>
      <AdminTable title="Most viewed pages" rows={data.paths} columns={[{key:'path_pattern',label:'Page'},{key:'views',label:'Views',render:number}]} />
      <details className="mt-6 rounded-xl border border-vx-border p-4"><summary className="cursor-pointer font-semibold">What these counts leave out</summary>
        <p className="mt-3 text-sm text-vx-fg-body">The real totals are higher. An hour is only counted once the same page, country, device and source has at least 5 views, which keeps single visitors private. Moving between pages inside the app, prefetching and cached pages are not counted, and some counts are lost when a server restarts. These are page responses, not unique people. No cookies are used, and figures are kept for 90 days.</p>
      </details>
    </>}
  </AdminPanel></Main></>;
}
