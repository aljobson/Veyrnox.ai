'use client';
import { useState } from 'react';
import { AppNav } from '../../../_components/NavBar';
import { Main } from '../../../_components/Main';
import { fillDays, number } from '../../../_lib/adminCharts.mjs';
import { AdminPanel, AdminTable, adminControl } from '../_components/AdminPanel';
import { RankedBars } from '../_components/ChartCard';
import { DayChart } from '../_components/DayChart';

const VIEWS = [{ key: 'views', label: 'Page views', tone: 'mint' }];
const SPLIT = [{ key: 'bots', label: 'Bots', tone: 'sky' }, { key: 'others', label: 'Everyone else', tone: 'mint' }];
/** Before migration 0765 a day has one figure. */
const seriesFor = days => (days.length && !('bots' in days[0]) ? VIEWS : SPLIT);
/** Null is a count from 1 to 4 that the server withheld; a day with no row had none. */
const shown = value => (value === null ? '<5' : number(value));
const BARS = [['countries', 'Countries', 'country'], ['devices', 'Devices', 'device'], ['referrers', 'Where visits come from', 'referrer_host']];
const SHOWN = 8;
const HIDDEN_DAYS = 'No day has 5 views from bots or 5 from everyone else yet.';
const HIDDEN_CELLS = 'Every group is still under 5 views an hour, so it is hidden for privacy.';
const NO_VISITS = 'No views in this period, leaving bots out.';
/** Before migration 0766 the reply has no others_hidden, and the lists still count bots. */
const withoutBots = data => 'others_hidden' in data;
function emptyList(data) {
  if (withoutBots(data)) return data.others_hidden ? HIDDEN_CELLS : NO_VISITS;
  return data.small_hidden ? HIDDEN_CELLS : undefined;
}
export default function Page() {
  const [days,setDays]=useState(30);
  return <><AppNav /><Main><AdminPanel title="Traffic" endpoint={'/admin/traffic?days='+days} description="Server-rendered page responses, aggregated hourly in UTC.">
    {data=><>
      <label className="flex flex-wrap items-center gap-3">Window<select className={adminControl} value={days} onChange={e=>setDays(Number(e.target.value))}>{[1,7,30,90].map(d=><option key={d} value={d}>{d === 1 ? '1 day' : `${d} days`}</option>)}</select></label>
      {!data.telemetry && <p role="status" className="mt-4 text-vx-warn">Telemetry off. Nothing new is being recorded.</p>}
      <div className="mt-4"><DayChart title="Page views per day" note="Pages served, not people. A count under 5 is left out here and marked in the table." emptyText={data.small_hidden ? HIDDEN_DAYS : undefined} rows={fillDays(data.days,'day',data.window_days+1)} series={seriesFor(data.days)} format={shown} /></div>
      {withoutBots(data) && <p className="mt-6 text-sm text-vx-fg-muted">The lists below leave bots out.</p>}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">{BARS.map(([key,title,column])=><RankedBars key={key} title={title} empty={emptyList(data)} note={data[key].length>SHOWN?`Top ${SHOWN} of ${number(data[key].length)}`:undefined} rows={data[key].slice(0,SHOWN).map(row=>({key:String(row[column]),label:row[column]||'Not known',value:row.views}))} />)}</div>
      <AdminTable title="Most viewed pages" empty={emptyList(data)} rows={data.paths} columns={[{key:'path_pattern',label:'Page'},{key:'views',label:'Views (cells with 5+ views)',render:number}]} />
      <details className="mt-6 rounded-xl border border-vx-border p-4"><summary className="cursor-pointer font-semibold">What these counts leave out</summary>
        <p className="mt-3 text-sm text-vx-fg-body">The daily figures count every stored view, split into bots and everyone else. A count from 1 to 4 is hidden for that day. Everyone else includes your own visits, and any bot that calls itself a browser. The lists leave bots out and only count hourly cells with at least 5 views (small cells hidden for privacy), so they add up to less. A cell is one page, country, device and source. Moving between pages inside the app, prefetching and cached pages are not counted, and some counts are lost when a server restarts. These are page responses, not unique people. No cookies are used, and figures are kept for 90 days.</p>
      </details>
    </>}
  </AdminPanel></Main></>;
}
