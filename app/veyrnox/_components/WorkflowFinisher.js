'use client';

import { useEffect, useRef, useState } from 'react';
import { motionPass, processingLimit } from '../_lib/filmTools.mjs';
import { FilmControls, filmPreset } from './FilmControls';
import { FilmRepair } from './FilmRepair';
import { FilmPicture } from './FilmPicture';
import { FilmCheck } from './FilmCheck';
import { videoSizes } from '../_lib/motionFormats.mjs';
import { button, field, primary } from './motionControls.js';

const choices = {
  transition: ['cut','dissolve','wipe-left','dip-black'], movement: ['in','out'],
  seconds: Array.from({ length: 10 }, (_, index) => index + 1),
  effect: ['none','mono','sepia','soft-glow','old-film','chromatic','grain','vignette','pixelate'],
  aspect: ['source','16:9','9:16','1:1','4:5'],
  height: Object.values(videoSizes).map(([, height]) => height),
};
const fallbackError = 'failed';
const slotsFor = {
  frames: [['first','image'], ['middle','video',true], ['last','image']],
  extend: [['original','video'], ['next','video']],
  animate: [['photo','image']],
  restyle: [['original','video']],
  video: [['original','video']],
};
const inputs = {
  image: 'image/jpeg,image/png,image/webp',
  video: 'video/mp4,video/webm,video/quicktime',
};

function Preview({ result, say }) {
  const ref = useRef(null);
  useEffect(() => {
    const video = ref.current;
    const url = URL.createObjectURL(result.blob);
    video.src = url;
    return () => {
      video.pause();
      URL.revokeObjectURL(url);
    };
  }, [result]);
  return <div className="space-y-2">
    <video controls playsInline ref={ref} className="max-h-80 w-full rounded-xl bg-black" />
    {result.swatches && <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-lg">
      {result.swatches.map((color, i) => <span className="flex-1" key={i} style={{ backgroundColor:color }} />)}
    </div>}
    <p>{result.seconds.toFixed(2)}s · {say(result.audio ? 'withAudio' : 'silent')}</p>
    <p className="tabular-nums">{result.width} × {result.height} · {say('fps', { rate: result.frameRate })}</p>
    {result.tool==='optical-flow' && <p>{say('filmInterpolated',{count:result.interpolationFrames})}</p>}
    {result.noPersonFrames>0 && <p>{say('filmMissing',{count:result.noPersonFrames})}</p>}
    <button className={primary} type="button" onClick={() => {
      const link = document.createElement('a');
      link.href = ref.current.src;
      link.download = 'Veyrnox.ai-film.mp4';
      link.click();
    }}>{say('save')}</button>
  </div>;
}

export default function WorkflowFinisher({ mode, say, initial = {}, target, sequence, tool, lockEndpoints = false }) {
  const [options,setOptions] = useState(()=>({
    ...(mode==='video' ? filmPreset(tool) : {}),
    continuation:'join', overlapFrames: 8,
    lockEndpoints, fadeFrames: 6, fitEndpoints: false, replaceAudio: false,
    transferLook: mode === 'restyle' && !!initial.soundtrack && !!initial.original, lookStrength: 65,
    seconds: 2, movement: 'in', transition: mode === 'extend' && initial.original && initial.next ? 'dissolve' : 'cut',
    height: videoSizes[target]?.[1] || 720, aspect: target==='4K' ? '16:9' : 'source',
    effect: mode === 'restyle' && !initial.original ? 'mono' : 'none', amount: 100, audio: true,
  }));
  const [files,setFiles] = useState(initial);
  const [revision,setRevision]=useState(0);
  const [allowed,setAllowed] = useState(false);
  const [result,setResult] = useState(null);
  const [progress,setProgress] = useState(null);
  const [error,setError] = useState('');
  const current = useRef(null);
  useEffect(() => () => current.current?.abort(), []);
  const busy = progress !== null;
  const single=mode==='video';
  const motion=single && Object.hasOwn(motionPass,options.tool);
  const hold=mode==='extend' && options.continuation==='hold';
  const reuse=mode==='extend' && options.continuation!=='join';
  const locked = mode === 'frames' && options.lockEndpoints;
  const transfer = mode === 'restyle' && options.transferLook;
  const replaceAudio = mode === 'restyle' && !transfer && options.audio && options.replaceAudio;
  const slots = sequence ? sequence.map((file,i)=>({id:'photo-'+i,kind:'image',file})) :
    slotsFor[mode].filter(([id])=>!reuse || id!=='next').map(([id,kind,optional]) => ({
      id, kind, optional: optional && !locked, file: files[id],
    }));
  if (replaceAudio) slots.push({ id: 'soundtrack', kind: 'video', file: files.soundtrack });
  if (transfer) {
    // An imported result normally supplies the picture and its input supplies
    // the sound. For colour transfer keep the input's picture and timing too.
    const fromDraft = !!initial.soundtrack;
    const sourceKey = fromDraft ? 'soundtrack' : 'original';
    const lookKey = fromDraft ? 'original' : 'look';
    slots[0] = { id:'original', fileKey:sourceKey, kind:'video', file:files[sourceKey] };
    slots.push({ id:'look', fileKey:lookKey, kind:'video', file:files[lookKey] });
  }
  const slotLabel = id => say(locked && id === 'middle' ? 'requiredMiddle' :
    mode === 'restyle' && id === 'original' ? 'pictureClip' : id);
  const ready = slots.every(slot => slot.file || slot.optional);
  const hasVideo = slots.some(s => s.kind === 'video' && (!s.optional || s.file));
  function reset() { setResult(null); setError(''); }
  function change(key,value) {
    reset();
    setOptions(prev => ({ ...prev, [key]: value }));
  }
  function choose(key) {
    const values = key==='seconds' && mode==='frames' ? [1/30,0.5,...choices.seconds] : choices[key];
    const label = say(({seconds:hold?'holdExtra':'hold', aspect:'shape', height:'export'})[key] || key);
    return <label className="block min-w-0">{label}
      <select className={field} value={options[key]} onChange={event => change(key,
        typeof options[key] === 'number' ? Number(event.target.value) : event.target.value)}>
        {values.map(item => <option key={item} value={item}>
          {locked && item==='source' ? say('matchMiddle') : item===1/30 ? say('singleFrame') : key === 'height' ? (item === 2160 && options.aspect === '16:9' ? '4K · 2160p' : item + 'p') :
            typeof item === 'number' || item.includes(':') ? item : say(item)}
        </option>)}
      </select>
    </label>;
  }
  async function finish() {
    if (current.current || !ready || !allowed) return;
    const job = new AbortController();
    current.current = job;
    reset();
    setProgress(0);
    try {
      const { finishMovie } = await import('../_lib/workflowAssembly.mjs');
      const output = await finishMovie(mode, slots, options, job.signal, setProgress);
      if (!job.signal.aborted) setResult(output);
    } catch (err) {
      if (!job.signal.aborted) setError(['invalid','limit','filmNoSubject','toolLimit','noSoundtrack'].includes(err.message) ? err.message : fallbackError);
    } finally {
      current.current = null;
      setProgress(null);
    }
  }
  const controls = Object.fromEntries(Object.keys(choices).map(key => [key, choose(key)]));
  return <section className="min-w-0 space-y-3 text-sm" data-testid="workflow-finisher">
    <h3 className="text-base font-bold">{say(mode)}</h3>
    <p>{say(mode+'Help')}</p>
    <p className="text-xs text-vx-fg-muted">{motion ? say('filmMotion',{seconds:processingLimit(options.tool)}) : say('localHint')}</p>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      {single && <FilmControls options={options} change={change} say={say} motion={motion} onSelect={key=>{
        reset();
        setOptions(prev=>({...prev,...filmPreset(key)}));
      }}/>}
      {mode==='extend' && <label className="block">{say('continuation')}
        <select className={field} value={options.continuation} onChange={event=>{setAllowed(false);change('continuation',event.target.value);}}>
          <option value="join">{say('joinClip')}</option>
          <option value="hold">{say('holdLast')}</option>
          <option value="loop">{say('repeatClip')}</option>
        </select>
      </label>}
      {mode==='frames' && <>
        <label className="flex gap-2"><input type="checkbox" checked={locked}
          onChange={event=>change('lockEndpoints',event.target.checked)}/>{say('lockEndpoints')}</label>
        {locked && <>
          <p className="text-xs text-vx-fg-muted">{say('lockNote')}</p>
          <label className="flex gap-2"><input type="checkbox" checked={options.fitEndpoints}
            onChange={event=>change('fitEndpoints',event.target.checked)}/>{say('fitEndpoints')}</label>
          <label className="block">{say('fadeFrames')} · {options.fadeFrames}
            <input type="range" className="block min-h-9 w-full accent-vx-accent" min={1} max={15} step={1}
              value={options.fadeFrames} onChange={event=>change('fadeFrames',Number(event.target.value))}/>
          </label>
        </>}
      </>}
      {mode==='restyle' && <>
        <label className="flex gap-2"><input type="checkbox" checked={transfer}
          onChange={event=>{setAllowed(false);change('transferLook',event.target.checked);}}/>{say('transferLook')}</label>
        {transfer && <>
          <p className="text-xs text-vx-fg-muted">{say('lookHelp')}</p>
          <label className="block">{say('lookStrength')} · {options.lookStrength}%
            <input type="range" className="block min-h-10 w-full accent-vx-accent" min={1} max={100}
              value={options.lookStrength} onChange={event=>change('lookStrength',Number(event.target.value))}/>
          </label>
        </>}
      </>}
      {mode==='restyle' && !transfer && options.audio && <>
        <label className="flex gap-2"><input type="checkbox" checked={replaceAudio}
          onChange={event=>{setAllowed(false);change('replaceAudio',event.target.checked);}}/>{say('replaceAudio')}</label>
        {replaceAudio && <p className="text-xs text-vx-fg-muted">{say('soundtrackNote')}</p>}
      </>}
      {!sequence && slots.map(({ id, fileKey = id, kind, file }) => <div key={id}>
        {file && <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 break-all text-xs font-semibold">{[slotLabel(id),file.name?.trim()].filter(Boolean).join(' · ')}</span>
          <button type="button" className={button} onClick={()=>{
            reset(); setAllowed(false); setFiles({ ...files, [fileKey]:undefined });
          }}>{say('removeFile')}</button>
        </div>}
        <label className="block">{file ? say('replaceFile') : slotLabel(id)}
        <input type="file" accept={inputs[kind]} className={field} onChange={event => {
          reset();
          setAllowed(false);
          const picked = event.target.files?.[0];
          if (picked) {setRevision(n=>n+1);setFiles({ ...files, [fileKey]: picked });}
          event.target.value = '';
        }}/>
        </label>
      </div>)}
      {sequence && <ol className="list-inside list-decimal break-all">
        {slots.map((slot,index)=><li key={slot.id}>{slot.file.name?.trim() || say('intermediate',{number:index+1})}</li>)}
      </ol>}
      {!motion && <>
      {single && <>
        {files.original && <FilmCheck key={revision} file={files.original} options={options} say={say}/>}
        <FilmPicture key={'picture-'+options.tool} value={options.picture} onChange={v=>change('picture',v)} say={say}
          expanded={['enhance','animation','denoise','relight'].includes(options.tool)}/>
        <FilmRepair key={'repair-'+options.tool} value={options.repair} onChange={v=>change('repair',v)} say={say}
          expanded={['subtitles','erase'].includes(options.tool)}/>
      </>}
      {hold && <p>{say('silentTail')}</p>}
      {!locked && !replaceAudio && !transfer && slots.length > 1 && controls.transition}
      {mode === 'extend' && !reuse && options.transition !== 'cut' && <>
        <label className="block">{say('overlapFrames')} · {options.overlapFrames}
          <input type="range" className="block min-h-10 w-full accent-vx-accent" min={2} max={30}
            value={options.overlapFrames} onChange={event=>change('overlapFrames',Number(event.target.value))}/>
        </label>
        <p className="text-xs text-vx-fg-muted">{say('overlapHelp')}</p>
      </>}
      {(mode === 'animate' || sequence) && controls.movement}
      {!locked && (hold || slots.some(s => s.kind === 'image')) && controls.seconds}
      {hasVideo && <>
        {!transfer && controls.effect}
        {!transfer && options.effect !== 'none' && <label className="block">{say('amount')} · {options.amount}%
          <input className="block min-h-10 w-full accent-vx-accent" type="range" min={1} max={100}
            value={options.amount} onChange={event => change('amount',Number(event.target.value))}/>
        </label>}
        <label className="flex gap-2"><input type="checkbox" checked={options.audio}
          onChange={event => {
            if (mode === 'restyle' && options.replaceAudio) setAllowed(false);
            change('audio',event.target.checked);
          }}/>{say('audio')}</label>
      </>}
      <div className="grid gap-2 sm:grid-cols-2">
        {controls.aspect}
        {controls.height}
      </div>
      <p className="text-xs text-vx-fg-muted">{say('resize')}</p>
      </>}
      <label className="flex items-start gap-2"><input type="checkbox" checked={allowed}
        onChange={event => setAllowed(event.target.checked)}/>{say('rights')}</label>
    </fieldset>
    {busy ? <>
      <p role="status">{say('building')} · {progress}%</p>
      <button type="button" className={button} onClick={() => current.current?.abort()}>{say('stop')}</button>
    </> : <button type="button" className={primary} disabled={!ready || !allowed} onClick={finish}>{say('render')}</button>}
    {error && <p role="alert" className="text-vx-warn">{say(error)}</p>}
    {result && <Preview result={result} say={say} />}
  </section>;
}
