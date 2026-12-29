'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sizeForDraft } from '../_lib/createSwitchPrice';
import { writeStudioDraft } from '../_lib/landingDraft';
import { CREATE_KINDS, HANDED_OVER, openHandedKind } from '../_lib/createKinds';
import { AFFORDABLE_START_MODEL_ID, clipCredits, distinctShelfNames } from '../_lib/tokens';
import { catalogStarterModel, promptModels, starterVideoModel } from '../_lib/starterModels';
import { outputDurationLabel } from '../_lib/chatMedia';
import { creditLabel, sourceDurationLimit } from '../_lib/modelPricing';
import { useI18n } from '../../../components/I18nProvider';
import { PromptCount, PromptOver, promptUse } from './PromptCount';
import { cancelSongHandoff } from '../../lib/songHandoff.mjs';

// The prompt box both web homes open on: say what to make, pick image, video, AI Music Video or song,
// and the button prints what it will charge. Generate opens the studio on the
// same model and length, with the prompt carried over in sessionStorage (never
// in the URL, where it would land in logs and history).
//
// The price is the catalog row's credits, per started five seconds of video: the same
// rule app/create applies to the button it charges from. Nothing here is
// sold; the studio quotes again before it debits.

const CHOICE = 'vx-press rounded-full px-3.5 py-1.5 text-xs font-semibold text-vx-fg-body pointer-coarse:min-h-11 aria-pressed:bg-vx-fg aria-pressed:text-vx-base';

/** `priceReady` false: the live catalog has not answered yet, so no price is shown rather than one that may change. */
export function PriceSlip({ models, priceReady = true, onStart, mode, composer: Composer }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const creationModels = useMemo(() => models.filter((m) => m.kind === 'image' || m.kind === 'video'), [models]);
  const open = useMemo(() => creationModels.filter((m) => !m.gated), [creationModels]);
  const preferred = useMemo(
    () => catalogStarterModel(open, AFFORDABLE_START_MODEL_ID),
    [open],
  );
  const starterVideo = useMemo(() => starterVideoModel(open), [open]);
  const starter = mode === 'image' ? promptModels(open, 'image')[0] || preferred
    : Composer ? starterVideo || preferred : preferred;
  // One naming function for the select and the price line, so the picker
  // never prints the same name for two models.
  const nameOf = useMemo(() => distinctShelfNames(creationModels), [creationModels]);
  const [modelId, setModelId] = useState(starter?.id || open[0]?.id || creationModels[0]?.id);
  const [wanted, setSeconds] = useState(5);
  const [prompt, setPrompt] = useState('');
  const [handedKind, setHandedKind] = useState(null);
  // A signed-out song idea lives only for the sign-in this page starts.
  useEffect(() => cancelSongHandoff, []);

  // The live catalog can drop a model the bundled list started on.
  const model = creationModels.find((m) => m.id === modelId) || starter || creationModels[0] || null;
  if (!model) return null;
  const lengths = model.kind === 'video' && model.durations?.length ? model.durations : [5];
  // A 10 s pick must not outlive a switch to a model that only sells 5 s.
  const seconds = lengths.includes(wanted) ? wanted : lengths[0];
  const isVideo = model.kind === 'video';
  const kindNow = handedKind || model.kind;
  // Words alone start every model offered here; the rest are in the studio.
  const startable = promptModels(open, model.kind);
  const choices = startable.includes(model) ? startable : [model, ...startable];
  const kindStart = { image: starter?.kind === 'image' ? starter : promptModels(open, 'image')[0], video: starterVideo };
  const cost = isVideo ? clipCredits(model.credits, seconds, model.id) : model.credits;
  const sourceDurationMax = sourceDurationLimit(model);
  const { used, max, over: promptTooLong } = promptUse(prompt, handedKind ? HANDED_OVER[handedKind] : model);
  const unit = sourceDurationMax ? t('slip.unitSource', { n: sourceDurationMax })
    : isVideo ? t('slip.unitClip', { length: outputDurationLabel(model, seconds) }) : t('slip.unitImage');

  function chooseKind(kind) {
    if (HANDED_OVER[kind]) { setHandedKind(kind); return; }
    setHandedKind(null);
    if (kind !== model.kind) setModelId(kindStart[kind].id);
  }

  function onSubmit(e, aspect, resolution, publicId, saveSize, audioEnabled) {
    e.preventDefault();
    if (promptTooLong) return;
    onStart?.();
    if (handedKind) { openHandedKind(handedKind, prompt.trim(), router); return; }
    try {
      writeStudioDraft(window.sessionStorage, { prompt: prompt.trim(), model: model.id, aspect: model.aspects?.includes(aspect) ? aspect : null });
    } catch {
      // Private mode or storage off: the studio opens with its own sample prompt.
    }
    const qs = new URLSearchParams({ model: publicId || model.id });
    if (saveSize) qs.set('saveSize', saveSize);
    if (model.audioOptions?.includes(audioEnabled)) qs.set('sound', audioEnabled ? 'on' : 'off');
    const sized = sizeForDraft(model, seconds + 's', aspect, !priceReady);
    if (sized.resolutionTiers?.options?.some(tier => tier.id === resolution)) qs.set('resolution', resolution);
    if (model.aspects?.includes(aspect)) qs.set('aspect', aspect);
    if (isVideo && seconds !== 5) qs.set('duration', seconds + 's');
    router.push(`/app/create?${qs.toString()}`);
  }

  if (Composer) return <Composer {...{
    mode, kindNow, kindStart, chooseKind, model, choices, setModelId, nameOf, seconds, lengths, setSeconds, wanted,
    cost, unit, priceReady, prompt, setPrompt, used, max, promptTooLong, onSubmit, models: open, onStart,
  }} />;

  return (
    <form onSubmit={onSubmit} data-testid="home-prompt" className="vx-surface w-full rounded-2xl p-3 text-start sm:p-4" aria-label={t('slip.aria')}>
      <label htmlFor="slip-prompt" className="sr-only">{t('slip.prompt')}</label>
      <textarea
        id="slip-prompt"
        rows={2}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder={t('slip.placeholder')}
        aria-describedby="slip-prompt-count"
        aria-invalid={promptTooLong}
        className="block field-sizing-content min-h-[4.625rem] max-h-56 w-full resize-none overflow-y-auto rounded-xl border border-vx-field bg-vx-base px-4 py-3 text-base leading-normal text-vx-fg placeholder:text-vx-fg-muted focus:border-vx-accent"
      />
      <PromptOver t={t} locale={locale} used={used} max={max} className="mt-2 text-sm font-bold" />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label={CREATE_KINDS.map(([, key]) => t(key)).join(' / ')} className="inline-flex max-w-full flex-wrap rounded-2xl border border-vx-border p-0.5">
          {CREATE_KINDS.filter(([kind]) => HANDED_OVER[kind] || kind === model.kind || kindStart[kind]).map(([kind, key]) => (
            <button key={kind} type="button" aria-pressed={kind === kindNow} className={CHOICE}
              onClick={() => chooseKind(kind)}>
              {t(key)}
            </button>
          ))}
        </div>
        {/* Drawn as a chip, so it keeps the chips' hairline and not the field outline (owner's call, 2026-10-10). */}
        {!handedKind && <select
          aria-label={t('slip.model')}
          value={model.id}
          onChange={(e) => setModelId(e.target.value)}
          className="min-w-0 max-w-full rounded-full border border-vx-border bg-transparent px-3 py-2 text-xs font-semibold text-vx-fg-body pointer-coarse:min-h-11 sm:max-w-56"
        >
          {choices.map((m) => <option key={m.id} value={m.id}>{nameOf(m)}</option>)}
        </select>}
        {!handedKind && lengths.length > 1 && (
          <div role="group" aria-label={t('slip.length')} className="inline-flex rounded-full border border-vx-border p-0.5">
            {lengths.map((s) => (
              <button key={s} type="button" aria-pressed={s === seconds} onClick={() => setSeconds(s)} className={CHOICE}>
                {outputDurationLabel(model, s)}
              </button>
            ))}
          </div>
        )}
        <button
          type="submit"
          disabled={promptTooLong}
          className="vx-press flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-vx-accent px-6 text-vx-accent-ink hover:bg-vx-accent-hover disabled:cursor-not-allowed disabled:opacity-50 sm:ms-auto sm:w-auto"
        >
          <span className="text-base font-extrabold">{t('slip.generate')}</span>
          {priceReady && !handedKind && <span key={cost} className="vx-tick font-vx-mono text-sm font-bold vx-num">{cost} cr</span>}
        </button>
      </div>

      {/* One short announcement per change, not the whole form re-read. */}
      <p className="sr-only" aria-live="polite">{priceReady && !handedKind ? `${nameOf(model)}, ${unit}: ${creditLabel(cost)}.` : ''}</p>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1 text-xs text-vx-fg-muted">
        <p>{handedKind ? t('slip.quoted') : unit}{!handedKind && priceReady && <>{' · '}{t('slip.fails')}: {t('slip.back', { n: cost })}</>}</p>
        <PromptCount id="slip-prompt-count" t={t} locale={locale} used={used} max={max} />
      </div>
    </form>
  );
}
