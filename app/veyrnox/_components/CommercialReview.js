'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from './Modal.js';
import { field, button, primary } from './motionControls.js';
import { readPhoto } from './MotionPromptDraft.js';
import { drawMotion } from '../_lib/motionRenderer.mjs';
import { downloadMotion, motionFormat, recordMotion } from '../_lib/motionExport.mjs';
import { localVideo, templateVideo, seekMotion } from '../_lib/motionPlayback.mjs';
import { projectArchive } from '../_lib/projectArchive.mjs';
import { formats, sceneLengths } from '../_lib/motionFormats.mjs';
import { finishLayout, finishRatios, finishSources, compareProducts, usesPresenter } from '../_lib/commercialProjects.mjs';

async function readSource(input,signal) {
  if(input instanceof File) return readPhoto(input);
  if(input.file) return readPhoto(input.file);
  if(!input.id || !input.url?.startsWith('https://')) throw Error('reference');
  const r=await fetch(input.url,{credentials:'omit',referrerPolicy:'no-referrer',signal});
  const limit=12*1024*1024;
  if(!r.ok || !r.body || Number(r.headers.get('content-length'))>limit) throw Error('photo');
  const reader=r.body.getReader();
  const chunks=[];
  let size=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>limit){
      await reader.cancel();
      throw Error('photo');
    }
    chunks.push(value);
  }
  return readPhoto(new Blob(chunks,{type:r.headers.get('content-type')?.split(';')[0]||''}));
}

// Read each selected source once. The editor retains ownership of any assembled shots.
async function prepare(brief,project,files,assembled,owned,signal) {
  if(assembled) return {images:assembled.slice(),source:'finishReady'};
  if(!files.length){
    const reel=await templateVideo(brief.preview || project.template,signal,brief.filmSeconds && brief.steps);
    owned.add(reel);
    return {images:[],reel,turnSeconds:brief.filmSeconds,source:'finishSample'};
  }
  if(brief.key==='product-orbit' && files.length===1 && files[0].type?.startsWith('video/')){
    if(files[0].size>80000000)throw Error('file');
    const reel=await localVideo(files[0],signal);
    owned.add(reel);
    // The same source spans all four positions, including the loop seam.
    const span=reel.duration/project.scenes.length;
    const seconds=sceneLengths.reduce((a,b)=>Math.abs(a-span)<=Math.abs(b-span)?a:b);
    if(reel.duration<2 || reel.duration>60 || span<seconds/4 || span>seconds*4)throw Error('duration');
    return {images:[],reel,turnSeconds:seconds,source:'finishSpin'};
  }
  const mapped=finishSources(brief,files,project.scenes.length);
  if(!mapped)throw Error('count');
  const lookup=new Map();
  for(const slot of new Set(mapped)){
    const image=await readSource(slot,signal);
    owned.add(image);
    signal.throwIfAborted();
    lookup.set(slot,image);
  }
  return {images:mapped.map(slot=>lookup.get(slot)),source:files[0] instanceof File?'finishCustom':'finishPhoto'};
}

function inputHint(brief) {
  if(usesPresenter(brief))return 'finishPresenter';
  if(compareProducts(brief))return 'finishPair';
  if(brief.key==='fitting')return 'finishFit';
  if(brief.key==='product-orbit')return 'finishTurn';
  return 'finishFrames';
}

async function paint(canvas,project,media,shot,clean,signal) {
  const time=(shot+.45)*project.seconds;
  const pictures=await seekMotion(project,media.images,media.reel,time,signal);
  signal.throwIfAborted();
  if(!pictures[shot])throw Error('empty');
  drawMotion(canvas.getContext('2d'),null,project,time,pictures,clean);
}

async function exportImages(project,media,clean,signal) {
  const canvas=document.createElement('canvas');
  [canvas.width,canvas.height]=formats[project.ratio];
  const files={};
  for(let i=0;i<project.scenes.length;i++){
    await paint(canvas,project,media,i,clean,signal);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
    if(!blob) throw Error('image');
    files['shot-'+(i+1)+'.jpg']=new Uint8Array(await blob.arrayBuffer());
    signal.throwIfAborted();
  }
  return new Blob([projectArchive('veyrnox-'+project.ratio.replace(':','x'),files)],{type:'application/zip'});
}

function Review({brief,project,initial,assembled,say,close}) {
  const sizes=finishRatios(brief,project.ratio);
  const [ratio,setRatio]=useState(sizes[0]);
  const [files,setFiles]=useState(initial);
  const [media,setMedia]=useState(null);
  const [clean,setClean]=useState(brief.shelf==='shop' && brief.kind==='image' && !!(initial.length||assembled));
  const [notes,setNotes]=useState(!brief.filmSeconds);
  const [shot,setShot]=useState(0);
  const [error,setError]=useState('');
  const [approved,setApproved]=useState(false);
  const [activity,setActivity]=useState('');
  const [ready,setReady]=useState(null);
  const canvas=useRef(null);
  const task=useRef(null);
  const sample=media?.source==='finishSample';
  const turnSeconds=media?.turnSeconds;
  const guide=sample && !!brief.guide;
  const withNotes=guide && notes;
  const result=useMemo(()=>finishLayout(project,ratio,sample,turnSeconds,brief,withNotes),[project,ratio,sample,turnSeconds,brief,withNotes]);
  const current=useMemo(()=>({result,media,shot,clean,activity}),[result,media,shot,clean,activity]);
  const [width,height]=formats[ratio];
  const allowed=!activity && ready===current && !!media && (approved || sample);
  const count=project.scenes.length;
  const recording=activity==='movie';

  useEffect(()=>{
    const loader=new AbortController();
    const owned=new Set();
    function release(){for(const image of owned)image.close();owned.clear();}
    prepare(brief,project,files,assembled,owned,loader.signal).then(next=>{
      if(loader.signal.aborted)release();
      else setMedia(next);
    }).catch(()=>{
      release();
      if(!loader.signal.aborted)setError(brief.key==='product-orbit'?'finishSpinError':'finishMediaError');
    });
    return ()=>{loader.abort();task.current?.abort();release();};
  },[brief,project,files,assembled]);

  useEffect(()=>{
    if(!media || activity)return;
    const ctrl=new AbortController();
    paint(canvas.current,result,media,shot,clean,ctrl.signal)
      .then(()=>{if(!ctrl.signal.aborted)setReady(current);})
      .catch(()=>{if(!ctrl.signal.aborted)setError('finishMediaError');});
    return ()=>ctrl.abort();
  },[current,result,media,shot,clean,activity]);

  function replace(items){
    if(activity || files===items)return;
    setApproved(false);setError('');setMedia(null);setClean(false);
    setFiles(items);
  }
  async function save(type){
    if(!allowed || task.current)return;
    const ctrl=new AbortController();
    task.current=ctrl;
    setActivity(type);setError('');
    try{
      const blob=type==='movie'
        ? await recordMotion(canvas.current,null,result,media.images,ctrl.signal,()=>{},media.reel)
        : await exportImages(result,media,clean,ctrl.signal);
      ctrl.signal.throwIfAborted();
      const ext=type==='images'?'zip':blob.type.startsWith('video/mp4')?'mp4':'webm';
      downloadMotion(blob,brief.key+'-'+ratio.replace(':','x')+(sample?'-sample':'')+'.'+ext);
    }catch{
      if(!ctrl.signal.aborted)setError('finishMovieError');
    }finally{
      task.current=null;
      if(!ctrl.signal.aborted)setActivity('');
    }
  }

  return <Modal aria-label={say('finishReview')} onCancel={close}
    className="items-center justify-center p-2 sm:p-4">
    <div className="max-h-[95dvh] w-full max-w-4xl overflow-y-auto overscroll-contain rounded-2xl border border-vx-border bg-vx-base p-4 sm:p-6">
    <div className="flex items-center justify-between gap-2">
      <div><h2 className="text-lg font-bold">{brief.name}</h2>
        <p className="text-sm font-semibold text-vx-accent">{say('finishFree')}</p></div>
      <button type="button" className={button} onClick={close}>{say(activity?'stop':'finishBack')}</button>
    </div>
    <div className="mt-4 grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(16rem,40%)]">
      <div className="min-w-0">
        <div className="relative grid min-h-44 place-items-center overflow-hidden rounded-xl bg-vx-panel">
          <canvas width={width} height={height} ref={canvas} aria-label={say('finishView',{count:shot+1})}
            className={'max-h-[50dvh] max-w-full object-contain '+(ready===current || activity?'':'invisible')}/>
          {!activity && ready!==current && <p className="absolute p-3 text-sm" role="status">{say(error||'finishWait')}</p>}
        </div>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {result.scenes.map((scene,i)=><button type="button" key={i} className={button+' min-w-11 aria-pressed:border-vx-accent aria-pressed:text-vx-accent'}
            aria-label={say('finishView',{count:i+1})} aria-pressed={shot===i} disabled={!!activity}
            onClick={()=>setShot(i)}>{i+1}</button>)}
        </div>
        {media && <p className="my-2 text-sm text-vx-fg-muted">{sample && brief.filmSeconds ? brief.name : say(media.source)}</p>}
      </div>
      <fieldset disabled={!!activity} className="flex min-w-0 flex-col gap-3 text-sm">
        <label>{say('finishSize')}
          <select value={ratio} className={field} onChange={e=>setRatio(e.target.value)}>
            {sizes.map(size=><option key={size} value={size}>{size} · {formats[size].join(' × ')}</option>)}
          </select>
        </label>
        {!assembled && <>
          <p>{say(count===1?'finishSingle':inputHint(brief),{count})}</p>
          <label className={button+' cursor-pointer text-center focus-within:border-vx-accent'}>{say('finishPick')}
            <input type="file" multiple className="sr-only"
              accept={brief.key==='product-orbit'?'image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime':'image/jpeg,image/png,image/webp'}
              onChange={event=>{
                const items=Array.from(event.target.files);
                event.target.value='';
                if(items.length)replace(items);
              }}/>
          </label>
          {files!==initial && <button type="button" className={button} onClick={()=>replace(initial)}>{say('finishReset')}</button>}
        </>}
        {guide && <label className="block">
          <input type="checkbox" className="me-2" checked={notes} onChange={e=>setNotes(e.target.checked)}/>
          {say('guideShots')}
          <small className="mt-1 block text-vx-fg-muted">{say('guideExport')}</small>
        </label>}
        {media && !sample && <>
          <label className="flex items-center gap-2"><input type="checkbox" checked={clean}
            onChange={e=>setClean(e.target.checked)}/>{say('finishClean')}</label>
          <label className="flex items-start gap-2"><input type="checkbox" checked={approved}
            onChange={e=>setApproved(e.target.checked)}/>{say('finishConfirm')}</label>
        </>}
        <p className="text-xs text-vx-fg-muted">{say('finishLocal')}</p>
        <button type="button" disabled={!allowed} className={primary} onClick={()=>save('images')}>{say('finishSet')}</button>
        {!clean && (motionFormat() ? <button type="button" className={button} disabled={!allowed}
          onClick={()=>save('movie')}>{say('finishMovie')} · {count*result.seconds}s</button> : <small>{say('finishImageOnly')}</small>)}
        {activity && <p role="status">{say(recording?'finishRecording':'finishWait')}</p>}
        {error && <p role="alert">{say(error)}</p>}
      </fieldset>
    </div>
    </div>
  </Modal>;
}

export function CommercialReview({brief,project,files,assembled,say,disabled,pause}) {
  // Keep a stable snapshot for the lifetime of the modal, including during recording.
  const [input,setInput]=useState(null);
  return <>
    <button type="button" className={button+' min-h-11'} disabled={disabled}
      onClick={()=>{pause?.();setInput({brief,project,initial:files||[],assembled});}}>{say('finishReview')}</button>
    {input && <Review {...input} say={say} close={()=>setInput(null)}/>}
  </>;
}
