'use client';

import { useEffect, useRef, useState } from 'react';
import { drawMotion } from '../_lib/motionRenderer.mjs';
import { paintStory } from '../_lib/storyIllustration.mjs';
import { button, field } from './motionControls.js';

export function StoryPoster({book, index = 2}) {
  const canvas = useRef(null);
  useEffect(()=>{
    paintStory(canvas.current.getContext('2d'),{book,index},.42);
  },[book,index]);
  return <canvas ref={canvas} width={512} height={448} aria-hidden="true"
    className="w-full motion-safe:transition-transform motion-safe:group-hover:scale-105" />;
}

export function StoryPlayer({project,say,suspended}) {
  const canvas=useRef(null);
  const [playing,setPlaying]=useState(false);
  const [at,setAt]=useState(.4);
  const end=project.scenes.length*project.seconds;
  const index=Math.floor(at/project.seconds);
  useEffect(()=>{
    drawMotion(canvas.current.getContext('2d'),null,project,at);
  },[project,at]);
  useEffect(()=>{
    if(!playing || suspended) return;
    let last,frame;
    function tick(now){
      if(last!==undefined){
        const elapsed=Math.min((now-last)/1000,.1);
        setAt(value=>(value+elapsed)%end);
      }
      last=now;
      frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[playing,suspended,end]);
  return <div className="flex min-w-0 flex-col items-center justify-center gap-2 bg-vx-panel/50 p-3 md:p-6">
    <canvas ref={canvas} width={800} height={800} aria-label={project.scenes[index].line}
      className="aspect-square w-auto max-h-[37dvh] max-w-full rounded-xl object-contain md:max-h-[64dvh]"/>
    <div className="flex w-full max-w-md items-center gap-3">
      <button type="button" className={button} onClick={()=>setPlaying(!playing)}>{say(playing?'pause':'play')}</button>
      <input className="min-w-0 flex-1 accent-vx-accent" type="range" aria-label={say('seek')} min="0" max={end-.01}
        step=".01" value={at} onChange={e=>{setPlaying(false);setAt(Number(e.target.value));}}/>
      <span className="text-sm tabular-nums">{say('previewLength',{seconds:end})}</span>
    </div>
    <div className="flex flex-wrap justify-center gap-2">
      {project.scenes.map((scene,i)=><button type="button" className={button+' aria-pressed:border-vx-accent'}
        key={scene.storyFrame} aria-pressed={index===i} onClick={()=>{setPlaying(false);setAt((i+.35)*project.seconds);}}>
        {say('scene',{count:i+1})}
      </button>)}
    </div>
  </div>;
}

export function ShotList({project,patch,say}) {
  return <div className="flex min-w-0 flex-col justify-center gap-3 bg-vx-panel/50 p-5 md:p-8">
    <strong className="pe-10 text-lg">{say('guide')}</strong>
    <p className="text-sm text-vx-fg-muted">{project.direction}</p>
    {project.scenes.map((scene,i)=><label key={i} className="text-sm font-semibold">
      {say('scene',{count:i+1})}
      <textarea className={field+' font-normal'} maxLength={200} rows={2} value={scene.step}
        onChange={event=>patch({scenes:project.scenes.map((shot,n)=>n===i?{...shot,step:event.target.value}:shot)})}/>
    </label>)}
  </div>;
}
