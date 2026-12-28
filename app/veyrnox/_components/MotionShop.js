'use client';

import { useEffect, useRef, useState } from 'react';
import { useCatalog } from '../_lib/useCatalog.js';
import { gatewayFetch } from '../_lib/gateway.js';
import { uploadSourceFile } from '../_lib/uploadSourceFile.js';
import { mediaGenerationSources } from '../_lib/chatMedia.js';
import { fittingOffers } from '../_lib/commercialProjects.mjs';
import { planSequence } from '../_lib/motionSequence.js';
import { downloadMotion } from '../_lib/motionExport.mjs';
import { publicSource } from '../_lib/motionLinks.mjs';
import { articleBeats, productArchive } from '../_lib/motionPlans.mjs';
import { productProject, readProducts } from '../_lib/motionProducts.mjs';
import { listSocialCommerceProducts } from '../../lib/socialBusinessClient.js';
import { assertSocialBrandSnapshot, getSocialBrandSnapshot } from '../../lib/socialBrandSelection.js';
import { usePublishEnabled } from './PublishFlag.js';
import { LibraryPicker } from './LibraryPicker.js';

const button = 'min-h-11 rounded-xl border border-vx-border px-3 font-bold hover:border-vx-accent disabled:opacity-50';
const field = 'mt-1 w-full min-w-0 rounded-xl border border-vx-border bg-vx-base p-3';

export function ProductImport({ project, patch, say }) {
  const [url, setUrl] = useState('');
  const [items, setItems] = useState([]);
  const [pasted,setPasted] = useState('');
  const [index, setIndex] = useState(0);
  const [status, setPhase] = useState('');
  const publish = usePublishEnabled();
  const product = items[index];
  const source = publicSource(url);
  const revise = changes => setItems(items.map((item,i)=>i===index?{...item,...changes}:item));
  function applySource() {
    if (product.kind !== 'post') return patch(productProject(product, project));
    const copy=articleBeats(product.description).split('\n');
    const steps=say('stepsarticle').split('|');
    patch({
      subject:product.title.trim(), direction:product.description, footage:false,
      product:{url:product.url,sku:''},
      scenes:project.scenes.map((scene,i)=>({
        ...scene, title:i===0?product.title.slice(0,60):'', line:copy[i]||'',
        step:steps[Math.round(i*(steps.length-1)/Math.max(1,project.scenes.length-1))],
      })),
    });
  }
  async function load(read) {
    setItems([]);
    setPhase('busy');
    try {
      const result = await read();
      if (!result?.length) throw Error('empty');
      setIndex(0); setItems(result); setPhase('');
    } catch { setPhase('error'); }
  }
  return <div className="space-y-3">
    <fieldset disabled={status === 'busy'} className="min-w-0 space-y-3">
      <label className="block">{say('productLink')}
        <input className={field} type="url" maxLength={1024} value={url} placeholder={say('storeExample')} onChange={e=>{setUrl(e.target.value);setItems([]);setPhase('');}} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={!url} onClick={()=>load(async ()=>
          (await gatewayFetch('/storefront',{method:'POST',body:JSON.stringify({url})})).items)}>{say('importUrl')}</button>
        {source && <button type="button" className={button} onClick={()=>load(()=>[{...source,title:'',description:'',price:'',sku:'',variant:''}])}>{say('manualLink')}</button>}
        <label className={button + ' flex cursor-pointer items-center focus-within:border-vx-accent'}>{say('importFeed')}
          <input type="file" className="sr-only" accept=".csv,.json,.html,.htm" onChange={e=>{
            const file=e.target.files?.[0]; e.target.value='';
            if (file) void load(async ()=>file.size <= 2000000 ? readProducts(await file.text()) : []);
          }}/>
        </label>
        {publish && <button type="button" className={button} onClick={()=>load(async ()=>{
          const snapshot=getSocialBrandSnapshot();
          const response=await listSocialCommerceProducts();
          assertSocialBrandSnapshot(snapshot);
          return readProducts(response);
        })}>{say('fromShop')}</button>}
      </div>
      <details className="space-y-2">
        <summary className="cursor-pointer">{say('pasteFeed')}</summary>
        <textarea className={field} rows={4} maxLength={2000000} aria-label={say('pasteFeed')} value={pasted} onChange={e=>setPasted(e.target.value)}/>
        <button type="button" className={button} disabled={!pasted.trim()} onClick={()=>load(()=>readProducts(pasted))}>{say('readList')}</button>
      </details>
    </fieldset>
    <p className="text-xs text-vx-fg-muted">{say('storeHint')}</p>
    {status && <p role="status">{status==='busy' ? say('reading') : say('importError')}</p>}
    {product && <>
      {product.kind ? <div className="space-y-2">
        <p className="break-words text-xs text-vx-fg-muted">{product.url}</p>
        <label className="block">{say('linkedTitle')}<input type="text" maxLength={100} className={field} value={product.title} onChange={e=>revise({title:e.target.value})}/></label>
        <label className="block">{say('linkedInfo')}<textarea maxLength={320} rows={4} className={field} value={product.description} onChange={e=>revise({description:e.target.value})}/></label>
        {product.kind==='product' ? <label className="block">{say('linkedPrice')}<input type="text" maxLength={24} className={field} value={product.price} onChange={e=>revise({price:e.target.value})}/></label>
          : <p className="text-xs text-vx-fg-muted">{say('linkedStory')}</p>}
      </div> : <>
      <select className={field} aria-label={say('variant')} value={index} onChange={e=>setIndex(Number(e.target.value))}>
        {items.map((p,i)=><option key={i} value={i}>{[p.title,p.variant,p.sku,p.price].filter(Boolean).join(' · ')}</option>)}
      </select>
      <p className="break-words">{product.description}</p>
      </>}
      {items.length>1 && <>
        <p className="text-xs text-vx-fg-muted">{say('bulkHelp')}</p>
        <button type="button" className={button} onClick={()=>downloadMotion(productArchive(items,project),'products.zip')}>{say('exportAll',{count:items.length})}</button>
      </>}
      <button type="button" className={button} disabled={!product.title.trim()} onClick={applySource}>{say('applyProduct')}</button>
    </>}
    {project.product && <p className="break-words text-vx-accent">{[project.subject,project.product.sku,project.product.url].filter(Boolean).join(' · ')}</p>}
  </div>;
}

function SourceImage({ item, select, label, say }) {
  const [open, setOpen] = useState(false);
  const photo = useRef(null);
  useEffect(() => {
    if (!item?.file) return;
    const url = URL.createObjectURL(item.file);
    photo.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [item]);
  return <div className="min-w-0 space-y-2">
    <strong>{label}</strong>
    {item && <img alt={label} ref={photo} src={item.url || undefined} className="h-32 w-full rounded-lg object-contain" />}
    <input type="file" aria-label={label} className="block w-full text-xs" accept="image/jpeg,image/png,image/webp" onChange={e=>{
      const file = e.target.files?.[0]; e.target.value='';
      if (file) select({file});
    }} />
    <button type="button" className={button} onClick={()=>setOpen(true)}>{say('pickPhoto')}</button>
    {open && <LibraryPicker kind="image" mimeTypes={['image/jpeg','image/png','image/webp']} onClose={()=>setOpen(false)}
      onPick={asset=>{setOpen(false);select({assetId:asset.id,url:asset.url});}}/>}
  </div>;
}

export function GarmentTransfer({ project, review, say, compact = false }) {
  const [inputs,setInputs]=useState([null,null]);
  const [consent,setConsent]=useState(false);
  const [model,setModel]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const { live,models,loading,reload }=useCatalog();
  const controller=useRef(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const offers=live && !loading ? fittingOffers(models,project) : [];
  const selected=offers.find(item=>item.id===model)||offers[0];
  const incomplete=compact && project.scenes.some(scene=>!scene.step.trim());
  const conflict=inputs[0]?.assetId && inputs[0].assetId===inputs[1]?.assetId ||
    inputs[0]?.file && inputs[1]?.file && ['name','size','lastModified'].every(key=>inputs[0].file[key]===inputs[1].file[key]);
  async function prepare(){
    if (controller.current || incomplete || !consent || !selected || conflict || !inputs.every(Boolean)) return;
    const request=new AbortController();
    controller.current=request;
    setBusy(true); setError(false);
    try{
      const {references}=await mediaGenerationSources(models.find(item=>item.id===selected.id),{image:inputs},
        file=>uploadSourceFile(file,{signal:request.signal}),{strict:true});
      if (references.length!==2) throw Error('pair');
      if (!request.signal.aborted) review({...planSequence(project,'image',selected),garment:references});
    } catch { if(!request.signal.aborted) setError(true); }
    finally { controller.current=null; setBusy(false); }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-3">
    <p>{say('fitInfo')}</p>
    <div className="grid grid-cols-2 gap-3">
      {[say('wearer'),say('garment')].map((label,i)=>
        <SourceImage key={i} label={label} item={inputs[i]} say={say} select={item=>{
          setInputs(previous=>previous.map((source,j)=>i===j?item:source));setConsent(false);
        }}/>)}
    </div>
    {selected ? <select className={field} aria-label={say('fitModel')} value={selected.id} onChange={e=>setModel(e.target.value)}>
      {offers.map(item=><option key={item.id} value={item.id}>{item.name} · {say('fitPrice',{total:item.credits*project.scenes.length})}</option>)}
    </select> : !loading && <button className={button} type="button" onClick={reload}>{say('refreshFit')}</button>}
    <label className="block"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} /> {say('fitConsent')}</label>
    <button type="button" className={button} disabled={incomplete||!selected||!consent||!inputs.every(Boolean)||!!conflict} onClick={prepare}>
      {busy?say('preparing'):compact && selected?say('generateTotal',{total:selected.credits*project.scenes.length}):say('fitReview')}
    </button>
    {(error||conflict) && <p role="alert">{say('fitFail')}</p>}
  </fieldset>;
}
