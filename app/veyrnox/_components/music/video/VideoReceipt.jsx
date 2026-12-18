'use client';
import { usePaidPress } from '../../HardPaywallFlag';

import Link from 'next/link';
import { PricedCreateButton } from '../../create/PricedCreateButton';
import { useEffect, useRef } from 'react';
import { needsNewQuote, saysNothingOfPress } from '../../../_lib/music/video/errors.mjs';
import { CARD, Money, PRIMARY, SECONDARY, VideoError, useVideoText } from './VideoParts';

/** The server's own lines and total, then the one press. It computes no amount. */
export function VideoReceipt({ keepIdea, quote, quoting, quoteError, press, onQuote, onPress, pressLabel, canQuote, boughtAs = null, compact = false, oneScreen = false }) {
  const guard = usePaidPress();
  const { t, credits, number } = useVideoText();
  // The server decides when a price has expired: this browser's clock may be wrong.
  const stale = !press.busy && needsNewQuote(press.error);
  const { held } = press;
  const noQuote = quoting || held || press.busy;
  const heldWhy = held ? <p className="mt-4 text-sm text-vx-fg-body">{t(`app.music.video.pending.${press.pending.length ? 'title' : 'sending'}`)}</p> : null;
  const poor = !stale && !held && !press.busy && (!quote?.affordable || press.error?.code === 'insufficient_balance');
  const shown = held ? null : press.error?.code === 'not_found' ? { code: 'quote_expired' } : press.error;
  const titleRef = useRef(null);
  const id = quote?.quote_id;
  const create = guard({ kind: 'music-video', keepIdea, balance: quote?.balance, price: quote?.total_credits, insufficient: poor }, onPress);
  // The button that asked for the price is gone.
  useEffect(() => { if (id && !oneScreen) titleRef.current?.focus({ preventScroll: true }); }, [id, oneScreen]);
  if (boughtAs) {
    return (
      <div role="status">
        <p className="text-sm leading-6 text-vx-fg-body">{t('app.music.video.pending.bought')}</p>
        <Link href={`/app/music/videos/${boughtAs}`} className={`${PRIMARY} mt-4`}>{t('app.music.video.pending.open')}</Link>
      </div>
    );
  }
  if (oneScreen) {
    const problem = held && quoteError && !saysNothingOfPress(quoteError) ? null : quoteError ?? shown;
    const needsPrice = !quote || stale;
    return <div className="space-y-3">
      {problem && !(poor && problem.code === 'insufficient_balance') ? <VideoError error={problem} />
        : held ? <p role="status" className="text-xs text-vx-fg-muted">{t(`app.music.video.pending.${press.pending.length ? 'title' : 'sending'}`)}</p>
          : quote && poor ? <p role="alert" className="text-xs text-vx-danger">{t('app.b90.need', { have: quote.balance, cost: quote.total_credits, short: quote.total_credits - quote.balance })} <Link href="/app/credits" className="inline-flex min-h-11 items-center text-vx-accent underline focus-visible:outline-2 focus-visible:outline-vx-accent">{t('app.music.video.receipt.buyCredits')}</Link> <button type="button" onClick={onQuote} disabled={noQuote} className="min-h-11 text-vx-accent underline focus-visible:outline-2 focus-visible:outline-vx-accent">{t('app.music.video.receipt.again')}</button></p>
            : !canQuote ? <p role="status" className="text-xs text-vx-fg-muted">{t('app.music.video.receipt.incomplete')}</p> : null}
      {!quote && <p className="text-xs text-vx-fg-muted">{t('app.music.video.receipt.before')}</p>}
      <PricedCreateButton testId={needsPrice ? 'video-quote' : 'video-press'}
        label={t(needsPrice && canQuote && !problem ? 'app.b90.check' : 'app.b90.create')} creditsText={needsPrice ? problem && t('app.b90.noPrice') : credits(quote.total_credits)}
        busy={quoting || press.busy} busyText={quoting ? t('app.b90.check') : press.busy ? t('app.music.video.receipt.sending') : undefined}
        disabled={!canQuote || noQuote || needsPrice} onPress={create} />
      {needsPrice && canQuote && problem && !held && <p role="status">{t('app.b90.failed')} <button type="button" onClick={onQuote} disabled={noQuote} className="min-h-12 underline">{t('app.hardPaywall.retry')}</button></p>}
      {quote && <p className="text-xs text-vx-fg-muted">{t('app.music.video.receipt.rules')}</p>}
      <p role="status" className="sr-only">{quoting ? t('app.b90.check') : ''}</p>
    </div>;
  }
  if (!quote) {
    return (
      <div className={compact ? 'flex min-w-0 flex-1 flex-wrap items-center justify-end gap-3' : ''}>
        <p className={compact ? 'min-w-48 flex-1 text-xs leading-5 text-vx-fg-muted' : 'text-sm leading-6 text-vx-fg-body'}>{t('app.music.video.receipt.before')}</p>
        <VideoError error={held && quoteError && !saysNothingOfPress(quoteError) ? null : quoteError ?? shown} className={compact ? 'basis-full' : 'mt-4'} />
        {heldWhy}
        <button type="button" data-testid="video-quote" disabled={!canQuote || noQuote} aria-busy={quoting} onClick={onQuote} className={`${PRIMARY} ${compact ? 'shrink-0' : 'mt-4'}`}>
          {quoting ? t('app.music.video.receipt.quoting') : t('app.music.video.receipt.review')}
        </button>
        <p role="status" className="sr-only">{quoting ? t('app.music.video.receipt.quoting') : ''}</p>
      </div>
    );
  }
  return (
    <div>
      <div className={`${CARD} bg-vx-base p-4`}>
        <h3 ref={titleRef} tabIndex={-1} className="pb-2 font-bold outline-none">{t('app.music.video.receipt.ready')}</h3>
        <ul className="divide-y divide-vx-border text-sm">
          {quote.lines.map((line) => (
            <li key={`${line.kind}${line.ordinal ?? ''}`} className="flex items-baseline justify-between gap-4 py-2">
              <span>{line.kind === 'join' ? t('app.music.video.join') : t('app.music.video.shot', { n: number(line.ordinal) })}</span><Money>{credits(line.credits)}</Money>
            </li>
          ))}
          {(quote.reused || []).map((n) => (
            <li key={`reused${n}`} className="flex items-baseline justify-between gap-4 py-2 text-vx-fg-muted">
              <span>{t('app.music.video.shot', { n: number(n) })}</span><span>{t('app.music.video.receipt.reused')}</span>
            </li>
          ))}
          <li className="flex items-baseline justify-between gap-4 py-3 text-base font-bold"><span>{t('app.music.video.receipt.total')}</span><Money>{credits(quote.total_credits)}</Money></li>
        </ul>
        <p className="mt-2 text-xs text-vx-fg-muted">{t('app.music.video.receipt.balance')} <Money>{credits(quote.balance)}</Money></p>
      </div>
      <p className="mt-4 text-sm leading-6 text-vx-fg-body">{t('app.music.video.receipt.rules')}</p>
      <VideoError error={poor && shown?.code === 'insufficient_balance' ? null : shown} className="mt-4" />
      {heldWhy}
      <div className="mt-4 flex flex-wrap gap-3">
        {stale ? <button type="button" onClick={onQuote} disabled={noQuote} aria-busy={quoting} className={PRIMARY}>{quoting ? t('app.music.video.receipt.quoting') : t('app.music.video.receipt.again')}</button>

            : <button type="button" data-testid="video-press" disabled={press.busy || held} aria-busy={press.busy} onClick={create} className={PRIMARY}>{press.busy ? t('app.music.video.receipt.sending') : <>{pressLabel} · {credits(quote.total_credits)}</>}</button>}
        {poor ? <button type="button" onClick={onQuote} disabled={noQuote} className={SECONDARY}>{t('app.music.video.receipt.again')}</button> : null}
      </div>
      {poor ? <p role="alert" className="mt-3 text-sm text-vx-danger">{t('app.music.video.err.insufficient_balance')}</p> : null}
    </div>
  );
}
