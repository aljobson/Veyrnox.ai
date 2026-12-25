'use client';
import { usePaidPress } from '../../_components/HardPaywallFlag';
import { pluralKey, tOr } from '../../../../lib/i18n/translate.mjs';
import { finishingCopy } from '../../../../lib/i18n/messages/motion/finishing.mjs';
import { PricedGenerateButton } from '../../_components/create/PricedGenerateButton';

export function CreateAction({
    offerNew, cancel, onSubmit, draftRecovery, sending, attachConverting, sourcesConverting, hasJobs, editedAfterResult,
    videoBlocked, catalogStatus, reloadCatalog, sourceBlocked, templateBlocked, model, animationMismatch, missingPrompt, promptTooLong, missingVoice,
    invalidAudioDuration, balance, payable, missingSource, sourceFit, missingConsent, activeBatch, unsupportedSource, t, n,
    locale, number, creditLabel, generationCostLabel, freeLeft, templatePriceModel
}) {
  const guard = usePaidPress();
  return (<>
  {!offerNew && n > 1 && model?.kind === 'video' && <p role="status" className="text-sm font-semibold" data-testid="video-batch-size">
    {tOr(t,'app.workflow.finish.batch',finishingCopy.batch,{count:number(n)})}
  </p>}
  <div data-create-cost-card className="sticky bottom-3 z-30 rounded-2xl bg-vx-panel py-2 lg:static [[data-files-unused]~&]:static">
    <div data-assistant-target="create.cost" className="scroll-mt-24">
      <PricedGenerateButton assistantTarget="create.generate" describedBy="vx-generate-why"
        onClick={offerNew ? cancel : guard({ kind: model?.kind, keepIdea: draftRecovery.keepIdea, attached: draftRecovery.attached, balance, price: payable }, onSubmit)}
        disabled={videoBlocked || draftRecovery.restoring || draftRecovery.blocked || sending || attachConverting || sourcesConverting || (!offerNew && (balance == null || !Number.isFinite(payable))) || ((!hasJobs || editedAfterResult) && (catalogStatus !== 'live' || sourceBlocked || templateBlocked || !model || model.gated || animationMismatch || missingPrompt || promptTooLong || missingVoice || invalidAudioDuration || missingSource || sourceFit.blocked || missingConsent)) || (unsupportedSource && (!hasJobs || !!activeBatch)) || !!activeBatch?.confirm}
        ariaLabel={!sending && offerNew ? t("app.create.newGeneration") : undefined}
        label={sending ? t("app.publish.inbox.sending") : offerNew ? t("app.create.newGeneration") : model?.gated ? t("app.create.premiumGated") : t(catalogStatus === 'loading' ? 'app.b90.check' : 'app.b90.create')}
        price={offerNew ? null : model && catalogStatus === 'live' ? payable === 0 ? generationCostLabel(0) : creditLabel(payable) : catalogStatus === 'unavailable' ? t('app.b90.noPrice') : null}
        amount={!offerNew && model && catalogStatus === 'live' ? payable : null} amountKind={model?.kind}
        finePrint={model?.gated ? t("app.create.premiumClosed") : t("mobile.refund")} />
    </div>
    {!offerNew && catalogStatus === 'live' && templatePriceModel && <p data-testid="create-template-price" className="mt-1 text-center text-[11px] text-vx-fg-body">{t('app.create.priceTemplateModel', { name: templatePriceModel.name })}</p>}
    {!offerNew && catalogStatus === 'unavailable' && <p role="status">{t('app.b90.failed')} <button type="button" className="min-h-12 underline" onClick={reloadCatalog}>{t('app.hardPaywall.retry')}</button></p>}
    {!offerNew && balance != null && payable > balance && <p role="status">{t('app.b90.need', { have: number(balance), cost: number(payable), short: number(payable - balance) })}</p>}
  </div>
  {activeBatch && <button type="button" disabled={sending} onClick={cancel} className="min-h-12 w-full p-2 text-xs">{t('app.create.startNewBatch')}</button>}
  {freeLeft > 0 && <p role="status" className="text-xs text-vx-fg-muted">{n > freeLeft ? t(pluralKey(t,locale,'app.create.freePartial',freeLeft),{free:number(freeLeft),total:number(n),left:number(freeLeft)}) : t(pluralKey(t,locale,'app.create.freeLeft',freeLeft),{count:number(freeLeft)})}</p>}</>);
}
