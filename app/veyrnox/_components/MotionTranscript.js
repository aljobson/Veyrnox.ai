'use client';

import MotionLanguages from './MotionLanguages.js';
import MotionSpeech from './MotionSpeech.js';
import { useState } from 'react';
import { importCaptions, splitCaption } from '../_lib/motionCaptions.mjs';
import { subtitlesSrt, subtitlesVtt, validateSubtitleCues } from '../_lib/subtitleTranscript.js';
import { downloadMotion } from '../_lib/motionExport.mjs';

const timeFields = ['start', 'end'];
const formats = ['srt', 'vtt'];
const field = 'w-full min-w-0 rounded-lg border border-vx-border bg-vx-base p-2';
const button = 'min-h-11 rounded-xl border border-vx-border px-3 hover:border-vx-accent disabled:opacity-50';

export default function MotionTranscript({ clip, track, apply, project, patch, seek, say }) {
  const [script, setScript] = useState('');
  const [error, setError] = useState(false);
  const duration = project.seconds * project.scenes.length;
  const cues = project.cues || [];
  const check = validateSubtitleCues(cues, duration);
  const replace = next => { setError(false); patch({ cues: next, words: undefined, wordMode:false }); };
  const edit = (i, change) => replace(cues.map((cue,j) => i === j ? { ...cue, ...change } : cue));
  const splice = (i, n, ...changes) => {
    const result = [...cues];
    result.splice(i,n,...changes);
    replace(result);
  };
  function load(value) {
    try { replace(importCaptions(value, duration)); }
    catch { setError(true); }
  }
  return <div className="space-y-3">
    <MotionSpeech project={project} clip={clip} track={track} apply={apply} say={say} />
    {!!project.words?.length && <label className="block"><input type="checkbox" checked={!!project.wordMode} onChange={e=>patch({ wordMode:e.target.checked })}/> {say('oneWord')}</label>}
    <label className="block">{say('script')}
      <textarea className={field} rows={3} maxLength={50000} value={script} onChange={e => setScript(e.target.value)} />
    </label>
    <p className="text-xs text-vx-fg-muted">{say('timing')}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={!script.trim()} onClick={() => load(script)}>{say('time')}</button>
      <label className={button + ' flex cursor-pointer items-center focus-within:border-vx-accent'}>{say('subFile')}
        <input className="sr-only" type="file" accept=".vtt,.srt,.txt" onChange={async e => {
          const file = e.target.files?.[0]; e.target.value = '';
          if (!file) return;
          try { load(file.size <= 200000 ? await file.text() : ''); } catch { setError(true); }
        }} />
      </label>
      <button type="button" className={button} disabled={cues.length >= 80 || Number(cues.at(-1)?.end) >= duration}
        onClick={() => {
          const start = Number(cues.at(-1)?.end || 0);
          splice(cues.length, 0, { start, end: Math.min(duration, start+2), text:'' });
        }}>{say('cue')}</button>
    </div>
    {error && <p role="alert">{say('invalidTranscript')}</p>}
    {cues.length > 0 && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={project.burn !== false} onChange={e => patch({ burn: e.target.checked })} />{say('burn')}</label>}
    {check.ok && <>
      <MotionLanguages cues={cues} duration={duration} replace={replace} say={say}/>
      {project.burn !== false && <div className="space-y-2">
        <label className="flex items-center gap-2">{say('bandPosition')}
          <input type="range" min="0" max="81" value={project.captionTop ?? 22} onChange={e=>patch({captionTop:Number(e.target.value)})}/>
        </label>
        <label className="block"><input type="checkbox" checked={!!project.coverBand} onChange={e=>patch({coverBand:e.target.checked})}/> {say('coverBand')}</label>
        {project.coverBand && <p className="text-xs text-vx-fg-muted">{say('coverHelp')}</p>}
      </div>}
    </>}
    <div className="max-h-80 space-y-2 overflow-auto">
      {cues.map((cue,i) => <div key={i} className="space-y-2 rounded-xl border border-vx-border p-3">
        <div className="flex items-end gap-2">{timeFields.map(key => <label key={key} className="min-w-0">{key === 'start' ? say('startTime') : say('endTime')}
          <input type="number" className={field} min="0" max={duration} step="0.001" value={cue[key]} onChange={e => edit(i,{ [key]: e.target.value })} />
        </label>)}
          <button type="button" className={button} disabled={!check.ok} onClick={() => seek(Number(cue.start))}>{say('seekCue')}</button>
        </div>
        <textarea className={field} aria-label={say('cueText',{ count:i+1 })} value={cue.text} maxLength={500} onChange={e=>edit(i,{text:e.target.value})}/>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={!check.ok || cues.length >= 80 || !/\S\s+\S/.test(cue.text) || cue.end-cue.start < .002} onClick={()=>splice(i,1,...splitCaption(cue))}>{say('split')}</button>
          <button type="button" className={button} disabled={!cues[i+1] || cue.text.length+cues[i+1].text.length >= 500} onClick={()=>splice(i,2,{ ...cue,end:cues[i+1].end,text:cue.text+' '+cues[i+1].text })}>{say('merge')}</button>
          <button type="button" className={button} onClick={()=>splice(i,1)}>{say('deleteCue')}</button>
        </div>
      </div>)}
    </div>
    {cues.length > 0 && !check.ok && <p role="alert">{check.errors[0]}</p>}
    {check.ok && <div className="flex gap-2">{formats.map(ext => <button key={ext} className={button} type="button" onClick={() => downloadMotion(new Blob([(ext === 'srt' ? subtitlesSrt : subtitlesVtt)(cues,duration)],{type:'text/plain'}),project.template+'.'+ext)}>{ext.toUpperCase()}</button>)}</div>}
  </div>;
}
