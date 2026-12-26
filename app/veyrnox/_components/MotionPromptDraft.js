'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { writeStudioDraft } from '../_lib/landingDraft.js';
import { planSequence, planVersions } from '../_lib/motionSequence.js';
import { agentBrief, saveAgentBrief } from '../_lib/motionBrief.js';
import { shotPrompt } from '../_lib/motionTemplates.mjs';
import { LibraryPicker } from './LibraryPicker.js';
import { field, button, primary } from './motionControls.js';
import { clipSummary } from '../_lib/motionDraft.js';
import styles from './StudioPicker.module.css';

export async function readPhoto(input) {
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

export function TemplatePhoto({ reference, select, say, busy, setBusy }) {
  const [library, setLibrary] = useState(false);
  const [error, setError] = useState(false);
  const file = useRef(null);
  async function choose(input) {
    if (!input) return;
    setBusy(true);
    setError(false);
    try {
      const bitmap = await readPhoto(input);
      bitmap.close();
      if (file.current) select({ file: input, label: input.name });
    } catch {
      if (file.current) {
        select(null);
        setError(true);
      }
    }
    finally { if (file.current) setBusy(false); }
  }
  return (
    <fieldset disabled={busy} aria-busy={busy} className="min-w-0">
      <legend className="mb-2 text-sm font-medium text-vx-fg-body">{say('optionalPhoto')}</legend>
      <input ref={file} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
        const input = event.target.files?.[0];
        event.target.value = '';
        void choose(input);
      }} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" onClick={() => file.current.click()} aria-label={say(reference ? 'changePhoto' : 'choosePhoto')}
          className="grid h-20 min-w-20 place-items-center overflow-hidden rounded-xl border border-dashed border-vx-accent/60 bg-vx-accent/5 text-sm font-semibold hover:bg-vx-accent/10 md:h-24">
          {reference ? <ReferenceImage className="size-20 object-cover md:size-24" reference={reference} />
            : <span className="grid justify-items-center gap-1 px-5"><svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current text-vx-accent" strokeWidth="2"><path d="M12 4v16M4 12h16" /></svg>{say('choosePhoto')}</span>}
        </button>
        <div className="flex flex-col items-start text-sm font-semibold">
          <button type="button" className="min-h-11 text-vx-accent hover:underline" onClick={() => setLibrary(true)}>{say('pickPhoto')}</button>
          {reference && <button type="button" className="min-h-11 text-vx-fg-muted hover:underline" onClick={() => { setError(false); select(null); }}>{say('clearReference')}</button>}
        </div>
      </div>
      {reference?.file && <p className="mt-2 text-xs text-vx-fg-muted">{say('photoNotice')}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-vx-warn">{say('fileError')}</p>}
      {library && <LibraryPicker kind="image" mimeTypes={['image/jpeg', 'image/png', 'image/webp']}
        onClose={() => setLibrary(false)} onPick={asset => { setError(false); select(asset); setLibrary(false); }} />}
    </fieldset>
  );
}

export function ReferenceImage({ reference, className }) {
  const image = useRef(null);
  useEffect(() => {
    if (!reference.file) return;
    const url = URL.createObjectURL(reference.file);
    image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [reference]);
  return <img ref={image} src={reference.url || undefined} alt={reference.label} className={className} />;
}

export function ClipLength({ lengths, selected, offers, choice, setClipLength, setChoice, say, disabled = false }) {
  const { t } = useI18n();
  if (!selected) return null;
  const index = lengths.findIndex(n => selected.length === n + 's');
  const steps = index === -1 ? [null, ...lengths] : lengths;
  const position = Math.max(index, 0);
  return <div className="min-w-0 text-sm">
    <span className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
      <span>{say('sourceLength')}</span>
      <select aria-label={say('cardModel')} value={choice} disabled={disabled}
        className="min-h-8 max-w-full truncate rounded-lg bg-vx-panel px-2 text-xs"
        onChange={event => setChoice(event.target.value)}>
        <option value="">{t('app.canvasV2.auto')}{!choice && ' · ' + selected.name}</option>
        {offers.map(offer => <option key={offer.id} value={offer.id}>
          {offer.name} · {offer.available.length > 1 ? offer.available.join(' / ') + 's' : offer.length}
        </option>)}
      </select>
    </span>
    <span className={styles.rail} style={{ '--wash': 'rgb(var(--vx-fg) / .055)' }}>
      {steps.length > 1 ? <input type="range" className={styles.range} min={0} max={steps.length-1} step={1}
        aria-label={say('sourceLength')} aria-valuetext={selected.length}
        value={position} disabled={disabled} style={{ '--p': position / (steps.length-1) }}
        onChange={event => setClipLength(steps[Number(event.target.value)])} />
        : <small className="grow text-vx-fg-muted">{say('defaultLength')}</small>}
      <span>{selected.length}</span>
    </span>
  </div>;
}

export function PromptDraft({ project, index, say, save, review, pricing }) {
  const router = useRouter();
  const { kind, setKind, setChoice, reference, setReference, offers, selected, total, loading, reload } = pricing;
  const [count,setCount] = useState(1);
  const {requested,setClipLength} = pricing;
  const agentSupported = ['9:16','1:1','16:9'].includes(project.ratio);
  const [picking, setPicking] = useState(false);
  const [brief, setBrief] = useState(null);
  const [failed, setFailed] = useState(false);
  function handoff() {
    if (!selected || reference?.file) return;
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
      <p className="text-sm text-vx-fg-muted">{say(reference?.file ? 'photoNotice' : 'generateInfo')}</p>
      {reference && <ReferenceImage reference={reference} className="h-24 rounded-xl" />}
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
      {kind==='video' && <ClipLength {...pricing} say={say} />}
      {requested && <button type="button" className="min-h-11 text-sm text-vx-accent" onClick={() => {
        setClipLength(null);
      }}>{say('defaultLength')}</button>}
      {selected ? kind !== 'video' && (
        <select className={field} aria-label={say('model')} value={selected.id} onChange={event => setChoice(event.target.value)}>
          {offers.map(offer => <option key={offer.id} value={offer.id}>
            {offer.name} · {offer.length ? offer.length + ' · ' : ''}{say('estimate', { count: offer.credits })}
          </option>)}
        </select>
      ) : <p className="text-sm" role="status">{loading ? say('checking') : say('unpriced')} {!loading && <button type="button" className="text-vx-accent" onClick={reload}>{say('retry')}</button>}</p>}
      {total && kind==='video' && <p className="text-sm text-vx-fg-muted" aria-live="polite">{clipSummary(say, project.scenes.length, selected.length)}</p>}
      {total && <button className={primary} type="button" onClick={() => review(planSequence(project, kind, selected, reference?.id ? project.scenes.map(() => reference.id) : null, reference?.file))}>
        {say('reviewAll', { count: project.scenes.length, total })}
      </button>}
      {selected && <div className="space-y-2 border-t border-vx-border pt-3">
        <label className="block">{say('takeCount')}
          <select className={field} value={count} onChange={e=>setCount(Number(e.target.value))}>
            {Array.from({length:4},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}
          </select>
        </label>
        <p className="text-xs text-vx-fg-muted">{say('takeHelp')}</p>
        <button className={button} type="button" onClick={()=>review(planVersions(project,kind,selected,index,count,reference?.id,reference?.file))}>
          {say(count===1?'takeOne':'takeQuote',{count,total:selected.credits*count})}
        </button>
      </div>}
      {!agentSupported && <p className="text-xs text-vx-fg-muted">{say('agentRatios')}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={button} type="button" onClick={save}>{say('save')}</button>
        <button className={button} type="button" aria-expanded={brief !== null} disabled={!agentSupported} onClick={() => setBrief(brief === null ? agentBrief(project) : null)}>{say('agent')}</button>
        {!reference?.file && <button className={button} type="button" disabled={!selected} onClick={handoff}>{say('oneShot')}</button>}
      </div>
      {agentSupported && brief !== null && <div className="space-y-2">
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
