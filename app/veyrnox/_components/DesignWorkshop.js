'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { publicModelId } from '../../../lib/publicModelIds.js';
import { colourFields, photoFields, designs, designBrief, paintDesign } from '../_lib/designFormats.mjs';
import { workflowOffers } from '../_lib/createWorkflows.js';
import { writeStudioDraft } from '../_lib/landingDraft.js';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { projectArchive } from '../_lib/projectArchive.mjs';
import { downloadMotion } from '../_lib/motionExport.mjs';
import { button, primary, field } from './motionControls.js';

const starterSets = {
  designStudioSet:['first-light','precision','hero-angle'],
  designNatureSet:['river','field','wildlife'],
  designStyleSet:['lookbook','eyewear','fabric'],
  designFoodSet:['cafe','pour','ingredients'],
};
const defaults = {accent:'#81f4d4',background:'#162132',ink:'#fff5dc',zoom:100,light:100,x:50,y:50};
const compose = (design,options,copy,photos) => ({...options, ...copy, title:copy.title ?? design.title, detail:copy.detail ?? design.detail, photos});
const png = canvas => new Promise((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('png')),'image/png'));

async function decode(file) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || !file.size || file.size>12*1024*1024) throw Error('image');
  const image=await createImageBitmap(file);
  const scale=Math.min(1,2400/Math.max(image.width,image.height));
  if (scale===1) return image;
  try {
    return await createImageBitmap(image,{resizeWidth:Math.max(1,Math.round(image.width*scale)),resizeHeight:Math.max(1,Math.round(image.height*scale))});
  } finally { image.close(); }
}

export default function DesignWorkshop({catalog,say,initial}) {
  const router=useRouter();
  const [id,setId]=useState(initial);
  const design=designs.find(entry=>entry.id===id) || designs[1];
  const [options,setOptions]=useState(defaults);
  const [copy,setCopy]=useState({});
  const [photos,setPhotos]=useState([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const canvas=useRef(null);
  const alive=useRef(false);
  const imports=useRef([]);
  const { title,detail }=compose(design,options,copy,photos);
  const brief=designBrief(design,title,detail,options.accent);
  const offers=catalog.live && !catalog.loading ? workflowOffers(catalog.models,'image')
    .filter(({model})=>model.aspects?.includes(brief.aspect) && model.promptMax>=brief.prompt.length) : [];
  const [chosen,setChosen]=useState('');
  const offer=offers.find(row=>row.model.id===chosen) || offers[0];
  useEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;imports.current.forEach(image=>image.close());};
  },[]);
  useEffect(()=>{
    paintDesign(canvas.current.getContext('2d'),design,compose(design,options,copy,photos));
  },[copy,design,options,photos]);

  function select(value) {
    setId(value);
    const url=new URL(window.location.href);
    url.searchParams.set('artboard',value);
    url.searchParams.delete('motion');
    url.searchParams.delete('motionProject');
    url.hash='motion-templates';
    window.history.replaceState(window.history.state,'',url);
  }
  async function load(files) {
    if (!files.length) return;
    if (files.length>3) {setMessage(say('designReadError'));return;}
    setBusy(true);
    setMessage('');
    const decoded=[];
    try {
      for(const file of files) {
        if(typeof file==='string'){
          const response=await fetch(motionMedia(file)+'.jpg');
          if(!response.ok) throw Error('preview');
          decoded.push(await decode(await response.blob()));
        } else decoded.push(await decode(file));
        if(!alive.current) throw Error('closed');
      }
      imports.current.forEach(image=>image.close());
      imports.current=decoded;
      setPhotos(decoded);
    } catch {
      decoded.forEach(image=>image.close());
      setMessage(say('designReadError'));
    } finally {setBusy(false);}
  }
  async function save(all) {
    setBusy(true);
    setMessage('');
    try {
      if (!all) {
        const blob=await png(canvas.current);
        if (alive.current) downloadMotion(blob,design.id+'.png');
        return;
      }
      const files={};
      const plate=document.createElement('canvas');
      for (const entry of designs) {
        if(!alive.current) return;
        plate.width=entry.w;
        plate.height=entry.h;
        paintDesign(plate.getContext('2d'),entry,compose(entry,options,copy,photos));
        const blob=await png(plate);
        files[entry.id+'.png']=new Uint8Array(await blob.arrayBuffer());
      }
      if (alive.current) downloadMotion(new Blob([projectArchive('Veyrnox.ai',files)],{type:'application/zip'}),'designs.zip');
    } catch {setMessage(say('designSaveError'));}
    finally {setBusy(false);}
  }
  function prepare(){
    try {
      if (offer && writeStudioDraft(window.sessionStorage,{...brief,model:offer.model.id})){
        router.push('/app/create?model='+encodeURIComponent(publicModelId(offer.model.id))+'&from=design');
        return;
      }
    } catch { /* A private tab may deny storage. */ }
    setMessage(say('designDraftError'));
  }
  const option=(key,value)=>setOptions(prev=>({...prev,[key]:value}));
  return <section data-testid="design-workshop" className="mt-5 grid min-w-0 gap-5 rounded-2xl border border-vx-border bg-vx-base p-4 text-sm md:grid-cols-2 md:p-6">
    <div className="min-w-0 space-y-3">
      <h3 className="vx-display text-2xl">{say('designWorkshop')}</h3>
      <label className="block font-bold">{say('designFormat')}
        <select className={field} value={design.id} onChange={event=>select(event.target.value)}>
          {designs.map(entry=><option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
      </label>
      <label className="block">{say('designTitle')}
        <input className={field} type="text" value={title} maxLength={60} onChange={event=>setCopy({...copy,title:event.target.value})}/>
      </label>
      <label className="block">{say('designDetails')}
        <textarea className={field} rows={3} maxLength={170} value={detail} onChange={event=>setCopy({...copy,detail:event.target.value})}/>
      </label>
      <div className="flex flex-wrap gap-3">
        {colourFields.map(key=><label key={key} className="flex items-center gap-2">
          <input type="color" value={options[key]} onChange={event=>option(key,event.target.value)} className="size-10 rounded-lg"/>{say('design'+key)}
        </label>)}
      </div>
      <div className="flex flex-wrap gap-2">
        {Object.entries(starterSets).map(([key,ids])=><button key={key} type="button" className={button+' flex items-center gap-2'} disabled={busy} onClick={()=>load(ids)}>
          <img width="32" height="32" loading="lazy" className="size-8 rounded-full object-cover" alt="" src={motionMedia(ids[0])+'.jpg'} />
          {say(key)}
        </button>)}
      </div>
      <label className="block">{say('designFiles')}
        <input type="file" className={field} disabled={busy} accept="image/jpeg,image/png,image/webp" multiple onChange={event=>{
          const files=Array.from(event.target.files || []);
          event.target.value='';
          void load(files);
        }}/>
      </label>
      {!!photos.length && <>
        <div className="grid grid-cols-2 gap-3">
          {photoFields.map(key=><label key={key}>{say('design'+key)} · {options[key]}%
            <input className="block min-h-9 w-full accent-vx-accent" type="range" min={key==='zoom'?100:key==='light'?25:0}
              max={key==='zoom'?300:key==='light'?175:100} value={options[key]} onChange={event=>option(key,Number(event.target.value))}/>
          </label>)}
        </div>
        <button className={button} type="button" disabled={busy} onClick={()=>{
          imports.current.forEach(image=>image.close());imports.current=[];setPhotos([]);
        }}>{say('designClear')}</button>
      </>}
      <button type="button" className={button} onClick={()=>{setOptions(defaults);setCopy({});}}>{say('designReset')}</button>
    </div>
    <div className="min-w-0 space-y-3">
      <div className="grid min-h-48 place-items-center rounded-xl bg-vx-panel p-3">
        <canvas className="max-h-96 max-w-full object-contain" ref={canvas} width={design.w} height={design.h} aria-label={design.label} />
      </div>
      <p>{say('designSize',{w:design.w,h:design.h})} · {say('designLocal')}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={busy} onClick={()=>save(false)}>{say('designPng')}</button>
        <button type="button" className={button} disabled={busy} onClick={()=>save(true)}>{say('designZip',{count:designs.length})}</button>
      </div>
      {busy && <p role="status">{say('designBusy')}</p>}
      {message && <p role="alert">{message}</p>}
      <details className="space-y-3 rounded-xl border border-vx-border p-3">
        <summary className="cursor-pointer font-semibold">{say('designAI')}</summary>
        <p>{say('designAINote')}</p>
        <p className="whitespace-pre-wrap break-words text-vx-fg-body">{brief.prompt}</p>
        {offer ? <>
          <select aria-label={say('designModel')} className={field} value={offer.model.id} onChange={event=>setChosen(event.target.value)}>
            {offers.map(({model})=><option key={model.id} value={model.id}>{model.name} · {brief.aspect}</option>)}
          </select>
          <button type="button" className={button} onClick={prepare}>{say('designReview')} · {say('estimate',{count:offer.price})}</button>
        </> : <button type="button" className={button} disabled={catalog.loading} onClick={catalog.reload}>{say('priceRetry')}</button>}
      </details>
    </div>
  </section>;
}
