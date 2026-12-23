'use client';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { useYourWins } from '../_lib/yourWins';
import NetworkLogo from '../app/publish/NetworkLogo';

const DAYS = 30;

/** Publishing wins: posts published overall, this week, by network and per day. Nothing shows when Your wins is off, signed out or unavailable. */
export function PublishingWinsPanel({ networkName = value => value }) {
    const { t, locale } = useI18n();
    const { data } = useYourWins({ detail: true });
    if (!data) return null;
    const whole = new Intl.NumberFormat(localeTag(locale));
    const days = (data.daily ?? []).slice(-DAYS);
    const perDay = days.map((day) => day.posts ?? 0);
    const total = perDay.reduce((sum, n) => sum + n, 0);
    const networks = (data.all.posts_by_network ?? []).filter((row) => (row.posts ?? 0) > 0);
    const max = Math.max(1, ...perDay);
    const summary = tOr(t, 'publishWins.chartSummary', '{count} posts published in the last {days} days.', { count: whole.format(total), days: DAYS });

    return <section aria-labelledby="publishing-wins-title" className="mt-8 max-w-[900px] rounded-2xl border border-vx-border bg-vx-panel p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4">
            <h2 id="publishing-wins-title" className="font-bold">{tOr(t, 'publishWins.title', 'Publishing wins')}</h2>
            <Link href="/app/account/wins" className="inline-flex min-h-11 items-center text-sm font-bold text-vx-accent underline underline-offset-4">{t('wins.see')}</Link>
        </div>
        <dl className="mb-4 grid grid-cols-2 gap-4">
            <div><dt className="text-xs text-vx-fg-muted">{t('wins.all')}</dt><dd className="text-2xl font-black">{whole.format(data.all.posts ?? 0)}</dd></div>
            <div><dt className="text-xs text-vx-fg-muted">{t('wins.week')}</dt><dd className="text-2xl font-black">{whole.format(data.week.posts ?? 0)}</dd></div>
        </dl>
        {networks.length > 0 && <ul className="mb-4 space-y-2">
            {networks.map((row) => <li key={row.network ?? 'unknown'} className="flex items-center gap-2 text-sm text-vx-fg">
                <NetworkLogo network={row.network ?? ''} />
                <span className="flex-1">{networkName(row.network ?? '')}</span>
                <span className="font-bold">{whole.format(row.posts ?? 0)}</span>
            </li>)}
        </ul>}
        {perDay.length > 0 && <figure>
            <div role="img" aria-label={`${t('wins.posts')}. ${summary}`} className="flex h-24 items-end gap-0.5">
                {perDay.map((value, i) => <span key={i} aria-hidden="true" className="flex-1 rounded-sm bg-vx-accent" style={{ height: `${Math.max(4, Math.round((value / max) * 100))}%` }} />)}
            </div>
            <figcaption className="mt-2 text-xs text-vx-fg-muted">{t('wins.posts')} · {summary}</figcaption>
        </figure>}
    </section>;
}
