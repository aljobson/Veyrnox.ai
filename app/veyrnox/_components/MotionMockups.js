'use client';

import { useState, useEffect, useRef } from 'react';
import { mockups, mockSizes, renderMockup } from '../_lib/motionMockups.mjs';
import { projectArchive } from '../_lib/projectArchive.mjs';
import { downloadMotion } from '../_lib/motionExport.mjs';
import { button, field, primary } from './motionControls.js';

const initial = {product:'phone',background:'#d1dbdf',surface:'#fffaf1',contain:true,rotation:0,scale:100};

function freeze(source) {
  const plate=document.createElement('canvas');
  plate.width=source.width;
  plate.height=source.height;
  plate.getContext('2d').drawImage(source,0,0);
  return plate;
}

export default function MotionMockups({ frame, readPhoto, say, initialProduct }) {
  const [options,setOptions] = useState(() => mockups.includes(initialProduct)
    ? { ...initial, product: initialProduct } : initial);
  const [asset,setAsset] = useState(null);
  const [size,setSize] = useState('mockSquare');
  const [items,setItems] = useState([]);
  const [busy,setBusy] = useState(false);
  const [problem,setProblem] = useState('');
  const preview=useRef(null);
  const active=useRef(false);
  const [width,height]=mockSizes[size];
  const update = next => setOptions(old=>({...old,...next}));
  useEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;};
  },[]);
  useEffect(()=>{
    const canvas=preview.current;
    const draw=()=>renderMockup(canvas.getContext('2d'),asset || frame.current,options);
    const id=requestAnimationFrame(draw);
    return ()=>cancelAnimationFrame(id);
  });
  async function choose(file) {
    if(!file || busy) return;
    setBusy(true);setProblem('');
    let bitmap;
    try {
      bitmap=await readPhoto(file);
      if (active.current) setAsset(freeze(bitmap));
    } catch {setProblem('mockDesign');}
    finally {bitmap?.close();setBusy(false);}
  }
  async function save(batch) {
    if (busy) return;
    setBusy(true);setProblem('');
    try {
      const source=asset || freeze(frame.current);
      const buffer=document.createElement('canvas');
      buffer.width=width;buffer.height=height;
      const files={};
      for (const product of batch ? items : [options.product]) {
        renderMockup(buffer.getContext('2d'),source,{...options,product});
        const blob=await new Promise(resolve=>buffer.toBlob(resolve,'image/png'));
        if (!active.current) return;
        if (!blob) throw Error('png');
        if (!batch) {downloadMotion(blob,product+'.png');return;}
        files[product+'.png']=new Uint8Array(await blob.arrayBuffer());
      }
      if (active.current) downloadMotion(new Blob([projectArchive('veyrnox-mockups',files)],{type:'application/zip'}),'mockups.zip');
    } catch {setProblem('pngError');}
    finally {setBusy(false);}
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-2xl border border-vx-border p-3">
    <p className="text-xs text-vx-fg-muted">{say('mockHelp')}</p>
    <canvas ref={preview} width={Math.round(width/2)} height={Math.round(height/2)} className="mx-auto max-h-80 max-w-full rounded-xl" aria-label={say('mockPreview')}/>
    <div className="flex flex-wrap gap-2">
      <label className={button+' flex cursor-pointer items-center focus-within:border-vx-accent'}>{say('mockSource')}
        <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={e=>{void choose(e.target.files?.[0]);e.target.value='';}}/>
      </label>
      {asset && <button type="button" className={button} onClick={()=>setAsset(null)}>{say('mockScene')}</button>}
    </div>
    <label className="block">{say('mockTarget')}
      <select className={field} value={options.product} onChange={e=>update({product:e.target.value})}>
        {mockups.map(id=><option key={id} value={id}>{say('mock'+id)}</option>)}
      </select>
    </label>
    <div className="flex flex-wrap gap-4">
      {['background','surface'].map(id=><label key={id} className="flex items-center gap-2">{say(id==='background'?'mockPaper':'mockInk')}
        <input type="color" className="size-11" value={options[id]} onChange={e=>update({[id]:e.target.value})}/>
      </label>)}
    </div>
    <label className="block"><input type="checkbox" checked={options.contain} onChange={e=>update({contain:e.target.checked})}/> {say('mockFit')}</label>
    {['rotation','scale'].map(id=><label key={id} className="flex min-h-11 items-center gap-2">{say(id==='rotation'?'mockRotate':'mockZoom')}
      <input type="range" className="min-w-0 flex-1" min={id==='rotation'?-15:30} max={id==='rotation'?15:175} value={options[id]} onChange={e=>update({[id]:Number(e.target.value)})}/>
      <span>{options[id]}{id==='rotation'?'°':'%'}</span>
    </label>)}
    <label className="block">{say('mockSize')}
      <select className={field} value={size} onChange={e=>setSize(e.target.value)}>
        {Object.entries(mockSizes).map(([id,pixels])=><option key={id} value={id}>{say(id)} · {pixels.join(' × ')}</option>)}
      </select>
    </label>
    <button className={primary} type="button" onClick={()=>save(false)}>{say('mockSave')}</button>
    <details className="space-y-2">
      <summary className="cursor-pointer font-bold">{say('mockSet')} · {items.length}/6</summary>
      <p className="text-xs">{say('mockLimit')}</p>
      <div className="grid grid-cols-2 gap-x-3">{mockups.map(id=><label className="flex min-h-11 items-center gap-2" key={id}>
        <input type="checkbox" checked={items.includes(id)} disabled={items.length>=6 && !items.includes(id)}
          onChange={e=>setItems(e.target.checked?[...items,id]:items.filter(value=>value!==id))}/>{say('mock'+id)}
      </label>)}</div>
      <button type="button" className={button} disabled={!items.length} onClick={()=>save(true)}>{say('mockSet')}</button>
    </details>
    <button type="button" className={button} onClick={()=>setOptions(initial)}>{say('mockReset')}</button>
    {busy && <p role="status">{say('mockBusy')}</p>}
    {problem && <p role="alert">{say(problem)}</p>}
  </fieldset>;
}
