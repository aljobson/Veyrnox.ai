'use client';
import { useState } from 'react';
import { publicModelId } from '../../../lib/publicModelIds.js';
import { templateCatalogCredits } from '../_lib/templateCatalogPrice.js';
import { LibraryPicker } from './LibraryPicker.js';
import { field, button, primary } from './motionControls.js';
import { artDirections, artProject } from '../_lib/motionArt.mjs';
import { motionQuote } from '../_lib/motionDraft.js';
import { planSequence, planVersions } from '../_lib/motionSequence.js';

const utilities = new Set(['background-remove-fast','bria-bg-remove','upscale-2x-clean','topaz-upscale']);
const groups = [...new Set(artDirections.map(item=>item.group))];

export default function MotionArt({project,index,catalog,say,review,initialItem=0}) {
  const [search,setSearch] = useState('');
  const [item,setItem] = useState(initialItem);
  const [brief,setBrief] = useState(project.subject);
  const [custom,setCustom] = useState(null);
  const [asset,setAsset] = useState(null);
  const [open,setOpen] = useState(false);
  const [choice,setChoice] = useState('');
  const {live,models,loading,reload}=catalog;
  const matches=artDirections.map((art,i)=>({...art,i,name:say('artName'+i)}))
    .filter(art=>(art.name+' '+say('artGroup'+art.group)).toLowerCase().includes(search.trim().toLowerCase()));
  const selected=matches.find(art=>art.i===item) || matches[0];
  const direction=custom??selected?.direction??'';
  const subject=brief.trim() || (asset?'The subject of the supplied reference image':'');
  const one=artProject(project,subject,direction,false);
  const set=artProject(project,subject,direction,true);
  const available=live && !loading?models:[];
  const tools=available.filter(model=>!model.gated && utilities.has(publicModelId(model.id)) &&
    model.modality==='image-to-image' && model.media?.image && templateCatalogCredits(model));
  const quote=motionQuote(available,one,index,'image',!!asset,choice);
  const model=quote.selected;
  const batch=motionQuote(available,set,index,'image',!!asset,model?.id);
  const ready=!!(subject && direction.trim() && selected);
  const count=project.scenes.length;
  return <section className="space-y-3 rounded-2xl border border-vx-border p-3">
    {!!tools.length && <details className="space-y-2">
      <summary className="cursor-pointer font-bold">{say('directEdits')}</summary>
      <p className="text-xs text-vx-fg-muted">{say('directTip')}</p>
      {tools.map(model=><a key={model.id} className={button+' flex items-center'} target="_blank" rel="noopener noreferrer"
        href={'/app/create?model='+encodeURIComponent(publicModelId(model.id))}>
        {model.name} · {say('estimate',{count:templateCatalogCredits(model)})}
      </a>)}
    </details>}
    <p className="text-xs text-vx-fg-muted">{say('artNote')}</p>
    <input type="search" className={field} maxLength={70} aria-label={say('artFilter')} placeholder={say('artFilter')}
      value={search} onChange={e=>{setSearch(e.target.value);setCustom(null);}}/>
    {!selected ? <p role="status">{say('artNone')}</p> : <>
      <label className="block">{say('artSettings')}
        <select className={field} value={selected.i} onChange={e=>{setItem(Number(e.target.value));setCustom(null);}}>
          {groups.map(group=>{
            const list=matches.filter(art=>art.group===group);
            return list.length>0 && <optgroup key={group} label={say('artGroup'+group)}>
              {list.map(art=><option key={art.i} value={art.i}>{art.name}</option>)}
            </optgroup>;
          })}
        </select>
      </label>
      <label className="block">{say('artPrompt')}
        <textarea className={field} value={direction} maxLength={600} rows={4} onChange={e=>setCustom(e.target.value)}/>
      </label>
      <label className="block">{say('artSubject')}
        <input className={field} value={brief} maxLength={160} onChange={e=>setBrief(e.target.value)}/>
      </label>
      {asset && <img className="h-24 rounded-xl" src={asset.url} alt={asset.label}/>}
      <button type="button" className={button} onClick={()=>asset?setAsset(null):setOpen(true)}>{say(asset?'clearReference':'addReference')}</button>
      {open && <LibraryPicker kind="image" mimeTypes={['image/jpeg','image/png','image/webp']}
        onClose={()=>setOpen(false)} onPick={picked=>{setAsset(picked);setOpen(false);}}/>}
      {model ? <>
        <label className="block">{say('model')}
          <select className={field} value={model.id} onChange={e=>setChoice(e.target.value)}>
            {quote.offers.map(o=><option key={o.id} value={o.id}>{o.name} · {say('estimate',{count:o.credits})}</option>)}
          </select>
        </label>
        {!ready && <p role="status" className="text-xs">{say('artNeed')}</p>}
        <button type="button" className={primary} disabled={!ready} onClick={()=>review(planVersions(one,'image',model,index,1,asset?.id))}>
          {say('artOne',{count:model.credits})}
        </button>
        {count>1 && batch.total && batch.selected.id===model.id && <>
          <p className="text-xs text-vx-fg-muted">{say('artBatch')}</p>
          <button type="button" className={button} disabled={!ready} onClick={()=>review(planSequence(set,'image',batch.selected,asset?set.scenes.map(()=>asset.id):null))}>
            {say('artMany',{count,total:batch.total})}
          </button>
        </>}
      </> : <p role="status">{loading?say('checking'):say('unpriced')} {!loading && <button type="button" className={button} onClick={reload}>{say('retry')}</button>}</p>}
    </>}
  </section>;
}
