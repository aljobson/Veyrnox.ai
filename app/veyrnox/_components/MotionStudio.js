'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { motionText } from '../_lib/motionText.js';
import { formats, sceneLengths, outputSize, stillSizes, videoSizes } from '../_lib/motionFormats.mjs';
import { motionTemplates } from '../_lib/motionTemplates.mjs';
import { storySkills } from '../_lib/storySkills.mjs';
import { illustrated } from '../_lib/storyBooks.mjs';
import { findKit } from '../_lib/projectKits.mjs';
import { findBrief } from '../_lib/commercialProjects.mjs';
import { CommercialReview } from './CommercialReview.js';
import CommercialSetup from './CommercialSetup.js';
import { StoryPlayer, ShotList } from './StoryPreview.js';
import { drawMotion } from '../_lib/motionRenderer.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { clipSummary, motionPricing, withClipTiming } from '../_lib/motionDraft.js';
import { planSequence } from '../_lib/motionSequence.js';
import { MotionSequence } from './MotionSequence.js';
import { gatewayFetch } from '../_lib/gateway.js';
import { startVoice } from '../_lib/motionVoice.mjs';
import { sceneSource, motionFrame, localVideo, templateVideo, pauseMotion } from '../_lib/motionPlayback.mjs';
import { downloadMotion, motionFormat, recordMotion, scenePack } from '../_lib/motionExport.mjs';
import { useProjectsEnabled } from './ProjectsFlag.js';
import { useEditorResource } from './editor/useEditorResource.js';
import { getStoredUserId, onSessionChange } from '../../lib/authClient.js';
import { Modal } from './Modal.js';
import { LibraryPicker } from './LibraryPicker.js';
import { ProductImport, GarmentTransfer } from './MotionShop.js';
import { StoryPlanner, LayoutSettings } from './MotionPlans.js';
import { clipRange } from '../_lib/motionCuts.mjs';
import MotionCuts from './MotionCuts.js';
import MotionCampaign from './MotionCampaign.js';
import MotionArt from './MotionArt.js';
import MotionCamera from './MotionCamera.js';
import MotionMockups from './MotionMockups.js';
import MotionTranscript from './MotionTranscript.js';
import { MotionPublish } from './MotionPublish.js';
import { usePublishEnabled } from './PublishFlag.js';
import { validateSubtitleCues } from '../_lib/subtitleTranscript.js';
import { field, button, primary, generate } from './motionControls.js';
import { ClipLength, PromptDraft, readPhoto, TemplatePhoto } from './MotionPromptDraft.js';

function WorkspaceColors({ say, apply }) {
  const spaces = useEditorResource('/workspaces');
  const [selected, setSelected] = useState('');
  const options = spaces.data?.workspaces || [];
  const space = options.find(item => item.id === selected) || options[0];
  const resource = useEditorResource(space ? '/workspaces/' + encodeURIComponent(space.id) + '/brand-kit' : null);
  const kit = resource.data?.kit;
  const colors = (kit?.palette || []).filter(color => /^#[0-9a-f]{6}$/i.test(color));
  if (spaces.error || resource.error) return <button type="button" className={button} onClick={() => (spaces.error ? spaces : resource).reload()}>{say('retryKit')}</button>;
  if (spaces.busy || resource.busy) return <p role="status">{say('kitLoading')}</p>;
  if (!space) return <p>{say('emptyWorkspace')}</p>;
  return (
    <div className="space-y-2">
      <select aria-label={say('workspace')} className={field} value={space.id} onChange={event => setSelected(event.target.value)}>
        {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <div className="flex flex-wrap items-center gap-2">
        {kit?.name && <button type="button" className={button} onClick={() => apply({ brand: kit.name.slice(0, 32) })}>{say('useKit', { name: kit.name })}</button>}
        {colors.map(color => (
          <button type="button" key={color} className={button} onClick={() => apply({ accent: color })}>
            <span className="me-2 inline-block size-3 rounded-full" style={{ backgroundColor: color }} />{color}
          </button>
        ))}
        {!colors.length && <p>{say('emptyPalette')}</p>}
      </div>
    </div>
  );
}

function TemplatePreview({ base, name, say, video }) {
  const [status, setStatus] = useState('idle');
  function play() {
    const player = video.current;
    if (status === 'error') player.load();
    setStatus('playing');
    player.play().catch(() => setStatus('error'));
  }
  return (
    <div className="relative flex min-w-0 items-center justify-center bg-vx-panel/50 p-3 md:p-6">
      <video ref={video} src={base + '.mp4'} poster={base + '.jpg'} preload="none" muted playsInline
        controls={status === 'playing'} aria-label={name} onError={() => setStatus('error')}
        className="h-[clamp(10rem,38dvh,28rem)] w-full object-contain md:h-[min(76dvh,50rem)]" />
      {status !== 'playing' && <button type="button" onClick={play} aria-label={say(status === 'error' ? 'retryPreview' : 'play')}
        className="absolute inset-0 m-auto grid size-16 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-vx-accent">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="ms-1 size-8 fill-current"><path d="M6 4v16l13-8z" /></svg>
      </button>}
      {status === 'error' && <p role="alert" className="absolute bottom-4 rounded-xl bg-black/80 p-2 text-sm text-white">{say('playError')}</p>}
    </div>
  );
}

export default function MotionStudio({ initial, projectSlug, resume, onClose, catalog, startTool = '', initialItem, initialPricing, simple = false }) {
  const { t } = useI18n();
  const say = useMemo(() => motionText(t), [t]);
  const template = motionTemplates.find(item => item.id === initial.template);
  const brief=findBrief(projectSlug) || findKit(projectSlug);
  const book=illustrated.find(entry=>entry.slug===projectSlug);
  const skill=storySkills.find(entry=>entry.id===projectSlug);
  const [quick, setQuick] = useState(simple && !!(brief || book || skill || motionMedia(template.id)));
  const preview = useRef(null);
  const restoreFocus = useRef(true);
  const [project, setProject] = useState(initial);
  const [sequence, setSequence] = useState(null);
  const [cardReview, setCardReview] = useState(initialPricing ? resume : null);
  const cardApplied = useRef(false);
  const editing = !quick && !cardReview;
  // On recovery the outer native dialog must enter the top layer first.
  useEffect(() => {
    if (!resume || initialPricing) return;
    const frame = requestAnimationFrame(() => setSequence(resume));
    return () => cancelAnimationFrame(frame);
  }, [resume, initialPricing]);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [movie, setMovie] = useState(null);
  const [guides,setGuides] = useState(false);
  const [original,setOriginal] = useState(false);
  const [tool, setTool] = useState(startTool === 'versions' ? '' : startTool);
  const shotPanel = useRef(null);
  const toolPanel = useRef(null);
  useEffect(()=>{
    if (!startTool) return;
    const panel = startTool === 'versions' ? shotPanel : toolPanel;
    const id = requestAnimationFrame(()=>panel.current?.scrollIntoView({block:'start'}));
    return ()=>cancelAnimationFrame(id);
  },[startTool]);
  const publish = usePublishEnabled();
  const [message, setMessage] = useState('');
  const [time, setTime] = useState(0);
  const [media, setImages] = useState([]);
  const [track, setTrack] = useState(null);
  const images = useMemo(() => Object.assign([...media], { voice: track }), [media, track]);
  const monitor = useRef(null);
  const playOffset = useRef(0);
  function applyTrack(next, update = {}) {
    if (!alive.current) { next?.video?.close(); return; }
    if (track?.video && next?.video !== track.video) release(track.video);
    if (next?.video) resources.current.add(next.video);
    setTrack(next);
    patch(update);
    setPlaying(false);
    setTime(0);
  }
  function togglePlay() {
    if (playing) { setPlaying(false); return; }
    try {
      const start=time<from || time>=to-.02?from:time;
      playOffset.current = start;
      setTime(start);
      const source = startVoice(track, start, to);
      monitor.current = source;
      source?.ready.then(() => {
        if (monitor.current === source) source.play();
      }).catch(() => { if (monitor.current === source) { setPlaying(false); setMessage(say('playError')); } });
      setPlaying(true);
    } catch { setMessage(say('playError')); }
  }
  useEffect(() => {
    if (!playing) return;
    return () => { monitor.current?.close(); monitor.current = null; };
  }, [playing]);
  const [background, setBackground] = useState(null);
  const [reelError, setReelError] = useState(false);
  const previewId = brief?.preview || template.id;
  const base = motionMedia(previewId);
  const reel = project.footage ? background : null;
  const [loading, setLoading] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [draft, setDraft] = useState(startTool === 'versions');
  const [kitOpen, setKitOpen] = useState(false);
  const [library, setLibrary] = useState(false);
  const projectsEnabled = useProjectsEnabled();
  const canvas = useRef(null);
  const file = useRef(null);
  const photoSet = useRef(null);
  const exportJob = useRef(null);
  const libraryRequest = useRef(null);
  const resources = useRef(new Set());
  const alive = useRef(false);
  const duration = project.scenes.length * project.seconds;
  const {from,to}=clipRange(project);
  const index = Math.min(project.scenes.length - 1, Math.floor(time / project.seconds));
  const scene = project.scenes[index];
  const [kind,setKind] = useState(initialPricing?.kind || brief?.kind || 'video');
  const [choice,setChoice] = useState(initialPricing?.choice || '');
  const [reference,setReference] = useState(initialPricing?.reference || null);
  const [reading, setReading] = useState(false);
  const photo = reference?.file;
  const generation = useMemo(() => simple && reference && !project.subject
    ? { ...project, subject: 'Use the subject in the supplied reference photo. Preserve its identity, colours and defining details in every shot.' }
    : project, [simple, reference, project]);
  const { live, models, loading:pricingLoading, reload } = catalog;
  const [clipLength,setClipLength] = useState(initialPricing?.clipLength ?? null);
  const priced = live && !pricingLoading;
  const quote = useMemo(()=>motionPricing(priced ? models : [],generation,index,kind,!!reference,choice,clipLength),
    [priced,models,generation,index,kind,reference,choice,clipLength]);
  const pricing = { ...quote, clipLength, setClipLength, kind, setKind, setChoice, reference, setReference, loading:pricingLoading, reload };
  function showOptions() {
    setDraft(true);
    requestAnimationFrame(() => shotPanel.current?.scrollIntoView({ block: 'start' }));
  }
  function reviewGeneration() {
    if (!live) return reload();
    if (!quote.total) return showOptions();
    preview.current?.pause();
    const output = quick ? withClipTiming(generation, quote.selected.length) : generation;
    setSequence(planSequence(output,kind,quote.selected,reference?.id ? project.scenes.map(()=>reference.id) : null, photo));
  }
  function editTemplate() {
    const timed = withClipTiming(project, quote.selected?.length);
    if (quote.requested && timed !== project) patch({seconds:timed.seconds});
    setQuick(false);
  }
  const [width, height] = formats[project.ratio];
  function exportSizes(key,title,options) {
    return <label className="block">{title}
      <select className={field} value={project[key]||''} onChange={e=>patch({[key]:e.target.value || undefined})}>
        <option value="">{say('nativeSize')} · {width} × {height}</option>
        {Object.keys(options).map(size=><option key={size} value={size}>
          {size} · {outputSize(project.ratio,size,options).join(' × ')}
        </option>)}
      </select>
    </label>;
  }
  const format = motionFormat();
  const busy = recording || loading || Boolean(project.footage && base && !reel && !reelError);
  const locked = playing || busy;
  const invalidCues = project.cues?.length > 0 && !validateSubtitleCues(project.cues, duration).ok;
  const dirty = project !== initial || images.some(Boolean);

  useEffect(() => {
    const actor = getStoredUserId();
    return onSessionChange(() => { if (actor !== getStoredUserId()) onClose(); });
  }, [onClose]);

  useEffect(() => {
    alive.current = true;
    const held = resources.current;
    return () => {
      alive.current = false;
      exportJob.current?.abort();
      libraryRequest.current?.abort();
      held.forEach(image => image.close());
      held.clear();
    };
  }, []);
  useEffect(() => {
    if (!editing || !base) return;
    const controller = new AbortController();
    let clip;
    templateVideo(previewId, controller.signal, brief?.filmSeconds && brief.steps).then(video => {
      if (controller.signal.aborted) return video.close();
      clip = video;
      setBackground(video);
    }).catch(() => { if (!controller.signal.aborted) setReelError(true); });
    return () => { controller.abort(); clip?.close(); };
  }, [base, previewId, brief, editing]);
  useEffect(() => () => pauseMotion(images, reel), [images, reel]);
  useEffect(() => {
    if (!editing || recording || loading) return;
    const ctx = canvas.current.getContext('2d');
    if (!ctx) return;
    const pictures = motionFrame(project, images, reel, time, playing, () => {
      setPlaying(false);
      setMessage(say('playError'));
    });
    const paint = () => {
      drawMotion(ctx, template, project, time, pictures, original);
      if (guides) {
        const { width, height } = ctx.canvas;
        ctx.save();
        ctx.strokeStyle = project.accent;
        ctx.lineWidth = 2;
        ctx.setLineDash([12,8]);
        ctx.strokeRect(width*.08,height*.1,width*.84,height*.8);
        ctx.restore();
      }
    };
    const media = [pictures[index], pictures.voice?.video].filter(item=>item?.seeking);
    if (media.length && !playing) {
      media.forEach(item => item.addEventListener('seeked', paint, { once: true }));
      return () => media.forEach(item => item.removeEventListener('seeked', paint));
    }
    paint();
  }, [template, project, time, index, recording, loading, images, reel, playing, say, guides, original, editing]);
  useEffect(() => {
    if (!playing) return;
    const start = performance.now();
    let frame;
    const tick = now => {
      const elapsed = Math.max(0, now - start) / 1000;
      if ((track || from>0 || to<duration) && playOffset.current + elapsed >= to) {
        setPlaying(false);
        setTime(from);
        return;
      }
      setTime((playOffset.current + elapsed) % duration);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration, track, from, to]);

  function close() {
    if (recording) { exportJob.current?.abort(); return; }
    setPlaying(false);
    if (dirty) setDiscard(true);
    else onClose();
  }
  function patch(update) {
    setProject(current => {
      if ((update.seconds && update.seconds!==current.seconds) || (update.scenes && update.scenes.length!==current.scenes.length)) {
        return { ...current, ...update, trim:undefined };
      }
      if (update.brand === undefined || !current.brand) return { ...current, ...update };
      const scenes = current.scenes.map(scene => scene.title === current.brand ? { ...scene, title: update.brand } : scene);
      return { ...current, ...update, scenes };
    });
    setMessage('');
  }
  function edit(key, value) {
    patch({ scenes: project.scenes.map((item, i) => i === index ? { ...item, [key]: value } : item) });
  }
  function select(i) {
    setPlaying(false);
    setTime((i + 0.45) * project.seconds);
  }
  function changeOrder(target) {
    const order = project.scenes.map((_, i) => i);
    const next = target === 'add' ? index + 1 : target === 'remove' ? Math.max(0, index - 1) : target;
    if (target === 'add') order.splice(next, 0, -1);
    else {
      order.splice(index, 1);
      if (target !== 'remove') order.splice(next, 0, index);
      else release(images[index]);
    }
    patch({ scenes: order.map(i => i === -1 ? { title: '', line: '', step: '' } : project.scenes[i]) });
    setImages(order.map(i => images[i] || null));
    select(next);
  }
  function release(image) {
    if (image) { resources.current.delete(image); image.close(); }
  }
  function replace(image) {
    const next = images.slice();
    release(next[index]);
    next[index] = image;
    setImages(next);
  }
  async function assemble(plan, signal) {
    const staged = [];
    const current = () => {
      if (signal.aborted || !alive.current || plan.owner !== getStoredUserId()) throw Error('closed');
    };
    try {
      for (const shot of plan.shots) {
        current();
        const { url } = await gatewayFetch('/jobs/' + shot.id + '/asset', { signal, beforeSend: current });
        if (!url?.startsWith('https://')) throw Error('asset');
        const result = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
        if (!result.ok || Number(result.headers.get('content-length')) > 80000000) throw Error('file');
        const blob = await result.blob();
        if (blob.size > 80000000) throw Error('size');
        staged.push(plan.kind === 'video' ? await localVideo(blob, signal) : await readPhoto(blob));
      }
      current();
      staged.forEach(media => resources.current.add(media));
      if (plan.variantScene !== undefined) {
        const slot = plan.variantScene;
        const next = images.slice();
        release(next[slot]);
        next[slot] = staged[0];
        setImages(next);
        select(slot);
      } else {
        images.forEach(release);
        setImages(staged);
        if (quick && brief) setProject(plan.project);
        else if (quick && plan.project.seconds !== project.seconds) patch({seconds:plan.project.seconds});
        setTime(0);
      }
      setDraft(false);
      setQuick(false);
      setMessage(say('assembled'));
    } catch (error) {
      staged.forEach(media => media.close());
      throw error;
    }
  }
  // Fill unoccupied scenes first. Stage every decode before changing the
  // timeline so one corrupt file cannot replace a creator's previous work.
  async function importSet(files) {
    if (!files.length) return;
    const free = Array.from({ length: 8 }, (_, i) => i).filter(i => !images[i]);
    if (files.length > free.length) {
      setMessage(say('tooMany', { count: free.length }));
      return;
    }
    setLoading(true);
    const staged = [];
    try {
      for (const input of files) {
        staged.push(await readPhoto(input));
        if (!alive.current) throw new Error('closed');
      }
      const next = images.slice();
      const scenes = project.scenes.slice();
      staged.forEach((image, i) => {
        resources.current.add(image);
        next[free[i]] = image;
        if (free[i] >= scenes.length) scenes.push({ title: '', line: '', step: '' });
      });
      setImages(next);
      patch({ scenes });
      select(free[0]);
    } catch {
      staged.forEach(image => image.close());
      setMessage(say('fileError'));
    } finally { setLoading(false); }
  }
  async function attach(input, asset) {
    if (!input && !asset) return;
    setLoading(true);
    setMessage('');
    try {
      if (asset) {
        const controller = new AbortController();
        libraryRequest.current = controller;
        const timer = setTimeout(() => controller.abort(), 20000);
        try {
          const result = await fetch(asset.url, { signal: controller.signal, referrerPolicy: 'no-referrer', credentials: 'omit' });
          if (!result.ok || Number(result.headers.get('content-length')) > 80000000) throw new Error();
          input = await result.blob();
        } finally {
          clearTimeout(timer);
          libraryRequest.current = null;
        }
      }
      const video = ['video/mp4', 'video/webm'].includes(input.type);
      if (video && input.size > 80000000) throw Error('size');
      const bitmap = video ? await localVideo(input) : await readPhoto(input);
      if (!alive.current) { bitmap.close(); return; }
      resources.current.add(bitmap);
      replace(bitmap);
    } catch {
      setMessage(asset ? say('assetError') : say('mediaError'));
    }
    finally { setLoading(false); }
  }
  const save = () => {
    if (invalidCues) { setMessage(say('fixCaptions')); return; }
    downloadMotion(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), template.id + '.json');
    setMessage(say('relinkMedia'));
  };
  async function exportPack() {
    setLoading(true);
    setMessage(say('packing'));
    try {
      const zip = await scenePack(template, project, images, reel);
      if (alive.current) downloadMotion(zip, template.id + '.zip');
      setMessage('');
    } catch { setMessage(say('packError')); }
    finally { setLoading(false); }
  }
  async function record() {
    setPlaying(false);
    setTime(from);
    setRecording(true);
    setMessage('');
    const controller = new AbortController();
    exportJob.current = controller;
    try {
      const result = await recordMotion(canvas.current, template, project, images, controller.signal, setTime, reel);
      if (!controller.signal.aborted) {
        downloadMotion(result, template.id + (result.type === 'video/mp4' ? '.mp4' : '.webm'));
        if (publish) setMovie({ result, project, images, created: Date.now() });
      }
    } catch {
      if (!controller.signal.aborted) setMessage(say('failed'));
    } finally {
      exportJob.current = null;
      setRecording(false);
      setTime(from);
    }
  }

  // Cancel returns to the card. Keep the optional image-to-video follow-up in the same review.
  if (cardReview) {
    const cardText = (key, values) => {
      if (cardReview.kind === 'image') {
        if (key === 'confirmHelp') return say('sequenceHelp');
        if (key === 'uploadRights') return say('photoNotice') + ' ' + say('consent');
      }
      return say(key, values);
    };
    return <MotionSequence simple key={cardReview.id} initial={cardReview} say={cardText} next={setCardReview}
      close={() => cardApplied.current ? setCardReview(null) : onClose()}
      apply={async (plan, signal) => {
        await assemble(plan, signal);
        cardApplied.current = true;
      }} />;
  }
  if (quick) return (
    <Modal aria-labelledby="motion-title" restoreFocusRef={restoreFocus} onCancel={event => {
      if (event.target === event.currentTarget) onClose();
    }} className="items-center justify-center sm:p-4">
      <div className="relative grid max-h-dvh w-full max-w-7xl overflow-y-auto overscroll-contain bg-vx-base sm:max-h-[94dvh] sm:rounded-2xl md:grid-cols-[minmax(0,1fr)_minmax(21rem,34%)]">
        <button className="absolute end-3 top-3 z-10 grid size-11 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75 md:bg-vx-panel md:text-vx-fg md:hover:text-vx-accent"
          type="button" onClick={onClose} aria-label={say('close')}>
          <svg aria-hidden="true" className="size-5 fill-none stroke-current" viewBox="0 0 24 24" strokeWidth="2"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
        {book ? <StoryPlayer project={initial} say={say} suspended={!!sequence} /> :
          skill ? <ShotList project={project} patch={patch} say={say}/> :
          <TemplatePreview video={preview} base={base} name={brief?.name || template.name} say={say} />}
        {brief ? <CommercialSetup pause={()=>preview.current?.pause()} brief={brief} project={project} patch={patch} catalog={catalog} pricing={pricing} say={say}
          review={plan=>{preview.current?.pause();setSequence(plan);}}
          edit={(chosen,offer)=>{
            const draft=kind==='video'?withClipTiming(chosen,offer?.length):chosen;
            setProject(brief.filmSeconds ? {...draft,footage:true,transition:'cut'} : draft);
            setQuick(false);
          }}/> :
        <div className="flex min-w-0 flex-col gap-3 px-5 pt-5 md:gap-5 md:border-s md:border-vx-border md:px-7 md:pt-8 [@media(max-height:670px)]:gap-2">
          <div>
            <h2 id="motion-title" className="text-balance text-2xl font-bold tracking-tight md:pe-10">{book?.title || skill?.name || template.name}</h2>
            {skill ? <label className="mt-3 block text-sm">{say('subject')}
              <textarea className={field} maxLength={160} rows={3} value={project.subject}
                onChange={event=>patch({subject:event.target.value})}/>
            </label> : projectSlug ? <>
              <p className="mt-1 text-sm leading-5">{initial.subject}</p>
              <p className="mt-1 text-xs text-vx-fg-muted">{book ? say('starterExample') : say('projectPreviewNote')}</p>
            </> : <p className="mt-2 text-sm leading-5 text-vx-fg-muted [@media(max-height:670px)]:hidden">{template.direction}</p>}
          </div>
          <TemplatePhoto reference={reference} select={setReference} busy={reading} setBusy={setReading} say={say} />
          {(book || skill) && quote.total>0 && <span className="text-xs text-vx-fg-muted">
            {say('shotCost',{count:project.scenes.length,price:quote.selected.credits})}
          </span>}
          <ClipLength {...pricing} say={say} disabled={reading} />
          <div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-vx-border text-sm text-vx-fg-muted">
            <span aria-live="polite">{quote.total ? <>{quote.selected.draft.aspect || say('referenceRatio')} · {clipSummary(say, project.scenes.length, quote.selected.length)}</> : pricingLoading ? say('checking') : say('unpriced')}</span>
            <button type="button" disabled={reading} className="min-h-11 text-sm font-semibold text-vx-accent hover:underline" onClick={editTemplate}>{say('editTemplate')}</button>
          </div>
          <div className="sticky bottom-0 mt-auto bg-vx-base pb-5 pt-2 md:pb-7">
            <button type="button" className={generate} disabled={reading || pricingLoading || !!skill && (!project.subject.trim() || project.scenes.some(shot=>!shot.step.trim()))} onClick={quote.total ? reviewGeneration : live && (book || skill) ? editTemplate : reload}>
              {quote.total ? say('generateTotal', { total: quote.total }) : pricingLoading ? say('checking') : live && (book || skill) ? say('priceSettings') : say('priceRetry')}
            </button>
          </div>
        </div>}
      </div>
      {sequence && <MotionSequence simple key={sequence.id} initial={sequence} say={say} close={() => setSequence(null)} apply={assemble} next={setSequence} />}
    </Modal>
  );

  return (
    <Modal aria-labelledby="motion-title" restoreFocusRef={restoreFocus} onCancel={event => {
      if (event.target === event.currentTarget) close();
    }} className="items-center justify-center p-2 sm:p-6">
      <div className="max-h-[96dvh] w-full max-w-6xl overflow-y-auto overscroll-contain rounded-2xl border border-vx-border bg-vx-base">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-vx-border bg-vx-base px-5 py-3">
          <div>
            <p className="text-xs font-semibold text-vx-accent">{say('wordmark')} {template.collection}</p>
            <h2 id="motion-title" className="vx-display text-2xl">{book?.title || skill?.name || template.name}</h2>
            {projectSlug && <p className="text-sm text-vx-fg-muted">{project.subject}</p>}
          </div>
          <button type="button" className={primary + ' order-last w-full tabular-nums sm:order-none sm:ms-auto sm:w-auto'}
            disabled={discard || locked || pricingLoading} onClick={reviewGeneration}>
            {quote.total ? say('generateTotal',{total:quote.total}) : pricingLoading ? say('checking') : live ? say('priceSettings') : say('priceRetry')}
          </button>
          <button type="button" className={button} onClick={close}>{recording ? say('stop') : say('close')}</button>
        </header>
        {discard && <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-vx-border p-5">
          <strong>{say('discard')}</strong>
          <button className={primary} type="button" onClick={() => setDiscard(false)}>{say('keep')}</button>
          <button className={button} type="button" onClick={onClose}>{say('leave')}</button>
        </div>}
        <div inert={discard} className="grid items-start gap-6 p-4 sm:p-6 lg:grid-cols-[1.1fr_1fr]">
          <div className="min-w-0 lg:sticky lg:top-24">
            <canvas className="mx-auto max-h-[44dvh] max-w-full rounded-2xl border border-vx-border object-contain lg:max-h-[50dvh]" ref={canvas} width={width} height={height} aria-label={scene.title || template.name} />
            <div className="mt-3 flex items-center gap-3">
              <button type="button" className={button} disabled={busy} onClick={togglePlay}>{playing ? say('pause') : say('play')}</button>
              <input className="min-w-0 flex-1 accent-vx-accent" type="range" min={0} max={duration - 0.01} step={0.01} value={time} aria-label={say('seek')} disabled={busy} onChange={event => { setPlaying(false); setTime(Number(event.target.value)); }} />
              <span className="text-xs tabular-nums">{time.toFixed(1)} / {duration}s</span>
            </div>
            <details className="mt-3 rounded-xl border border-vx-border p-3 text-sm">
              <summary className="cursor-pointer font-semibold">{say('fileSizes')} · {project.movieSize||say('nativeSize')} / {project.frameSize||say('nativeSize')}</summary>
              <fieldset className="mt-3 min-w-0 space-y-2" disabled={locked}>
                {exportSizes('movieSize',say('videoSize'),videoSizes)}
                {exportSizes('frameSize',say('imageSize'),stillSizes)}
                <p className="text-xs text-vx-fg-muted">{say('fileSizeHelp')}</p>
              </fieldset>
            </details>
            {brief && !images.voice && !project.trim && project.scenes.every((_,i)=>images[i]) &&
              <CommercialReview brief={brief} project={project} say={say} assembled={images} disabled={locked}/>}
            <MotionCuts project={project} patch={patch} locked={locked} invalidCues={invalidCues} seek={setTime} say={say}/>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={primary} disabled={locked || !format || invalidCues} onClick={record}>
                {recording ? Math.floor(100 * (time-from) / (to-from)) + '%' : say('export') + (format ? (format.startsWith('video/mp4') ? say('mp4') : say('webm')) : '') + (to-from<duration?' · '+(to-from).toFixed(2)+' s':'')}
              </button>
              <button className={button} type="button" disabled={locked} onClick={() => {
                const frame = document.createElement('canvas');
                [frame.width,frame.height] = outputSize(project.ratio,project.frameSize,stillSizes);
                drawMotion(frame.getContext('2d'),template,project,time,motionFrame(project,images,reel,time,false));
                frame.toBlob(blob => {
                if (blob) downloadMotion(blob, template.id + '-' + (index + 1) + '.png');
                else setMessage(say('pngError'));
              }); }}>{say('still')}</button>
              <button type="button" className={button} disabled={locked} onClick={save}>{say('save')}</button>
              <button type="button" className={button} disabled={locked || invalidCues} onClick={exportPack}>{say('pack')}</button>
              <button type="button" className={button} disabled={locked} onClick={async () => {
                const link = new URL('/app/templates', window.location.origin);
                link.searchParams.set('collection', template.group);
                if(brief) link.searchParams.set(brief.route || 'brief',brief.key);
                else if(skill) link.searchParams.set('storySkill',skill.id);
                else if(projectSlug) link.searchParams.set('motionProject',projectSlug);
                else link.searchParams.set('motion', template.id);
                link.hash = 'motion-templates';
                try {
                  await navigator.clipboard.writeText(link.href);
                  setMessage(say('copied'));
                } catch { setMessage(link.href); }
              }}>{say('copyLink')}</button>
            </div>
            <label className="mt-3 block text-xs"><input type="checkbox" disabled={locked} checked={original} onChange={e=>setOriginal(e.target.checked)} /> {say('beforeAfter')}</label>
            {original && <p className="text-xs text-vx-fg-muted">{say('previewNote')}</p>}
            <p className="mt-3 text-xs leading-5 text-vx-fg-muted">
              {format ? say('exportInfo') : say('unsupported')}
            </p>
            <p className="mt-1 text-xs text-vx-fg-muted">{say('includes')}</p>
            <p className="text-sm text-vx-warn" role="status">{message}</p>
            {invalidCues && <p role="alert">{say('checkTranscript')}</p>}
            {publish && movie?.project===project && movie.images===images &&
              <MotionPublish key={movie.created} movie={movie.result} locked={locked} name={template.id} say={say} />}
          </div>
          <div className="min-w-0">
            <p className="mb-3 text-sm leading-6 text-vx-fg-body">{template.direction}</p>
            <div className="mb-3 space-y-2 rounded-2xl border border-vx-border bg-vx-panel p-3 text-sm">
              {quote.total ? <>
                <p className="font-bold">{quote.selected.name} · {kind==='video' ? say('video') : say('image')}</p>
                <p className="text-vx-accent">{say(project.scenes.length===1?'singleCost':'shotCost',{count:project.scenes.length,price:quote.selected.credits})}</p>
                <p className="text-xs text-vx-fg-muted">{say('pricingHint')}</p>
              </> : <p role="status">{pricingLoading ? say('checking') : say('unpriced')}</p>}
              <button className={button} type="button" disabled={locked} onClick={showOptions}>{say('changeSetup')}</button>
            </div>
            {base && (reelError ? <p role="status">{say('unavailable')}</p> : (
              <label className="mb-3 flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" checked={project.footage} disabled={playing || recording || loading} onChange={event => patch({ footage: event.target.checked })} />
                {say('background')}
              </label>
            ))}
            <fieldset disabled={locked} className="min-w-0 space-y-4 text-sm disabled:opacity-65">
              <legend className="sr-only">{say('settings')}</legend>
              <div ref={toolPanel} className="flex scroll-mt-44 flex-wrap gap-2">
                {Object.entries({ shop: say('store'), fit: say('transfer'), text: say('transcript'), story:say('guide'), layout:say('designPanel'), mock:say('mockOpen'), camera:say('cameraPanel'), art:say('pictureDesk'), campaign:say('adPanel') }).map(([key,title])=><button key={key} type="button" className={button+' aria-expanded:border-vx-accent'} aria-expanded={tool===key} onClick={()=>setTool(tool===key?'':key)}>{title}</button>)}
              </div>
              {tool==='story' && <StoryPlanner pricing={pricing} project={project} images={images} patch={update=>{
                if (update.scenes) setImages(current => current.slice(0,update.scenes.length));
                patch(update);
              }} seek={setTime} say={say}/>}
              {tool==='layout' && <LayoutSettings project={project} patch={patch} index={index} edit={edit} template={template} time={time}
                images={images} reel={reel} guides={guides} setGuides={setGuides} say={say}/>}
              {tool==='shop' && <ProductImport project={project} patch={patch} say={say} />}
              {tool==='fit' && <GarmentTransfer project={project} review={setSequence} say={say} />}
              {tool==='campaign' && <MotionCampaign project={project} images={images} say={say} apply={draft=>{
                setImages(current=>current.slice(0,draft.scenes.length));
                patch(draft);
                setTime(0);
              }}/>}
              {tool==='art' && <MotionArt initialItem={initialItem} project={project} index={index} catalog={catalog} say={say} review={setSequence}/>}
              {tool==='camera' && <MotionCamera key={index} project={project} index={index} patch={patch} edit={edit} available={!!(images[index]||reel)} nextPhoto={!!images[index+1] && !images[index+1].videoWidth} say={say}/>}
              {tool==='mock' && <MotionMockups initialProduct={startTool === 'mock' ? initialItem : undefined} frame={canvas} readPhoto={readPhoto} say={say} />}
              {tool==='text' && <MotionTranscript clip={sceneSource(images[index])} track={track} apply={applyTrack} project={project} patch={patch} seek={setTime} say={say} />}
              {projectsEnabled && <button type="button" className={button} aria-expanded={kitOpen} onClick={() => setKitOpen(!kitOpen)}>{say('kit')}</button>}
              {projectsEnabled && kitOpen && <WorkspaceColors say={say} apply={patch} />}
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <label>{say('brand')}<input className={field} value={project.brand} maxLength={32} onChange={event => patch({ brand: event.target.value })} /></label>
                <label>{say('accent')}<input type="color" className="mt-1 block h-11 w-16 cursor-pointer rounded-xl bg-vx-panel p-1" value={project.accent} onChange={event => patch({ accent: event.target.value })} /></label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label>{say('ratio')}
                  <select className={field} value={project.ratio} onChange={event => patch({ ratio: event.target.value })}>
                    {Object.keys(formats).map(ratio => <option key={ratio}>{ratio}</option>)}
                  </select>
                </label>
                <label>{say('length')}
                  <select className={field} value={project.seconds} onChange={event => {
                    const seconds = Number(event.target.value);
                    setTime((index + 0.45) * seconds);
                    patch({ seconds });
                  }}>
                    {sceneLengths.map(n => <option key={n} value={n}>{n}s</option>)}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {project.scenes.map((item, i) => <button type="button" key={i} className={button + ' min-w-11 aria-pressed:border-vx-accent aria-pressed:text-vx-accent'} aria-pressed={index === i} aria-label={say('scene', { count: i + 1 }) + ' ' + item.title} onClick={() => select(i)}>{i + 1}</button>)}
                <button type="button" className={button} disabled={project.scenes.length >= 8} onClick={() => changeOrder('add')}>{say('add')}</button>
              </div>
              <label className="block">{say('shotDirection')}<textarea className={field} rows={2} maxLength={200} value={scene.step} onChange={event=>edit('step',event.target.value)}/></label>
              <label className="block">{say('titleText')}<input className={field} maxLength={60} value={scene.title} onChange={event => edit('title', event.target.value)} /></label>
              <label className="block">{say('caption')}<input className={field} maxLength={100} value={scene.line} onChange={event => edit('line', event.target.value)} /></label>
              <div className="flex flex-wrap gap-2">
                {images[index] && <button type="button" className={button} onClick={()=>replace(null)}>{say('noMedia')}</button>}
                <input hidden ref={file} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={event => {
                  void attach(event.target.files?.[0]);
                  event.target.value = '';
                }} />
                <button type="button" className={button} onClick={() => file.current.click()}>{images[index] ? say('replaceMedia') : say('addMedia')}</button>
                <button type="button" className={button} onClick={() => setLibrary('image')}>{say('libraryImage')}</button>
                <button type="button" className={button} onClick={() => setLibrary('video')}>{say('libraryVideo')}</button>
                <input hidden multiple ref={photoSet} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
                  void importSet(Array.from(event.target.files || []));
                  event.target.value = '';
                }} />
                <button type="button" className={button} disabled={images.filter(Boolean).length >= 8} onClick={() => photoSet.current.click()}>{say('addSet')}</button>
                {images[index] && <button type="button" className={button} onClick={() => replace(null)}>{say('detachMedia')}</button>}
                <button type="button" className={button} disabled={!index} onClick={() => changeOrder(index - 1)}>{say('earlier')}</button>
                <button type="button" className={button} disabled={index === project.scenes.length - 1} onClick={() => changeOrder(index + 1)}>{say('later')}</button>
                <button type="button" className={button} disabled={project.scenes.length === 1} onClick={() => changeOrder('remove')}>{say('remove')}</button>
              </div>
              <button type="button" ref={shotPanel} aria-expanded={draft} className={button + ' scroll-mt-44 text-vx-accent'} onClick={() => setDraft(!draft)}>{say('plan')}</button>
              {draft && <>
                <label className="block">{say('subject')}<input className={field} value={project.subject} maxLength={160} onChange={event => patch({ subject: event.target.value })} /></label>
                <label className="block">{say('direction')}<textarea className={field} rows={3} value={project.direction} maxLength={600} onChange={event => patch({ direction: event.target.value })} /></label>
                <label className="block">{say('beat')}<input className={field} value={scene.step} maxLength={200} onChange={event => edit('step', event.target.value)} /></label>
                <PromptDraft pricing={pricing} project={generation} index={index} say={say} save={save} review={setSequence} />
              </>}
            </fieldset>
          </div>
        </div>
      </div>
      {sequence && <MotionSequence key={sequence.id} initial={sequence} hasMedia={sequence.variantScene === undefined ? images.some(Boolean) : !!images[sequence.variantScene]} say={say} close={() => setSequence(null)} apply={assemble} next={setSequence} />}
      {library && <LibraryPicker kind={library} mimeTypes={library === 'video' ? ['video/mp4', 'video/webm'] : ['image/jpeg', 'image/png', 'image/webp']} onClose={() => setLibrary(false)} onPick={asset => {
        setLibrary(false);
        void attach(null, asset);
      }} />}
    </Modal>
  );
}
