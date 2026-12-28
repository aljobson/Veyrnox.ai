'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { studioShortcuts, storyLink } from '../../_lib/studioShortcuts.mjs';
import { modelAspectRatios } from '../../_lib/tokens.js';
import { IMAGE_COUNTS, imageCount, takesImageCount } from '../../_lib/imageBatch.js';
import { payableAfterSwitch, sizeForDraft, takesVideoCount, videoOutputs } from '../../_lib/createSwitchPrice.js';
import { finishingText } from '../../_lib/finishingText.js';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../../_components/Icon';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { publicSlotMax, sourceList, setSlotSources } from '../../../../lib/generationSourceSlots.mjs';
import { workflows, workflowOffers, workflowQuote, workflowPresets } from '../../_lib/createWorkflows.js';
import { templateImageFileError } from '../../_lib/templateMediaHandoff.js';
import { button, field } from '../../_components/motionControls.js';

import { workflowCopy as copy } from '../../../../lib/i18n/messages/motion/workshop.mjs';
import { Seedance25Actions } from '../../_components/Seedance25Actions';
import { studioStart } from '../../../../lib/i18n/messages/motion/studioStart.mjs';
import { seedance25Models } from '../../../../lib/seedance25Client.mjs';
import { STUDIO_DESTINATIONS } from '../../_lib/studioNavigation.js';
import { useEditorEnabled } from '../../_components/EditorFlag';
import { useMultitrackEnabled } from '../../_components/editor/MultitrackFlag';
import { readUpscaleInput, upscaleFits } from '../../_lib/upscaleInput.mjs';
import { ReferenceSequence } from '../../_components/ReferenceSequence';
import { remixOptions, frameFields } from '../../_lib/createWorkflows.js';

const editorRoute = STUDIO_DESTINATIONS.find(item=>item.key==='editor')?.href;
const imageSizes = ['1K','2K','4K'];
const movieSizes = ['480p','720p','1080p','4K'];
const CreateDesk = dynamic(() => import('../../_components/CreateDesk'), { ssr:false });
const FinishGeneratedImage = dynamic(() => import('../../_components/FinishGeneratedImage'), { ssr:false });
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
  const offers = workflowOffers(state.models, mode).filter(({model}) =>
    typeof model.name === 'string' && model.name.trim());
  const [target,setTarget] = useState('');
  const [count, setCount] = useState(flow.modality.endsWith('-video') ? 1 : state.count);
  const [aspect, setAspect] = useState(state.aspect);
  const [search, setSearch] = useState('');
  const [sizeFilter,setSizeFilter] = useState('');
  const [choice, setChoice] = useState(mode === 'frames' ? state.modelId : '');
  const [duration, setDuration] = useState(null);
  const [tier, setTier] = useState('');
  const [files, setFiles] = useState([]);
  const [sequence,setSequence] = useState(false);
  const [sampleCount,setSampleCount] = useState(flow.images);
  const [tailSeconds,setTailSeconds] = useState(2);
  const [lockEndpoints,setLockEndpoints] = useState(false);
  const [dimensions,setDimensions]=useState(null);
  const [status, setStatus] = useState('');
  const [consent, setConsent] = useState(false);
  const [loop, setLoop] = useState(false);
  const [example, setExample] = useState(false);
  const [style, setStyle] = useState('painting');
  const pending = useRef(null);
  const originalClip = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  const offer = offers.find(item => item.model.id === choice) || offers[0];
  if (!offer) return <p role="status">{say('noModel')}</p>;
  const { durations, end } = offer;
  const ratios = modelAspectRatios(offer.model);
  const ratio = ratios.includes(aspect) ? aspect : ratios[0];
  const restricted = !['video', 'film'].includes(mode) || !!state.presetParam || Object.values(state.sources || {}).some(slot => sourceList(slot).length);
  const model = sizeForDraft(offer.model, (durations.includes(duration) ? duration : offer.seconds) + 's', ratio, restricted);
  const quote = workflowQuote({ ...offer, model }, duration, tier);
  const video = takesVideoCount(model);
  const copies = video ? videoOutputs(model, count) : imageCount(model, count);
  const payable = payableAfterSwitch(model, { seconds: quote.seconds, resolution: quote.tier?.id,
    count: copies, videoCount: copies, freeMap: state.freeMap });
  const namedTiers = item => (item.resolutionTiers?.options || []).filter(option => String(option?.id ?? '').trim());
  const choices = offers.flatMap(item => {
    const options = namedTiers(item.model);
    return (options?.length ? options : [null]).map(option => ({
      item, price:workflowQuote(item, null, option?.id),
    }));
  });
  const sizes = [...new Set(choices.map(row=>row.price.resolution).filter(Boolean))].sort();
  const matching = choices.filter(({ item,price }) => (!sizeFilter || sizeFilter === price.resolution)
    && item.model.name.toLowerCase().includes(search.trim().toLowerCase()));
  const tiers = namedTiers(model);
  // Shortcuts only switch to real offers. Never infer speed or quality from the price.
  const presets = workflowPresets(offers,flow.modality);
  const shortcuts = {
    basic: offers.reduce((best, item) => item.price < best.price ? item : best),
    fast: offers.find(item => /\b(fast|flash)\b/i.test(item.model.name)),
    standard: offers.find(item => /\bstandard\b/i.test(item.model.name)),
    pro: offers.find(item => /\bpro\b/i.test(item.model.name)),
  };
  const sampled = !!flow.samples;
  function selectModel(id, requestedCount) {
    if (mode==='upscale' && id!==model.id) setConsent(false);
    if (video && id !== model.id) setCount(1);
    if (sampled && id!==model.id) {
      const limit = publicSlotMax(offers.find(item => item.model.id === id)?.model.media?.image);
      resample(requestedCount || (sampleTotal <= limit ? sampleTotal : flow.images));
    }
    setChoice(id);
    setDuration(null);
    setTier('');
  }
  const upscale=mode==='upscale';
  const fits=!upscale || upscaleFits(model.media?.image,dimensions);
  const needsFiles = sampled || mode === 'frames' || upscale;
  const occupied = needsFiles && Object.values(state.sources).some(value => sourceList(value).length);
  const frameLimit = end ? 2 : publicSlotMax(model.media?.image);
  // Odd counts preserve an exact midpoint between the start and end samples.
  const sampleCounts = sampled ? Array.from({ length: 1 + Math.floor((frameLimit-flow.images)/2) }, (_,i) => flow.images+2*i) : [];
  const sampleTotal = sampleCounts.includes(sampleCount) ? sampleCount : flow.images;
  const motionOffer = mode === 'extend' && frameLimit < 3 && offers.find(item => publicSlotMax(item.model.media?.image) >= 3);
  const exampleKey = (mode === 'restyle' ? style : mode === 'extend' && sampleTotal > 1 ? 'tail' : mode) + 'Prompt';
  const complete = mode === 'frames'
    ? files.length >= 2 && files.length <= frameLimit && files.filter(Boolean).length === files.length
    : files.filter(Boolean).length === sampleTotal;
  const hint = say(end ? 'nativeHint' : mode + 'Hint');
  const hasPrompt = !!state.typed?.trim();
  function reorder(next) {
    setConsent(false);
    setStatus('');
    setSequence(false);
    setFiles(next);
  }
  function resample(count, seconds = tailSeconds) {
    setSampleCount(count);
    setTailSeconds(seconds);
    read(originalClip.current, 0, count, seconds);
  }
  async function read(file, index, count = sampleTotal, seconds = tailSeconds) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setConsent(false);
    setStatus('');
    setSequence(false);
    if (upscale) setDimensions(null);
    if (sampled) originalClip.current = file;
    if (sampled || upscale) setFiles([]);
    else setFiles(previous => Object.assign([...previous], { [index]: null }));
    if (!file) return;
    try {
      if (sampled) {
        setStatus(say('reading'));
        const { sampleClip } = await import('../../_lib/motionPlayback.mjs');
        const points = count === 1 ? [1] : Array.from({length:count},(_,i)=>i/(count-1));
        const frames = await sampleClip(file, points, controller.signal, mode === 'extend' ? seconds : undefined);
        if (controller.signal.aborted) return;
        setFiles(frames);
      } else {
        if (templateImageFileError(file) || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('format');
        if (upscale) {
          setStatus(say('reading'));
          const size=await readUpscaleInput(file);
          if (controller.signal.aborted) return;
          setDimensions(size);
        }
        setFiles(previous => Object.assign([...previous], { [index]: file }));
      }
      setStatus('');
    } catch {
      if (!controller.signal.aborted) setStatus(say('failed'));
    }
  }
  function prepare() {
    if (!fits) return;
    state.pickGoal(model.kind);
    state.chooseModel(model.id);
    if (ratio) state.setAspect(ratio);
    if (takesImageCount(model)) state.setCount(copies);
    if (video) state.setVideoCount(copies, model.id);
    state.setResolution(quote.tier?.id === '4k' && model.id === 'veo-3.1-lite-kie' ? { model: model.id, id: '4k' } : quote.tier?.id || '');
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
    const seed = mode === 'frames' ? { first:files[0], last:files.at(-1) }
      : mode === 'extend' ? { original:originalClip.current }
      : mode === 'restyle' ? { soundtrack:originalClip.current } : null;
    apply({ mode:seed ? mode : 'video', modelId:model.id, files:seed || {}, target, lockEndpoints });
  }
  return <div className="space-y-3">
    <p className="text-vx-fg-body">{hint}</p>
    {presets.length>1 && <fieldset data-testid="quality-presets" className="min-w-0">
      <legend className="font-semibold">{tr('presets')}</legend>
      <p className="my-1 text-xs text-vx-fg-muted">{tr(model.kind==='image'?'presetImage':'presetVideo')}</p>
      <div className="grid gap-1">
        {presets.map(({key,offer:item,quote:base})=><button key={key} type="button"
          className={button+' flex w-full flex-wrap justify-between gap-1 text-start aria-pressed:border-vx-accent'}
          aria-pressed={item.model.id===model.id && quote.resolution===base.resolution && quote.seconds===base.seconds}
          onClick={()=>{ selectModel(item.model.id); setTier(base.tier?.id || ''); }}>
          <span>{tr('preset.'+key)}</span><span>{state.creditLabel(base.price)}</span>
          <span className="w-full text-xs font-normal text-vx-fg-body">{[item.model.name,base.length,base.resolution].filter(Boolean).join(' · ')}</span>
        </button>)}
      </div>
    </fieldset>}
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
          <span>{item.model.name}{(base.length || base.resolution) && <span className="block text-xs">
            {[base.length,base.resolution].filter(Boolean).join(' · ')}
          </span>}</span>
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
        {tiers.map(item => <option key={item.id} value={item.id}>{item.label || item.id}</option>)}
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
    {['video','image'].includes(model.kind) && <label className="block">{tr('delivery')}
      <select className={field} value={target} onChange={e=>setTarget(e.target.value)}>
        <option value="">{tr('asGenerated')}</option>
        {(model.kind==='image' ? imageSizes : movieSizes).map(size=>
          <option key={size} value={size}>{size}{size==='4K' && model.kind==='video' ? ' · 16:9' : ''} · {tr('localSize')}</option>)}
      </select>
      {target && <span className="text-xs text-vx-fg-muted">{tr('deliveryNote')}</span>}
    </label>}
    {model.takesLoop && <label className="flex gap-2"><input type="checkbox" checked={loop}
      onChange={event => setLoop(event.target.checked)} />{say('loop')}</label>}
    {needsFiles && (occupied ? <p role="alert">{say('clear')}</p> : <>
      {motionOffer && <button type="button" className={button+' w-full whitespace-normal'} onClick={()=>selectModel(motionOffer.model.id,3)}>
        {tr('motionContext')} · {motionOffer.model.name} · {state.creditLabel(motionOffer.price)}
      </button>}
      {sampleCounts.length>1 && <label className="block">{tr('sampleCount')}
        <select value={sampleTotal} className={field} onChange={event=>resample(Number(event.target.value))}>
          {sampleCounts.map(n=><option key={n}>{n}</option>)}
        </select>
        <span className="text-xs text-vx-fg-muted">{tr(mode === 'extend' ? 'tailNote' : 'sampleNote')}</span>
      </label>}
      {mode==='extend' && sampleTotal > 1 && <label className="block">{tr('tailSeconds')}
        <select value={tailSeconds} className={field} onChange={event=>resample(sampleTotal, Number(event.target.value))}>
          {[1,2,3].map(n=><option key={n} value={n}>{n}s</option>)}
        </select>
      </label>}
      {upscale ? <>
        <label className="block">{tr('upSource')}<input className={field} type="file" accept="image/jpeg,image/png,image/webp"
          onChange={event=>read(event.target.files?.[0],0)}/></label>
        {model.media.image.maxPixels && <p>{tr('upPixels',{count:model.media.image.maxPixels})}</p>}
        {model.media.image.maxSide && <p>{tr('upSide',{count:model.media.image.maxSide})}</p>}
        {dimensions && <div data-testid="upscale-measure" className="space-y-2">
          <Preview file={files[0]}/>
          <p>{tr('upInput')} · {dimensions.width} × {dimensions.height}</p>
          <p>{tr('upOutput')} · {dimensions.width*2} × {dimensions.height*2}</p>
          {!fits && <p role="alert">{tr('upLimit')}</p>}
        </div>}
      </> : !sampled ? <ReferenceSequence files={files} limit={frameLimit} change={reorder} read={read} say={say} tr={tr}/> :
        frameFields.clip.map((key, index) => <label key={key} className="block">
        {say(key)}<input type="file" className={field} accept="video/mp4,video/webm,video/quicktime"
          onChange={event => read(event.target.files?.[0], index)} />
      </label>)}
      {status && <p role="status">{status}</p>}
      {sampled && files.length > 0 && <div className="grid grid-cols-3 gap-2">{files.map((file, index) => file && <Preview key={index} file={file} />)}</div>}
      {mode==='frames' && complete && <>
        <label className="flex items-start gap-2"><input type="checkbox" checked={lockEndpoints}
          onChange={event=>setLockEndpoints(event.target.checked)}/>{tr('lockAfter')}</label>
        <button className={button} type="button" aria-expanded={sequence}
          onClick={()=>setSequence(!sequence)}>{tr(sequence?'closeTimeline':'openTimeline')}</button>
        {sequence && <WorkflowFinisher mode="sequence" say={tr} sequence={files} target={target}
          key={JSON.stringify([target,...files.map(f=>[f.name,f.size,f.lastModified])])}/>}
      </>}
      {complete && fits && <label className="flex items-start gap-2"><input type="checkbox" checked={consent}
        onChange={event => setConsent(event.target.checked)} />{say('rights')}</label>}
    </>)}
    {mode === 'restyle' && !hasPrompt && <label className="block">{say('remix')}
      <select className={field} value={style} onChange={event => { setStyle(event.target.value); setExample(true); }}>
        {remixOptions.map(key => <option key={key} value={key}>{say(key)}</option>)}
      </select>
    </label>}
    {upscale ? null : hasPrompt ? <p>{say('promptHint')}</p> : copy[exampleKey] && <label className="flex items-start gap-2">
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
      disabled={needsFiles && (!fits || occupied || !complete || !consent || !!status)}>
      {say('apply')}
    </button>
  </div>;
}

// Sidebar links can switch workflows without unmounting Create.
function WorkflowRoute({ setMode, setFilmTool, setOpen, setLocal, setApplied, setExportSize }) {
  const params = useSearchParams();
  const key = params.get('workflow');
  const local = params.get('finish') === '1';
  const tool = params.get('filmTool');
  // Export presets belong to the local resize tools only. Never use them
  // to set the generation tier, billing, or an unrelated editor workflow.
  const sizes = key === 'video' && (!tool || tool === 'resize') ? movieSizes : key === 'image' ? imageSizes : [];
  const exportParams = params.getAll('exportSize');
  const preset = local && params.getAll('workflow').length === 1 && params.getAll('finish').length === 1 &&
    exportParams.length === 1 && sizes.includes(exportParams[0]) ? exportParams[0] : '';
  useEffect(() => {
    if (!Object.hasOwn(workflows, key)) return;
    const frame = requestAnimationFrame(() => {
      setMode(key);
      setFilmTool(tool);
      setExportSize(preset);
      setOpen(true);
      setApplied(false);
      setLocal(local && !!finishingMode(key));
    });
    return () => cancelAnimationFrame(frame);
  }, [key, local, tool, preset, setMode, setFilmTool, setOpen, setApplied, setLocal, setExportSize]);
  return null;
}

export function MotionSettingsPicker({ state, onExample }) {
  const panelId = useId();
  const tools = state.t('label.Tools');
  const storyboardLabel = state.t('app.chat.skill.storyboard.name');
  const trigger = useRef(null);
  const [mode, setMode] = useState('video');
  const [open, setOpen] = useState(false);
  const [filmTool,setFilmTool] = useState(null);
  const [exportSize,setExportSize] = useState('');
  const [local, setLocal] = useState(false);
  const finish = finishingMode(mode);
  const tr = finishingText(state.t);
  const [applied, setApplied] = useState(false);
  const [prepared,setDraft] = useState(null);
  const draft = prepared || state.promptFinish;
  const say = key => tOr(state.t, 'app.workflow.' + key, copy[key]);
  function select(next, useLocal) {
    setMode(next);
    setLocal(useLocal);
    const url = new URL(window.location.href);
    setFilmTool(null);
    setExportSize('');
    url.searchParams.delete('filmTool');
    url.searchParams.delete('exportSize');
    url.searchParams.set('workflow', next);
    if (useLocal) url.searchParams.set('finish', '1');
    else url.searchParams.delete('finish');
    window.history.replaceState(window.history.state, '', url);
  }
  const editor = useEditorEnabled();
  const multitrack = useMultitrackEnabled();
  const nativeId = { extend:'seedance-2.5-extend', restyle:'seedance-2.5-edit' }[mode];
  const native = nativeId && seedance25Models(state.clipCatalog).find(item=>item.id===nativeId && !item.premium);
  const [source, setSource] = useState(null);
  const whole = native && source?.id === native.id && source.epoch === state.accountEpoch && source.price === native.credits;
  const clipText = key => tOr(state.t, 'app.studioStart.' + key, studioStart[key]);
  const clipLabel = clipText('wholeClip');
  const clipLimit = state.t('app.seedance25.cap');
  const images = (state.jobs || []).filter(job => job.state === 'succeeded' && job.asset_url && job.mime_type?.startsWith('image/'));
  const videos = (state.jobs || []).filter(job => job.state === 'succeeded' && job.asset_url && job.mime_type?.startsWith('video/'));
  return <>
    <Suspense fallback={null}>
      <WorkflowRoute {...{ setMode, setFilmTool, setOpen, setLocal, setApplied, setExportSize }} />
    </Suspense>
    {(images.length > 0 || videos.length > 0) && <div className="order-last min-w-0 basis-full space-y-2 pb-2">
      {images.length > 0 && <FinishGeneratedImage jobs={images} draft={draft} />}
      {videos.length > 0 && <FinishGeneratedVideo jobs={videos} say={tr} draft={draft} />}
    </div>}
    {state.promptFinish && !prepared && <span className="text-xs text-vx-fg-muted" data-testid="prompt-finish">
      {[state.promptFinish.mode !== 'video' && state.promptFinish.mode !== 'image' && tr(state.promptFinish.mode),
        state.promptFinish.target && tr('delivery') + ' · ' + state.promptFinish.target].filter(Boolean).join(' · ')}
    </span>}
    {/* The trigger shares the prompt toolbar. Keep the desk mounted so collapsing it preserves saved ideas. */}
    <section data-testid="create-workflow" className={state.workflowReady ? 'contents' : 'hidden'}>
    <button type="button" ref={trigger} aria-expanded={open} aria-controls={panelId} aria-label={tools} title={tools}
      className="grid size-9 shrink-0 place-items-center rounded-full text-vx-fg-muted hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent aria-expanded:bg-vx-accent/15 aria-expanded:text-vx-accent pointer-coarse:size-11"
      onClick={() => { setApplied(false); setOpen(!open); }}><Icon name="toolbox" size={20} /></button>
    {applied && <p role="status" className="order-last basis-full pb-2 text-sm text-vx-fg-body">{say('prepared')}</p>}
    <div id={panelId} hidden={!open} className="order-last min-w-0 basis-full space-y-3 rounded-xl border border-vx-border bg-vx-panel px-3 pb-3 text-sm"
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.target.closest('dialog, select')) return;
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }}>
      <CreateDesk state={state} onExample={onExample} />
      {whole && <Seedance25Actions key={native.id} models={[native]} file={source.file}
        inline={{ initial: source.prompt, update: state.setPrompt, back: () => setSource(null), backLabel: clipText('useStills') }} />}
      {state.workflowReady && open && !whole && <>
      <label className="block font-bold"><span className="sr-only">{say('select')}</span>
        <select className={field} value={mode} onChange={event => select(event.target.value, false)}>
          {Object.keys(workflows).map(key => <option key={key} value={key}>{say(key)}</option>)}
        </select>
      </label>
      {native && !local && <div data-testid="native-video" className="space-y-2 rounded-xl border border-vx-field p-3">
        <label className="block cursor-pointer font-semibold">
          {clipLabel} · {native.name}
          <input type="file" accept="video/mp4" className="mt-2 block w-full text-sm file:me-2 file:rounded-lg file:bg-vx-accent file:px-3 file:py-2 file:text-vx-accent-ink"
            onChange={event => {
              const file = event.target.files?.[0];
              if (file) setSource({ file, id: native.id, epoch: state.accountEpoch, price: native.credits,
                prompt: state.prompt.trim() || clipText(mode === 'extend' ? 'fullExtend' : 'fullRestyle') });
            }} />
        </label>
        <p>{clipLimit}</p>
        {editorRoute && editor && multitrack && <Link href={editorRoute} prefetch={false} className="text-sm underline">{tr('wholeClip')}</Link>}
      </div>}
      {finish && <button type="button" className={button + ' w-full'} aria-pressed={local}
        onClick={() => select(mode, !local)}>{tr(local ? 'back' : finish === 'photo' ? 'localPhoto' : 'local')}</button>}
      {local && (finish === 'photo'
        ? <PhotoWorkbench key={mode+exportSize} target={exportSize.toLowerCase()} />
        : <WorkflowFinisher mode={finish} say={tr} key={mode+exportSize} tool={filmTool} target={exportSize} />)}
      <div hidden={local}><Settings label={tr} onExample={onExample} key={mode} mode={mode} state={state} say={say} apply={next => { setDraft(next); setApplied(true); setOpen(false); }} /></div>
      {mode !== 'sound' && mode !== 'upscale' && <details data-testid="studio-shortcuts" className="space-y-2">
        <summary className="cursor-pointer py-2 font-semibold">{tr(finish === 'photo' ? 'productTools' : 'moreShots')}</summary>
        <p className="text-xs text-vx-fg-muted">{tr('newDraft')}</p>
        <div className="flex flex-wrap gap-2">
          {finish !== 'photo' && <Link className={button + ' inline-flex items-center'} target="_blank" rel="noopener noreferrer"
            prefetch={false} href={storyLink()}>{storyboardLabel}</Link>}
          {studioShortcuts.filter(entry => (entry.tool !== 'versions') === (finish === 'photo')).map(entry =>
            <Link key={entry.key} className={button + ' inline-flex items-center'} target="_blank" rel="noopener noreferrer"
              prefetch={false} href={entry.href}>{tr(entry.key)}</Link>)}
        </div>
      </details>}
      </>}
    </div>
  </section>
  </>;
}
