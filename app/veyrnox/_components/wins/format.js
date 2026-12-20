import { useI18n } from '../../../../components/I18nProvider';
import { utcDate } from '../../_lib/winsYear.mjs';

/** Numbers, UTC dates and lengths in the reader's language, shared by the Your wins sections. */
export function useWinsFormat() {
    const { t, locale } = useI18n();
    const nf = new Intl.NumberFormat(locale);
    const when = (date, options) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(utcDate(date.slice(0, 10)));
    const length = seconds => t('wins.duration', { minutes: nf.format(Math.floor(seconds / 60)), seconds: nf.format(seconds % 60) });
    return {
        t, length,
        number: value => nf.format(value),
        // A figure nobody measured says so. It is never shown as 0.
        known: value => (Number.isSafeInteger(value) ? nf.format(value) : t('wins.notMeasured')),
        date: date => when(date, { dateStyle: 'medium' }),
        dayName: date => when(date, { weekday: 'long', month: 'long', day: 'numeric' }),
        dayShort: date => when(date, { month: 'short', day: 'numeric' }),
    };
}
export const CARD = 'rounded-2xl border border-vx-border bg-vx-panel p-5 sm:p-6';
