'use client';
import { useState } from 'react';
import { clipRange, clippedCues, highlights } from '../_lib/motionCuts.mjs';
import { subtitlesSrt } from '../_lib/subtitleTranscript.js';
import { downloadMotion } from '../_lib/motionExport.mjs';
import { button, field } from './motionControls.js';
import { clipLengths } from '../_lib/motionFormats.mjs';

export default function MotionCuts({project,locked,invalidCues,patch,seek,say}) {
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(15);
  const duration=project.scenes.length*project.seconds;
  const range=clipRange(project);
  const {from,to}=range;
  const cues=invalidCues?[]:project.cues || [];
  const options=highlights(cues,limit,query);
  const captions=clippedCues(cues,range);
  function choose(a,b,preview=a) {
    patch({trim:a===0 && b===duration?undefined:{from:a,to:b}});
    seek(preview);
  }
  return <details className="mt-3 rounded-xl border border-vx-border p-3 text-sm">
    <summary className="cursor-pointer font-semibold">{say('trimRange')} · {from.toFixed(2)} – {to.toFixed(2)} s</summary>
    <fieldset disabled={locked} className="mt-3 min-w-0 space-y-3">
      <p className="text-xs text-vx-fg-muted">{say('rangeHelp')}</p>
      <label className="block">{say('cutStart')}
        <input className="block w-full accent-vx-accent" type="range" min={0} max={Math.max(0,to-.5)} step={.01} value={from} onChange={e=>choose(Number(e.target.value),to)}/>
      </label>
      <label className="block">{say('cutEnd')}
        <input className="block w-full accent-vx-accent" type="range" min={from+.5} max={duration} step={.01} value={to} onChange={e=>choose(from,Number(e.target.value),Number(e.target.value)-.01)}/>
      </label>
      <div className="flex flex-wrap gap-2">
        {clipLengths.filter(n=>n<duration).map(n=>
          <button key={n} type="button" className={button} onClick={()=>{const a=Math.min(from,duration-n);choose(a,a+n);}}>{n} s</button>)}
        <button type="button" className={button} onClick={()=>choose(0,duration)}>{say('wholeCut')}</button>
        {!!captions.length && <button type="button" className={button} onClick={()=>downloadMotion(new Blob([subtitlesSrt(captions,to-from)],{type:'text/plain'}),project.template+'-clip.srt')}>{say('cutSubs')}</button>}
      </div>
      <p className="text-xs text-vx-fg-muted">{say('cutHelp')}</p>
      {!!cues.length && <>
        <input type="search" maxLength={80} aria-label={say('cutFind')} placeholder={say('cutFind')} className={field} value={query} onChange={e=>setQuery(e.target.value)}/>
        <label className="block">{say('cutMax')}<select className={field} value={limit} onChange={e=>setLimit(Number(e.target.value))}>
          {clipLengths.map(n=><option key={n} value={n}>{n} s</option>)}
        </select></label>
        {options.map(item=><button type="button" className={button+' block w-full break-words text-left'} key={item.from} onClick={()=>choose(item.from,item.to)}>
          {item.from.toFixed(2)} – {item.to.toFixed(2)} s · {item.text}
        </button>)}
        {!options.length && <p role="status">{say('noCuts')}</p>}
      </>}
    </fieldset>
  </details>;
}
