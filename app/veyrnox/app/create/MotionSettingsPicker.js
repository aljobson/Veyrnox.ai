'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { studioShortcuts } from '../../_lib/studioShortcuts.mjs';
import { modelAspectRatios } from '../../_lib/tokens.js';
import { IMAGE_COUNTS, imageCount, takesImageCount } from '../../_lib/imageBatch.js';
import { payableAfterSwitch, takesVideoCount, videoOutputs } from '../../_lib/createSwitchPrice.js';
import { finishingCopy } from '../../../../lib/i18n/messages/motion/finishing.mjs';
import { useEffect, useRef, useState } from 'react';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { sourceList, setSlotSources } from '../../../../lib/generationSourceSlots.mjs';
import { workflows, workflowOffers, workflowQuote } from '../../_lib/createWorkflows.js';
import { templateImageFileError } from '../../_lib/templateMediaHandoff.js';
import { button, field } from '../../_components/motionControls.js';

import { workflowCopy as copy } from '../../../../lib/i18n/messages/motion/workshop.mjs';
import { remixOptions, frameFields } from '../../_lib/createWorkflows.js';

const CreateDesk = dynamic(() => import('../../_components/CreateDesk'), { ssr:false });
const FinishGeneratedVideo = dynamic(() => import('../../_components/FinishGeneratedVideo'), { ssr:false });
const PhotoWorkbench = dynamic(() => import('../../_components/PhotoWorkbench'), { ssr: false });
const WorkflowFinisher = dynamic(() => import('../../_components/WorkflowFinisher'), { ssr: false });

function finishingMode(mode) {
  if (['image', 'edit', 'still'].includes(mode)) return 'photo';
  if (['animate', 'restyle', 'extend', 'frames', 'video'].includes(mode)) return mode;
  return mode === 'film' ? 'video' : '';
}

function Preview({ file }) {
  const ref = useRef(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={ref} alt="" className="h-20 min-w-0 flex-1 rounded-lg bg-vx-base object-contain" />;
}

function Settings({ state, mode, apply, say, label: tr, onExample }) {
  const flow = workflows[mode];
  const offers = workflowOffers(state.models, mode);
  const [count, setCount] = useState(flow.modality.endsWith('-video') ? 1 : state.count);
  const [aspect, setAspect] = useState(state.aspect);
  const [search, setSearch] = useState('');
  const [sizeFilter,setSizeFilter] = useState('');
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
  const originalClip = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  const offer = offers.find(item => item.model.id === choice) || offers[0];
  if (!offer) return <p role="status">{say('noModel')}</p>;
  const { model, durations, end } = offer;
  const quote = workflowQuote(offer, duration, tier);
  const ratios = modelAspectRatios(model);
  const ratio = ratios.includes(aspect) ? aspect : ratios[0];
  const video = takesVideoCount(model);
  const copies = video ? videoOutputs(model, count) : imageCount(model, count);
  const payable = payableAfterSwitch(model, { seconds: quote.seconds, resolution: quote.tier?.id,
    count: copies, videoCount: copies, freeMap: state.freeMap });
  const choices = offers.flatMap(item => {
    const options = item.model.resolutionTiers?.options;
    return (options?.length ? options : [null]).map(option => ({
      item, price:workflowQuote(item, null, option?.id),
    }));
  });
  const sizes = [...new Set(choices.map(row=>row.price.resolution).filter(Boolean))].sort();
  const matching = choices.filter(({ item,price }) => (!sizeFilter || sizeFilter === price.resolution)
    && item.model.name.toLowerCase().includes(search.trim().toLowerCase()));
  const tiers = model.resolutionTiers?.options || [];
  // Shortcuts only switch to real offers. Never infer speed or quality from the price.
  const shortcuts = {
    basic: offers.reduce((best, item) => item.price < best.price ? item : best),
    fast: offers.find(item => /\b(fast|flash)\b/i.test(item.model.name)),
    standard: offers.find(item => /\bstandard\b/i.test(item.model.name)),
    pro: offers.find(item => /\bpro\b/i.test(item.model.name)),
  };
  function selectModel(id) {
    if (video && id !== model.id) setCount(1);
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
        setStatus(say('reading'));
        const { sampleClip } = await import('../../_lib/motionPlayback.mjs');
        const frames = await sampleClip(file, flow.samples, controller.signal);
        if (controller.signal.aborted) return;
        originalClip.current = file;
        setFiles(frames);
      } else {
        if (templateImageFileError(file) || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('format');
        setFiles(previous => Object.assign([...previous], { [index]: file }));
      }
      setStatus('');
    } catch {
      if (!controller.signal.aborted) setStatus(say('failed'));
    }
  }
  function prepare() {
    state.pickGoal(model.kind);
    state.chooseModel(model.id);
    if (ratio) state.setAspect(ratio);
    if (takesImageCount(model)) state.setCount(copies);
    if (video) state.setVideoCount(copies, model.id);
    state.setResolution(quote.tier?.id || '');
    if (quote.seconds) state.setDuration(quote.seconds + 's');
    state.setCinemaOn(!!flow.cinema);
    if (model.takesLoop) state.setLoop(loop);
    if (example && !hasPrompt) onExample(say(exampleKey));
    if (needsFiles) {
      const sources = files.map(file => ({ file, previewUrl: URL.createObjectURL(file) }));
      state.draftRecovery.sourceEdited();
      state.setSources(end ? { image: sources[0], endImage: sources[1] } : setSlotSources({}, 'image', sources));
      state.setConsent(consent);
    }
    const seed = mode === 'frames' ? { first:files[0], last:files[1] }
      : mode === 'extend' ? { original:originalClip.current } : null;
    apply(seed ? { mode, modelId:model.id, files:seed } : null);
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
    {offers.length > 1 && <details className="rounded-xl border border-vx-field p-3">
      <summary className="cursor-pointer font-semibold">{tr('compare')} · {offers.length}</summary>
      <input className={field} type="search" aria-label={tr('find')} placeholder={tr('find')}
        value={search} onChange={e => setSearch(e.target.value)} />
      {sizes.length > 0 && <label className="mt-2 block">{tr('sizeFilter')}
        <select className={field} value={sizeFilter} onChange={event=>setSizeFilter(event.target.value)}>
          <option value="">{tr('allSizes')}</option>
          {sizes.map(size=><option key={size}>{size}</option>)}
        </select>
      </label>}
      <p className="my-2 text-xs text-vx-fg-muted">{tr('base')} · {tr('priceEach')}</p>
      {!matching.length && <p role="status">{tr('empty')}</p>}
      {matching.map(({ item,price:base }) => {
        return <button key={item.model.id+'-'+base.resolution} type="button" aria-pressed={item.model.id === model.id && base.resolution === quote.resolution}
          className="flex min-h-12 w-full flex-wrap items-center justify-between gap-1 border-t border-vx-border py-2 text-start hover:text-vx-accent aria-pressed:text-vx-accent"
          onClick={() => { selectModel(item.model.id); setTier(base.tier?.id || ''); }}>
          <span>{item.model.name}<span className="block text-xs">{[base.length,base.resolution].filter(Boolean).join(' · ')}</span></span>
          <strong>{state.creditLabel(base.price)}</strong>
        </button>;
      })}
    </details>}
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
    {!!ratios.length && <label className="block">{tr('ratios')}
      <select className={field} value={ratio} onChange={e => setAspect(e.target.value)}>
        {ratios.map(item => <option key={item}>{item}</option>)}
      </select>
    </label>}
    {(takesImageCount(model) || video) && <label className="block">{tr(video ? 'videos' : 'count')}
      <select className={field} value={copies} onChange={e => setCount(Number(e.target.value))}>
        {IMAGE_COUNTS.map(n => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>}
    {video && copies > 1 && <p className="text-xs text-vx-fg-muted">{tr('jobs')}</p>}
    {model.takesLoop && <label className="flex gap-2"><input type="checkbox" checked={loop}
      onChange={event => setLoop(event.target.checked)} />{say('loop')}</label>}
    {needsFiles && (occupied ? <p role="alert">{say('clear')}</p> : <>
      {(sampled ? frameFields.clip : frameFields.photos).map((key, index) => <label key={key} className="block">
        {say(key)}<input type="file" className={field} accept={sampled ? 'video/mp4,video/webm,video/quicktime' : 'image/jpeg,image/png,image/webp'}
          onChange={event => read(event.target.files?.[0], index)} />
      </label>)}
      {status && <p role="status">{status}</p>}
      <div className="flex gap-2">{files.map((file, index) => file && <Preview key={index} file={file} />)}</div>
      {complete && <label className="flex items-start gap-2"><input type="checkbox" checked={consent}
        onChange={event => setConsent(event.target.checked)} />{say('rights')}</label>}
    </>)}
    {mode === 'restyle' && !hasPrompt && <label className="block">{say('remix')}
      <select className={field} value={style} onChange={event => { setStyle(event.target.value); setExample(true); }}>
        {remixOptions.map(key => <option key={key} value={key}>{say(key)}</option>)}
      </select>
    </label>}
    {hasPrompt ? <p>{say('promptHint')}</p> : copy[exampleKey] && <label className="flex items-start gap-2">
      <input type="checkbox" checked={example} onChange={event => setExample(event.target.checked)} />
      <span>{say('example')}<span className="mt-1 block text-xs text-vx-fg-body">{say(exampleKey)}</span></span>
    </label>}
    <p className="text-sm text-vx-fg-body" aria-live="polite">
      <strong className="text-vx-fg">{state.creditLabel(quote.price)}</strong> {say('note')}
      <span className="mt-1 block text-vx-accent" data-testid="workflow-total">
        {tr('total')} · {state.creditLabel(payable)}
      </span>
    </p>
    <button type="button" className={button + ' w-full text-vx-accent'} onClick={prepare}
      disabled={needsFiles && (occupied || !complete || !consent || !!status)}>
      {say('apply')}
    </button>
  </div>;
}

export function MotionSettingsPicker({ state, onExample }) {
  const [mode, setMode] = useState('video');
  const [open, setOpen] = useState(false);
  const [local, setLocal] = useState(false);
  const finish = finishingMode(mode);
  const tr = key => tOr(state.t, 'app.workflow.finish.' + key, finishingCopy[key]);
  const [applied, setApplied] = useState(false);
  const [draft,setDraft] = useState(null);
  useEffect(() => {
    const key = new URLSearchParams(window.location.search).get('workflow');
    if (!Object.hasOwn(workflows, key)) return;
    const localRequested = new URLSearchParams(window.location.search).get('finish') === '1';
    const frame = requestAnimationFrame(() => { setMode(key); setOpen(true); setLocal(localRequested && !!finishingMode(key)); });
    return () => cancelAnimationFrame(frame);
  }, []);
  const say = key => tOr(state.t, 'app.workflow.' + key, copy[key]);
  function select(next, useLocal) {
    setMode(next);
    setLocal(useLocal);
    const url = new URL(window.location.href);
    url.searchParams.set('workflow', next);
    if (useLocal) url.searchParams.set('finish', '1');
    else url.searchParams.delete('finish');
    window.history.replaceState(window.history.state, '', url);
  }
  const videos = (state.jobs || []).filter(job => job.state === 'succeeded' && job.asset_url && job.mime_type?.startsWith('video/'));
  return <>
    {videos.length > 0 && <FinishGeneratedVideo jobs={videos} say={tr} draft={draft} />}
    <div hidden={!state.workflowReady}>
      <CreateDesk state={state} onExample={onExample} />
    </div>
    {state.workflowReady && <section data-testid="create-workflow"  className="min-w-0 space-y-3 text-sm">
    <button type="button" className={button + ' w-full text-vx-accent'} aria-expanded={open}
      onClick={() => { setApplied(false); setOpen(!open); }}>{say('title')} {open ? '−' : '+'}</button>
    {applied && <p role="status" className="text-vx-fg-body">{say('prepared')}</p>}
    {open && <div className="space-y-3 rounded-2xl border border-vx-field bg-vx-panel p-4">
      <label className="block font-bold">{say('select')}
        <select className={field} value={mode} onChange={event => select(event.target.value, false)}>
          {Object.keys(workflows).map(key => <option key={key} value={key}>{say(key)}</option>)}
        </select>
      </label>
      {finish && <button type="button" className={button + ' w-full'} aria-pressed={local}
        onClick={() => select(mode, !local)}>{tr(local ? 'back' : finish === 'photo' ? 'localPhoto' : 'local')}</button>}
      {local && (finish === 'photo' ? <PhotoWorkbench /> : <WorkflowFinisher mode={finish} say={tr} key={mode} />)}
      <div hidden={local}><Settings label={tr} onExample={onExample} key={mode} mode={mode} state={state} say={say} apply={next => { setDraft(next); setApplied(true); setOpen(false); }} /></div>
      {mode !== 'sound' && <details data-testid="studio-shortcuts" className="space-y-2">
        <summary className="cursor-pointer py-2 font-semibold">{tr(finish === 'photo' ? 'productTools' : 'moreShots')}</summary>
        <p className="text-xs text-vx-fg-muted">{tr('newDraft')}</p>
        <div className="flex flex-wrap gap-2">
          {studioShortcuts.filter(entry => (entry.tool !== 'versions') === (finish === 'photo')).map(entry =>
            <Link key={entry.key} className={button + ' inline-flex items-center'} target="_blank" rel="noopener noreferrer"
              prefetch={false} href={entry.href}>{tr(entry.key)}</Link>)}
        </div>
      </details>}
    </div>}
  </section>}
  </>;
}
