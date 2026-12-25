'use client';
import { useState } from 'react';
import { button, field, primary } from './motionControls.js';
import { elements, plans, positions, sizes, storyboard, transitions } from '../_lib/motionPlans.mjs';
import { downloadMotion } from '../_lib/motionExport.mjs';
import { drawMotion } from '../_lib/motionRenderer.mjs';
import { motionFrame } from '../_lib/motionPlayback.mjs';

export function StoryPlanner({ project, images, patch, seek, say }) {
  const [plan,setPlan] = useState(plans[0]);
  const [script,setScript] = useState('');
  const [failed,setFailed] = useState(false);
  const scenes = storyboard(script,say('steps'+plan).split('|'),project.subject);
  const seconds = (scenes?.length || 0) * project.seconds;
  const conflict = scenes && (images.slice(scenes.length).some(Boolean) || project.cues?.at(-1)?.end > seconds ||
    images.voice?.spans.at(-1)?.end > seconds);
  return <section className="space-y-3 rounded-2xl border border-vx-border p-3">
    <label className="block">{say('flow')}
      <select className={field} value={plan} onChange={e=>setPlan(e.target.value)}>
        {plans.map(key=><option key={key} value={key}>{say('flow'+key)}</option>)}
      </select>
    </label>
    <label className="block">{say('subject')}<input className={field} maxLength={160} value={project.subject} onChange={e=>patch({subject:e.target.value})}/></label>
    <label className="block">{say('briefText')}<textarea rows={4} className={field} value={script} onChange={e=>{setScript(e.target.value);setFailed(false);}}/></label>
    <div className="flex flex-wrap gap-2">
      <label className={button+' flex items-center focus-within:border-vx-accent'}>{say('scriptSource')}
        <input type="file" className="sr-only" accept=".txt,.md" onChange={async e=>{
          const file=e.target.files?.[0];e.target.value='';
          if (!file) return;
          try {
            if(file.size>50000) throw Error();
            setScript(await file.text());setFailed(false);
          } catch {setFailed(true);}
        }}/>
      </label>
      {!!project.cues?.length && <button type="button" className={button} onClick={()=>{setScript(project.cues.map(c=>c.text).join('\n'));setFailed(false);}}>{say('pasted')}</button>}
    </div>
    <p className="text-xs text-vx-fg-muted">{say('scriptHint')}</p>
    {failed || !scenes ? <p role="alert">{say('scriptInvalid')}</p> : <>
      <p className="font-bold text-vx-accent">{say('shotsCount',{count:scenes.length,duration:seconds})}</p>
      <ol className="list-decimal space-y-1 ps-5">{scenes.map((scene,i)=><li className="break-words" key={i}>{scene.step}</li>)}</ol>
      {conflict && <p role="alert">{say('planHint')}</p>}
      <button className={primary} type="button" disabled={conflict} onClick={()=>{
        patch({scenes,footage:false,direction:say('flow'+plan)});
        seek(0);
      }}>{say('scenePlan')}</button>
    </>}
    <details className="space-y-2">
      <summary className="cursor-pointer font-bold">{say('continuity')}</summary>
      <p className="text-xs text-vx-fg-muted">{say('continuityHelp')}</p>
      {elements.map(key=><label key={key} className="block">{say(key)}
        <input className={field} maxLength={100} value={project.elements?.[key]||''} onChange={e=>patch({elements:{...project.elements,[key]:e.target.value}})}/>
      </label>)}
    </details>
  </section>;
}

export function LayoutSettings({ project, patch, index, edit, template, time, images, reel, guides, setGuides, say }) {
  const [size,setSize] = useState('portraitSize');
  const [error,setError] = useState(false);
  const scene = project.scenes[index];
  function save() {
    setError(false);
    try {
      const canvas=document.createElement('canvas');
      [canvas.width,canvas.height]=sizes[size];
      drawMotion(canvas.getContext('2d'),template,project,time,motionFrame(project,images,reel,time,false));
      canvas.toBlob(blob=>blob ? downloadMotion(blob,project.template+'-'+size+'.png') : setError(true));
    } catch {setError(true);}
  }
  return <section className="space-y-3 rounded-2xl border border-vx-border p-3">
    <label className="block">{say('transition')}<select className={field} value={project.transition || 'wipe'} onChange={e=>patch({transition:e.target.value})}>
      {transitions.map(key=><option key={key} value={key}>{say(key)}</option>)}
    </select></label>
    <label className="block">{say('textPosition')}<select className={field} value={scene.position || 'lower'} onChange={e=>edit('position',e.target.value)}>
      {positions.map(key=><option key={key} value={key}>{say(key)}</option>)}
    </select></label>
    {Object.entries({ zoom:[100,250,100], horizontal:[0,100,50], vertical:[0,100,50] }).map(([key,[min,max,initial]])=>
      <label key={key} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-2">{say(key)}
        <input className="min-w-0 w-full" type="range" min={min} max={max} value={scene[key]??initial} onChange={e=>edit(key,Number(e.target.value))}/>
        <span>{scene[key]??initial}%</span>
      </label>)}
    <label className="block"><input type="checkbox" checked={guides} onChange={e=>setGuides(e.target.checked)}/> {say('safeGuides')}</label>
    <label className="block">{say('canvas')}<select className={field} value={size} onChange={e=>setSize(e.target.value)}>
      {Object.entries(sizes).map(([key,pixels])=><option key={key} value={key}>{say(key)} · {pixels.join(' × ')}</option>)}
    </select></label>
    <p className="text-xs text-vx-fg-muted">{say('artworkHint')}</p>
    <button className={primary} type="button" onClick={save}>{say('saveArtwork')}</button>
    {error && <p role="alert">{say('pngError')}</p>}
  </section>;
}
