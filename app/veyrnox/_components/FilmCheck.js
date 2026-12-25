'use client';

import { useEffect, useRef, useState } from 'react';
import { canvasPixelSize } from '../_lib/editorCanvasFormat.mjs';
import { checkLocalFile } from '../_lib/editorMedia.mjs';
import { filmPass } from '../_lib/filmPass.mjs';
import { button } from './motionControls';

// Preview the same normalised region as the output, including any letterbox.
export function FilmCheck({file, options, say}) {
  const canvas=useRef(null);
  const [reader,setReader]=useState(null);
  const [picture,setPicture]=useState(null);
  const [before,setBefore]=useState(false);
  const [failed,setFailed]=useState(false);
  const [duration,setDuration]=useState(0);
  const [time,setTime]=useState(0);
  useEffect(()=>{
    let stopped=false, input;
    async function open() {
      if (checkLocalFile(file).kind!=='video') throw Error('invalid');
      const { Input, BlobSource, ALL_FORMATS, CanvasSink } = await import('mediabunny');
      if (stopped) return;
      input=new Input({source:new BlobSource(file),formats:ALL_FORMATS});
      const track=await input.getPrimaryVideoTrack();
      const width=await track.getDisplayWidth(), height=await track.getDisplayHeight();
      const origin=await track.getFirstTimestamp(), length=await track.computeDuration()-origin;
      if (!(length>0 && length<=60 && width>0 && height>0 && Math.max(width,height)<=4096)) throw Error('invalid');
      if (stopped) return;
      const ratio=Math.min(1,640/Math.max(width,height));
      const sink=new CanvasSink(track,{width:Math.max(1,Math.round(width*ratio)),height:Math.max(1,Math.round(height*ratio)),fit:'fill'});
      setDuration(length);
      setReader({sink,origin,width,height,length});
    }
    open().catch(()=>{if (!stopped) setFailed(true);});
    return ()=>{stopped=true;input?.dispose();};
  },[file]);
  useEffect(()=>{
    if (!reader) return;
    let stopped=false;
    const timer=setTimeout(async()=>{
      try {
        const instant=Math.min(time,Math.max(0,reader.length-.02));
        const frame=await reader.sink.getCanvas(reader.origin+instant);
        if (!frame) throw Error('invalid');
        if(!stopped) setPicture(frame.canvas);
      } catch {if (!stopped) setFailed(true);}
    },75);
    return ()=>{stopped=true;clearTimeout(timer);};
  },[time,reader]);
  useEffect(()=>{
    if(!picture || !canvas.current) return;
    const target=canvas.current;
    const {width,height}=canvasPixelSize(options.aspect,480,640,reader.width,reader.height);
    const scale=Math.min(width/picture.width,height/picture.height);
    const w=picture.width*scale, h=picture.height*scale;
    target.width=width;
    target.height=height;
    const ctx=target.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='#000';
    ctx.fillRect(0,0,width,height);
    ctx.drawImage(picture,(width-w)/2,(height-h)/2,w,h);
    if(!before) filmPass(options)?.(ctx,width,height);
  },[picture,reader,before,options]);
  return <div className="space-y-2" data-testid="film-check">
    {failed ? <p role="status">{say('filmNoPreview')}</p> : <>
      <canvas ref={canvas} aria-label={say('filmPreview')} className="mx-auto max-h-64 max-w-full rounded-xl" />
      <div className="flex items-center gap-2">
        <button type="button" className={button} aria-pressed={before} onClick={()=>setBefore(!before)}>
          {say(before?'filmAfter':'filmBefore')}
        </button>
        <input aria-label={say('filmTime')} type="range" min="0" max={duration} step="0.01" value={time}
          className="min-h-10 w-full min-w-0 accent-vx-accent" onChange={e=>setTime(Number(e.target.value))}/>
        <span className="text-xs tabular-nums">{time.toFixed(2)}s</span>
      </div>
      <p className="text-xs text-vx-fg-muted">{say('filmPreview')}</p>
    </>}
  </div>;
}
