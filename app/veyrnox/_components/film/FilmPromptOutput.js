'use client';
import { publicModelId } from '../../../../lib/publicModelIds.js';
import { localeTag } from '../../../../lib/i18n/locales.mjs';

import { useI18n } from '../../../../components/I18nProvider';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { writeStudioDraft } from '../../_lib/landingDraft';
import { eligibleFilmModels, filmAspectCompatible } from '../../_lib/authenticatedMedia';
import { canStartFromPrompt } from '../../_lib/starterModels';
import { GENERATION_PROMPT_MAX } from '../../../../lib/generationPromptLimits.js';

export function FilmPromptOutput({ title, prompt, modelId, access, models, live, aspect, duration, onCanvas = false }) {
  const { t, locale } = useI18n();
  const number = value => locale === 'en' ? String(value) : new Intl.NumberFormat(localeTag(locale), {useGrouping:false, maximumFractionDigits:20}).format(value);
  const router=useRouter(); const [notice,setNotice]=useState('');
  // Film Studio keeps the clip length as text; models and Create use a number. Empty means no length.
  const seconds=Number(duration)||undefined;
  const model=models.find(m=>m.id===modelId&&m.takesPrompt!==false&&!m.gated&&!m.isEdit&&!m.takesTopic&&!m.takesPlan);
  const max=model?.promptMax||GENERATION_PROMPT_MAX;
  const aspectCompatible=filmAspectCompatible(model,aspect);
  const canOpen=access==='Studio'&&live&&model&&prompt.length<=max&&(!seconds||model.durations?.includes(seconds))&&aspectCompatible;
  // Canvas has no setup page. The way out there is another model, so name the ones that work.
  // Like the default model, they start from words alone. One that needs a picture first is named only when there is no other.
  const fits=onCanvas&&model?eligibleFilmModels(models,model.kind).filter(m=>(!seconds||m.durations?.includes(seconds))&&filmAspectCompatible(m,aspect)):[];
  const fromWords=fits.filter(canStartFromPrompt);
  const others=(fromWords.length?fromWords:fits).slice(0,3).map(m=>publicModelId(m.id)).join(', ');
  const open=()=>{
    if(!canOpen)return;
    if(!writeStudioDraft(window.sessionStorage,{prompt,model:modelId,aspect,durationSeconds:seconds})){setNotice(t("app.film.output.saveFailed"));return;}
    router.push(`/app/create?model=${encodeURIComponent(publicModelId(modelId))}`);
  };
  const copy=async()=>{try{await navigator.clipboard.writeText(prompt);setNotice(t("app.film.output.copied"));}catch{setNotice(t("app.film.output.copyHelp"));}};
  return <section className="space-y-3 rounded-xl border border-vx-border p-4"><h3 className="text-sm font-bold">{title}</h3>
    <textarea aria-label={title} readOnly value={prompt} rows={8} className="w-full rounded-lg border border-vx-field bg-vx-panel p-3 font-vx-mono text-xs focus:border-vx-accent focus:outline-none"/>
    <div className="flex flex-wrap gap-3"><button type="button" onClick={copy} className="min-h-11 text-sm font-semibold text-vx-accent">{t("public.TemplateRecipe.copyPrompt")}</button>
      {canOpen&&<button data-testid="film-open-in-studio" type="button" onClick={open} className="min-h-11 rounded-full bg-vx-accent px-4 py-2 text-sm font-semibold text-vx-accent-ink">{t("app.film.output.open")}</button>}</div>
    {access==='Studio'&&!canOpen&&<p className="text-xs text-vx-fg-muted">{prompt.length>max?t("app.film.output.limit",{max:number(max)}):seconds&&model&&!model.durations?.includes(seconds)?(others?t("app.film.output.canvasDuration",{seconds:number(seconds),models:others}):t("app.film.output.duration")):!aspectCompatible?(others?t("app.film.output.canvasAspect",{aspect,models:others}):t("app.film.output.aspect")):t("app.film.output.catalog")}</p>}
    {canOpen&&<p className="text-xs text-vx-fg-muted">{t("app.film.output.price")}</p>}
    {notice&&<p role="status" className="text-xs">{notice}</p>}
  </section>;
}
