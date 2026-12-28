'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { referenceElements } from '../../../lib/i18n/messages/motion/referenceElements.mjs';
import { getStoredUserId, onSessionChange } from '../../lib/authClient.js';
import { getSocialBrandSnapshot, assertSocialBrandSnapshot, onSocialBrandChange, getSocialBrandRevision } from '../../lib/socialBrandSelection.js';
import { elements, savedDetails } from '../_lib/motionPlans.mjs';
import { gatewayFetch } from '../_lib/gateway.js';
import { matchingReferences, maxReferences, readReferences, referenceFormats,
  referenceKey, selectedReference, validReferenceName } from '../_lib/referenceElements.mjs';
import { LibraryPicker } from './LibraryPicker.js';
import { button, field } from './motionControls.js';

function fromBrowser(key) {
  if(!key)return null;
  try { return readReferences(JSON.parse(localStorage.getItem(key) || '[]')); }
  catch { return null; }
}

function VisualReferences({ pricing, say, owner }) {
  const { t }=useI18n();
  const label=id=>tOr(t,'app.motion.references.'+id,referenceElements[id]);
  const [brand]=useState(()=>getSocialBrandSnapshot());
  const key=referenceKey(owner,brand?.brandId);
  const [rows,setRows]=useState(()=>fromBrowser(key));
  const [category,setCategory]=useState('');
  const [search,setSearch]=useState('');
  const [picking,setPicking]=useState(false);
  const [pending,setPending]=useState(null);
  const [candidate,setCandidate]=useState(null);
  const [name,setName]=useState('');
  const [type,setType]=useState(elements[0]);
  const [deleting,setDeleting]=useState(null);
  const [error,setError]=useState('');
  const request=useRef(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const active=pricing.reference;
  const labels=Object.fromEntries(elements.map(id=>[id,label(id)]));
  const matches=matchingReferences(rows || [],category,search,labels);
  const duplicate=rows?.some(row=>row.name.toLowerCase()===name.trim().toLowerCase());
  const full=rows?.length===maxReferences;
  function authorised() {
    try {
      assertSocialBrandSnapshot(brand);
      return !!key && owner===getStoredUserId() && owner===brand.accountId;
    } catch { return false; }
  }
  function save(next) {
    if(!authorised())return false;
    const clean=readReferences(next);
    try {
      if(clean && JSON.stringify(rows)===JSON.stringify(fromBrowser(key))){
        localStorage.setItem(key,JSON.stringify(clean));
        setRows(clean);
        setDeleting(null);
        setError('');
        return true;
      }
    } catch { /* Keep the last valid list when browser storage is unavailable. */ }
    setError('storage');
    return false;
  }
  function clear(){
    request.current?.abort();
    request.current=null;
    setPending(null);setCandidate(null);setName('');setDeleting(null);setError('');
  }
  async function show(row){
    if(!authorised())return;
    clear();
    const controller=new AbortController();
    request.current=controller;
    setPending(row.name);
    try {
      const file=await gatewayFetch('/jobs/'+encodeURIComponent(row.id)+'/asset',{signal:controller.signal},false,brand);
      if(controller.signal.aborted || !authorised())return;
      const asset=selectedReference(row,file);
      if(asset)setCandidate({asset,row});
      else setError('failed');
    } catch { if(!controller.signal.aborted)setError('failed'); }
    finally {
      if(request.current===controller){request.current=null;setPending(null);}
    }
  }
  function useImage(){
    if(!candidate || !authorised())return;
    const {asset,row}=candidate;
    const saved=row || {id:asset.id,name:name.trim(),category:type};
    const next=selectedReference(saved,{url:asset.url,mime_type:asset.mimeType});
    if(!next || (!row && !save([saved,...rows])))return;
    pricing.setChoice('');
    pricing.setClipLength(null);
    pricing.setReference(next);
    clear();setSearch('');setCategory(saved.category);
  }
  return <section aria-label={label('title')} className="space-y-2 rounded-xl border border-vx-border p-3">
    <h4 className="font-bold">{label('title')}</h4>
    <p className="text-xs text-vx-fg-muted">{label('help')}</p>
    {active && <div className="flex flex-wrap items-center gap-2">
      <span role="status" className="break-words text-sm">{label('attached')} · {active.label}</span>
      <button type="button" className={button} onClick={()=>pricing.setReference(null)}>{say('clearReference')}</button>
    </div>}
    {!rows && <p role="alert">{label('storage')}</p>}
    {rows && <>
      {!candidate && <>
        <select className={field} aria-label={label('category')} value={category}
          onChange={e=>{clear();setCategory(e.target.value);}}>
          <option value="">{label('all')}</option>
          {elements.map(id=><option key={id} value={id}>{labels[id]}</option>)}
        </select>
        <button type="button" className={button} disabled={full || !!pending}
          onClick={()=>{clear();setPicking(true);setType(category || elements[0]);}}>{say('pickPhoto')}</button>
        {full && <p role="status">{say('saveFull')}</p>}
        {picking && <LibraryPicker kind="image" mimeTypes={referenceFormats} onClose={()=>setPicking(false)}
          onPick={asset=>{setPicking(false);if(authorised())setCandidate({asset});}}/>}
        {!!rows.length && <>
          <input className={field} type="search" value={search} aria-label={label('search')} placeholder={label('search')}
            onChange={e=>{clear();setSearch(e.target.value);}}/>
          {!matches.length && <p role="status">{label('empty')}</p>}
          <ul className="max-h-56 space-y-2 overflow-y-auto">
            {matches.map(row=><li key={row.name} className="flex flex-wrap items-center gap-2">
              <button className={button+' max-w-full break-words text-start'} type="button"
                onClick={()=>show(row)}>{row.name} · {labels[row.category]} · {pending===row.name?say('loadingShot'):label('open')}</button>
              <button type="button" className={button} disabled={!!pending}
                onClick={()=>deleting===row.name?save(rows.filter(r=>r!==row)):setDeleting(row.name)}>
                {deleting===row.name?say('confirmDelete'):label('remove')}
              </button>
            </li>)}
          </ul>
        </>}
      </>}
      {candidate && <div className="space-y-2">
        <img className="h-36 w-full rounded-xl object-contain" src={candidate.asset.url} referrerPolicy="no-referrer"
          alt={candidate.asset.label} onError={()=>{setCandidate(null);setError('failed');}}/>
        {candidate.row?<strong className="break-words">{candidate.row.name} · {labels[candidate.row.category]}</strong>:<>
          <label className="block">{label('category')}
            <select className={field} value={type} onChange={e=>setType(e.target.value)}>
              {elements.map(id=><option key={id} value={id}>{labels[id]}</option>)}
            </select>
          </label>
          <label className="block">{label('name')}
            <input className={field} maxLength={60} value={name} onChange={e=>setName(e.target.value)}/>
          </label>
          {duplicate && <p role="status">{say('replaceSet')}</p>}
          {name && !validReferenceName(name) && <p role="alert">{label('invalid')}</p>}
        </>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={useImage}
            disabled={!candidate.row && (full || duplicate || !validReferenceName(name))}>
            {label(candidate.row?(active?'replace':'use'):(active?'saveReplace':'attach'))}
          </button>
          <button type="button" className={button} onClick={clear}>{label('cancel')}</button>
        </div>
      </div>}
    </>}
    {error && <p role="alert">{label(error)}</p>}
  </section>;
}

export default function MotionDetails({ project, patch, say, pricing }) {
  const [owner] = useState(()=>getStoredUserId());
  const current=useSyncExternalStore(onSessionChange,getStoredUserId,()=>null);
  const revision=useSyncExternalStore(onSocialBrandChange,getSocialBrandRevision,()=>0);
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
  if(owner!==current)return null;
  return <details className="space-y-3">
    <summary className="cursor-pointer font-bold">{say('continuity')}</summary>
    <p className="text-xs text-vx-fg-muted">{say('continuityHelp')}</p>
    {owner && pricing && <VisualReferences key={revision} pricing={pricing} say={say} owner={owner}/>}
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
