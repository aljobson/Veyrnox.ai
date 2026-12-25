'use client';

import { useEffect, useRef, useState } from 'react';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { sourceList, setSlotSources } from '../../../../lib/generationSourceSlots.mjs';
import { workflows, workflowOffers, workflowQuote } from '../../_lib/createWorkflows.js';
import { templateImageFileError } from '../../_lib/templateMediaHandoff.js';
import { button, field } from '../../_components/motionControls.js';

const copy = {
  remix: 'Remix style', painting: 'Painted paper', anime: 'Anime', dance: 'Dance studio', neon: 'Neon streets',
  paintingPrompt: 'Turn the three views into overlapping painted paper cutouts. Keep the action in order and use soft moving shadows between layers.',
  animePrompt: 'Use the three reference views in sequence. Draw the scene as original cel animation with crisp ink lines and warm afternoon light.',
  dancePrompt: 'Follow the poses in these three views in order. Keep the performer in a full-body shot on a mirrored dance floor with low side lighting.',
  neonPrompt: 'Follow the three views in sequence as a continuous tracking shot through a rainy street at night. Reflect amber and blue light on wet stone.',
  basic: 'Lowest credits', pro: 'Pro', fast: 'Fast', standard: 'Standard', quick: 'Model shortcuts',
  title: 'Veyrnox.ai workflows',
  animate: 'Animate a photo', reference: 'Reference photos to video', frames: 'Start and end photos',
  extend: 'Continue a clip', restyle: 'Restyle a clip', video: 'Text to video', film: 'Cinema video',
  image: 'Text to image', edit: 'Edit a photo', still: 'Cinema still', sound: 'Sound effects',
  animateHint: 'Add a photo in Create and describe how the subject should move.',
  referenceHint: 'Add your reference photos in Create. Describe what to keep from each one.',
  framesHint: 'This model uses two ordered references. The first and last frames may differ from the photos.',
  nativeHint: 'The model accepts separate start and end frames.',
  extendHint: 'Extract the last frame on this device. Generate a separate continuation and join the clips in the editor.',
  restyleHint: 'Use the first, middle and last frames as visual references. The new video can vary in timing and motion. The original audio stays on this device.',
  videoHint: 'Describe your scene, action and camera movement.',
  filmHint: 'Start a video with camera, lens, focal length and aperture directions enabled.',
  imageHint: 'Describe the subject, setting and light for a new image.',
  editHint: 'Add a photo in Create. Describe the change and which details to keep.',
  stillHint: 'Compose a still with cinema camera and lens directions enabled.',
  soundHint: 'Describe a sound and its environment. Choose whether it should loop.',
  noModel: 'No compatible model is available right now.',
  select: 'Choose a workflow', model: 'Model', resolution: 'Model resolution', duration: 'Clip length',
  addClip: 'Choose a local video', first: 'Start photo', last: 'End photo', loop: 'Seamless loop',
  reading: 'Reading frames on this device…', failed: 'Could not read this file. Try another.',
  clear: 'Remove existing files in Create before adding new frames.',
  rights: 'I have permission to use these images and share them for generation.',
  apply: 'Use settings', note: 'per result before allowances. Review the total on Generate.',
  prepared: 'Settings applied. Review your prompt and files below.',
  framesPrompt: 'Begin with the composition of the first photo. Move smoothly toward the second photo and hold its composition at the end.',
  extendPrompt: 'Continue from this exact frame in one continuous shot. Preserve the subject, camera direction, lighting and surroundings.',
  soundPrompt: 'One short gust of wind through dry leaves, close and detailed, fading to silence.',
  editPrompt: 'Replace the background with a warm grey studio wall. Preserve the subject and its natural shadows.',
  example: 'Add example direction', promptHint: 'Your existing prompt will be kept.',
};

function Preview({ file }) {
  const ref = useRef(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={ref} alt="" className="h-20 min-w-0 flex-1 rounded-lg bg-vx-base object-contain" />;
}

function Settings({ state, mode, apply, say }) {
  const flow = workflows[mode];
  const offers = workflowOffers(state.models, mode);
  const [choice, setChoice] = useState('');
  const [duration, setDuration] = useState(null);
  const [tier, setTier] = useState('');
  const [files, setFiles] = useState([]);
  const [status, setStatus] = useState('');
  const [consent, setConsent] = useState(false);
  const [loop, setLoop] = useState(false);
  const [example, setExample] = useState(false);
  const [style, setStyle] = useState('painting');
  const exampleKey = (mode === 'restyle' ? style : mode) + 'Prompt';
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  const offer = offers.find(item => item.model.id === choice) || offers[0];
  if (!offer) return <p role="status">{say('noModel')}</p>;
  const { model, durations, end } = offer;
  const quote = workflowQuote(offer, duration, tier);
  const tiers = model.resolutionTiers?.options || [];
  // Shortcuts only switch to real offers. Never infer speed or quality from the price.
  const shortcuts = {
    basic: offers.reduce((best, item) => item.price < best.price ? item : best),
    fast: offers.find(item => /\b(fast|flash)\b/i.test(item.model.name)),
    standard: offers.find(item => /\bstandard\b/i.test(item.model.name)),
    pro: offers.find(item => /\bpro\b/i.test(item.model.name)),
  };
  function selectModel(id) {
    setChoice(id);
    setDuration(null);
    setTier('');
  }
  const sampled = !!flow.samples;
  const needsFiles = sampled || mode === 'frames';
  const occupied = needsFiles && Object.values(state.sources).some(value => sourceList(value).length);
  const complete = files.filter(Boolean).length === flow.images;
  const hint = say(end ? 'nativeHint' : mode + 'Hint');
  const hasPrompt = !!state.typed?.trim();
  async function read(file, index) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setConsent(false);
    setStatus('');
    if (sampled) setFiles([]);
    else setFiles(previous => Object.assign([...previous], { [index]: null }));
    if (!file) return;
    try {
      if (sampled) {
        setStatus('reading');
        const { sampleClip } = await import('../../_lib/motionPlayback.mjs');
        const frames = await sampleClip(file, flow.samples, controller.signal);
        if (controller.signal.aborted) return;
        setFiles(frames);
      } else {
        if (templateImageFileError(file) || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('format');
        setFiles(previous => Object.assign([...previous], { [index]: file }));
      }
      setStatus('');
    } catch {
      if (!controller.signal.aborted) setStatus('failed');
    }
  }
  function prepare() {
    state.pickGoal(model.kind);
    state.chooseModel(model.id);
    state.setResolution(quote.tier?.id || '');
    if (quote.seconds) state.setDuration(quote.seconds + 's');
    state.setCinemaOn(!!flow.cinema);
    if (model.takesLoop) state.setLoop(loop);
    if (example && !hasPrompt) state.setPrompt(say(exampleKey));
    if (needsFiles) {
      const sources = files.map(file => ({ file, previewUrl: URL.createObjectURL(file) }));
      state.draftRecovery.sourceEdited();
      state.setSources(end ? { image: sources[0], endImage: sources[1] } : setSlotSources({}, 'image', sources));
      state.setConsent(consent);
    }
    apply();
  }
  return <div className="space-y-3">
    <p className="text-vx-fg-body">{hint}</p>
    {offers.length > 1 && <div className="flex flex-wrap gap-2" role="group" aria-label={say('quick')}>
      {Object.entries(shortcuts).map(([key, item]) => item && <button type="button" key={key}
        className={button + ' aria-pressed:border-vx-accent aria-pressed:text-vx-accent'}
        aria-pressed={item.model.id === model.id} onClick={() => selectModel(item.model.id)}>{say(key)}</button>)}
    </div>}
    <label className="block">{say('model')}
      <select className={field} value={model.id} onChange={event => selectModel(event.target.value)}>
        {offers.map(item => <option key={item.model.id} value={item.model.id}>{item.model.name}</option>)}
      </select>
    </label>
    {quote.length && <label className="block">{say('duration')} · <strong>{quote.length}</strong>
      {durations.length > 1 && <input className="block min-h-9 w-full accent-vx-accent" type="range"
        min="0" max={durations.length - 1} step="1" value={durations.indexOf(quote.seconds)}
        aria-valuetext={quote.length} onChange={event => setDuration(durations[Number(event.target.value)])} />}
    </label>}
    {tiers.length > 1 ? <label className="block">{say('resolution')}
      <select className={field} value={quote.tier?.id} onChange={event => setTier(event.target.value)}>
        {tiers.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}
      </select>
    </label> : quote.resolution && <p>{say('resolution')} · {quote.resolution}</p>}
    {model.takesLoop && <label className="flex gap-2"><input type="checkbox" checked={loop}
      onChange={event => setLoop(event.target.checked)} />{say('loop')}</label>}
    {needsFiles && (occupied ? <p role="alert">{say('clear')}</p> : <>
      {(sampled ? ['addClip'] : ['first', 'last']).map((key, index) => <label key={key} className="block">
        {say(key)}<input type="file" className={field} accept={sampled ? 'video/mp4,video/webm,video/quicktime' : 'image/jpeg,image/png,image/webp'}
          onChange={event => read(event.target.files?.[0], index)} />
      </label>)}
      {status && <p role="status">{say(status)}</p>}
      <div className="flex gap-2">{files.map((file, index) => file && <Preview key={index} file={file} />)}</div>
      {complete && <label className="flex items-start gap-2"><input type="checkbox" checked={consent}
        onChange={event => setConsent(event.target.checked)} />{say('rights')}</label>}
    </>)}
    {mode === 'restyle' && !hasPrompt && <label className="block">{say('remix')}
      <select className={field} value={style} onChange={event => { setStyle(event.target.value); setExample(true); }}>
        {['painting','anime','dance','neon'].map(key => <option key={key} value={key}>{say(key)}</option>)}
      </select>
    </label>}
    {hasPrompt ? <p>{say('promptHint')}</p> : copy[exampleKey] && <label className="flex items-start gap-2">
      <input type="checkbox" checked={example} onChange={event => setExample(event.target.checked)} />
      <span>{say('example')}<span className="mt-1 block text-xs text-vx-fg-body">{say(exampleKey)}</span></span>
    </label>}
    <p className="text-sm text-vx-fg-body" aria-live="polite">
      <strong className="text-vx-fg">{state.creditLabel(quote.price)}</strong> {say('note')}
    </p>
    <button type="button" className={button + ' w-full text-vx-accent'} onClick={prepare}
      disabled={needsFiles && (occupied || !complete || !consent || !!status)}>
      {say('apply')}
    </button>
  </div>;
}

export function MotionSettingsPicker({ state }) {
  const [mode, setMode] = useState('video');
  const [open, setOpen] = useState(false);
  const [applied, setApplied] = useState(false);
  useEffect(() => {
    const key = new URLSearchParams(window.location.search).get('workflow');
    if (!Object.hasOwn(workflows, key)) return;
    const frame = requestAnimationFrame(() => { setMode(key); setOpen(true); });
    return () => cancelAnimationFrame(frame);
  }, []);
  const say = key => tOr(state.t, 'app.workflow.' + key, copy[key]);
  if (!state.workflowReady) return null;
  return <section data-testid="create-workflow" className="min-w-0 space-y-3 text-sm">
    <button type="button" className={button + ' w-full text-vx-accent'} aria-expanded={open}
      onClick={() => { setApplied(false); setOpen(!open); }}>{say('title')} {open ? '−' : '+'}</button>
    {applied && <p role="status" className="text-vx-fg-body">{say('prepared')}</p>}
    {open && <div className="space-y-3 rounded-2xl border border-vx-border bg-vx-panel p-4">
      <label className="block font-bold">{say('select')}
        <select className={field} value={mode} onChange={event => setMode(event.target.value)}>
          {Object.keys(workflows).map(key => <option key={key} value={key}>{say(key)}</option>)}
        </select>
      </label>
      <Settings key={mode} mode={mode} state={state} say={say} apply={() => { setApplied(true); setOpen(false); }} />
    </div>}
  </section>;
}
