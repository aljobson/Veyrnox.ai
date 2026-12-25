'use client';

import { useEffect, useRef, useState } from 'react';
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
    <p>{result.seconds.toFixed(2)}s · {say(result.audio ? 'withAudio' : 'silent')}</p>
    <button className={primary} type="button" onClick={() => {
      const link = document.createElement('a');
      link.href = ref.current.src;
      link.download = 'Veyrnox.ai-film.mp4';
      link.click();
    }}>{say('save')}</button>
  </div>;
}

export default function WorkflowFinisher({ mode, say, initial = {}, target, sequence }) {
  const [options,setOptions] = useState({
    seconds: 2, movement: 'in', transition: 'cut', height: videoSizes[target]?.[1] || 720, aspect: target==='4K' ? '16:9' : 'source',
    effect: mode === 'restyle' ? 'mono' : 'none', amount: 100, audio: true,
  });
  const [files,setFiles] = useState(initial);
  const [allowed,setAllowed] = useState(false);
  const [result,setResult] = useState(null);
  const [progress,setProgress] = useState(null);
  const [error,setError] = useState('');
  const current = useRef(null);
  useEffect(() => () => current.current?.abort(), []);
  const busy = progress !== null;
  const slots = sequence ? sequence.map((file,i)=>({id:'photo-'+i,kind:'image',file})) : slotsFor[mode].map(([id,kind,optional]) => ({ id, kind, optional, file: files[id] }));
  const ready = slots.every(slot => slot.file || slot.optional);
  const hasVideo = slots.some(s => s.kind === 'video' && (!s.optional || s.file));
  function reset() { setResult(null); setError(''); }
  function change(key,value) {
    reset();
    setOptions(prev => ({ ...prev, [key]: value }));
  }
  function choose(key) {
    const values = choices[key];
    const label = say(({seconds:'hold', aspect:'shape', height:'export'})[key] || key);
    return <label className="block min-w-0">{label}
      <select className={field} value={options[key]} onChange={event => change(key,
        typeof options[key] === 'number' ? Number(event.target.value) : event.target.value)}>
        {values.map(item => <option key={item} value={item}>
          {key === 'height' ? (item === 2160 && options.aspect === '16:9' ? '4K · 2160p' : item + 'p') :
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
      if (!job.signal.aborted) setError(['invalid','limit'].includes(err.message) ? err.message : fallbackError);
    } finally {
      current.current = null;
      setProgress(null);
    }
  }
  const controls = Object.fromEntries(Object.keys(choices).map(key => [key, choose(key)]));
  return <section className="min-w-0 space-y-3 text-sm" data-testid="workflow-finisher">
    <h3 className="text-base font-bold">{say(mode)}</h3>
    <p>{say(mode+'Help')}</p>
    <p className="text-xs text-vx-fg-muted">{say('localHint')}</p>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      {!sequence && slots.map(({ id, kind, file }) => <div key={id}>
        {file && <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 break-all text-xs font-semibold">{say(id)} · {file.name}</span>
          <button type="button" className={button} onClick={()=>{
            reset(); setAllowed(false); setFiles({ ...files, [id]:undefined });
          }}>{say('removeFile')}</button>
        </div>}
        <label className="block">{file ? say('replaceFile') : say(id)}
        <input type="file" accept={inputs[kind]} className={field} onChange={event => {
          reset();
          setAllowed(false);
          const picked = event.target.files?.[0];
          if (picked) setFiles({ ...files, [id]: picked });
          event.target.value = '';
        }}/>
        </label>
      </div>)}
      {sequence && <ol className="list-inside list-decimal break-all">
        {slots.map(slot=><li key={slot.id}>{slot.file.name}</li>)}
      </ol>}
      {slots.length > 1 && controls.transition}
      {(mode === 'animate' || sequence) && controls.movement}
      {slots.some(s => s.kind === 'image') && controls.seconds}
      {hasVideo && <>
        {controls.effect}
        {options.effect !== 'none' && <label className="block">{say('amount')} · {options.amount}%
          <input className="block min-h-10 w-full accent-vx-accent" type="range" min={1} max={100}
            value={options.amount} onChange={event => change('amount',Number(event.target.value))}/>
        </label>}
        <label className="flex gap-2"><input type="checkbox" checked={options.audio}
          onChange={event => change('audio',event.target.checked)}/>{say('audio')}</label>
      </>}
      <div className="grid gap-2 sm:grid-cols-2">
        {controls.aspect}
        {controls.height}
      </div>
      <p className="text-xs text-vx-fg-muted">{say('resize')}</p>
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
