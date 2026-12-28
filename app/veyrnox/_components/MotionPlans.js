'use client';
import { useState } from 'react';
import { button, field, primary } from './motionControls.js';
import MotionDetails from './MotionDetails.js';
import { additionalPlans, treatments, planTreatment, articleBeats, plans, positions, sizes, storyboard, transitions } from '../_lib/motionPlans.mjs';
import { downloadMotion } from '../_lib/motionExport.mjs';
import { drawMotion } from '../_lib/motionRenderer.mjs';
import { motionFrame } from '../_lib/motionPlayback.mjs';

export function StoryPlanner({ pricing, project, images, patch, seek, say }) {
  const [plan,setPlan] = useState(plans[0]);
  const [script,setScript] = useState('');
  const [failed,setFailed] = useState(false);
  const [search,setSearch] = useState('');
  const [hook,setHook] = useState('');
  const [cta,setCta] = useState('');
  const [treatment,setTreatment] = useState(project.treatment || 'realFrame');
  const [edited,setEdited] = useState({});
  const all = [...plans,...additionalPlans];
  const choices = all.filter(id=>say('flow'+id).toLowerCase().includes(search.trim().toLowerCase()));
  const scenes = storyboard(script,say('steps'+plan).split('|'),project.subject);
  const seconds = (scenes?.length || 0) * project.seconds;
  const conflict = scenes && (images.slice(scenes.length).some(Boolean) || project.cues?.at(-1)?.end > seconds ||
    images.voice?.spans.at(-1)?.end > seconds);
  function load(value) { setScript(value); setEdited({}); setFailed(false); }
  function choose(id) { setPlan(id); setEdited({}); setTreatment(planTreatment(id)); }
  function apply() {
    const draft = scenes.map((s,i)=>({...s,step:edited[i] ?? s.step}));
    if (hook.trim()) draft[0].title=hook.trim();
    if (cta.trim()) draft.at(-1).line=cta.trim();
    patch({scenes:draft,footage:false,treatment,direction:say('flow'+plan)});
    seek(0);
  }
  return <section className="space-y-3 rounded-2xl border border-vx-border p-3">
    <input className={field} type="search" aria-label={say('findPlan')} placeholder={say('findPlan')} value={search} onChange={e=>{
      const term=e.target.value;
      setSearch(term);
      const next=all.find(id=>say('flow'+id).toLowerCase().includes(term.trim().toLowerCase()));
      if (next) choose(next);
    }}/>
    {!choices.length && <p role="alert">{say('pickPlan')}</p>}
    <label className="block">{say('flow')}
      <select className={field} value={plan} onChange={e=>choose(e.target.value)}>
        {choices.map(id=><option key={id} value={id}>{say('flow'+id)}</option>)}
      </select>
    </label>
    <label className="block">{say('briefText')}<textarea rows={4} maxLength={50000} className={field} value={script} onChange={e=>load(e.target.value)}/></label>
    <div className="flex flex-wrap gap-2">
      <label className={button+' flex items-center focus-within:border-vx-accent'}>{say('scriptSource')}
        <input className="sr-only" type="file" accept=".txt,.md,text/plain" onChange={async e=>{
          const file=e.target.files?.[0]; e.target.value='';
          if (!file) return;
          try { if (file.size>50000) throw Error(); load(await file.text()); } catch {setFailed(true);}
        }}/>
      </label>
      {!!project.cues?.length && <button type="button" className={button} onClick={()=>load(project.cues.map(c=>c.text).join('\n'))}>{say('pasted')}</button>}
    </div>
    <p className="text-xs text-vx-fg-muted">{say('scriptHint')}</p>
    {script.trim() && <div>
      <button className={button} type="button" onClick={()=>load(articleBeats(script))}>{say('extract')}</button>
      <p className="text-xs text-vx-fg-muted">{say('extractHint')}</p>
    </div>}
    <label className="block">{say('styleMode')}
      <select className={field} value={treatment} onChange={e=>setTreatment(e.target.value)}>
        {treatments.map(id=><option key={id} value={id}>{say(id)}</option>)}
      </select>
    </label>
    <label className="block">{say('hookText')}<input className={field} maxLength={60} value={hook} onChange={e=>setHook(e.target.value)}/></label>
    <label className="block">{say('closeText')}<input className={field} maxLength={100} value={cta} onChange={e=>setCta(e.target.value)}/></label>
    <p className="text-xs text-vx-fg-muted">{say('pitchHelp')}</p>
    {failed || !scenes ? <p role="alert">{say('scriptInvalid')}</p> : !!choices.length && <>
      <p className="font-bold text-vx-accent">{say('shotsCount',{count:scenes.length,duration:seconds})}</p>
      <ol className="list-decimal space-y-1 ps-5">{scenes.map((scene,i)=><li key={i}>
        <textarea className={field} rows={2} maxLength={200} aria-label={say('editStep',{count:i+1})} value={edited[i] ?? scene.step} onChange={e=>setEdited({...edited,[i]:e.target.value})}/>
      </li>)}</ol>
      {conflict && <p role="alert">{say('planHint')}</p>}
      <button className={primary} type="button" disabled={conflict} onClick={apply}>{say('scenePlan')}</button>
    </>}
    <MotionDetails pricing={pricing} project={project} patch={patch} say={say}/>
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
