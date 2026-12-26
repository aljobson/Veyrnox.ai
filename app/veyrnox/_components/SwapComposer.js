'use client';
import { usePaidPress, useOfferBalance } from './HardPaywallFlag';
import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { useSwapDraft } from '../_lib/useSwapDraft.js';
import { swapActions } from '../_lib/templateSwapRuntime.js';
import { swapErrorKey, unsettled, swapImageCounts, swapFullBody } from '../_lib/templateSwapClient.mjs';
import { useOnlineStatus } from '../_lib/useOnlineStatus.js';
import { swapControl } from './SwapAttemptStatus.js';
import { TemplatePhotoExample } from './TemplatePhotoExample.js';
import { useResolvedSwap } from './TemplateSwapBoundary.js';

// KLING-V4-DEFAULT-01: the model cannot change until this job's result is known (do not reuse unsettled: it includes refund_pending).
const CHOICE_LOCK = new Set(['processing', 'uploading', 'submitting', 'unknown', 'unresolved', 'queued', 'running']);
export function SwapComposer({ offer }) {
  const guard = usePaidPress();
  const balance = useOfferBalance(true);
  const { t } = useI18n();
  const { attempts, accountId } = useSwapDraft(offer.id);
  const a = attempts.at(-1), online = useOnlineStatus(), field = useId();
  const busy = ['processing', 'uploading', 'submitting'].includes(a?.state);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), 3000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [busy]);
  const people = offer.people === 2 ? 2 : 1;
  const fullBody = swapFullBody(offer), captions = ['presets.swap.face', 'presets.swap.crop', 'presets.swap.fullBody'];
  const ready = swapImageCounts(offer).includes(a?.files?.length) && ['ready', 'not_charged', 'refunded', 'refund_pending', 'upload_error'].includes(a.state);
  const error = a?.state === 'photo_error' ? t(swapErrorKey(a.errorCode)) : '';
  const canGenerate = Boolean(ready && online && accountId && offer.name && !busy);
  const photoHelp = t('presets.photoExample.title');
  const canReplace = !busy && !attempts.some(item => unsettled(item));
  const choice = useResolvedSwap()?.choice ?? null, choiceLocked = attempts.some(item => CHOICE_LOCK.has(item.state));
  const feedback = useRef(null), sending = ['uploading', 'submitting'].includes(a?.state), uploadError = a?.state === 'upload_error';
  // Only this tap moves the page: restored attempts and background updates never scroll.
  // A retry gets a new key inside submit, so a settled attempt's key marks what to wait past. One scroll per tap.
  const tap = useRef(null);
  useEffect(() => () => { tap.current = null; }, [accountId, offer.id]);
  useEffect(() => {
    const pending = tap.current;
    if (!pending || !a) return;
    if (!pending.key) { if (a.key === pending.previous) return; pending.key = a.key; }
    if (a.key !== pending.key) { tap.current = null; return; }
    const target = sending || uploadError ? feedback.current : a.body ? document.querySelector(`[data-swap-attempt-key="${CSS.escape(a.key)}"]`) : null;
    if (!target) return;
    tap.current = null;
    target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [a, sending, uploadError]);
  const role = people === 2 ? t('presets.swap.roles', { first: offer.roles[0], second: offer.roles[1] }) : t('presets.swap.role', { role: offer.role });
  return <section aria-label={t('presets.swap.title')} className="space-y-3 rounded-2xl border border-vx-border bg-vx-panel p-4 text-vx-fg sm:p-5" data-swap-composer>
    <div>
      <h2 className="text-xl font-bold">{t('presets.swap.title')}</h2>
      <p className="mt-1 text-sm text-vx-fg-body">{role}</p>
    </div>
    {Array.from({ length: people }, (_, person) => {
      const mine = fullBody ? a?.urls : a?.urls?.slice(person * 2, person * 2 + 2);
      const label = people === 2 ? t('presets.swap.personPhoto', { role: offer.roles[person] }) : t('presets.swap.photo');
      const locked = person === 1 && (!a?.files || !!a.body);
      const showError = error && (people === 1 || (a?.photoPerson ?? 0) === person);
      const prepared = mine?.length === 2 || mine?.length === 3;
      return <fieldset key={person} className="min-w-0" data-swap-person={person + 1}>
        <legend className="mb-1.5 text-sm font-semibold">{people === 2 && <span className="me-2 text-vx-accent">{person + 1}</span>}{label}</legend>
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative flex min-h-16 grow cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-vx-accent/55 bg-vx-accent/5 p-2 text-sm font-bold text-vx-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-vx-accent hover:bg-vx-accent/10 has-disabled:cursor-default has-disabled:opacity-60">
            <span aria-hidden="true" className="text-xl">+</span>
            {t(prepared ? 'presets.swap.replace' : 'presets.swap.choose')}
            <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={label} aria-describedby={`${field}-help ${field}-error${person}`} disabled={!accountId || !canReplace || locked}
              className="absolute inset-0 h-full w-full cursor-[inherit] opacity-0"
              onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void swapActions.choose(offer.id, file, person, { fullBody }); }} />
          </label>
          {prepared && <div className={`grid min-w-0 grow gap-2 ${mine.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>{mine.map((src, i) => {
            const caption = t(mine.length === 3 ? captions[i] : i ? 'presets.swap.crop' : 'presets.swap.frontal');
            return <figure key={src} className="min-w-0 text-center">
              <img src={src} alt={caption} className="mx-auto h-20 w-full rounded-lg bg-vx-base object-contain" />
              <figcaption className="mt-1 text-xs text-vx-fg-muted">{caption}</figcaption>
            </figure>;
          })}</div>}
        </div>
        <p id={`${field}-error${person}`} role={showError ? 'alert' : undefined} className="mt-1 text-sm text-vx-danger empty:hidden">{showError ? error : ''}</p>
      </fieldset>;
    })}
    {a?.state === 'processing' && <p role="status">{t('presets.swap.processing')}{slow ? ` ${t('presets.swap.slow')}` : ''}</p>}
    {a && !a.body && <div className="flex flex-wrap gap-2 text-sm">
      <button type="button" className={swapControl} onClick={() => swapActions.cancel(a.key)}>{t('presets.swap.cancel')}</button>
      {a.state === 'photo_error' && a.photo && <button type="button" className={swapControl} onClick={() => void swapActions.choose(offer.id, a.photo, a.photoPerson ?? 0, { fullBody })}>{t('presets.swap.retry')}</button>}
    </div>}
    <details className="text-sm">
      <summary className="cursor-pointer py-2 font-semibold text-vx-accent">{photoHelp}</summary>
      <p id={`${field}-help`} className="mb-2 text-vx-fg-muted">{t(people === 2 ? 'presets.swap.twoGuidance' : fullBody ? 'presets.swap.fullBodyGuidance' : 'presets.swap.guidance')}</p>
      <TemplatePhotoExample kind={fullBody ? 'fullBody' : 'face'} limits="swap" />
      <p className="mt-2 text-vx-fg-muted">{t('presets.swap.scene')}</p>
    </details>
    <div className="text-xs leading-relaxed text-vx-fg-muted">
      <p>{t('presets.swap.rights')}</p>
      <div className="mt-1 flex flex-wrap gap-x-3 font-semibold">
        <a className="inline-flex min-h-7 items-center underline underline-offset-2" href="/legal/terms">{t('presets.swap.terms')}</a>
        <a className="inline-flex min-h-7 items-center underline underline-offset-2" href="/legal/aup">{t('presets.swap.aup')}</a>
      </div>
    </div>
    <p className="text-xs leading-relaxed text-vx-fg-muted">{t('presets.swap.privacy')}</p>
    {!online && <p role="status">{t('presets.swap.offline')}</p>}
    {!accountId && <p role="status">{t('presets.swap.session')} <button className={swapControl} onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}>{t('presets.swap.signin')}</button></p>}
    {!offer.name && <p role="status">{t('presets.swap.loading')}</p>}
    {choice && <details>
      <summary className="cursor-pointer py-2 text-sm font-semibold text-vx-accent">{t('presets.swap.modelChoice')} · {offer.name}</summary>
      <div role="group" aria-label={t('presets.swap.modelChoice')} aria-describedby={choiceLocked ? `${field}-choice-locked` : undefined} className="flex flex-wrap gap-2" data-swap-model-choice>
      {choice.options.map(option => { const on = option.key === choice.value; return <button key={option.key} type="button" aria-pressed={on} disabled={choiceLocked}
        onClick={() => choice.choose(option.key)} className={`${swapControl} min-h-11 ${on ? 'border-vx-accent text-vx-accent' : ''}`}>{option.name} · {t('presets.swap.price', { credits: option.credits })}</button>; })}
      </div>
    </details>}
    {choice && choiceLocked && <p id={`${field}-choice-locked`} role="status" className="text-sm text-vx-fg-muted">{t('presets.swap.modelLocked')}</p>}
    {choice && <p className="sr-only" role="status">{t('presets.swap.price', { credits: offer.credits })}</p>}
    <button type="button" className={`vx-press min-h-12 w-full rounded-xl bg-vx-accent px-4 py-3 font-bold text-vx-accent-ink tabular-nums enabled:hover:bg-vx-accent-hover ${canGenerate ? '' : 'opacity-60'}`} disabled={!canGenerate}
      onClick={guard({ kind: 'video', balance, price: offer.credits }, () => {
        if (sending) return;
        tap.current = a?.body ? { key: null, previous: a.key } : { key: a?.key ?? null, previous: null };
        void Promise.resolve(swapActions.submit(offer.id, offer)).catch(() => { tap.current = null; });
      })}>{t('presets.swap.generate')} · {t('pricing.cards.credits', { credits: offer.credits })}</button>
    {sending && <p ref={feedback} role="status" data-swap-feedback>{t('presets.swap.sending')}{slow ? ` ${t('presets.swap.slow')}` : ''}</p>}
    {uploadError && <p ref={feedback} role="alert" className="text-sm text-vx-danger" data-swap-feedback>{t(swapErrorKey(a.errorCode))}</p>}
  </section>;
}
