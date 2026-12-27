'use client';
import { TIERS, TIER_LABEL } from '../../_lib/modelTiers';
import { tOr, pluralKey } from '../../../../lib/i18n/translate.mjs';
import { freeLeftFor } from '../../_lib/freeAllowance';
import { Icon } from '../../_components/Icon';
import { useState } from 'react';
import { filterModelsForPicker } from '../../_lib/createModelPicker';
import { outputDurationLabel } from '../../_lib/chatMedia';
import { sourceDurationLimit } from '../../_lib/modelPricing';
import { VIDEO_UNIT_SECONDS } from '../../_lib/tokens';

// A billing unit can stand for a fixed clip or a source-dependent length.
function videoLengths(model) {
  if (model.kind !== 'video' || model.gated || !model.durations?.length || sourceDurationLimit(model)) return [];
  return [...new Set(model.durations.map(seconds => outputDurationLabel(model, seconds)))];
}

export function CreateModelList({
    t, catalogStatus, goalModels, setTier, tier, linkedTemplate, visibleModels, modelSwapIssue, chooseModel, modelSwapIssueText, modelId,
    freeMap, locale, number, receiptLayout
}) {
  const [query, setQuery] = useState('');
  const lengthQuery = catalogStatus === 'live' && /^\d+s$/i.test(query.trim()) ? query.trim().toLowerCase() : '';
  const pickerModels = lengthQuery
    ? visibleModels.filter(model => videoLengths(model).includes(lengthQuery))
    : query ? filterModelsForPicker(visibleModels, query) : visibleModels;
  return (<>            <div className="flex items-baseline justify-between mb-3">
              <span className="text-xs font-semibold text-vx-fg-muted">{t("app.create.modelHeading")}</span>
              {catalogStatus === 'live' ? (
                pickerModels.length > 0 && <span className="text-xs text-vx-fg-muted">{t(goalModels?.length === 1 ? 'app.b90.only' : 'label.Credits')}</span>
              ) : catalogStatus === 'loading' ? (
                <span className="text-xs font-semibold text-vx-fg-muted">{t("app.create.checkingPrices")}</span>
              ) : (
                <span className="text-xs font-semibold text-vx-danger">{t("app.create.pricesUnavailable")}</span>
              )}
            </div>
            {catalogStatus !== 'live' && (
              <p role="status" className={`mb-3 rounded-lg border px-3 py-2 text-xs ${catalogStatus === 'loading' ? 'border-vx-border text-vx-fg-muted' : 'border-vx-border bg-vx-panel text-vx-danger'}`}>
                {catalogStatus === 'loading'
                  ? t("app.create.pricingLoading")
                  : t("app.b90.failed")}
              </p>
            )}
            <label className="mb-3 block text-xs font-bold text-vx-fg-body">
              {t('app.create.modelPicker.find')}
              <span className="mt-1.5 flex min-h-12 items-center rounded-xl border border-vx-border bg-vx-base px-3 focus-within:border-vx-accent">
                <Icon name="search" size={14} className="me-2 text-vx-fg-muted" />
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('app.create.modelPicker.search')} aria-label={t('app.create.modelPicker.search')} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-vx-fg-faint" />
                {query ? <button type="button" onClick={() => setQuery('')} aria-label={t('app.create.modelPicker.clear')} className="grid h-12 w-12 place-items-center rounded-full"><Icon name="close" size={14} /></button> : null}
              </span>
            </label>
            <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label={t("app.create.priceTier")}>
              <button type="button" onClick={() => setTier(null)} aria-pressed={tier == null}
                className={`vx-press inline-flex min-h-12 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${tier == null ? 'border-vx-accent text-vx-accent' : 'border-vx-fg/15 text-vx-fg-muted hover:bg-vx-fg/[0.04]'}`}>{tier == null ? <Icon name="check" size={14} /> : null}{t('app.create.modelPicker.all')}</button>
              {TIERS.map((type) => (
                <button
                  key={type} type="button"
                  onClick={() => setTier(tier === type ? null : type)}
                  aria-pressed={tier === type}
                  className={`vx-press inline-flex min-h-12 items-center gap-1.5 rounded-full px-3 py-1 border text-xs font-semibold ${
                    tier === type ? 'border-vx-accent text-vx-accent' : 'border-vx-fg/15 text-vx-fg-muted hover:bg-vx-fg/[0.04]'
                  }`}
                >
                  {tier === type ? <Icon name="check" size={14} /> : null}
                  {tOr(t,`app.create.tier.${type}`,TIER_LABEL[type])}
                </button>
              ))}
            </div>
            <div  className="scroll-mt-24">
              {linkedTemplate && (
                <p id="create-template-model-note" data-testid="create-template-model-note" role="note" className="mb-3 rounded-lg border border-vx-border bg-vx-panel px-3 py-2 text-xs font-medium leading-5 text-vx-fg-muted">
                  {t('app.create.templateModelSwitch')}
                </p>
              )}
              <div role="group" aria-label={t("pricing.col.model")} aria-describedby={linkedTemplate ? 'create-template-model-note' : undefined} className="flex flex-col gap-2">
                {pickerModels.map((m) => {
                  const lengths = catalogStatus === 'live' ? videoLengths(m) : [];
                  const unitIndex = m.durations?.indexOf(VIDEO_UNIT_SECONDS) ?? -1;
                  const priceUnit = lengths.length > 1 && lengths[unitIndex] ? ` / ${lengths[unitIndex]}` : '';
                  const continuous = lengths.length > 5 && m.durations.every((s, index) => s === m.durations[0] + index);
                  const issue = modelSwapIssue(m);
                  const reason = issue ? modelSwapIssueText(issue) : '';
                  const reasonId = reason ? `create-model-reason-${m.id}` : undefined;
                  return <div key={m.id}><button type="button"
                    data-chip-option data-model-id={m.id}
                    data-model-kind={m.kind}
                    data-requires-image={m.media?.image?.required ? 'true' : undefined}
                    onClick={() => chooseModel(m.id)}
                    aria-describedby={reasonId}
                    aria-pressed={modelId === m.id}
                    className={`vx-press flex min-h-12 w-full items-center justify-between rounded-lg px-3 py-2.5 border ${
                      modelId === m.id
                        ? 'border-vx-accent bg-vx-panel'
                        : 'border-transparent hover:bg-vx-fg/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {modelId === m.id ? <Icon name="check" size={14} /> : null}
                      <span className="min-w-0 text-start">
                        <span className="block break-words text-sm font-bold">{m.name}</span>
                        {lengths.length > 1 && <span className="mt-0.5 block text-xs text-vx-fg-muted">{continuous ? `${lengths[0]}–${lengths.at(-1)}` : lengths.join(' · ')}</span>}
                      </span>
                      {m.gated && (
                        <span className="text-xs font-semibold text-vx-money shrink-0">{t("app.create.premium")}</span>
                      )}
                      <span className="text-xs font-semibold text-vx-fg-body shrink-0">{tOr(t,`public.library.${m.kind}`,m.kind)}</span>
                    </span>
                    {freeLeftFor(freeMap, m.id) > 0
                      ? <span className="font-vx-mono text-[12px] font-bold text-vx-accent shrink-0">{t(pluralKey(t,locale,'app.create.freeRemaining',freeLeftFor(freeMap,m.id)),{count:number(freeLeftFor(freeMap,m.id))})}</span>
                      : <span className="font-vx-mono text-[12px] font-bold text-vx-money vx-num shrink-0">{receiptLayout && modelId === m.id ? null : `${number(m.credits)} cr${priceUnit}`}</span>}
                  </button>
                    {reason ? <p id={reasonId} className="px-3 pb-2 text-xs leading-5 text-vx-fg-muted">{reason}</p> : null}
                  </div>;
                })}
              </div>
              {!pickerModels.length ? <div className="mt-3 rounded-xl border border-vx-border p-4 text-sm text-vx-fg-muted">
                <strong className="block text-vx-fg">{t('app.create.modelPicker.none')}</strong>
                <span className="mt-1 block">{t('app.create.modelPicker.noneHelp')}</span>
                <button type="button" className="mt-3 min-h-12 rounded-full border border-vx-border px-4 font-bold text-vx-fg" onClick={() => { setQuery(''); setTier(null); }}>{t('app.create.modelPicker.showAll')}</button>
              </div> : null}
            </div></>);
}
