'use client';

import { useMemo, useState } from 'react';
import { directoryEntries, seriesList } from '../_lib/projectKits.mjs';
import { projectPrice } from '../_lib/commercialProjects.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { TemplatePreview } from './TemplatePreview.js';
import { field, button } from './motionControls.js';

export function TemplateDirectory({series,choose,say,catalog,open}){
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(12);
  const rows=useMemo(()=>directoryEntries(series,query),[series,query]);
  const {live,loading,models}=catalog;
  function select(id){
    setQuery('');
    setLimit(12);
    choose(id);
  }
  return <section className="my-5 min-w-0" aria-label={say('browseSeries')}>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <select aria-label={say('guideCategory')} className={field+' min-w-0 flex-1 basis-52'} value={series}
        onChange={e=>select(e.target.value)}>
        <option value="">{say('guideAll')}</option>
        {seriesList.map(s=><option key={s.id} value={s.id}>{s.name || say(s.title)} · {s.items.length}</option>)}
      </select>
      <input type="search" className={field+' min-w-0 flex-1 basis-52'} maxLength={90}
        placeholder={say('guideSearch')} aria-label={say('guideSearch')} value={query}
        onChange={e=>{setQuery(e.target.value);setLimit(12);}}/>
      <span className="text-sm tabular-nums text-vx-fg-muted" role="status">{Math.min(limit,rows.length)} / {rows.length}</span>
    </div>
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      {rows.slice(0,limit).map(({token,project,brief,name,slug,poster})=>{
        const media=motionMedia(brief?.preview || project.template);
        const quote=live && !loading ? projectPrice(models,project,brief) : null;
        return <li className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-vx-border bg-vx-panel" key={token}>
          <div className="relative aspect-[8/7] overflow-hidden bg-vx-base">
            {poster?<button type="button" className="block size-full" aria-label={name} onClick={()=>open(project,slug)}>
              <img src={poster} alt="" loading="lazy" className="size-full object-cover"/>
            </button>:<TemplatePreview src={media+'.mp4'} poster={media+'.jpg'} name={name}/>}
            <span className="pointer-events-none absolute start-2 top-2 rounded-full bg-black/70 px-2 py-1 text-xs text-white">
              {project.ratio} · {say(brief?.kind || 'video')}
            </span>
          </div>
          <button className="flex grow flex-col justify-between gap-3 p-3 text-start" type="button" onClick={()=>open(project,slug)}>
            <strong className="text-balance text-sm">{name}</strong>
            <span className="flex min-h-11 w-full items-center justify-center rounded-xl bg-vx-accent/10 px-2 py-1 text-center text-sm font-bold text-vx-accent">
              {quote?.total?say('generateTotal',{total:quote.total}):say(loading?'checking':'priceSettings')}
            </span>
          </button>
        </li>;
      })}
    </ul>
    {!rows.length && <div className="flex flex-wrap items-center gap-3"><span>{say('guideEmpty')}</span>
      <button type="button" className={button} onClick={()=>select('')}>{say('reset')}</button></div>}
    {limit<rows.length && <button type="button" className={button+' mt-3'} onClick={()=>setLimit(n=>n+12)}>{say('more')}</button>}
  </section>;
}
