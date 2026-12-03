import { formatLocale, formatNumber, getLocale, plural, rawText, t } from '../../i18n';
import { CONSENT_DECLINED_MESSAGE } from '../../aiConsent';
import { errorKey } from './shared';
import type { MusicVideo, VideoError, VideoFacts } from './types';

// Phone words where the site's would name a browser or a tab.
const PHONE: Readonly<Record<string, string>> = {
    'app.music.video.err.storage_blocked': 'musicVideo.storageBlocked',
    'app.music.video.err.unauthenticated': 'musicVideo.sessionEnded',
};
export function videoErrorText(error: VideoError): string {
    if (error.code === 'consent_declined') return CONSENT_DECLINED_MESSAGE;
    if (error.code === 'subscription_required') return t('credits.hardPaywall.title');
    const key = errorKey(error);
    const text = t(PHONE[key] ?? key);
    return error.retryAfter ? `${text} ${t('app.music.video.waitSeconds', { count: formatNumber(error.retryAfter) })}` : text;
}
export const number = (value: number): string => formatNumber(value);
/** A sign stands before the number in every language, so it goes in with it (a right-to-left sentence would move it). */
export const credits = (count: number, sign: '' | '+' | '−' = ''): string => plural('app.music.video.credits', count, { count: sign ? `\u200e${sign}${formatNumber(count)}` : formatNumber(count) });
export const shotName = (n: number): string => t('app.music.video.shot', { n: number(n) });
export const shapeName = (aspect: MusicVideo['aspect']): string => t(aspect === '9:16' ? 'app.music.video.part.portrait' : 'app.music.video.part.landscape');
export const dateText = (value: string | number): string => new Date(value).toLocaleString(formatLocale(), { dateStyle: 'medium', timeStyle: 'short' });
// Hermes has no Intl.ListFormat.
const SEPARATOR: Readonly<Record<string, string>> = { ar: '، ', zh: '、', ja: '、' };
export const shotNames = (list: readonly number[]): string => list.map(shotName).join(SEPARATOR[getLocale()] ?? ', ');
export function timeText(ms: number): string {
    const tenths = Math.floor(ms / 100);
    const seconds = (tenths % 600) / 10;
    return `${number(Math.floor(tenths / 600))}:${seconds < 10 ? number(0) : ''}${formatNumber(seconds, 1)}`;
}
/** For text that is sent or edited: it must not carry the display isolation marks of right-to-left languages. */
export const plainT = (key: string, vars?: Record<string, string | number>): string => rawText(t(key, vars));

export function phaseText(d: VideoFacts): string {
    return d.phase === 'shots' ? t('app.music.video.progress.shots', { done: number(d.done), total: number(d.total) }) : t(`app.music.video.phase.${d.phase}`);
}
/** Every fact of a finished or failed press, each on its own line. Nothing here says that everything was refunded. */
export function outcomeLines(d: VideoFacts): string[] {
    const ended = d.phase === 'failed' || d.phase === 'cancelled';
    return [
        d.phase === 'cancelled' ? t('app.music.video.out.cancelled') : null,
        d.refundedShots.length ? t('app.music.video.out.shotsRefunded', { shots: shotNames(d.refundedShots) }) : null,
        d.pendingRefundShots.length ? t('app.music.video.out.shotsPending', { shots: shotNames(d.pendingRefundShots) }) : null,
        d.joinRefunded ? t(d.joinOnly && d.phase === 'failed' ? 'app.music.video.out.joinFailed' : 'app.music.video.out.joinRefunded')
            : d.joinRefundPending ? t('app.music.video.out.joinPending') : null,
        ended && d.keptShots.length ? t('app.music.video.out.kept', { shots: shotNames(d.keptShots) }) : null,
        ended && d.runningShots.length ? t('app.music.video.out.running', { shots: shotNames(d.runningShots) }) : null,
    ].filter((line): line is string => line !== null);
}
