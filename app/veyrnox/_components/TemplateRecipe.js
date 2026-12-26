'use client';
import { useI18n } from '../../../components/I18nProvider.jsx';

import { presetStep } from '../../../lib/i18n/presetSteps.mjs';
import { templateOfferedDurations } from '../_lib/templateOfferedDurations.js';
import { MODELS, templateModelId } from '../_lib/tokens';
import { FILM_STUDIO_ENABLED } from '../_lib/filmStudioSwitch';
import { useResolvedSwap } from './TemplateSwapBoundary.js';
import { SwapAttemptStatus } from './SwapAttemptStatus.js';
import { useCallback, useState } from 'react';
import { isTemplatePromptPlaceholder } from '../../../lib/templatePromptPlaceholder.js';
import { ownPromptOf } from '../_lib/privateTemplatePrompt.js';
import Link from 'next/link';
import { useSwapSceneAvailable } from '../_lib/useSwapSceneAvailable';
import { UseTemplate } from './UseTemplate';
import { useTemplateClipAvailable } from '../_lib/useTemplateClipAvailable';
import { PromptCount, promptUse } from './PromptCount';
import { TEMPLATE_PROMPT_MAX } from '../_lib/templateDraft';
import { templateSourceUnsupported } from '../_lib/templateSourceBlock';
import { useTemplatePromptDisplay } from '../_lib/templatePromptDisplay';
import { TemplatePromptReady } from './TemplatePromptReady';

function CopyPrompt({ text, label }) {
  const { t } = useI18n();
  const [status, setStatus] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(t("common.copied"));
    } catch {
      setStatus(t("public.TemplateRecipe.selectThePromptTextAndCopy"));
    }
  }
  return (
    <div className="mt-3">
      <button type="button" onClick={copy} className="vx-press rounded-full border border-vx-border px-4 py-2 text-sm font-bold hover:border-vx-fg-muted">{label}</button>
      <span role="status" className="ms-3 text-sm text-vx-fg-muted">{status}</span>
    </div>
  );
}

export function TemplateRecipe({ preset: servedPreset, generatedPreview = false, offeredDurations = templateOfferedDurations(MODELS.find(model => model.id === templateModelId(servedPreset))) }) {
  const { t, locale } = useI18n();
  const resolvedSwap = useResolvedSwap();
  // A private template (ADR-0351 amendment 23) arrives with a placeholder; Edit prompt swaps in the whole template for the signed-in caller.
  const [hydrated, setHydrated] = useState(null);
  const preset = hydrated ?? servedPreset;
  const hasExactSourcePrompt = preset.sourcePromptOrigin === 'community-source-exact' && typeof preset.sourcePrompt === 'string';
  // One community prompt, shown and handed to Create unchanged unless edited.
  const [prompt, setPrompt] = useState(hasExactSourcePrompt ? preset.sourcePrompt : preset.prompt);
  const handoffPrompt = prompt;
  const handoffPreset = hasExactSourcePrompt ? { ...preset, prompt: preset.sourcePrompt } : preset;
  const templateClip = useTemplateClipAvailable(preset.id);
  const model = MODELS.find(model => model.id === templateModelId(preset));
  // The template's own model first; the picker below reports the chosen one.
  const [promptMax, setPromptMax] = useState(model?.promptMax || TEMPLATE_PROMPT_MAX);
  const { used, max, over } = promptUse(handoffPrompt, { promptMax });
  const isVideo = model ? model.kind === 'video' : Boolean(preset.durationSeconds);
  const showFilmStudio = FILM_STUDIO_ENABLED && !templateClip && isVideo;
  const stepDurations = templateClip ? templateOfferedDurations(model, templateClip) : offeredDurations;
  const displayPrompt = templateClip ? (hasExactSourcePrompt ? preset.sourcePrompt : preset.prompt) : prompt;
  const onHydrate = useCallback((full) => {
    setHydrated(full);
    setPrompt((current) => (isTemplatePromptPlaceholder(current) ? ownPromptOf(full) : current));
  }, []);
  const promptView = useTemplatePromptDisplay(preset, displayPrompt, null, { onHydrate });
  const sourceUnsupported = templateSourceUnsupported(preset) && !templateClip;
  const swapSceneAvailable = useSwapSceneAvailable(sourceUnsupported && !resolvedSwap?.loading ? preset.id : null);
  const sourcePromptUnavailable = preset.sourcePromptStatus === 'unavailable';
  const sourcePromptNotRecorded = preset.sourcePromptStatus === 'adaptation-only';
  const sourcePromptTruncated = preset.sourcePromptStatus === 'exact-truncated';
  const sourcePromptDuplicate = typeof preset.sourcePromptDuplicateOf === 'string' && preset.sourcePromptDuplicateOf.length > 0;
  const promptLabel = hasExactSourcePrompt ? t("public.TemplateRecipe.exactCommunityPrompt") : t("public.TemplateRecipe.prompt");
  const detailsTitle = t('model.facts.heading');
  const steps = preset.steps && (
    <ol className="mt-5 list-decimal space-y-2 ps-5 text-sm text-vx-fg-body">
      {preset.steps.map((step) => <li key={step}>{presetStep(t, step, stepDurations, showFilmStudio)}</li>)}
    </ol>
  );
  if (resolvedSwap?.offer) return <>
    <UseTemplate preset={preset} templateSwap={resolvedSwap.offer} /><SwapAttemptStatus templateId={preset.id} />
    {preset.steps?.length > 0 && <details className="mt-3 text-sm text-vx-fg-muted">
      <summary className="cursor-pointer py-2 font-semibold">{detailsTitle}</summary>
      {steps}
    </details>}
  </>;
  return (
    <>
      <SwapAttemptStatus templateId={preset.id} />
      {(sourcePromptUnavailable || sourcePromptNotRecorded) && (
        <div role="note" data-source-prompt-status={preset.sourcePromptStatus} className="mt-8 rounded-xl border border-vx-warn/40 bg-vx-warn/[0.07] px-4 py-3 text-[13px] text-vx-fg-body">
          {t(sourcePromptUnavailable ? "public.TemplateRecipe.sourcePromptUnavailable" : "public.TemplateRecipe.sourcePromptNotRecorded")}
        </div>
      )}
      {sourceUnsupported && (
        <div role="note" data-source-unsupported className="mt-8 rounded-xl border border-vx-warn/40 bg-vx-warn/[0.07] px-4 py-3 text-[13px] text-vx-fg-body">
          {t("public.TemplateRecipe.sourceVideoUnsupported")}
          {swapSceneAvailable && <Link href={`/app/create?swap=${encodeURIComponent(preset.id)}`} data-swap-scene-cta className="mt-2 block font-bold underline">{t("public.TemplateRecipe.swapSceneCta")}</Link>}
        </div>
      )}
      <div className="vx-template-panel">
      <details className="border-t border-vx-border">
        <summary className="cursor-pointer py-3 text-sm font-semibold text-vx-fg-muted hover:text-vx-fg">{promptLabel} · {detailsTitle}</summary>
        {promptView.hidden ? <div className="mt-2 rounded-xl border border-vx-border bg-vx-panel"><TemplatePromptReady onEdit={promptView.reveal} status={promptView.status} /></div> : <><textarea aria-describedby={templateClip ? undefined : 'template-prompt-count'} aria-invalid={!templateClip && over} autoFocus={promptView.revealed || undefined} aria-label={promptLabel} value={displayPrompt} readOnly={templateClip ? true : undefined} onChange={(event) => setPrompt(event.target.value)} rows={hasExactSourcePrompt ? 8 : 5} dir={hasExactSourcePrompt ? "auto" : undefined}
          className="mt-2 w-full rounded-xl border border-vx-border bg-vx-panel px-4 py-3 text-[15px] leading-[1.55] text-vx-fg-body focus:outline-hidden focus:border-vx-accent" />
        {!templateClip && <PromptCount id="template-prompt-count" t={t} locale={locale} used={used} max={max} className="mt-1 text-end" />}
        <CopyPrompt text={displayPrompt} label={hasExactSourcePrompt ? t("public.TemplateRecipe.copyExactCommunityPrompt") : t("public.TemplateRecipe.copyPrompt")} /></>}
        <p className="mt-3 text-[13px] text-vx-fg-muted">{hasExactSourcePrompt ? t("public.TemplateRecipe.exactCommunityPromptHelp") : generatedPreview ? t("public.TemplateRecipe.thePreviewWasGeneratedUsingThis") : preset.inspired ? t("public.TemplateRecipe.adaptedForTheModelBelowTo") : t("public.TemplateRecipe.editItHereOrInThe")}</p>
        {templateClip && <p className="mt-3 text-[13px] text-vx-fg-muted">{t("public.TemplateRecipe.templateClipUsed")}</p>}
        {steps}
      </details>
      {hasExactSourcePrompt && sourcePromptTruncated && <p role="note" data-source-prompt-status="exact-truncated" className="mt-3 rounded-xl border border-vx-warn/40 bg-vx-warn/[0.07] px-4 py-3 text-[13px] text-vx-fg-body">{t("public.TemplateRecipe.sourcePromptTruncated")}</p>}
      {hasExactSourcePrompt && sourcePromptDuplicate && <p role="note" data-source-prompt-duplicate-of={preset.sourcePromptDuplicateOf} className="mt-3 rounded-xl border border-vx-border px-4 py-3 text-[13px] text-vx-fg-body">{t("public.TemplateRecipe.sourcePromptDuplicate")}</p>}
      <UseTemplate preset={handoffPreset} prompt={handoffPrompt} generationBlocked={sourceUnsupported || undefined} templateClip={templateClip} onPromptMax={setPromptMax} />
      </div>
    </>
  );
}
