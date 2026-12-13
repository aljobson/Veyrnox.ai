'use client';
import { TIERS, TIER_LABEL } from '../../_lib/modelTiers';
import { tOr, pluralKey } from '../../../../lib/i18n/translate.mjs';
import { freeLeftFor } from '../../_lib/freeAllowance';
import { Icon } from '../../_components/Icon';
import { useState } from 'react';
import { filterModelsForPicker } from '../../_lib/createModelPicker';

export function CreateModelList({
    t, catalogStatus, setTier, tier, linkedTemplate, visibleModels, modelSwapIssue, chooseModel, modelSwapIssueText, modelId,
    freeMap, locale, number, receiptLayout
}) {
  const [query, setQuery] = useState('');
  const pickerModels = query ? filterModelsForPicker(visibleModels, query) : visibleModels;
  return (<>            <div className="flex items-baseline justify-between mb-3">
              <span className="font-vx-mono text-[10px] tracking-[0.14em] text-vx-fg-muted">{t("app.create.modelHeading")}</span>
              {catalogStatus === 'live' ? (
                <span className="inline-flex items-center gap-1 font-vx-mono text-[9px] tracking-[0.12em] text-vx-accent">
                  <Icon name="dot" size={10} className="inline-block align-[1px]" />{' '}{t("app.create.livePrices")}</span>
              ) : catalogStatus === 'loading' ? (
                <span className="font-vx-mono text-[9px] tracking-[0.12em] text-vx-fg-muted">{t("app.create.checkingPrices")}</span>
              ) : (
                <span className="font-vx-mono text-[9px] tracking-[0.12em] text-vx-danger">{t("app.create.pricesUnavailable")}</span>
              )}
            </div>
            {catalogStatus !== 'live' && (
              <p role="status" className={`mb-3 rounded-lg border px-3 py-2 text-xs ${catalogStatus === 'loading' ? 'border-vx-border text-vx-fg-muted' : 'border-vx-border bg-vx-panel text-vx-danger'}`}>
                {catalogStatus === 'loading'
                  ? t("app.create.pricingLoading")
                  : t("app.create.pricingUnavailable")}
              </p>
            )}
            <label className="mb-3 block text-xs font-bold text-vx-fg-body">
              {t('app.create.modelPicker.find')}
              <span className="mt-1.5 flex min-h-11 items-center rounded-xl border border-vx-border bg-vx-base px-3 focus-within:border-vx-accent">
                <Icon name="search" size={14} className="me-2 text-vx-fg-muted" />
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('app.create.modelPicker.search')} aria-label={t('app.create.modelPicker.search')} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-vx-fg-faint" />
                {query ? <button type="button" onClick={() => setQuery('')} aria-label={t('app.create.modelPicker.clear')} className="grid h-11 w-11 place-items-center rounded-full"><Icon name="close" size={14} /></button> : null}
              </span>
            </label>
            <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label={t("app.create.priceTier")}>
              <button type="button" onClick={() => setTier(null)} aria-pressed={tier == null}
                className={`vx-press inline-flex min-h-10 items-center rounded-full border px-3 py-1 font-vx-mono text-[10px] uppercase tracking-[0.1em] pointer-coarse:min-h-11 ${tier == null ? 'border-vx-accent text-vx-accent' : 'border-vx-fg/15 text-vx-fg-muted hover:bg-vx-fg/[0.04]'}`}>{t('app.create.modelPicker.all')}</button>
              {TIERS.map((type) => (
                <button
                  key={type}
                  onClick={() => setTier(tier === type ? null : type)}
                  aria-pressed={tier === type}
                  className={`vx-press inline-flex min-h-10 items-center rounded-full px-3 py-1 border font-vx-mono text-[10px] tracking-[0.1em] uppercase pointer-coarse:min-h-11 ${
                    tier === type ? 'border-vx-accent text-vx-accent' : 'border-vx-fg/15 text-vx-fg-muted hover:bg-vx-fg/[0.04]'
                  }`}
                >
                  {tOr(t,`app.create.tier.${type}`,TIER_LABEL[type])}
                </button>
              ))}
            </div>
            <div  className="scroll-mt-24">
              {linkedTemplate && (
                <p id="create-template-model-lock" data-testid="create-template-model-lock" role="note" className="mb-3 rounded-lg border border-vx-border bg-vx-panel px-3 py-2 text-xs font-medium leading-5 text-vx-fg-muted">
                  {t('app.create.templateModelSwitch')}
                </p>
              )}
              <div role="group" aria-label={t("pricing.col.model")} aria-describedby={linkedTemplate ? 'create-template-model-lock' : undefined} className="flex flex-col gap-2">
                {pickerModels.map((m) => {
                  const issue = modelSwapIssue(m);
                  return <button
                    key={m.id}
                    data-chip-option data-model-id={m.id}
                    data-model-kind={m.kind}
                    data-requires-image={m.media?.image?.required ? 'true' : undefined}
                    onClick={() => chooseModel(m.id)}
                    disabled={Boolean(issue)}
                    title={modelSwapIssueText(issue)}
                    aria-pressed={modelId === m.id}
                    className={`vx-press flex items-center justify-between rounded-lg px-3 py-2.5 border pointer-coarse:min-h-11 disabled:cursor-not-allowed disabled:opacity-50 ${
                      modelId === m.id
                        ? 'border-vx-accent bg-vx-panel'
                        : 'border-transparent hover:bg-vx-fg/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="min-w-0 text-start">
                        <span className="block truncate text-sm font-bold">{m.name}</span>
                      </span>
                      {m.gated && (
                        <span className="font-vx-mono text-[10px] tracking-[0.1em] text-vx-money shrink-0">{t("app.create.premium")}</span>
                      )}
                      <span className="font-vx-mono text-[10px] tracking-[0.1em] text-vx-fg-body uppercase shrink-0">{tOr(t,`public.library.${m.kind}`,m.kind)}</span>
                    </span>
                    {freeLeftFor(freeMap, m.id) > 0
                      ? <span className="font-vx-mono text-[12px] font-bold text-vx-accent shrink-0">{t(pluralKey(t,locale,'app.create.freeRemaining',freeLeftFor(freeMap,m.id)),{count:number(freeLeftFor(freeMap,m.id))})}</span>
                      : <span className="font-vx-mono text-[12px] font-bold text-vx-money vx-num shrink-0">{receiptLayout && modelId === m.id ? null : `${number(m.credits)} cr`}</span>}
                  </button>;
                })}
              </div>
              {!pickerModels.length ? <div className="mt-3 rounded-xl border border-vx-border p-4 text-sm text-vx-fg-muted">
                <strong className="block text-vx-fg">{t('app.create.modelPicker.none')}</strong>
                <span className="mt-1 block">{t('app.create.modelPicker.noneHelp')}</span>
                <button type="button" className="mt-3 min-h-11 rounded-full border border-vx-border px-4 font-bold text-vx-fg" onClick={() => { setQuery(''); setTier(null); }}>{t('app.create.modelPicker.showAll')}</button>
              </div> : null}
            </div></>);
}
