'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { motionText } from '../_lib/motionText.js';
import { useCatalog } from '../_lib/useCatalog.js';
import { motionOffers } from '../_lib/motionDraft.js';
import { writeStudioDraft } from '../_lib/landingDraft.js';
import { motionTemplates, formats, sceneLengths, shotPrompt } from '../_lib/motionTemplates.mjs';
import { drawMotion } from '../_lib/motionRenderer.mjs';
import { motionMedia } from '../_lib/motionMedia.mjs';
import { MotionSequence } from './MotionSequence.js';
import { planSequence } from '../_lib/motionSequence.js';
import { gatewayFetch } from '../_lib/gateway.js';
import { agentBrief, saveAgentBrief } from '../_lib/motionBrief.js';
import { motionFrame, motionVideo, pauseMotion } from '../_lib/motionPlayback.mjs';
import { downloadMotion, motionFormat, recordMotion, scenePack } from '../_lib/motionExport.mjs';
import { useProjectsEnabled } from './ProjectsFlag.js';
import { useEditorResource } from './editor/useEditorResource.js';
import { getStoredUserId, onSessionChange } from '../../lib/authClient.js';
import { Modal } from './Modal.js';
import { LibraryPicker } from './LibraryPicker.js';
import { ProductImport, GarmentTransfer } from './MotionShop.js';
import MotionTranscript from './MotionTranscript.js';
import { MotionPublish } from './MotionPublish.js';
import { usePublishEnabled } from './PublishFlag.js';
import { validateSubtitleCues } from '../_lib/subtitleTranscript.js';

const field = 'mt-1 min-h-11 w-full rounded-xl border border-vx-border bg-vx-base px-3 py-2 text-sm text-vx-fg focus:border-vx-accent';
const button = 'vx-press min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-accent disabled:opacity-45';
const primary = button + ' bg-vx-accent text-vx-accent-ink';

async function readPhoto(input) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(input.type) || input.size > 12 * 1024 * 1024) throw new Error('photo');
  const original = await createImageBitmap(input);
  const scale = 2048 / Math.max(original.width, original.height);
  if (scale >= 1) return original;
  try {
    return await createImageBitmap(original, {
      resizeWidth: Math.max(1, Math.round(original.width * scale)),
      resizeHeight: Math.max(1, Math.round(original.height * scale)),
    });
  } finally { original.close(); }
}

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

function PromptDraft({ project, index, say, save, review }) {
  const router = useRouter();
  const { live, models, loading, reload } = useCatalog();
  const [kind, setKind] = useState('video');
  const [choice, setChoice] = useState('');
  const [reference, setReference] = useState(null);
  const [picking, setPicking] = useState(false);
  const [brief, setBrief] = useState(null);
  const [failed, setFailed] = useState(false);
  const offers = live && !loading ? motionOffers(models, project, index, kind, !!reference) : [];
  const selected = offers.find(item => item.id === choice) || offers[0];
  const allPriced = selected && project.scenes.every((_, i) =>
    motionOffers(models, project, i, kind, !!reference).some(item => item.id === selected.id));

  function handoff() {
    if (!selected) return;
    try {
      const sources = reference ? { image: { assetId: reference.id, label: reference.label } } : undefined;
      if (writeStudioDraft(window.sessionStorage, { ...selected.draft, sources })) {
        router.push(selected.href);
        return;
      }
    } catch { /* Private browsing may block tab storage. */ }
    setFailed(true);
  }
  return (
    <div className="mt-4 space-y-3 rounded-2xl border border-vx-border p-4">
      <h4 className="font-bold">{say('generate')}</h4>
      <p className="text-sm text-vx-fg-muted">{say('generateInfo')}</p>
      {reference && <img src={reference.url} alt={reference.label} className="h-24 rounded-xl" />}
      <button className={button} type="button" onClick={() => reference ? setReference(null) : setPicking(true)}>
        {reference ? say('clearReference') : say('addReference')}
      </button>
      {picking && <LibraryPicker kind="image" mimeTypes={['image/jpeg', 'image/png', 'image/webp']}
        onClose={() => setPicking(false)} onPick={asset => { setPicking(false); setReference(asset); }} />}
      <textarea className={field} aria-label={say('prompt')} readOnly rows={4} value={shotPrompt(project, index, kind)} onFocus={event => event.target.select()} />
      <select aria-label={say('output')} className={field} value={kind} onChange={event => setKind(event.target.value)}>
        <option value="video">{say('video')}</option>
        <option value="image">{say('image')}</option>
      </select>
      {selected ? (
        <select className={field} aria-label={say('model')} value={selected.id} onChange={event => setChoice(event.target.value)}>
          {offers.map(offer => <option key={offer.id} value={offer.id}>
            {offer.name} · {offer.length ? offer.length + ' · ' : ''}{say('estimate', { count: offer.credits })}
          </option>)}
        </select>
      ) : <p className="text-sm" role="status">{loading ? say('checking') : say('unpriced')} {!loading && <button type="button" className="text-vx-accent" onClick={reload}>{say('retry')}</button>}</p>}
      {allPriced && <button className={primary} type="button" onClick={() => review(planSequence(project, kind, selected, reference ? project.scenes.map(() => reference.id) : null))}>
        {say('reviewAll', { count: project.scenes.length, total: selected.credits * project.scenes.length })}
      </button>}
      <div className="flex flex-wrap gap-2">
        <button className={button} type="button" onClick={save}>{say('save')}</button>
        <button className={button} type="button" aria-expanded={brief !== null} onClick={() => setBrief(brief === null ? agentBrief(project) : null)}>{say('agent')}</button>
        <button className={button} type="button" disabled={!selected} onClick={handoff}>{say('oneShot')}</button>
      </div>
      {brief !== null && <div className="space-y-2">
        <label>{say('agentBrief')}
          <textarea rows={5} className={field} value={brief} onChange={event => setBrief(event.target.value)} />
        </label>
        <p className="text-xs">{brief.length} / 500 · {say('agentReview')}</p>
        <button type="button" className={button} disabled={brief.trim().length < 3 || brief.length > 500} onClick={() => {
          if (saveAgentBrief(brief, project.ratio)) router.push('/app/video-agent?from=motion');
          else setFailed(true);
        }}>{say('openAgent')}</button>
      </div>}
      {failed && <p role="alert">{say('storage')}</p>}
    </div>
  );
}

export default function MotionStudio({ initial, resume, onClose }) {
  const { t } = useI18n();
  const say = useMemo(() => motionText(t), [t]);
  const template = motionTemplates.find(item => item.id === initial.template);
  const [project, setProject] = useState(initial);
  const [sequence, setSequence] = useState(null);
  // On recovery the outer native dialog must enter the top layer first.
  useEffect(() => {
    if (!resume) return;
    const frame = requestAnimationFrame(() => setSequence(resume));
    return () => cancelAnimationFrame(frame);
  }, [resume]);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [movie, setMovie] = useState(null);
  const [tool, setTool] = useState('');
  const publish = usePublishEnabled();
  const [message, setMessage] = useState('');
  const [time, setTime] = useState(0);
  const [images, setImages] = useState([]);
  const [background, setBackground] = useState(null);
  const [reelError, setReelError] = useState(false);
  const base = motionMedia(template.id);
  const reel = project.footage ? background : null;
  const [loading, setLoading] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [draft, setDraft] = useState(false);
  const shotPanel = useRef(null);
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
  const index = Math.min(project.scenes.length - 1, Math.floor(time / project.seconds));
  const scene = project.scenes[index];
  const [width, height] = formats[project.ratio];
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
    if (!base) return;
    const controller = new AbortController();
    let clip;
    motionVideo(base + '.mp4', controller.signal).then(video => {
      if (controller.signal.aborted) return video.close();
      clip = video;
      setBackground(video);
    }).catch(() => { if (!controller.signal.aborted) setReelError(true); });
    return () => { controller.abort(); clip?.close(); };
  }, [base]);
  useEffect(() => () => pauseMotion(images, reel), [images, reel]);
  useEffect(() => {
    if (recording || loading) return;
    const ctx = canvas.current.getContext('2d');
    if (!ctx) return;
    const pictures = motionFrame(project, images, reel, time, playing, () => {
      setPlaying(false);
      setMessage(say('playError'));
    });
    const paint = () => drawMotion(ctx, template, project, time, pictures);
    const media = pictures[index];
    if (media?.seeking && !playing) {
      media.addEventListener('seeked', paint, { once: true });
      return () => media.removeEventListener('seeked', paint);
    }
    paint();
  }, [template, project, time, index, recording, loading, images, reel, playing, say]);
  useEffect(() => {
    if (!playing) return;
    let frame, last = performance.now();
    const tick = now => {
      const elapsed = (now - last) / 1000;
      last = now;
      setTime(current => (current + elapsed) % duration);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration]);

  function close() {
    if (recording) { exportJob.current?.abort(); return; }
    setPlaying(false);
    if (dirty) setDiscard(true);
    else onClose();
  }
  function patch(update) {
    setProject(current => {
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
        staged.push(plan.kind === 'video' ? await motionVideo(blob, signal) : await readPhoto(blob));
      }
      current();
      images.forEach(release);
      staged.forEach(media => resources.current.add(media));
      setImages(staged);
      setTime(0);
      setDraft(false);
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
      const bitmap = video ? await motionVideo(input) : await readPhoto(input);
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
      setTime(0);
    }
  }

  return (
    <Modal aria-labelledby="motion-title" onCancel={close} className="items-center justify-center p-2 sm:p-6">
      <div className="max-h-[96dvh] w-full max-w-6xl overflow-y-auto overscroll-contain rounded-2xl border border-vx-border bg-vx-base">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-vx-border bg-vx-base px-5 py-3">
          <div>
            <p className="text-xs font-semibold text-vx-accent">{say('wordmark')} {template.collection}</p>
            <h2 id="motion-title" className="vx-display text-2xl">{template.name}</h2>
          </div>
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
              <button type="button" className={button} disabled={busy} onClick={() => setPlaying(!playing)}>{playing ? say('pause') : say('play')}</button>
              <input className="min-w-0 flex-1 accent-vx-accent" type="range" min={0} max={duration - 0.01} step={0.01} value={time} aria-label={say('seek')} disabled={busy} onChange={event => { setPlaying(false); setTime(Number(event.target.value)); }} />
              <span className="text-xs tabular-nums">{time.toFixed(1)} / {duration}s</span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={primary} disabled={locked || !format || invalidCues} onClick={record}>
                {recording ? Math.floor(100 * time / duration) + '%' : say('export') + (format ? (format.startsWith('video/mp4') ? say('mp4') : say('webm')) : '')}
              </button>
              <button className={button} type="button" disabled={locked} onClick={() => canvas.current.toBlob(blob => {
                if (blob) downloadMotion(blob, template.id + '-' + (index + 1) + '.png');
                else setMessage(say('pngError'));
              })}>{say('still')}</button>
              <button type="button" className={button} disabled={locked} onClick={save}>{say('save')}</button>
              <button type="button" className={button} disabled={locked || invalidCues} onClick={exportPack}>{say('pack')}</button>
              <button type="button" className={button} disabled={locked} onClick={async () => {
                const link = new URL('/app/templates', window.location.origin);
                link.searchParams.set('collection', template.group);
                link.searchParams.set('motion', template.id);
                link.hash = 'motion-templates';
                try {
                  await navigator.clipboard.writeText(link.href);
                  setMessage(say('copied'));
                } catch { setMessage(link.href); }
              }}>{say('copyLink')}</button>
            </div>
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
            <button className={button + ' mb-3 text-vx-accent'} type="button" disabled={locked} onClick={() => {
              setDraft(true);
              requestAnimationFrame(() => shotPanel.current?.scrollIntoView({ block: 'start' }));
            }}>{say('build')}</button>
            {base && (reelError ? <p role="status">{say('unavailable')}</p> : (
              <label className="mb-3 flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" checked={project.footage} disabled={playing || recording || loading} onChange={event => patch({ footage: event.target.checked })} />
                {say('background')}
              </label>
            ))}
            <fieldset disabled={locked} className="min-w-0 space-y-4 text-sm disabled:opacity-65">
              <legend className="sr-only">{say('settings')}</legend>
              <div className="flex flex-wrap gap-2">
                {Object.entries({ shop: say('store'), fit: say('transfer'), text: say('transcript') }).map(([key,title])=><button key={key} type="button" className={button+' aria-expanded:border-vx-accent'} aria-expanded={tool===key} onClick={()=>setTool(tool===key?'':key)}>{title}</button>)}
              </div>
              {tool==='shop' && <ProductImport project={project} patch={patch} say={say} />}
              {tool==='fit' && <GarmentTransfer project={project} review={setSequence} say={say} />}
              {tool==='text' && <MotionTranscript project={project} patch={patch} seek={setTime} say={say} />}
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
              <p className="text-vx-accent">{scene.step}</p>
              <label className="block">{say('titleText')}<input className={field} maxLength={60} value={scene.title} onChange={event => edit('title', event.target.value)} /></label>
              <label className="block">{say('caption')}<input className={field} maxLength={100} value={scene.line} onChange={event => edit('line', event.target.value)} /></label>
              <div className="flex flex-wrap gap-2">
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
              <button type="button" ref={shotPanel} aria-expanded={draft} className={button + ' scroll-mt-24 text-vx-accent'} onClick={() => setDraft(!draft)}>{say('plan')}</button>
              {draft && <>
                <label className="block">{say('subject')}<input className={field} value={project.subject} maxLength={160} onChange={event => patch({ subject: event.target.value })} /></label>
                <label className="block">{say('direction')}<textarea className={field} rows={3} value={project.direction} maxLength={600} onChange={event => patch({ direction: event.target.value })} /></label>
                <label className="block">{say('beat')}<input className={field} value={scene.step} maxLength={200} onChange={event => edit('step', event.target.value)} /></label>
                <PromptDraft project={project} index={index} say={say} save={save} review={setSequence} />
              </>}
            </fieldset>
          </div>
        </div>
      </div>
      {sequence && <MotionSequence key={sequence.id} initial={sequence} hasMedia={images.some(Boolean)} say={say} close={() => setSequence(null)} apply={assemble} next={setSequence} />}
      {library && <LibraryPicker kind={library} mimeTypes={library === 'video' ? ['video/mp4', 'video/webm'] : ['image/jpeg', 'image/png', 'image/webp']} onClose={() => setLibrary(false)} onPick={asset => {
        setLibrary(false);
        void attach(null, asset);
      }} />}
    </Modal>
  );
}
