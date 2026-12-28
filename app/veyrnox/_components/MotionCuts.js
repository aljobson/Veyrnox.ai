'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { highlightLabels } from '../../../lib/i18n/messages/motion/highlightLabels.mjs';
import { recordingRange, visualPicks, scanRecording, exportHighlight } from '../_lib/recordingHighlights.mjs';
import { importCaptions } from '../_lib/motionCaptions.mjs';
import { canAppendMoment, exportReel, planReel, reelSrt } from '../_lib/highlightReel.mjs';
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
      <RecordingHighlights say={say}/>
    </fieldset>
  </details>;
}

function RecordingHighlights({say}) {
  const {t} = useI18n();
  const label = key => tOr(t, 'app.motion.recording.' + key, highlightLabels[key]);
  const [moments, setMoments] = useState([]);
  const [recording, setRecording] = useState(null);
  const [length, setLength] = useState(15);
  const [start, setStart] = useState(0);
  const [portrait, setPortrait] = useState(false);
  const [activity, setActivity] = useState('');
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState('');
  const [cues, setCues] = useState([]);
  const [query, setQuery] = useState('');
  const preview = useRef(null);
  const task = useRef(null);
  const trim = recording && recordingRange(recording.duration, length, start);
  const reel = recording && moments.length ? planReel(recording.duration, moments, cues) : null;
  const choices = useMemo(() => recording ? visualPicks(recording, length) : [], [recording, length]);

  useEffect(() => () => task.current?.abort(), []);
  useEffect(() => {
    if (!recording) return;
    const video = preview.current;
    const url = URL.createObjectURL(recording.file);
    video.src = url;
    return () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
  }, [recording]);

  function stop() {
    task.current?.abort();
    task.current = null;
    setActivity('');
  }
  function choose(value) {
    setStart(value);
    preview.current.pause();
    preview.current.currentTime = value;
  }
  async function run(kind, file) {
    if (task.current) return;
    const ctrl = new AbortController();
    task.current = ctrl;
    const { signal } = ctrl;
    setActivity(kind === 'reel' ? 'saving' : kind);
    setPercent(0);
    setError('');
    const progress = n => { if (!signal.aborted) setPercent(Math.round(n * 100)); };
    try {
      if (kind === 'scanning') {
        const source = await scanRecording(file, signal, progress);
        signal.throwIfAborted();
        setMoments([]);
        setRecording(source);
        setStart(0);
        setCues([]);
        setQuery('');
      } else if (kind === 'captions') {
        if (file.size > 200000) throw Error('size');
        const raw = await file.text();
        signal.throwIfAborted();
        if (!raw.includes('-->')) throw Error('timing');
        setCues(importCaptions(raw, recording.duration));
        setQuery('');
      } else if (kind === 'reel') {
        const blob = await exportReel(recording, moments, portrait, signal, progress);
        signal.throwIfAborted();
        downloadMotion(blob, 'veyrnox-highlights.mp4');
      } else {
        const blob = await exportHighlight(recording, trim, portrait, signal, progress);
        signal.throwIfAborted();
        downloadMotion(blob, 'highlight-' + trim.from.toFixed(2) + '.mp4');
      }
    } catch {
      if (!signal.aborted) setError(kind === 'captions' ? 'captionError' : (kind === 'saving' || kind === 'reel') ? 'exportError' : 'error');
    } finally {
      if (task.current === ctrl) {
        task.current = null;
        setActivity('');
      }
    }
  }
  function pick(kind, accept, title) {
    return <label className={button+' inline-flex cursor-pointer items-center focus-within:border-vx-accent'}>
      {label(title)}
      <input className="sr-only" type="file" accept={accept} onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) run(kind, file);
      }}/>
    </label>;
  }
  return <section className="space-y-3 border-t border-vx-border pt-3" aria-label={label('title')}>
    <strong>{label('title')}</strong>
    <p className="text-xs text-vx-fg-muted">{label('help')}</p>
    {activity && <div className="flex items-center justify-between gap-2">
      <span role="status">{label(activity)} · {percent}%</span>
      <button type="button" className={button} onClick={stop}>{label('stop')}</button>
    </div>}
    {error && <p role="alert">{label(error)}</p>}
    <fieldset disabled={!!activity} className="min-w-0 space-y-3">
      {!recording ? <>
        {pick('scanning','video/mp4,video/webm,video/quicktime','choose')}
        <p className="text-xs text-vx-fg-muted">{label('types')}</p>
      </> : <>
        <video ref={preview} controls playsInline muted aria-label={label('source')}
          className="max-h-60 w-full rounded-lg bg-black object-contain"
          onLoadedMetadata={e => {e.currentTarget.currentTime = trim.from;}}
          onTimeUpdate={e => {
            const video = e.currentTarget;
            if (video.currentTime >= trim.to && !video.paused) video.pause();
          }}/>
        <label className="block">{label('length')}
          <select className={field} value={length} onChange={e => {
            const seconds = Number(e.target.value);
            setLength(seconds);
            choose(recordingRange(recording.duration, seconds, trim.from).from);
          }}>
            {clipLengths.map(n => <option key={n} value={n}>{n} s</option>)}
          </select>
        </label>
        <p className="font-semibold">{label('visual')}</p>
        {choices.map(item => <button type="button" className={button+' w-full tabular-nums'}
          key={item.from} aria-pressed={trim.from === item.from} onClick={() => choose(item.from)}>
          {item.from.toFixed(2)} – {item.to.toFixed(2)} s
        </button>)}
        {!choices.length && <p>{label('none')}</p>}
        {cues.length ? <>
          <label className="block">{label('words')}
            <input type="search" className={field} value={query} placeholder={say('cutFind')}
              maxLength={80} onChange={e => setQuery(e.target.value)}/>
          </label>
          {highlights(cues, length, query).map(item => <button type="button" key={item.from}
            className={button+' w-full break-words text-left'}
            onClick={() => choose(recordingRange(recording.duration, length, item.from).from)}>
            {item.from.toFixed(2)} s · {item.text}
          </button>)}
          <button type="button" className={button} onClick={() => setCues([])}>{label('removeCaptions')}</button>
        </> : <>
          {pick('captions','.vtt,.srt','captions')}
          <p className="text-xs text-vx-fg-muted">{label('captionsHelp')}</p>
        </>}
        <label className="block">{label('start')} · {trim.from.toFixed(2)} – {trim.to.toFixed(2)} s
          <input className="block w-full accent-vx-accent" type="range" step="0.01"
            min={0} max={Math.max(0,recording.duration-length)} value={trim.from}
            onChange={e => choose(Number(e.target.value))}/>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={portrait} onChange={e => setPortrait(e.target.checked)}/>
          {label('portrait')}
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => {
            choose(trim.from);
            preview.current.play().catch(() => setError('error'));
          }}>{label('watch')}</button>
          <button type="button" className={button} onClick={() => run('saving')}>{label('save')}</button>
          {!!clippedCues(cues,trim).length && <button type="button" className={button} onClick={() =>
            downloadMotion(new Blob([subtitlesSrt(clippedCues(cues,trim),trim.to-trim.from)],{type:'text/plain'}),'highlight.srt')
          }>{say('cutSubs')}</button>}
          <button type="button" className={button} onClick={() => {setError('');setCues([]);setMoments([]);setRecording(null);}}>{label('clear')}</button>
        </div>
        <div className="space-y-2 border-t border-vx-border pt-3">
          <button type="button" className={button}
            disabled={!canAppendMoment(recording.duration, moments, trim)}
            onClick={() => setMoments([...moments, trim])}>{label('addMoment')}</button>
          <p className="text-xs text-vx-fg-muted">{label('reelHelp')}</p>
          {reel && <>
            <ol aria-label={label('reel')} className="space-y-2">
              {moments.map((moment, index) => <li key={moment.from + '-' + moment.to}
                className="flex items-center gap-2 flex-wrap tabular-nums">
                <span>{index+1}. {moment.from.toFixed(2)} – {moment.to.toFixed(2)} s</span>
                {index > 0 && <button type="button" className={button}
                  aria-label={label('earlier') + ' · ' + (index+1)}
                  onClick={() => {
                    const next = moments.slice();
                    next.splice(index-1, 0, ...next.splice(index, 1));
                    setMoments(next);
                  }}>{label('earlier')}</button>}
                <button type="button" className={button} aria-label={label('removeMoment') + ' · ' + (index+1)}
                  onClick={() => setMoments(moments.filter((_, i) => i !== index))}>{label('removeMoment')}</button>
              </li>)}
            </ol>
            {moments.length > 1 && <div className="flex flex-wrap gap-2">
              <button type="button" className={button} onClick={() => run('reel')}>
                {label('saveReel')} · {reel.seconds.toFixed(2)} s
              </button>
              {!!reel.captions.length && <button type="button" className={button} onClick={() =>
                downloadMotion(new Blob([reelSrt(reel)],{type:'text/plain'}),'veyrnox-highlights.srt')
              }>{label('reelSrt')}</button>}
            </div>}
          </>}
        </div>
      </>}
    </fieldset>
  </section>;
}
