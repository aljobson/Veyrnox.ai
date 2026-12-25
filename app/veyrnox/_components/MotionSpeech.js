'use client';

import { useEffect, useRef, useState } from 'react';
import { button, field, primary } from './motionControls.js';
import { decodeVoice, recognizeVoice, speechEdit, wordChoices } from '../_lib/motionVoice.mjs';
import { localVideo } from '../_lib/motionPlayback.mjs';

const languages = ['english','spanish','french','german','italian','portuguese','japanese','korean','chinese','hindi','arabic'];
const layouts = ['off','left','right','full'];
const stages = { audio: 'decoding', model: 'modelLoading', recognition: 'recognizing' };

export default function MotionSpeech({ project, clip, track, apply, say }) {
  const [file, setFile] = useState(null);
  const [language, setLanguage] = useState('english');
  const [offset, setOffset] = useState('0');
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [shorten, setShorten] = useState(false);
  const [layout, setLayout] = useState('off');
  const [problem, setProblem] = useState('');
  const job = useRef(null);
  const duration = project.scenes.length * project.seconds;
  const isVideo = file?.type.startsWith('video/');
  const invalid = !file || !offset || !Number.isFinite(Number(offset)) || Number(offset) < 0;
  useEffect(() => () => job.current?.abort(), []);
  function select(next) {
    setFile(next); setResult(null); setProblem(''); setOffset('0'); setLayout('off');
  }
  async function run(transcribe) {
    if (invalid || job.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    job.current = controller;
    setProgress({ stage:'audio' }); setProblem(''); setResult(null);
    try {
      const decoded = await decodeVoice(file, Number(offset), duration, signal);
      const groups = transcribe ? await recognizeVoice(decoded.audio, decoded.length, {
        signal, language, onProgress: value => { if (!signal.aborted) setProgress(value); },
      }) : [];
      signal.throwIfAborted();
      setChosen(groups.map((_, index) => index));
      setShorten(false);
      setResult({ ...decoded, groups, duration });
    } catch (error) {
      if (!signal.aborted) setProblem(transcribe && !['audio','range','size'].includes(error.message) ? say('speechFail') : say('decodeFail'));
    } finally {
      if (job.current === controller) { job.current = null; setProgress(null); }
    }
  }
  function splitWords(skipFillers) {
    const { clips, selected } = wordChoices(result.groups, chosen, skipFillers);
    setResult({ ...result, groups:clips, phrases:result.groups, previous:chosen });
    setChosen(selected);
  }
  function restorePhrases() {
    const { phrases, previous, ...original } = result;
    setResult({ ...original, groups:phrases });
    setChosen(previous);
  }
  async function commit() {
    if (!result || job.current || result.duration !== duration) return;
    const controller = new AbortController();
    job.current = controller;
    setProgress({ stage:'audio' });
    let video;
    try {
      const edit = result.groups.length ? speechEdit(result.groups, chosen, shorten, result.length) :
        { spans: [{ start:0, end:result.length, from:0 }] };
      if (isVideo && layout !== 'off') video = await localVideo(file, controller.signal);
      controller.signal.throwIfAborted();
      apply({ audio:result.audio, name:file.name || say('sceneAudio'), offset:Number(offset), spans:edit.spans,
        volume:1, audible:true, video, layout, scale:0.28 },
        edit.cues ? { cues:edit.cues, words:edit.words, wordMode:false, burn:true } : {});
      setResult(null); setProblem('');
    } catch {
      video?.close();
      if (!controller.signal.aborted) setProblem(say('speechApplyFail'));
    } finally { job.current = null; setProgress(null); }
  }
  const change = update => apply({ ...track, ...update });
  return <section className="space-y-3 rounded-2xl border border-vx-border bg-vx-panel p-4">
    <h3 className="text-base font-bold">{say('automatic')}</h3>
    <p className="text-xs text-vx-fg-muted">{say('speechHelp',{duration})}</p>
    <fieldset disabled={!!progress} className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2">
        <label className={button+' flex cursor-pointer items-center focus-within:border-vx-accent'}>{say('voiceFile')}
          <input className="sr-only" type="file" accept="audio/*,video/mp4,video/webm,video/quicktime" onChange={e=>{
            const next=e.target.files?.[0]; e.target.value=''; if(next) select(next);
          }} />
        </label>
        {clip && <button type="button" className={button} onClick={()=>select(clip)}>{say('sceneAudio')}</button>}
      </div>
      {file && <p className="break-words text-xs">{file.name || say('sceneAudio')}</p>}
      <div className="grid grid-cols-2 gap-3">
        <label>{say('spoken')}<select className={field} value={language} onChange={e=>{setLanguage(e.target.value);setResult(null);}}>
          {languages.map(key=><option key={key} value={key}>{say(key)}</option>)}
        </select></label>
        <label>{say('offset')}<input type="number" min="0" step="0.1" className={field} value={offset} onChange={e=>{setOffset(e.target.value);setResult(null);}} /></label>
      </div>
      {isVideo && <label className="block">{say('presenter')}<select className={field} value={layout} onChange={e=>setLayout(e.target.value)}>
        {layouts.map(key=><option key={key} value={key}>{say('layout'+key)}</option>)}
      </select></label>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={invalid} onClick={()=>run(true)}>{say('transcribe')}</button>
        <button type="button" className={button} disabled={invalid} onClick={()=>run(false)}>{say('audioOnly')}</button>
      </div>
      {result && <div className="space-y-2">
        <p>{say('reviewVoice',{seconds:result.length.toFixed(1)})}</p>
        {!!result.groups.length && <>
          <div className="flex flex-wrap gap-2">
            {result.phrases ?
              <button type="button" className={button} onClick={restorePhrases}>{say('backToPhrases')}</button> :
              result.groups.every(group=>group.words?.length) && <>
                <button type="button" className={button} onClick={()=>splitWords(false)}>{say('splitWords')}</button>
                {language==='english' && <button type="button" className={button} onClick={()=>splitWords(true)}>{say('skipFillers')}</button>}
              </>}
          </div>
          {result.phrases && <p className="text-xs text-vx-fg-muted">{say('wordHelp')}</p>}
          <div className="max-h-56 space-y-1 overflow-auto">
            {result.groups.map((cue,i)=><label key={i} className="flex gap-2 rounded-xl bg-vx-base p-2">
              <input type="checkbox" checked={chosen.includes(i)} onChange={e=>setChosen(e.target.checked?[...chosen,i]:chosen.filter(n=>n!==i))}/>
              <span className="text-vx-accent">{(cue.start/30).toFixed(1)}</span>{cue.text}
            </label>)}
          </div>
          <label className="block"><input type="checkbox" checked={shorten} onChange={e=>setShorten(e.target.checked)} /> {say('shorten')}</label>
          <p className="text-xs text-vx-fg-muted">{say('excerptHelp')}</p>
        </>}
        {duration!==result.duration && <p role="alert">{say('changedRange')}</p>}
        <button type="button" className={primary} disabled={duration!==result.duration || (!!result.groups.length && (!chosen.length || chosen.length>80))} onClick={commit}>
          {result.groups.length?say('applySpeech',{count:chosen.length}):say('applyVoice')}
        </button>
      </div>}
      {track && <div className="space-y-2 border-t border-vx-border pt-3">
        <p className="break-words font-semibold">{track.name}</p>
        <label className="block"><input type="checkbox" checked={track.audible} onChange={e=>change({ audible:e.target.checked })}/> {say('audible')}</label>
        <label className="flex items-center gap-3">{say('voiceVolume')}<input type="range" min="0" max="1" step=".05" value={track.volume} onChange={e=>change({volume:Number(e.target.value)})}/></label>
        <label className="block"><input type="checkbox" checked={!!track.focus} onChange={e=>change({focus:e.target.checked})}/> {say('spokenFilter')}</label>
        <label className="block">{say('audioGraphic')}
          <select className={field} value={track.visual || ''} onChange={e=>change({visual:e.target.value})}>
            <option value="">{say('audioNone')}</option>
            <option value="bars">{say('audioBars')}</option>
            <option value="ring">{say('audioRing')}</option>
          </select>
        </label>
        {track.video && <>
          <select className={field} aria-label={say('presenter')} value={track.layout} onChange={e=>change({layout:e.target.value})}>
            {layouts.map(key=><option key={key} value={key}>{say('layout'+key)}</option>)}
          </select>
          <label className="flex items-center gap-3">{say('heightOverlay')}<input type="range" min="0" max="1" step=".01" value={track.vertical??.5} onChange={e=>change({vertical:Number(e.target.value)})}/></label>
          <label className="flex items-center gap-3">{say('sizeOverlay')}<input type="range" min=".15" max=".48" step=".01" value={track.scale} onChange={e=>change({scale:Number(e.target.value)})}/></label>
        </>}
        <button className={button} type="button" onClick={()=>apply(null)}>{say('removeVoice')}</button>
      </div>}
    </fieldset>
    {progress && <div className="space-y-2"><p role="status">{say(stages[progress.stage])}</p>
      <progress className="w-full" max={1} value={progress.fraction ?? undefined}/>
      <button className={button} type="button" onClick={()=>job.current?.abort()}>{say('cancelVoice')}</button>
    </div>}
    {problem && <p role="alert">{problem}</p>}
  </section>;
}
