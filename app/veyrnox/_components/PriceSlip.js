'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { writeStudioDraft } from '../_lib/landingDraft';
import { AFFORDABLE_START_MODEL_ID, distinctShelfNames } from '../_lib/tokens';
import { affordableStarterModel, affordableVideoModel, freeCreditLine } from '../_lib/starterModels';
import { outputDurationLabel } from '../_lib/chatMedia';
import { creditLabel, sourceDurationLimit } from '../_lib/modelPricing';
import { useI18n } from '../../../components/I18nProvider';
import { GENERATION_PROMPT_MAX } from '../../../lib/generationPromptLimits.js';

// The landing hero's working form: pick a model and a length, and the slip
// prints what the button will charge. Pressing Generate opens the studio on
// the same model and length, with the prompt carried over in sessionStorage
// (never in the URL, where it would land in logs and history).
//
// The price is the catalog row's credits, doubled for a 10 s video: the same
// rule app/create applies to the button it charges from. Nothing here is
// sold; the studio quotes again before it debits.

// Shown as one-tap chips when the live catalog has them. Everything else is
// one select away.
const FEATURED = ['wan-2.5-kie', 'kling-2.6-pro-kie', 'seedance-2.0-fast', 'flux-2-pro'];
import { SIGNUP_CREDITS } from '../../../lib/creditUnit.js';

const KIND_KEY = { video: 'home.models.video', image: 'home.models.image' };

export function PriceSlip({ models }) {
  const router = useRouter();
  const { t } = useI18n();
  const creationModels = useMemo(() => models.filter((m) => m.kind === 'image' || m.kind === 'video'), [models]);
  const open = useMemo(() => creationModels.filter((m) => !m.gated), [creationModels]);
  const starter = useMemo(
    () => affordableStarterModel(open, AFFORDABLE_START_MODEL_ID, SIGNUP_CREDITS),
    [open],
  );
  // A video the welcome credits pay for, so the chips are not all past the grant.
  const starterVideo = useMemo(() => affordableVideoModel(open, SIGNUP_CREDITS), [open]);
  const chips = useMemo(
    () => [starter?.id, starterVideo?.id, ...FEATURED]
      .filter((id, index, ids) => id && ids.indexOf(id) === index)
      .map((id) => open.find((m) => m.id === id))
      .filter(Boolean),
    [open, starter, starterVideo],
  );
  // One naming function for the chips, the select and the slip line, so the
  // picker never prints the same name for two models.
  const nameOf = useMemo(() => distinctShelfNames(creationModels), [creationModels]);
  const [modelId, setModelId] = useState(starter?.id || open[0]?.id || creationModels[0]?.id);
  const [wanted, setSeconds] = useState(5);
  const [prompt, setPrompt] = useState('');

  const model = creationModels.find((m) => m.id === modelId) || null;
  const lengths = model && model.kind === 'video' && model.durations?.length ? model.durations : [5];
  // A 10 s pick must not outlive a switch to a model that only sells 5 s.
  const seconds = lengths.includes(wanted) ? wanted : lengths[0];
  const pickModel = (id) => { setModelId(id); setSeconds(seconds); };

  if (!model) return null;
  const isVideo = model.kind === 'video';
  const cost = model.credits * (isVideo && seconds === 10 ? 2 : 1);
  const sourceDurationMax = sourceDurationLimit(model);
  const promptLimit = model.promptMax || GENERATION_PROMPT_MAX;
  const promptLimitKey = promptLimit < GENERATION_PROMPT_MAX ? 'public.TemplateRecipe.promptTooLong' : 'public.TemplateRecipe.productPromptTooLong';
  const promptTooLong = prompt.length > promptLimit;
  const unit = sourceDurationMax ? t('slip.unitSource', { n: sourceDurationMax })
    : isVideo ? t('slip.unitClip', { length: outputDurationLabel(model, seconds) }) : model.kind === 'audio' ? t('slip.unitAudio') : t('slip.unitImage');
  const inChips = chips.some((c) => c.id === model.id);
  const free = freeCreditLine(cost, SIGNUP_CREDITS);

  function onSubmit(e) {
    e.preventDefault();
    if (promptTooLong) return;
    try {
      writeStudioDraft(window.sessionStorage, { prompt: prompt.trim(), model: model.id });
    } catch {
      // Private mode or storage off: the studio opens with its own sample prompt.
    }
    const qs = new URLSearchParams({ model: model.id });
    // The studio reads only 10s; 5s is its default.
    if (isVideo && seconds === 10) qs.set('duration', '10s');
    router.push(`/app/create?${qs.toString()}`);
  }

  return (
    <div className="relative">
      {/* The printer mouth the slip feeds out of. */}
      <div aria-hidden className="vx-slot mx-auto h-3 w-[calc(100%+12px)] -translate-x-[6px] rounded-full" />
      <div className="vx-paper-shadow -mt-1.5">
      <form onSubmit={onSubmit} className="vx-paper vx-print relative px-5 sm:px-7 pt-8 pb-9" aria-label={t('slip.aria')}>
        <label htmlFor="slip-prompt" className="block text-[13px] font-bold text-vx-fg">
          {t('slip.prompt')}
        </label>
        <textarea
          id="slip-prompt"
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t('slip.placeholder')}
          className="mt-2 w-full resize-none rounded-lg border border-vx-field bg-vx-base px-3 py-2.5 text-[15px] leading-snug text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent"
        />
        {promptTooLong && <p role="alert" className="mt-2 text-[12.5px] font-bold text-vx-danger">{t(promptLimitKey, { count: prompt.length, max: promptLimit })}</p>}

        <fieldset className="mt-4 min-w-0">
          <legend className="text-[13px] font-bold text-vx-fg">{t('slip.model')}</legend>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {chips.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={m.id === model.id}
                onClick={() => pickModel(m.id)}
                className="vx-press rounded-full border px-3 py-1.5 text-[13px] font-semibold pointer-coarse:min-h-11 border-vx-border text-vx-fg-body hover:border-vx-fg-muted aria-pressed:border-vx-fg aria-pressed:bg-vx-fg aria-pressed:text-vx-base"
              >
                {nameOf(m)}
              </button>
            ))}
            {/* Drawn as one more chip, so it keeps the chips' hairline and not the
                field outline (owner's call, 2026-10-10). */}
            <select
              aria-label={t('slip.other')}
              value={inChips ? '' : model.id}
              onChange={(e) => e.target.value && pickModel(e.target.value)}
              className={`min-w-0 max-w-full rounded-full border bg-transparent px-3 py-1.5 text-[13px] font-semibold pointer-coarse:min-h-11 ${inChips ? 'border-vx-border text-vx-fg-muted' : 'border-vx-fg text-vx-fg'}`}
            >
              <option value="">{t('slip.more', { n: creationModels.length - chips.length })}</option>
              {['video', 'image'].map((kind) => {
                const rows = creationModels.filter((m) => m.kind === kind && !chips.includes(m));
                if (!rows.length) return null;
                return (
                  <optgroup key={kind} label={t(KIND_KEY[kind])}>
                    {rows.map((m) => (
                      <option key={m.id} value={m.id}>
                        {nameOf(m)}{m.gated ? ` (${t('home.models.premium')})` : ''}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </div>
        </fieldset>

        {lengths.length > 1 && (
          <fieldset className="mt-4 min-w-0">
            <legend className="text-[13px] font-bold text-vx-fg">{t('slip.length')}</legend>
            <div className="mt-2 inline-flex rounded-full border border-vx-border p-0.5">
              {lengths.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={s === seconds}
                  onClick={() => setSeconds(s)}
                  className="vx-press rounded-full px-3.5 py-1 text-[13px] font-semibold text-vx-fg-body pointer-coarse:min-h-11 pointer-coarse:px-4 aria-pressed:bg-vx-fg aria-pressed:text-vx-base"
                >
                  {outputDurationLabel(model, s)}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <div className="vx-perf mt-6" aria-hidden />

        {/* One short announcement per change, not the whole slip re-read. */}
        <p className="sr-only" aria-live="polite">{`${nameOf(model)}, ${unit}: ${creditLabel(cost)}.`}</p>
        <dl className="mt-4 space-y-1.5 font-vx-mono text-[13px] vx-num">
          <SlipLine label={`${nameOf(model)}, ${unit}`} value={`${cost} cr`} />
          <SlipLine label={t('slip.fails')} value={t('slip.back', { n: cost })} muted />
          {!model.gated && (
            <SlipLine
              label={free.fits ? t('slip.freeAfter') : t('slip.freeCover')}
              value={free.fits ? t('slip.freeLeft', { n: free.left }) : t('slip.freeOf', { free: free.covered, cost: free.cost })}
              muted
            />
          )}
          {model.gated && <SlipLine label={t('slip.premium')} value={t('slip.signupNeeded')} muted />}
        </dl>

        <button
          type="submit"
          disabled={promptTooLong}
          className="vx-press group mt-6 flex w-full items-center justify-between gap-4 rounded-xl bg-vx-accent px-5 py-4 text-left text-vx-accent-ink hover:bg-vx-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="text-[17px] font-extrabold">{t('slip.generate')}</span>
          <span key={cost} className="vx-tick font-vx-mono text-[17px] font-bold vx-num">{cost} cr</span>
        </button>
        <p className="mt-3 text-[12.5px] leading-snug text-vx-fg-muted">
          {t('slip.note')}
        </p>
      </form>
      </div>
    </div>
  );
}

function SlipLine({ label, value, muted = false }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className={`min-w-0 truncate ${muted ? 'text-vx-fg-muted' : 'text-vx-fg'}`}>{label}</dt>
      <span aria-hidden className="vx-leader flex-1" />
      <dd key={value} className={`vx-tick shrink-0 ${muted ? 'text-vx-fg-muted' : 'font-bold text-vx-money'}`}>{value}</dd>
    </div>
  );
}
