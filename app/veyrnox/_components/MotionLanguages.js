'use client';

import { useEffect, useRef, useState } from 'react';
import { translateCaptionCues } from '../_lib/editorTranslation.mjs';
import { subtitlesSrt, validateSubtitleCues } from '../_lib/subtitleTranscript.js';
import { downloadMotion } from '../_lib/motionExport.mjs';
import { button, field, primary } from './motionControls.js';

const languages = { en:'english', es:'spanish', fr:'french', de:'german', it:'italian', pt:'portuguese',
  ja:'japanese', ko:'korean', zh:'chinese', hi:'hindi', ar:'arabic' };

export default function MotionLanguages({ cues, duration, replace, say }) {
  const [source, setSource] = useState('en');
  const [target, setTarget] = useState('es');
  const [result, setResult] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(false);
  const task = useRef(null);
  useEffect(()=>()=>task.current?.abort(),[]);
  const busy = progress !== null;
  const current = result && result.original === cues && result.source === source && result.target === target;
  const options = Object.entries(languages).map(([id,key])=><option key={id} value={id}>{say(key)}</option>);
  async function translate() {
    if (task.current || source===target) return;
    const controller = new AbortController();
    task.current = controller;
    const signal = controller.signal;
    setError(false); setProgress(0); setResult(null);
    try {
      const translated = await translateCaptionCues(cues.map(cue=>({
        start:Math.round(cue.start*30), len:Math.max(1,Math.round((cue.end-cue.start)*30)), text:cue.text,
      })), {sourceLanguage:source, targetLanguage:target, signal,
        onProgress:({fraction})=>{ if (!signal.aborted) setProgress(fraction); }});
      signal.throwIfAborted();
      // Keep the original sub-frame boundaries, including millisecond subtitle imports.
      const next = cues.map((cue,i)=>({...cue,text:translated[i].text}));
      if (!validateSubtitleCues(next,duration).ok) throw Error('length');
      setResult({original:cues, source, target, next});
    } catch {
      if (!signal.aborted) setError(true);
    } finally { task.current=null; setProgress(null); }
  }
  return <details className="rounded-xl border border-vx-border p-3">
    <summary className="cursor-pointer font-semibold">{say('translateCues')}</summary>
    <p className="my-2 text-xs text-vx-fg-muted">{say('translateHelp')}</p>
    <fieldset disabled={busy} className="grid min-w-0 grid-cols-2 gap-2">
      <label className="min-w-0">{say('translateFrom')}<select className={field} value={source} onChange={e=>setSource(e.target.value)}>{options}</select></label>
      <label className="min-w-0">{say('translateTo')}<select className={field} value={target} onChange={e=>setTarget(e.target.value)}>{options}</select></label>
      <button className={button+' col-span-2'} type="button" disabled={source===target} onClick={translate}>{say('translateReview')}</button>
    </fieldset>
    {busy && <div><progress max={1} value={progress}/><button className={button} type="button" onClick={()=>task.current?.abort()}>{say('cancelTranslation')}</button></div>}
    {error && <p role="alert">{say('translateProblem')}</p>}
    {result && !current && <p role="status">{say('translateChanged')}</p>}
    {current && <div className="mt-2 space-y-2">
      <div className="max-h-56 space-y-2 overflow-y-auto">{result.next.map((cue,i)=><div key={i} className="break-words">
        <p className="text-vx-fg-muted" dir="auto">{cues[i].text}</p><p lang={target} dir="auto">{cue.text}</p>
      </div>)}</div>
      <button type="button" className={button} onClick={()=>downloadMotion(new Blob([subtitlesSrt(result.next,duration)],{type:'text/plain'}),'captions-'+target+'.srt')}>{say('translatedFile')}</button>
      <button type="button" className={primary} onClick={()=>{replace(result.next);setResult(null);setSource(target);setTarget(source);}}>{say('translatedApply')}</button>
    </div>}
  </details>;
}
