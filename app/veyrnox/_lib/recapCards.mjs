// The recap's cards (ADR-0407), as plain words. The screen and the share image both draw what this returns, so they can
// never disagree. A figure that is missing means no card, never a zero.
import { utcDate } from './winsYear.mjs';

const FAVOURITE_ICON = { image: 'image', video: 'film', audio: 'waveform' };
const TYPE_ICON = { night_owl: 'moon', early_bird: 'sun', weekender: 'smiley', regular: 'metronome', all_rounder: 'palette', specialist: 'compass' };
const LONGEST_MONTH_DAYS = 31, DAY_MS = 86_400_000;

/** "November 2026", or "2026" for a whole year. `end` is the first day after the period. */
export function periodName({ start, end }, locale) {
    const wholeYear = (utcDate(end) - utcDate(start)) / DAY_MS > LONGEST_MONTH_DAYS;
    return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', year: 'numeric', ...(wholeYear ? {} : { month: 'long' }) }).format(utcDate(start));
}

export function recapCards(recap, { t, locale }) {
    const { total, favourite, best, type } = recap?.figures ?? {};
    const number = value => new Intl.NumberFormat(locale).format(value);
    const period = recap?.period ? periodName(recap.period, locale) : '';
    const card = (key, hue, icon, headline, line, figure = null) => ({ key, hue, icon, headline, line, figure, period });
    return [
        favourite?.kind === 'tie' && card('favourite', 'accent', 'arrowsLeftRight', t('recap.favourite.tie'), t('recap.favourite.tie.line')),
        FAVOURITE_ICON[favourite?.kind] && total && card('favourite', 'accent', FAVOURITE_ICON[favourite.kind], t(`recap.favourite.${favourite.kind}`),
            t('recap.favourite.line', { total: number(total) }), number(favourite.count)),
        best?.kind === 'run' && card('best', 'hue-iris', 'sparkle', t('recap.best.run'), t('recap.best.run.line'), number(best.count)),
        best?.kind === 'day' && card('best', 'hue-iris', 'star', t('recap.best.day'),
            new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'long' }).format(utcDate(best.date)), number(best.count)),
        TYPE_ICON[type] && card('type', 'hue-rose', TYPE_ICON[type], t(`recap.type.${type}`), t(`recap.type.${type}.line`)),
    ].filter(Boolean);
}
