import { t } from '../../i18n';
import { needsNewQuote, saysNothingOfPress } from './shared';
import { videoErrorText } from './text';
import type { VideoError, VideoQuote } from './types';
import type { VideoPress } from './useVideoPress';

export interface VideoReceiptInput {
    quote: VideoQuote | null; quoting: boolean; quoteError: VideoError | null; press: VideoPress;
    onQuote: () => void; onPress: () => void; pressLabel: string; canQuote: boolean; boughtAs?: string | null;
    /** The composer says "Get price", as on the website; the redo receipt keeps "Review the price". */
    quoteLabel?: string;
}
/** Shared by the compact composer and the detailed redo receipt. Amounts always come from the quote. */
export function videoReceiptAction({ quote, quoting, quoteError, press, onQuote, onPress, pressLabel, canQuote, boughtAs, quoteLabel = t('app.music.video.receipt.review') }: VideoReceiptInput,
    navigate: { open: (id: string) => void; credits: () => void }) {
    const stale = !press.busy && needsNewQuote(press.error);
    const { held } = press;
    const noQuote = quoting || held || press.busy;
    const poor = !stale && !held && !press.busy && (!quote?.affordable || press.error?.code === 'insufficient_balance');
    const shown = held ? null : press.error?.code === 'not_found' ? { code: 'quote_expired' } : press.error;
    const error = !quote ? held && quoteError && !saysNothingOfPress(quoteError) ? null : quoteError ?? shown
        : poor && shown?.code === 'insufficient_balance' ? null : shown;
    const heldText = held ? t(press.unreadable ? 'musicVideo.unreadable' : press.pending.length ? 'app.music.video.pending.title' : 'app.music.video.pending.sending') : null;
    const again = t(quoting ? 'app.music.video.receipt.quoting' : 'app.music.video.receipt.again');
    const status = error ? { text: videoErrorText(error), danger: true } : quote && poor ? { text: t('app.music.video.err.insufficient_balance'), danger: true }
        : heldText ? { text: heldText } : null;
    const base = { stale, poor, heldText, error, again, noQuote, status, credits: quote?.total_credits ?? null, reQuote: quote && poor ? onQuote : undefined };
    if (boughtAs) return { ...base, reQuote: undefined, kind: 'open' as const, label: t('app.music.video.pending.open'), onPress: () => navigate.open(boughtAs), disabled: false, loading: false, testID: undefined, status: { text: t('app.music.video.pending.bought') } };
    if (!quote) return { ...base, kind: 'quote' as const, label: quoting ? t('app.music.video.receipt.quoting') : quoteLabel, onPress: onQuote, disabled: !canQuote || noQuote, loading: quoting, testID: 'video-quote' };
    if (stale) return { ...base, kind: 'requote' as const, label: again, onPress: onQuote, disabled: noQuote, loading: quoting, testID: undefined };
    if (poor) return { ...base, kind: 'credits' as const, label: t('app.music.video.receipt.buyCredits'), onPress: navigate.credits, disabled: false, loading: false, testID: undefined };
    return { ...base, kind: 'buy' as const, label: press.busy ? t('app.music.video.receipt.sending') : pressLabel, onPress, disabled: press.busy || held, loading: press.busy, testID: 'video-press' };
}
