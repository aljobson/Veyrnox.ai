'use client';

import { useMemo, useState } from 'react';
import { clipSummary, motionPricing, withClipTiming } from '../_lib/motionDraft.js';
import { MotionGraphic } from './MotionGraphic.js';
import { graphicKeys } from '../_lib/motionGraphics.mjs';
import { CommercialReview } from './CommercialReview.js';
import { briefLooks, lookElements, compareProducts, usesPresenter, requiresPhoto, matchedReferences, selectedAngles, splitScript } from '../_lib/commercialProjects.mjs';
import { planSequence } from '../_lib/motionSequence.js';
import { ClipLength, TemplatePhoto, ReferenceImage } from './MotionPromptDraft.js';
import { LibraryPicker } from './LibraryPicker.js';
import { GarmentTransfer, ProductImport } from './MotionShop.js';
import { button, field, generate } from './motionControls.js';

const captions=['hookText','briefBenefit','briefProof','briefCta'];

function PairPhotos({say, photos, setPhotos, presenter}) {
  const [picker,setPicker]=useState(null);
  return <div className="space-y-2">
    <p>{say(presenter?'presenterGuide':'compareGuide')}</p>
    <div className="grid grid-cols-2 gap-2">
      {(presenter?['presenterPair','productPair']:['evidenceA','evidenceB']).map((key,i)=>
        <button type="button" key={key} className={button+' rounded-xl p-2'} onClick={()=>setPicker(i)}>
          {photos[i] && <ReferenceImage reference={photos[i]} className="mb-2 h-24 w-full object-contain"/>}
          {say(key)}
        </button>)}
    </div>
    {photos[0] && photos[1] && !matchedReferences(...photos) && <p role="alert">{say(presenter?'presenterGuide':'compareGuide')}</p>}
    {picker!==null && <LibraryPicker kind="image" mimeTypes={['image/jpeg','image/png','image/webp']}
      onClose={()=>setPicker(null)} onPick={asset=>{
        setPhotos(photos.map((photo,i)=>i===picker?asset:photo));
        setPicker(null);
      }}/>}
  </div>;
}

function CopyEditor({brief,project,update,say}) {
  const [script,setScript]=useState('');
  const lines=splitScript(script);
  const replace=values=>update({scenes:project.scenes.map((s,i)=>({...s,line:values[i]}))});
  const scripted=brief.key==='script-ad';
  return <details className="min-w-0" open={scripted || usesPresenter(brief) || undefined}>
    <summary className="cursor-pointer py-2 font-bold">{say(brief.creative?'guideCopy':'adCopy')}</summary>
    <p className="mb-2 text-xs text-vx-fg-muted">{say('copyScope')}</p>
    {scripted && <label className="block">
      {say('briefScript')}
      <textarea rows={4} className={field} maxLength={420} value={script} onChange={e=>setScript(e.target.value)}/>
      <button type="button" disabled={!lines} className={button} onClick={()=>{replace(lines);setScript('');}}>{say('scriptApply')}</button>
    </label>}
    {project.scenes.map((scene,i)=><label key={i} className="mt-2 block">
      {brief.creative ? say('scene',{count:i+1}) : say(brief.key==='coupon-ad' && i===2 ? 'offerCode' : captions[i])}
      <input className={field} maxLength={100} value={scene.line}
        onChange={e=>replace(project.scenes.map((s,n)=>n===i?e.target.value:s.line))}/>
    </label>)}
  </details>;
}

function ChooseAngles({say, project, excluded, select, update, paired}) {
  return <details>
    <summary className="cursor-pointer py-2 font-bold">{say('angleChoice')} · {project.scenes.length-excluded.length}/{project.scenes.length}</summary>
    {project.scenes.map((scene,i)=>{
      const active=!excluded.includes(i);
      const name=say('scene',{count:i+1});
      return <div key={i} className="mt-2">
        <label className="flex min-h-10 items-center gap-2">
          {!paired && <input type="checkbox" className="size-4 accent-vx-accent" checked={active}
            disabled={active && excluded.length===project.scenes.length-1}
            onChange={()=>select(active?[...excluded,i]:excluded.filter(n=>n!==i))}/>}
          {name}
        </label>
        <textarea aria-label={name} className={field} rows={3} maxLength={200} value={scene.step} disabled={!active}
          onChange={e=>update({scenes:project.scenes.map((s,n)=>i===n?{...s,step:e.target.value}:s)})}/>
      </div>;
    })}
  </details>;
}

// Only the selected scenes are quoted, reviewed, charged and assembled.
export default function CommercialSetup({brief, project, patch, catalog, pricing, say, review, edit, pause}) {
  const {live,loading,models,reload}=catalog;
  const {reference,setReference,choice,setChoice,setClipLength}=pricing;
  const [busy,setBusy]=useState(false);
  const [excluded,setExcluded]=useState([]);
  const [photos,setPhotos]=useState([null,null]);
  const [checked,setChecked]=useState(false);
  const looks=briefLooks(brief);
  const fitting=brief.key==='fitting';
  const presenter=usesPresenter(brief);
  const paired=presenter || compareProducts(brief);
  const pair=matchedReferences(photos[0],photos[1],presenter);
  const {kind}=brief;
  const chosen=useMemo(()=>selectedAngles(project,excluded),[project,excluded]);
  const count=chosen.scenes.length;
  const guided=requiresPhoto(brief) || !!reference;
  const quote=useMemo(()=>motionPricing(live && !loading && !fitting?models:[],chosen,0,kind,guided,choice,pricing.clipLength),
    [models,live,loading,chosen,kind,guided,choice,pricing.clipLength,fitting]);
  const {total,offers,selected}=quote;
  const approveCopy=paired || ['coupon-ad','supplement-spot','friday-ad'].includes(brief.key);
  const valid=chosen.subject.trim() && chosen.scenes.every(s=>s.step.trim()) && (!paired || pair)
    && (paired || !requiresPhoto(brief) || reference) && (!approveCopy || checked)
    && (!presenter || chosen.scenes.every(s=>s.line.trim()));
  function update(changes){
    setChecked(false);
    patch(changes);
  }
  function changeSubject(subject) {
    const clear=!brief.creative && brief.lines && project.subject===brief.subject && project.scenes.every((s,i)=>s.line===brief.lines[i]);
    update({subject,...(clear?{scenes:project.scenes.map(s=>({...s,line:''}))}:{})});
  }
  function submit(){
    if(!live || !total) return reload();
    if(!valid || loading || busy) return;
    const output=kind==='video' ? withClipTiming(chosen,selected.length) : chosen;
    const ids=paired ? pair : reference?.id ? output.scenes.map(()=>reference.id) : null;
    review(planSequence(output,kind,selected,ids,paired?null:reference?.file));
  }
  return <div className="flex min-w-0 flex-col gap-3 px-5 pt-6 text-sm md:border-s md:border-vx-border md:px-6 md:pt-8">
    <h2 id="motion-title" className="pe-10 text-balance text-2xl font-bold">{brief.name}</h2>
    {graphicKeys.has(brief.key) && <MotionGraphic brief={brief} project={project} say={say} pause={pause}/>}
    {!brief.filmSeconds && <p className="text-xs text-vx-fg-muted">{say(brief.creative?'guideSample':'campaignSample')}</p>}
    {!fitting && !paired && <>
      <TemplatePhoto reference={reference} select={value=>{
        setReference(value); setChoice(''); setClipLength(null); setChecked(false);
        if(!brief.creative && value && project.subject===brief.subject) changeSubject(say('appearanceGuide'));
        if(!brief.creative && !value && project.subject===say('appearanceGuide')) changeSubject(brief.subject);
      }} busy={busy} setBusy={setBusy} say={requiresPhoto(brief) ? (key,vars)=>say(key==='optionalPhoto'?'photoRequired':key,vars) : say}/>
      <label>{say(brief.creative?'guideSubject':'variant')}
        <textarea value={project.subject} maxLength={160} rows={2} className={field} onChange={e=>changeSubject(e.target.value)}/>
      </label>
      {!brief.creative && <details>
        <summary className="cursor-pointer py-2 font-bold">{say('store')}</summary>
        <ProductImport project={project} say={say} patch={changes=>update({
          ...changes, direction:(brief.key==='supplement-spot'?project.direction:changes.direction).slice(0,600),
          scenes:project.scenes.map((s,i)=>({...s,line:i===0?changes.scenes[0].line:''})),
        })}/>
      </details>}
    </>}
    {paired && <PairPhotos presenter={presenter} photos={photos} setPhotos={items=>{setPhotos(items);setChecked(false);}} say={say}/>}
    {!paired && !brief.creative && <label>{say('briefSku')}
      <input className={field} maxLength={80} value={project.product?.sku||''}
        onChange={e=>update({product:{url:project.product?.url||'',sku:e.target.value}})}/>
    </label>}
    {looks.length>0 && <label>{say('studioLook')}
      <select className={field} value={looks.findIndex(look=>look[1]===project.elements?.style)}
        onChange={e=>update({elements:lookElements(project,brief,Number(e.target.value))})}>
        <option value={-1}>{say('studioOriginal')}</option>
        {looks.map(([name],i)=><option key={name} value={i}>{name}</option>)}
      </select>
      <small className="text-vx-fg-muted">{say('lookInfo')}</small>
    </label>}
    {brief.lines && <CopyEditor brief={brief} project={project} update={update} say={say}/>}
    <ChooseAngles say={say} project={project} excluded={excluded} paired={paired}
      select={items=>{setExcluded(items);setChecked(false);}} update={update}/>
    <CommercialReview brief={brief} project={chosen} say={say} disabled={busy} pause={pause}
      files={paired ? (pair ? photos : []) : reference && brief.key!=='product-orbit' ? [reference] : []}/>
    {fitting ? <GarmentTransfer project={chosen} review={review} say={say} compact/> : <>
      {kind==='video' ? <ClipLength {...quote} choice={choice} setChoice={setChoice} setClipLength={setClipLength} say={say} disabled={busy}/> :
        <label>{say('cardModel')}
          <select className={field} value={selected?.id||''} disabled={!selected||busy} onChange={e=>setChoice(e.target.value)}>
            {selected ? offers.map(o=><option key={o.id} value={o.id}>{o.name} · {o.credits} {say('each')}</option>) :
              <option disabled value="">{say(loading?'checking':'priceMissing')}</option>}
          </select>
        </label>}
      {total>0 && <p aria-live="polite" className="text-xs tabular-nums text-vx-fg-muted">
        {selected.draft.aspect||say('referenceRatio')} · {say('shotCost',{count,price:selected.credits})}
        {kind==='video' && <> · {clipSummary(say,count,selected.length)}</>}
      </p>}
      {approveCopy && <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-4 shrink-0 accent-vx-accent" checked={checked}
          onChange={e=>setChecked(e.target.checked)}/>{say('approvedFacts')}
      </label>}
      {!paired && <button type="button" className="min-h-10 text-start text-vx-accent" disabled={busy}
        onClick={()=>edit(chosen,selected)}>{say('editTemplate')}</button>}
      <div className="sticky bottom-0 mt-auto bg-vx-base pb-5 pt-2">
        <button type="button" className={generate} disabled={busy || loading || (!!total && !valid)} onClick={submit}>{total?say('generateTotal',{total}):say(loading?'checking':'priceRetry')}</button>
      </div>
    </>}
  </div>;
}
