'use client';
import { usePaidPress } from '../HardPaywallFlag';
import Link from 'next/link';
import { useI18n } from '../../../../components/I18nProvider';
import { sunoError } from './musicCreateCopy';
import { pluralKey } from '../../../../lib/i18n/translate.mjs';
import { PricedCreateButton } from '../create/PricedCreateButton';
import { useMusicAutoQuote } from './useMusicAutoQuote';
import { useMusicCreateSession } from './MusicCreateSession';

export function MusicCreateAction({ request, ready, review, context, custom, missing, hasSharedSlot, statusId = 'music-create-status', onSaveNow }) {
  const guard = usePaidPress();
  const { t, locale } = useI18n();
  const { model, keepIdea, quote, busy, pendingConfirmation, accountMatches, abandonConfirmation, signedIn, entitlements } = useMusicCreateSession();
  const { press, attempted, expired, alreadyUsed, notice } = useMusicAutoQuote({ request, ready, review, context, custom });
  const creditText = quote ? t(pluralKey(t, locale, 'app.music.suno.credits', quote.total_credits), { count: quote.total_credits }) : '';
  const insufficient = quote && !quote.affordable && !expired && !pendingConfirmation;
  const statusKind = entitlements && !entitlements.available ? 'paused'
    : pendingConfirmation ? 'pending'
    : !hasSharedSlot ? 'slotsFull'
    : insufficient ? 'insufficient'
    : alreadyUsed ? 'alreadyCreated'
    : missing ? 'missing'
    : notice && quote ? 'notice'
    : custom ? custom.status === 'saving' ? 'saving' : custom.status === 'saved' ? 'saved'
      : custom.status === 'error' ? 'autosaveError' : custom.conflict ? 'conflict' : 'changesSave' : '';
  const status = {
    paused: t('app.music.suno.paused'),
    pending: pendingConfirmation ? t(`app.music.suno.${accountMatches ? 'retrySafe' : pendingConfirmation.userEmail ? 'originalAccountNamed' : 'originalAccount'}`, { account: pendingConfirmation.userEmail }) : '',
    slotsFull: t('app.music.suno.slotsFull'),
    insufficient: <>{quote && t('app.b90.need', { have: quote.balance, cost: quote.total_credits, short: quote.total_credits - quote.balance })} <Link href="/app/credits" className="underline">{t('app.music.suno.creditsLink')}</Link></>,
    alreadyCreated: t('app.music.suno.alreadyCreated'), missing,
    notice: notice ? t(`app.music.suno.${notice}`) : '',
    saving: t('app.music.suno.savingDraft'),
    saved: t('app.music.suno.savedRevision', { count: custom?.draft.revision }),
    autosaveError: custom ? sunoError(t, custom.error) : '',
    conflict: t('app.music.suno.draftConflict'), changesSave: t('app.music.suno.changesSave'),
  }[statusKind];
  const showSaveNow = onSaveNow && custom?.dirty && !pendingConfirmation;
  const chosen = entitlements?.models?.find(item => item.id === request?.model_id) ?? model;
  const planRequired = signedIn && !pendingConfirmation && chosen?.requires_paid_plan && chosen.available === false && chosen.service_available !== false;
  // A used request has no quote by design; it is created, not waiting for a price (UAT 2026-12-21 C-5).
  const waiting = signedIn && !pendingConfirmation && !planRequired && ready && !alreadyUsed && !quote;
  const failed = waiting && attempted && !busy;
  const disabled = Boolean(busy) || (pendingConfirmation ? !accountMatches : !planRequired && signedIn && (!ready || alreadyUsed || !entitlements?.available));
  const paid = guard({ kind: 'song', keepIdea, planRequired, insufficient, price: quote?.total_credits, balance: quote?.balance }, press);
  const action = pendingConfirmation ? press : planRequired || !signedIn || (quote && !expired) ? paid : press;
  const finePrint = quote ? expired && !pendingConfirmation ? t('app.music.suno.priceRefresh') : t('app.music.suno.priceHeld', {
    balance: new Intl.NumberFormat(locale).format(quote.balance_after),
    time: new Date(quote.expires_at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
  }) : null;
  // On a phone the Create button stays pinned to the bottom edge, so large text never pushes it below the screen.
  return <div className="space-y-2 max-sm:sticky max-sm:bottom-0 max-sm:z-30 max-sm:-mx-4 max-sm:border-t max-sm:border-vx-border max-sm:bg-vx-base max-sm:px-4 max-sm:pt-3 max-sm:pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] [.vx-prompt-ring_&]:max-sm:mx-0 [.vx-prompt-ring_&]:max-sm:border-t-0 [.vx-prompt-ring_&]:max-sm:bg-vx-panel [.vx-prompt-ring_&]:max-sm:px-0" data-testid="music-quote">
    {entitlements?.models?.length === 1 && <p className="text-sm">{entitlements.models[0].name} · {t('app.b90.only')}</p>}
    {status || showSaveNow ? <div id={statusId} role="status" aria-live="polite" className="text-xs text-vx-fg-muted">{status}{statusKind === 'autosaveError' ? <button type="button" onClick={custom.retry} className="ms-2 min-h-11 underline">{t('app.music.suno.retry')}</button> : null}{showSaveNow ? <button type="button" onClick={onSaveNow} disabled={custom.status === 'saving' || Boolean(custom.conflict)} className="ms-2 min-h-11 underline disabled:opacity-40">{t('app.music.suno.saveNow')}</button> : null}</div> : null}
    <PricedCreateButton nonPayment={Boolean(pendingConfirmation || planRequired || !signedIn || expired)} label={t(pendingConfirmation ? 'app.music.suno.retryCreate' : !signedIn ? 'app.b90.sign' : waiting && !failed ? 'app.b90.check' : 'app.b90.create')}
      describedBy={status ? statusId : undefined} creditsText={failed ? t('app.b90.noPrice') : expired || planRequired ? '' : creditText} disabled={disabled || Boolean(waiting)} onPress={action}
      busyText={busy === 'quoting' ? t('app.b90.check') : busy === 'confirming' ? t('app.music.suno.sending') : ''} finePrint={finePrint} />
    {failed && <p role="status">{t('app.b90.failed')} <button className="min-h-12 underline" type="button" onClick={press}>{t('app.hardPaywall.retry')}</button></p>}
    {pendingConfirmation ? <button type="button" disabled={Boolean(busy)} onClick={() => { if (window.confirm(t('app.music.suno.startOverWarning'))) abandonConfirmation(); }} className="min-h-11 text-sm underline">{t('app.music.suno.startOver')}</button> : null}
  </div>;
}
