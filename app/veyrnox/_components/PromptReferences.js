'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { publicSlotMax } from '../../../lib/generationSourceSlots.mjs';
import { publicModelId } from '../../../lib/publicModelIds.js';
import { writeStudioDraft } from '../_lib/landingDraft';
import { templateImageFileError, writeTemplateMediaHandoff } from '../_lib/templateMediaHandoff';
import { workflowOffers } from '../_lib/createWorkflows';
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

// Only the files visible here cross into Create, once, in this tab. Video
// is read locally. These offers accept stills, not the source movie or audio.
export function usePromptReferences({ video, music, models, say, priceReady }) {
  const router = useRouter();
  const input = useRef(null);
  const pending = useRef(null);
  const [items, setItems] = useState([]);
  const [selected, select] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);
  const files = items.flatMap(item => item.frames);
  const attached = files.length > 0;
  const offers = workflowOffers(models, video ? 'animate' : 'edit').map(offer => offer.model);
  const fits = (model, count) => publicSlotMax(model.media.image) >= count;
  const choices = offers.filter(m => fits(m, files.length));
  const model = choices.find(item => item.id === selected) || choices[0];
  const blocked = busy || (attached && (!model || music || !priceReady));

  async function add(list) {
    if (!list.length || music || pending.current) return;
    const batch = Array.from(list);
    const count = batch.reduce((n, file) => n + (movies.includes(file.type) ? 3 : 1), files.length);
    if (!priceReady || !offers.length) { setError(say('unavailable')); return; }
    const eligible = offers.filter(m => fits(m, count));
    if (!eligible.length) { setError(say('limit')); return; }
    const minSide = Math.max(...eligible.map(m => m.media.image.minSide || 0));
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const next = [];
      for (const file of batch) {
        if (movies.includes(file.type)) {
          if (file.size > 100 * 1024 * 1024) throw Error('size');
          const { sampleClip } = await import('../_lib/motionPlayback.mjs');
          const frames = await sampleClip(file, [0, 0.5, 1], controller.signal, undefined, minSide);
          next.push({ file, frames });
        } else {
          if (!photos.includes(file.type) || templateImageFileError(file)) throw Error('format');
          const bitmap = await createImageBitmap(file);
          bitmap.close();
          next.push({ file, frames: [file] });
        }
        controller.signal.throwIfAborted();
      }
      setItems(old => old.concat(next));
    } catch {
      if (!controller.signal.aborted) setError(say('invalid'));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function review({ prompt, ratio, seconds, resolution, onStart }) {
    if (blocked || !attached) return;
    const key = 'ref-' + crypto.randomUUID();
    try {
      // A reference alone is enough. The suggested instruction stays editable in Create.
      const brief = !video ? 'editBrief' : items.some(item => item.frames.length > 1) ? 'clipBrief' : 'motionBrief';
      const value = prompt.trim() || say(brief);
      if (!writeStudioDraft(window.sessionStorage, { prompt: value, model: model.id, aspect: ratio })) throw Error('draft');
      const media = files.length === 1 ? { image: files[0] } : { images: files };
      if (!writeTemplateMediaHandoff(window, { templateId: key, modelId: model.id, ...media })) throw Error('media');
    } catch {
      setError(say('transfer'));
      return;
    }
    const query = new URLSearchParams({ model: publicModelId(model.id), references: key });
    if (ratio) query.set('aspect', ratio);
    if (resolution) query.set('resolution', resolution);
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
      onChange={event => { void add(event.target.files); event.target.value = ''; }} />
    <button type="button" disabled={busy} aria-label={say('reference')} title={say('reference')}
      className={styles.addMedia} onClick={() => input.current.click()}><Icon name="plus" size={18} /></button>
  </>;
  const message = busy ? say('reading') : blocked ? say('limit') : error || (items.some(i => i.frames.length > 1) && say('sampled'));
  const tray = (attached || message) && <div className={styles.attachments} aria-busy={busy}>
    {items.map(({ file, frames }, index) => <Thumbnail key={index} file={frames.length === 1 ? file : frames[1]} say={say}
      remove={() => { if (!busy) { setItems(items.filter((_, i) => index !== i)); setError(''); } }} />)}
    {message && <span role="status">{message}</span>}
  </div>;
  return { picker, tray, handlers, review, attached, blocked, choices, model, select, count: files.length };
}
