'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { publicSlotMax } from '../../../lib/generationSourceSlots.mjs';
import { publicModelId } from '../../../lib/publicModelIds.js';
import { writeStudioDraft } from '../_lib/landingDraft';
import { templateImageFileError, writeTemplateMediaHandoff } from '../_lib/templateMediaHandoff';
import { workflowOffers } from '../_lib/createWorkflows';
import { clipOptions, nativeClipOffer, nativeEndpoints, referenceModel, referencePlan } from '../_lib/referencePlan.mjs';
import { useOwnerProofCatalog } from '../_lib/useOwnerProofModels.js';
import { Icon } from './Icon';
import styles from './StudioFrame.module.css';

const photos = ['image/jpeg', 'image/png', 'image/webp'];
const movies = ['video/mp4', 'video/webm', 'video/quicktime'];

function Thumbnail({ file, remove, say }) {
  const image = useRef(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <button type="button" className={styles.thumb} onClick={remove} title={file.name}
    aria-label={say('remove') + ' · ' + file.name}>
    <img ref={image} alt="" />
    <span><Icon name="close" size={13} /></span>
  </button>;
}

// Only the files visible here cross into Create, once, in this tab. Full
// video upload is a separate, explicit choice with a measured price.
export function usePromptReferences({ video, music, models, say, priceReady, textModel }) {
  const router = useRouter();
  const input = useRef(null);
  const pending = useRef(null);
  const [items, setItems] = useState([]);
  const [intent, setIntent] = useState('');
  const [whole, setWhole] = useState(null);
  const clipCatalog = useOwnerProofCatalog(models);
  const picking = useRef('');
  const [selected, select] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);
  const plan = referencePlan(items, video, intent);
  const files = plan.frames;
  const attached = files.length > 0;
  const offers = workflowOffers(models, video ? 'animate' : 'edit').map(offer => offer.model);
  const pairs = video ? workflowOffers(clipCatalog, 'frames').filter(row => row.end).map(row => row.model) : [];
  const fits = (model, count) => publicSlotMax(model.media.image) >= count;
  const endpoints = plan.mode === 'frames' ? pairs.filter(m => nativeEndpoints(m, { images: files, finish: plan })) : [];
  const choices = [...endpoints, ...offers.filter(m => fits(m, files.length) && !endpoints.includes(m))];
  const model = referenceModel(choices, selected, textModel, endpoints.length > 0);
  const canChooseFrames = !model && priceReady && !music && plan.mode === 'reference'
    && plan.modes.includes('frames') && pairs.length > 0;
  const original = items.length === 1 ? items[0].file : null;
  const clip = priceReady && !music && video && nativeClipOffer(clipCatalog, plan.mode, original, items[0]?.seconds);
  const fullClip = clip && whole?.file === original && whole.modelId === clip.id && whole.credits === clip.credits
    ? { file: original, model: clip, back: () => setWhole(null),
      brief: say(plan.mode === 'extend' ? 'fullExtend' : 'fullRestyle') } : null;
  const blocked = busy || (attached && (!model || music || !priceReady));

  function choose(intent = '', wholeClip = false) {
    picking.current = { intent, wholeClip };
    const clip = intent === 'extend' || intent === 'restyle';
    input.current.accept = wholeClip ? 'video/mp4' : (clip ? movies : intent === 'animate' ? photos : [...photos, ...movies]).join(',');
    input.current.multiple = !clip && intent !== 'animate';
    input.current.click();
  }

  async function add(list, operation = '', wholeClip = false) {
    if (!list.length || music || pending.current) return;
    const batch = Array.from(list);
    const movie = operation === 'extend' || operation === 'restyle';
    const oneClip = batch.length === 1 && movies.includes(batch[0].type);
    const allPhotos = batch.every(file => photos.includes(file.type));
    const frameClip = operation === 'frames' && oneClip;
    if (movie && !oneClip) { setError(say('pickClip')); return; }
    if (operation === 'frames' && (items.length || (!oneClip && !(batch.length === 2 && allPhotos)))) {
      setError(say('pickPair')); return;
    }
    const count = operation === 'extend' ? 1 : frameClip ? 2 : batch.reduce((n, file) => n + (movies.includes(file.type) ? 3 : 1),
      items.reduce((n, item) => n + item.frames.length, 0));
    const pair = video && count === 2 && (allPhotos || frameClip) && pairs.length > 0;
    if (!priceReady || (!wholeClip && !offers.length && !pair)) { setError(say('unavailable')); return; }
    const eligible = offers.filter(m => fits(m, count));
    if (pair) eligible.push(...pairs);
    if (!wholeClip && !eligible.length) { setError(say('limit')); return; }
    const minSide = wholeClip ? 0 : Math.max(...eligible.map(m => m.media.image.minSide || 0));
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const next = [];
      for (const file of batch) {
        if (movies.includes(file.type)) {
          if (file.size > 100 * 1024 * 1024) throw Error('size');
          const { sampleClipWithDuration } = await import('../_lib/motionPlayback.mjs');
          const positions = frameClip ? [0, 1] : [0, 0.5, 1];
          const sample = await sampleClipWithDuration(file, positions, controller.signal, undefined, minSide);
          if (frameClip) {
            // Keep only the two stills, independently swappable and removable.
            for (const frame of sample.frames) next.push({ file: frame, frames: [frame] });
          } else {
            next.push({ file, ...sample });
          }
        } else {
          if (!photos.includes(file.type) || templateImageFileError(file)) throw Error('format');
          const bitmap = await createImageBitmap(file);
          bitmap.close();
          next.push({ file, frames: [file] });
        }
        controller.signal.throwIfAborted();
      }
      // An explicit model choice must never fall back to generating from sampled frames.
      const native = wholeClip && !items.length && nativeClipOffer(clipCatalog, operation, next[0].file, next[0].seconds);
      if (wholeClip && !native) { setError(say('pickClip')); return; }
      setItems(old => old.concat(next));
      // Only an explicit Frames choice can turn an ordinary photo into an end frame.
      setIntent(operation);
      setWhole(native ? { file: next[0].file, modelId: native.id, credits: native.credits } : null);
      // Keep the chosen photo model available when the user adds another photo.
      if (!attached || (video && !allPhotos)) select('');
    } catch {
      if (!controller.signal.aborted) setError(say('invalid'));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function review({ prompt, ratio, seconds, resolution, saveSize, onStart }) {
    if (blocked || !attached || fullClip) return;
    const key = 'ref-' + crypto.randomUUID();
    try {
      // A reference alone is enough. The suggested instruction stays editable in Create.
      const value = prompt.trim() || say(plan.brief);
      if (!writeStudioDraft(window.sessionStorage, { prompt: value, model: model.id, aspect: ratio })) throw Error('draft');
      const media = files.length === 1 ? { image: files[0] } : { images: files };
      const finish = Object.keys(plan.files).length ? { mode: plan.mode, files: plan.files, lockEndpoints: plan.lockEndpoints } : null;
      if (!writeTemplateMediaHandoff(window, { templateId: key, modelId: model.id, ...media, finish })) throw Error('media');
    } catch {
      setError(say('transfer'));
      return;
    }
    const query = new URLSearchParams({ model: publicModelId(model.id), references: key });
    if (ratio) query.set('aspect', ratio);
    if (resolution) query.set('resolution', resolution);
    if (saveSize) query.set('saveSize', saveSize);
    if (video) query.set('duration', seconds + 's');
    onStart?.();
    router.push('/app/create?' + query);
  }

  const handlers = music ? {} : {
    onDragOver: event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); },
    onDrop: event => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      void add(event.dataTransfer.files);
    },
    onPaste: event => {
      if (!event.clipboardData.files.length) return;
      event.preventDefault();
      void add(event.clipboardData.files);
    },
  };
  const picker = !music && <>
    <input type="file" hidden multiple ref={input} accept={[...photos, ...movies].join(',')} data-testid="prompt-references"
      onChange={event => { void add(event.target.files, picking.current.intent, picking.current.wholeClip); event.target.value = ''; }} />
    <button type="button" disabled={busy} aria-label={say('reference')} title={say('reference')}
      className={styles.addMedia} onClick={() => choose()}><Icon name="plus" size={18} /></button>
  </>;
  const note = endpoints.includes(model) ? 'nativeFrames'
    : plan.mode === 'extend' ? 'extendNote' : plan.mode === 'frames' ? 'framesNote'
    : plan.mode === 'restyle' ? 'restyleNote' : items.some(i => i.frames.length > 1) && 'sampled';
  const message = busy ? say('reading') : canChooseFrames ? error : blocked ? say('limit') : error || (note && say(note));
  const tray = (attached || message) && <div className={styles.attachments} aria-busy={busy}>
    {items.map(({ file, frames }, index) => <Thumbnail key={index} file={frames.length === 1 ? file : frames[1]} say={say}
      remove={() => { if (!busy) { setItems(items.filter((_, i) => index !== i)); setIntent(''); setError(''); } }} />)}
    {video && plan.modes.includes('frames') && <button type="button" disabled={busy} aria-label={say('reverse')}
      title={say('reverse')} className="grid size-11 place-items-center rounded-full hover:bg-vx-field"
      onClick={() => setItems([...items].reverse())}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <path d="M4 7h16l-4-4m4 14H4l4 4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>}
    {message && <span role="status">{message}</span>}
    {canChooseFrames && <button type="button" disabled={busy} className="min-h-10 rounded-full border border-vx-border px-3"
      onClick={() => setMode('frames')}>{say('mode.frames')}</button>}
    {clip && <button type="button" disabled={busy} className="min-h-10 rounded-full border border-vx-border px-3"
      onClick={() => setWhole({ file: original, modelId: clip.id, credits: clip.credits })}>{say('wholeClip')}</button>}
  </div>;
  function setMode(key) {
    setIntent(key);
    if (key !== 'frames' || !pairs.some(item => item.id === selected)) select('');
    setError('');
  }
  return { picker, tray, handlers, review, attached, blocked, choices, model, select, fullClip, count: files.length,
    options: { clips: video && priceReady && !attached && !busy ? clipOptions(clipCatalog) : [], mode: plan.mode, modes: plan.modes, setMode, choose } };
}
