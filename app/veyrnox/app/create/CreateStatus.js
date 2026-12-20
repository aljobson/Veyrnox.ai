'use client';
import { usePaidPress } from '../../_components/HardPaywallFlag';
import Link from 'next/link';
import VeyMoment from '../../_components/VeyMoment';
import { veyErrorSituation } from '../../../../lib/veyMood';
import { StatusLine } from '../../_components/create/StatusLine';
import { tOr, pluralKey } from '../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { promptCrossedText, promptOverText } from '../../_components/PromptCount';
import { ERROR_COPY } from '../../_lib/createErrors';
import { swapTemplateHref } from '../../_lib/createSwapTemplate';

export function CreateStatus({ t, locale, online, draftRecovery, promptTooLong, preparedPromptLength, promptLimit,
  error, unsupportedSource, pickSource, sourceBlocked, templateBlocked, swapPromptKept, activeTemplate, keptTemplate,
  imagePhotoUnavailable, photosUnavailable, imagePhotoRequired, templateImageCount, balance, payable, cost, model,
  activeBatch, sending, generating, onSubmit, hintText, filesLeftOut, number }) {
  const guard = usePaidPress();
  let message = hintText, action, tone = 'neutral', attributes = {};
  if (error) {
    tone = 'danger';
    message = <>
      <VeyMoment situation={veyErrorSituation(error.code)} />
      {error.code === 'source_reattach_required' ? t('app.create.reattach') : tOr(t, `app.create.error.${error.code}`, ERROR_COPY[error.code] || t('app.create.error.unknown'), { max: error.max })}
      {error.retryAfter && t('app.create.retryIn', { seconds: locale === 'en' ? error.retryAfter : Number(error.retryAfter).toLocaleString(localeTag(locale)) })}
      {error.note && ` ${error.note}`}
    </>;
  } else if (!online) {
    message = t('app.create.offline'); attributes = { 'data-testid': 'create-offline' };
  } else if (draftRecovery.restoring || draftRecovery.status) {
    message = draftRecovery.restoring ? t('app.create.restoring') : draftRecovery.status;
    attributes = { 'data-testid': 'create-draft-recovery', 'data-restoring': draftRecovery.restoring };
    if (draftRecovery.failed) action = <button type="button" onClick={draftRecovery.retry} className="min-h-11 text-vx-accent underline">{t('app.create.retryDraft')}</button>;
  } else if (promptTooLong) {
    tone = 'danger'; message = promptOverText(t, locale, preparedPromptLength, promptLimit);
    attributes = { announce: promptCrossedText(t, locale, promptLimit) };
  } else if (unsupportedSource) {
    tone = 'danger'; message = t('app.create.error.source_type_unsupported');
    action = <button type="button" onClick={() => pickSource('image', null)} className="min-h-11 text-vx-accent underline">{t('app.create.sources.image.remove')}</button>;
  } else if (sourceBlocked || templateBlocked) {
    attributes = { 'data-source-unsupported': true };
    message = swapPromptKept ? t('presets.swap.createBlocked') : t(imagePhotoUnavailable ? 'presets.fidelity.blocked' : photosUnavailable ? 'presets.fidelity.photosUnavailable' : 'public.TemplateRecipe.sourceVideoUnsupported');
    if (swapPromptKept) action = <Link className="text-vx-accent underline" href={swapTemplateHref((activeTemplate || keptTemplate).id)}>{t('presets.swap.createBlockedOpen')}</Link>;
  } else if (imagePhotoRequired && !imagePhotoUnavailable && templateImageCount !== 1) {
    message = t('presets.use.photoRequired');
  } else if (balance != null && payable > balance && !model?.gated) {
    message = t(pluralKey(t,locale,'app.create.moreCredits',cost-balance),{count:number(cost-balance)});
    action = <Link href="/app/credits" className="text-vx-accent underline">{t('app.create.addCredits')}</Link>;
  }
  // A server error must not hide the recovery action for the current draft.
  if (unsupportedSource) action = <button type="button" onClick={() => pickSource('image', null)} className="min-h-11 text-vx-accent underline">{t('app.create.sources.image.remove')}</button>;
  else if (balance != null && payable > balance && !model?.gated) action = <Link href="/app/credits" className="text-vx-accent underline">{t('app.create.addCredits')}</Link>;
  // The file notice above already says this, with the buttons that fix it. Here it only describes the closed Create button.
  if (filesLeftOut && message === hintText && !action && !activeBatch?.confirm) return <div id="vx-generate-why" className="sr-only">{message}</div>;
  // Price changes still need an explicit re-confirm; the regular primary stays disabled.

  return <div id="vx-generate-why"><StatusLine {...attributes} message={message} action={<>{action}{activeBatch?.confirm && <button type="button" disabled={unsupportedSource || sending || generating || balance == null} onClick={guard({ kind: model?.kind, balance, price: payable }, onSubmit)} className="min-h-11 rounded-xl border border-vx-border px-3 disabled:opacity-50">{t('app.create.confirmPrice', { credits: number(cost) })}</button>}</>} tone={tone} icon={tone === 'danger' ? 'warning' : 'question'} /></div>;
}
