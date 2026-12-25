'use client';
import { useState } from 'react';
import { button, field } from './motionControls.js';
import { movements, looks, layouts } from '../_lib/motionCamera.mjs';

function Range({ title, value, change, min=0, max=100 }) {
  return <label className="grid min-h-11 grid-cols-[6.5rem_1fr_3rem] items-center gap-2">
    {title}<input className="min-w-0 w-full" type="range" min={min} max={max} value={value} onChange={e=>change(Number(e.target.value))}/>
    <span className="tabular-nums">{value}%</span>
  </label>;
}

export default function MotionCamera({ project, index, patch, edit, available, nextPhoto, say }) {
  const scene=project.scenes[index];
  const settings=scene.camera || {};
  const [applied,setApplied]=useState(false);
  function change(id,value) { setApplied(false); edit('camera',{...settings,[id]:value}); }
  function select(id,title,prefix,list) {
    return <label className="block">{say(title)}
      <select className={field} value={settings[id] || list[0]} onChange={e=>change(id,e.target.value)}>
        {list.map(value=><option key={value} value={value}>{say(prefix+value)}</option>)}
      </select>
    </label>;
  }
  function applyAll() {
    const {look,light,colour,contrast}=settings;
    patch({scenes:project.scenes.map(item=>({...item,camera:{...item.camera,look,light,colour,contrast}}))});
    setApplied(true);
  }
  function reset() {
    patch({scenes:project.scenes.map((item,i)=>i===index?{...item,camera:undefined,zoom:100,horizontal:50,vertical:50}:item)});
    setApplied(false);
  }
  return <div className="space-y-3 rounded-2xl border border-vx-border p-3">
    <p className="text-xs text-vx-fg-muted">{say('cameraTip')}</p>
    {!available && <p role="status">{say('cameraEmpty')}</p>}
    {select('move','motionPath','cam',movements)}
    <details open={settings.move==='custom'}>
      <summary className="cursor-pointer font-semibold">{say(settings.move==='custom'?'frameStart':'cameraPosition')}</summary>
      <Range title={say('frameZ')} min={100} max={250} value={scene.zoom??100} change={n=>edit('zoom',n)}/>
      <Range title={say('frameX')} value={scene.horizontal??50} change={n=>edit('horizontal',n)}/>
      <Range title={say('frameY')} value={scene.vertical??50} change={n=>edit('vertical',n)}/>
    </details>
    {settings.move==='custom' && <div>
      <p className="text-xs text-vx-fg-muted">{say('cameraStart')}</p>
      <h4 className="mt-3 font-semibold">{say('frameFinish')}</h4>
      <Range title={say('frameZ')} min={100} max={250} value={settings.z??130} change={n=>change('z',n)}/>
      <Range title={say('frameX')} value={settings.x??50} change={n=>change('x',n)}/>
      <Range title={say('frameY')} value={settings.y??50} change={n=>change('y',n)}/>
    </div>}
    {select('layout','sceneGrid','view',layouts)}
    {index+1<project.scenes.length && <>
      <label className="block"><input type="checkbox" checked={!!settings.blend} onChange={e=>change('blend',e.target.checked)}/> {say('blendPhoto')}</label>
      {settings.blend && !nextPhoto && <p role="status">{say('needNext')}</p>}
    </>}
    <label className="block"><input type="checkbox" checked={!!settings.flip} onChange={e=>change('flip',e.target.checked)}/> {say('flipImage')}</label>
    {select('look','lookPreset','look',Object.keys(looks))}
    <Range title={say('adjustLight')} max={200} value={settings.light??100} change={n=>change('light',n)}/>
    <Range title={say('adjustColor')} max={200} value={settings.colour??100} change={n=>change('colour',n)}/>
    <Range title={say('adjustContrast')} max={200} value={settings.contrast??100} change={n=>change('contrast',n)}/>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} onClick={applyAll}>{say('cameraAll')}</button>
      <button type="button" className={button} onClick={reset}>{say('cameraClear')}</button>
    </div>
    {applied && <p role="status">{say('cameraApplied')}</p>}
  </div>;
}
