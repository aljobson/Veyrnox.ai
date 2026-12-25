'use client';

import { useState } from 'react';
import { getStoredUserId } from '../../lib/authClient.js';
import { elements, savedDetails } from '../_lib/motionPlans.mjs';
import { button, field } from './motionControls.js';

export default function MotionDetails({ project, patch, say }) {
  const [owner] = useState(()=>getStoredUserId());
  const key = 'vx:motion:details:v1:' + (owner || 'local');
  const [failed,setFailed] = useState(false);
  const [sets,setSets] = useState(()=>{
    try { return savedDetails(JSON.parse(localStorage.getItem(key) || '[]')); }
    catch { return null; }
  });
  const [name,setName] = useState('');
  const [search,setSearch] = useState('');
  const [remove,setRemove] = useState(null);
  const matches = (sets || []).filter(row=>[row.name,...Object.values(row.details)].join(' ').toLowerCase()
    .includes(search.trim().replace(/^@/,'').toLowerCase()));
  function store(next) {
    if (owner !== getStoredUserId()) return;
    try {
      localStorage.setItem(key,JSON.stringify(next));
      setSets(next);setName('');setRemove(null);setFailed(false);
    } catch { setFailed(true); }
  }
  const duplicate = sets?.some(s=>s.name.toLowerCase()===name.trim().toLowerCase());
  const filled = Object.values(project.elements || {}).some(value=>value.trim());
  return <details className="space-y-3">
    <summary className="cursor-pointer font-bold">{say('continuity')}</summary>
    <p className="text-xs text-vx-fg-muted">{say('continuityHelp')}</p>
    {elements.map(id=><label key={id} className="block">{say(id)}
      <input className={field} maxLength={100} value={project.elements?.[id]||''} onChange={e=>patch({elements:{...project.elements,[id]:e.target.value}})}/>
    </label>)}
    <h4 className="border-t border-vx-border pt-3 font-bold">{say('saveIdeas')}</h4>
    <p className="text-xs text-vx-fg-muted">{say('savedHint')}</p>
    <label className="block">{say('savedName')}<input className={field} value={name} maxLength={60} onChange={e=>setName(e.target.value)}/></label>
    {duplicate && <p role="status">{say('replaceSet')}</p>}
    {sets?.length===50 && <p role="status">{say('saveFull')}</p>}
    <button type="button" className={button} disabled={!sets || !name.trim() || !filled || duplicate || sets.length>=50}
      onClick={()=>store([{name:name.trim(),details:project.elements},...sets])}>{say('savedAdd')}</button>
    {(!sets || failed) && <p role="alert">{say('savedError')}</p>}
    {!!sets?.length && <>
      <p className="text-xs text-vx-fg-muted">{say('savedSummary')}</p>
      <input type="search" className={field} aria-label={say('savedFilter')} placeholder={say('savedFilter')} value={search} onChange={e=>setSearch(e.target.value)}/>
      <ul className="max-h-56 space-y-2 overflow-auto">{matches.map(row=><li className="rounded-xl bg-vx-base p-2" key={row.name}>
        <p className="break-words font-bold">{row.name}</p>
        <p className="break-words text-xs">{Object.values(row.details).filter(Boolean).join(' · ')}</p>
        <button className={button} type="button" onClick={()=>patch({elements:{...row.details}})}>{say('savedUse')}</button>
        <button className={button} type="button" onClick={()=>remove===row.name ? store(sets.filter(item=>item!==row)) : setRemove(row.name)}>
          {say(remove===row.name?'confirmDelete':'savedRemove')}
        </button>
      </li>)}</ul>
    </>}
  </details>;
}
