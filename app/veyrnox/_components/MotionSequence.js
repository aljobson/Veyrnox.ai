'use client';

import { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal.js';
import { generate } from './motionControls.js';
import { useOfferBalance, usePaidPress } from './HardPaywallFlag.js';
import { usePublishEnabled } from './PublishFlag.js';
import { useCatalog } from '../_lib/useCatalog.js';
import { useAssetUrl } from '../_lib/useAssetUrl.js';
import { makeIdempotencyKey } from '../_lib/gateway.js';
import { getStoredUserId } from '../../lib/authClient.js';
import { uploadSourceFile } from '../_lib/uploadSourceFile.js';
import { mediaGenerationSources } from '../_lib/chatMedia.js';
import { shotPrompt } from '../_lib/motionTemplates.mjs';
import { clipSummary, motionOffers } from '../_lib/motionDraft.js';
import { currentPrice, planSequence, runSequence, savedSequence } from '../_lib/motionSequence.js';

const button = 'vx-press rounded-full border border-vx-border px-4 py-3 text-sm font-bold hover:border-vx-accent disabled:opacity-50';
const primary = button + ' bg-vx-accent text-vx-accent-ink';

function Result({ id, kind, name, say, reference }) {
  const { url, onLoad, onError, retry, error } = useAssetUrl(id);
  const [open, setOpen] = useState(false);
  if (!open || error) return <button className={button} type="button" onClick={() => { setOpen(true); retry(); }}>
    {error ? say('retryPreview') : reference ? say('viewReference') : say('viewShot')}
  </button>;
  if (!url) return <span role="status">{say('loadingShot')}</span>;
  return kind === 'video'
    ? <video className="max-h-72 max-w-full rounded-xl" controls playsInline muted src={url} onLoadedData={onLoad} onError={onError} aria-label={name} />
    : <img className="max-h-72 max-w-full rounded-xl" src={url} alt={name} onLoad={onLoad} onError={onError} />;
}

export function MotionSequence({ initial, say, close, apply, hasMedia, next, simple = false }) {
  const [plan, setPlan] = useState(initial);
  const [warning, setWarning] = useState('');
  const [busy, setBusy] = useState(false);
  const [replace, setReplace] = useState(false);
  const [replaceMedia, setReplaceMedia] = useState(false);
  const [consent, setConsent] = useState(false);
  const [animation, setAnimation] = useState('');
  const [other] = useState(() => {
    const saved = savedSequence();
    return saved && saved.id !== initial.id;
  });
  const controller = useRef(null);
  const guard = usePaidPress();
  const publish = usePublishEnabled();
  const needsConsent = !!(plan.references || plan.garment || plan.file || plan.upload);
  const balance = useOfferBalance(true);
  const { live, loading, models, reload } = useCatalog();
  const { project, shots, credits, kind } = plan;
  const versions = plan.variantScene !== undefined;
  const [take, setTake] = useState(0);
  const remaining = shots.filter(shot => !shot.id).length;
  const failed = shots.findIndex(shot => shot.failed);
  const complete = shots.every(shot => shot.state === 'succeeded');
  const options = complete && !versions && kind === 'image' && live && !loading
    ? motionOffers(models, project, 0, 'video', true).filter(offer =>
      shots.every((_, i) => motionOffers(models, project, i, 'video', true).some(item => item.id === offer.id)))
    : [];
  const animator = options.find(item => item.id === animation) || options[0];
  const total = credits * remaining;
  const valid = live && !loading && currentPrice(plan, models);
  const active = shots.some(shot => shot.id && !shot.failed && shot.state !== 'succeeded');
  useEffect(() => () => controller.current?.abort(), []);

  async function work(action) {
    if (controller.current) return;
    const job = new AbortController();
    controller.current = job;
    setWarning('');
    setBusy(true);
    let uploading = false;
    try {
      if (action === 'apply') {
        await apply(versions ? {...plan,shots:[plan.shots[take]]} : plan, job.signal);
        if (!job.signal.aborted) close();
      } else {
        let ready = plan;
        if (plan.file) {
          if (action !== 'pay' || !consent || !valid || (other && !replace)) return;
          uploading = true;
          const { file, ...draft } = plan;
          const checkOwner = () => {
            if (!plan.owner || plan.owner !== getStoredUserId() || job.signal.aborted) throw Error('stopped');
          };
          checkOwner();
          const { source_keys: keys } = await mediaGenerationSources(models.find(model => model.id === plan.model),
            { image: { file } }, input => {
              checkOwner();
              return uploadSourceFile(input, { signal: job.signal });
            }, { strict: true });
          checkOwner();
          if (keys.length !== 1 || !keys[0].key) throw Error('source');
          ready = { ...draft, upload: keys[0].key };
          uploading = false;
          setPlan(ready);
        }
        await runSequence(ready, { signal: job.signal, approved: action === 'pay', consent, replace, update: setPlan });
      }
    } catch (error) {
      if (!job.signal.aborted) {
        if (action === 'apply') setWarning(say('attachFailed'));
        else if (error.code === 'price_changed') setWarning(say('priceChanged'));
        else if (error.name === 'QuotaExceededError' || error.name === 'SecurityError') setWarning(say('nospace'));
        else setWarning(say(uploading ? 'photoRetry' : 'interrupted'));
      }
    } finally {
      controller.current = null;
      setBusy(false);
    }
  }
  function cancel() {
    controller.current?.abort();
    close();
  }
  function retake(i) {
    setWarning('');
    setPlan({ ...plan, shots: shots.map((shot, index) => index === i ? { key: makeIdempotencyKey() } : shot) });
  }
  const status = shot => {
    if (shot.failed) return say('failedShot');
    if (shot.state === 'succeeded') return say('finishedShot');
    return shot.id ? say('submittedShot') : say('pendingShot');
  };

  return (
    <Modal aria-labelledby="sequence-heading" onCancel={cancel} className="items-center justify-center p-3">
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-vx-border bg-vx-base">
        <header className="flex items-start justify-between gap-3 p-5">
          <div>
            <h2 id="sequence-heading" className="vx-display text-2xl">{simple && !busy && !shots.some(shot => shot.id) ? say('confirmVideo') : versions ? say(shots.length===1?'oneTakeHeader':'takeHeader',{scene:plan.variantScene+1,count:shots.length}) : say('sequence')}</h2>
            <p className="mt-2 text-sm">{plan.name} · {plan.aspect || say('referenceRatio')} · {shots.length} × {credits} {say('each')}{plan.length && ' · ' + (versions ? plan.length : clipSummary(say, shots.length, plan.length))}</p>
          </div>
          <button type="button" className={button} onClick={cancel}>{say('close')}</button>
        </header>
        <p className="px-5 pb-4 text-sm leading-6 text-vx-fg-muted">{say(simple ? 'confirmHelp' : 'sequenceHelp')}</p>
        {(!simple || busy || shots.some(shot => shot.id)) && <ol className="space-y-3 p-5">
          {shots.map((shot, i) => (
            <li key={shot.key} className="space-y-3 rounded-2xl border border-vx-border bg-vx-panel p-4">
              <div className="flex flex-wrap justify-between gap-2 text-sm">
                <strong>{i + 1} · {project.scenes[plan.variantScene ?? i].title}</strong>
                <span role="status" className="text-vx-accent">{status(shot)}</span>
              </div>
              {!simple && <p className="break-words text-sm leading-6 text-vx-fg-muted">{shotPrompt(project, plan.variantScene ?? i, kind, !!plan.garment)}</p>}
              {publish && shot.state === 'succeeded' && <a className="block text-vx-accent" href={'/app/publish?job='+encodeURIComponent(shot.id)}>{say('publishShot')}</a>}
              {!simple && plan.references && <Result id={plan.references[i]} kind="image" name={say('source')} say={say} reference />}
              {shot.state === 'succeeded' && <Result id={shot.id} kind={kind} name={project.scenes[plan.variantScene ?? i].title} say={say} />}
              {!busy && (shot.failed || complete) && <button className={button} type="button" onClick={() => retake(i)}>
                {say('retake', { count: credits })}
              </button>}
            </li>
          ))}
        </ol>}
        <footer className="sticky bottom-0 space-y-3 border-t border-vx-border bg-vx-base p-5 text-sm">
          {warning && <p role="alert" className="text-vx-warn">{warning}</p>}
          {busy ? <button type="button" className={button} onClick={() => controller.current?.abort()}>{say('pauseQueue')}</button>
            : complete ? <>
              {animator && <div className="flex flex-wrap items-center gap-2">
                <select className="min-h-11 max-w-full rounded-xl bg-vx-panel px-3" aria-label={say('animator')} value={animator.id} onChange={event => setAnimation(event.target.value)}>
                  {options.map(item => <option key={item.id} value={item.id}>{item.name} · {item.length}</option>)}
                </select>
                <button className={button} type="button" onClick={() => next(planSequence(project, 'video', animator, shots.map(shot => shot.id)))}>
                  {say('animate', { total: animator.credits * shots.length })}
                </button>
              </div>}
              {versions ? <label className="block">{say('takeSelect')}
                <select className="ms-2 min-h-11 rounded-xl bg-vx-panel px-3" value={take} onChange={e=>setTake(Number(e.target.value))}>
                  {shots.map((shot,i)=><option key={shot.key} value={i}>{say('takeLabel',{number:i+1})}</option>)}
                </select>
              </label> : <p>{say('applyInfo', { seconds: project.seconds })}</p>}
              {hasMedia && <label className="block"><input type="checkbox" checked={replaceMedia} onChange={e => setReplaceMedia(e.target.checked)} /> {say(versions?'replaceTake':'replaceAll')}</label>}
              <button className={primary} type="button" disabled={hasMedia && !replaceMedia} onClick={() => work('apply')}>{versions?say('applyTake',{scene:plan.variantScene+1}):say('assemble')}</button>
            </> : failed >= 0 ? <p role="alert">{say('stoppedFailed')}</p>
            : active ? <button type="button" className={button} onClick={() => work('read')}>{say('check')}</button>
            : <>
              {other && <label className="block"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} /> {say('replaceQueue')}</label>}
              {needsConsent && <label className="block"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> {say(plan.file ? 'uploadRights' : 'consent')}</label>}
              {!valid && !loading && <button className={button} type="button" onClick={reload}>{say('reprice')}</button>}
              <button type="button" className={simple ? generate : primary} disabled={!valid || (other && !replace) || (needsConsent && !consent)}
                onClick={event => guard({ kind, balance, price: total }, () => work('pay'))(event)}>
                {say('buy', { count: remaining, total })}
              </button>
            </>}
        </footer>
      </div>
    </Modal>
  );
}
