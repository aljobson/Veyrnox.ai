'use client';
import { useState } from 'react';
import { projects, openProject } from '../_lib/motionProjects.mjs';
import { collections, motionTemplates, startMotion } from '../_lib/motionTemplates.mjs';
import { motionQuote } from '../_lib/motionDraft.js';
import { button, field, primary } from './motionControls.js';

const catalogItems=projects.map(record=>({
  record,item:motionTemplates.find(t=>t.id===record.template),
}));
const groups=collections.filter(group=>catalogItems.some(row=>row.item.group===group.id));

export default function MotionProjects({say,catalog,open}) {
  const [query,setQuery]=useState('');
  const [group,setGroup]=useState('');
  const [limit,setLimit]=useState(8);
  const {live,models,loading,reload}=catalog;
  const matches=catalogItems.map(({item,record})=>({item,record:{...record,subject:say('project.'+record.slug)}})).filter(({record,item})=>(!group || item.group===group)
    && [record.subject,item.name,item.collection].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="my-4 rounded-2xl border border-vx-border p-4" aria-label={say('draftLibrary')}>
    <p className="text-sm text-vx-fg-muted">{say('libraryHint')}</p>
    <div className="my-3 flex flex-wrap items-end gap-3">
      <input type="search" className={field+' flex-1 basis-52'} maxLength={100} aria-label={say('projectFind')} placeholder={say('projectFind')}
        value={query} onChange={e=>{setLimit(8);setQuery(e.target.value);}}/>
      <select className={field+' flex-1 basis-44'} aria-label={say('projectCategory')} value={group} onChange={e=>{setLimit(8);setGroup(e.target.value);}}>
        <option value="">{say('allProjects')}</option>
        {groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
      <span className="p-2 tabular-nums" role="status">{matches.length} / {projects.length}</span>
    </div>
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {matches.slice(0,limit).map(({record,item})=>{
        const draft=openProject(record,startMotion(item));
        const quote=live && !loading?motionQuote(models,draft):null;
        return <li className="flex flex-col gap-3 rounded-xl border border-vx-border bg-vx-base p-4 text-sm" key={record.slug}>
          <span className="text-xs text-vx-fg-muted">{item.collection} · {draft.ratio}</span>
          <strong className="flex-1">{record.subject}</strong>
          <span className="text-xs text-vx-fg-muted">{quote?.total?say('shotCost',{count:draft.scenes.length,price:quote.selected.credits}):say(loading?'checking':'priceMissing')}</span>
          <button type="button" className={button} onClick={()=>open(draft,record.slug)}>{say('editProject')}</button>
          <button type="button" className={primary} disabled={loading}
            aria-label={quote?.total?say('generateLabel',{name:record.subject,total:quote.total}):undefined}
            onClick={()=>live?open(draft,record.slug,quote?.total?quote.selected:null):reload()}>
            {quote?.total?say('projectGenerate',{total:quote.total}):say(live?'priceSettings':'priceRetry')}
          </button>
        </li>;
      })}
    </ul>
    {!matches.length && <button className={button} type="button" onClick={()=>{setQuery('');setGroup('');setLimit(8);}}>{say('reset')}</button>}
    {matches.length>limit && <button type="button" className={button+' mt-4'} onClick={()=>setLimit(limit+12)}>{say('nextProjects')}</button>}
  </section>;
}
