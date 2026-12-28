'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from './Modal.js';
import { button, primary, field } from './motionControls.js';
import { drawGraphic, graphicSeconds, parseSeries, parseWords, maxDataBytes } from '../_lib/motionGraphics.mjs';
import { motionFormat, recordMotion, downloadMotion } from '../_lib/motionExport.mjs';

export function MotionGraphic({brief,project,say,pause}) {
  const letters=brief.key==='plan-kinetic';
  const [open,setOpen]=useState(false);
  const [title,setTitle]=useState(()=>say('graphicExample'));
  const [source,setSource]=useState(()=>letters
    ? project.scenes.map((s,i)=>s.line || brief.lines[i]).join('\n')
    : say('graphicData'));
  const [playing,setPlaying]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [linked,setLinked]=useState(null);
  const [reading,setReading]=useState(false);
  const recording=useRef(null);
  const canvas=useRef(null);
  const readingFile=useRef(null);
  const rows=useMemo(()=>letters?parseWords(source):parseSeries(source),[letters,source]);
  const film=useMemo(()=>({key:brief.key,rows,title:title.trim() || brief.name}),[brief,rows,title]);
  const label=say(letters?'graphicType':'graphicChart');

  useEffect(()=>()=>{recording.current?.abort();readingFile.current=null;},[]);
  useEffect(()=>{
    if(!open || saving || !canvas.current || !rows)return;
    const ctx=canvas.current.getContext('2d');
    const start=performance.now();
    let frame;
    function paint(now) {
      const seconds=playing?(now-start)/1000:(letters?1.8:8.9);
      drawGraphic(ctx,film,seconds);
      if(playing && seconds<graphicSeconds)frame=requestAnimationFrame(paint);
      else if(playing)setPlaying(false);
    }
    paint(start);
    return ()=>cancelAnimationFrame(frame);
  },[open,playing,rows,letters,film,saving]);

  function close(){
    recording.current?.abort();
    readingFile.current=null;
    setLinked(null);
    setReading(false);
    setSaving(false);
    setPlaying(false);
    setOpen(false);
    setError('');
  }
  // A link is read-only and lasts until the editor closes. Keep the handle
  // out of drafts, browser storage, catalogue quotes and generation requests.
  async function loadData({file,link,pick=false,checking=false}){
    if(recording.current || readingFile.current || (!file && !link && !pick))return false;
    setPlaying(false);
    setReading(true);
    setError('');
    const read={};
    readingFile.current=read;
    try{
      if(pick){
        [link]=await window.showOpenFilePicker({
          multiple:false,
          types:[{description:'CSV / TSV',accept:{'text/csv':['.csv'],'text/tab-separated-values':['.tsv']}}],
        });
        if(readingFile.current!==read || !link)return false;
        setLinked(link);
      }
      const data=link?await link.getFile():file;
      if(data.size>maxDataBytes)throw Error('size');
      const text=await data.text();
      if(readingFile.current!==read)return false;
      setSource(text);
      if(!parseSeries(text)){setError('graphicInvalid');return false;}
      if(checking && text!==source){
        setError('graphicChanged');
        return false;
      }
      return true;
    }catch(err){
      if(readingFile.current===read && !(pick && !link && err?.name==='AbortError')){
        setSource('');
        setError('graphicFileError');
      }
      return false;
    }finally{
      if(readingFile.current===read){setReading(false);readingFile.current=null;}
    }
  }
  async function save(){
    if(!rows || reading || recording.current)return;
    if(linked && !await loadData({link:linked,checking:true}))return;
    setPlaying(false);
    setError('');
    const ctrl=new AbortController();
    recording.current=ctrl;
    setSaving(true);
    try{
      const timeline={seconds:3,scenes:[{},{},{}]};
      const blob=await recordMotion(canvas.current,film,timeline,[],ctrl.signal,()=>{},null,
        (ctx,graphic,_,time)=>drawGraphic(ctx,graphic,time));
      if(!ctrl.signal.aborted)downloadMotion(blob,brief.key+(blob.type.includes('mp4')?'.mp4':'.webm'));
    }catch{
      if(!ctrl.signal.aborted)setError('finishMovieError');
    }finally{
      if(recording.current===ctrl){recording.current=null;setSaving(false);}
    }
  }
  return <>
    <button type="button" className={button} onClick={()=>{pause();setOpen(true);}}>{label} · {say('finishFree')}</button>
    {open && <Modal aria-label={label} onCancel={close} className="items-center justify-center p-3">
      <div className="max-h-[94dvh] w-full max-w-4xl overflow-y-auto overscroll-contain rounded-2xl border border-vx-border bg-vx-base p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{brief.name}</h2>
          <button type="button" className={button} onClick={close}>{say(saving?'stop':'finishBack')}</button>
        </div>
        <div className="grid items-center gap-5 md:grid-cols-2">
          {rows ? <canvas ref={canvas} className="mx-auto max-h-[50dvh] max-w-full rounded-lg"
            aria-label={label} width={letters?720:1280} height={letters?1280:720}/> :
            <p role="alert">{say(error || (letters?'graphicWordsError':'graphicInvalid'))}</p>}
          <fieldset disabled={saving||reading} className="flex min-w-0 flex-col gap-3 text-sm">
            {!letters && <>
              <label>{say('graphicTitle')}<input className={field} value={title} maxLength={55}
                onChange={e=>{setPlaying(false);setTitle(e.target.value);}}/></label>
              {linked ? <div className="flex flex-wrap gap-2">
                <button type="button" className={button} onClick={()=>loadData({link:linked})}>{say('graphicRefresh')}</button>
                <button type="button" className={button} onClick={()=>{setLinked(null);setError('');}}>{say('graphicUnlink')}</button>
              </div> : <>
                <label>{say('graphicImport')}<input type="file" className="mt-1 block w-full text-sm" accept=".csv,.tsv,text/csv,text/tab-separated-values"
                  onChange={e=>{const file=e.target.files?.[0];e.target.value='';loadData({file});}}/></label>
                {typeof window.showOpenFilePicker==='function' &&
                  <button type="button" className={button} onClick={()=>loadData({pick:true})}>{say('graphicLink')}</button>}
              </>}
              {linked && <p className="text-xs text-vx-fg-muted">{say('graphicLinked')}</p>}
            </>}
            <label>{say(letters?'graphicWords':'graphicValues')}
              <textarea readOnly={!!linked} className={field} rows={letters?3:6} value={source} maxLength={letters?74:maxDataBytes}
                onChange={e=>{setError('');setPlaying(false);setSource(e.target.value);}}/>
            </label>
            <p role="status" className="text-xs text-vx-fg-muted">{say(saving?'finishRecording':reading?'finishWait':'finishFree')}</p>
            <div className="flex flex-wrap gap-2">
              <button className={button} type="button" disabled={!rows} onClick={()=>setPlaying(!playing)}>{say(playing?'graphicStop':'play')}</button>
              {motionFormat() ? <button className={primary} type="button" onClick={save} disabled={!rows}>{say('finishMovie')} · {graphicSeconds}s</button> :
                <p>{say('graphicUnsupported')}</p>}
            </div>
            {rows && error && <p role="alert">{say(error)}</p>}
          </fieldset>
        </div>
      </div>
    </Modal>}
  </>;
}
