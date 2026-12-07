'use client';
import { TIERS, TIER_LABEL } from '../../_lib/modelTiers';
import { tOr, pluralKey } from '../../../../lib/i18n/translate.mjs';
import { freeLeftFor } from '../../_lib/freeAllowance';
import { Icon } from '../../_components/Icon';

export function CreateModelList({
    t, catalogStatus, setTier, tier, linkedTemplate, visibleModels, modelSwapIssue, chooseModel, modelSwapIssueText, modelId,
    freeMap, locale, number, receiptLayout
}) {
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
            <div className="flex gap-1.5 mb-3" role="group" aria-label={t("app.create.priceTier")}>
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
                {visibleModels.map((m) => {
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
            </div></>);
}
