'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useCatalog } from '../_lib/useCatalog.js';
import { motionOffers } from '../_lib/motionDraft.js';
import { writeStudioDraft } from '../_lib/landingDraft.js';
import { planSequence } from '../_lib/motionSequence.js';
import { agentBrief, saveAgentBrief } from '../_lib/motionBrief.js';
import { shotPrompt } from '../_lib/motionTemplates.mjs';
import { LibraryPicker } from './LibraryPicker.js';
import { field, button, primary } from './motionControls.js';

export function PromptDraft({ project, index, say, save, review }) {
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
