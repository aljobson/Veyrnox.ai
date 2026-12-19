'use client';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { useYourWins } from '../_lib/yourWins';
import { WinsMixChart } from './WinsMixChart';

/** The Wins ring on another screen. Nothing shows when Your wins is off, signed out or unavailable. */
export function WinsMixPanel() {
    const { t } = useI18n();
    const { data } = useYourWins({ detail: true });
    if (!data) return null;
    return <section aria-labelledby="wins-mix-title" className="mt-8 max-w-[900px] rounded-2xl border border-vx-border bg-vx-panel p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4">
            <h2 id="wins-mix-title" className="font-bold">{t('wins.title')} · {t('wins.all')}</h2>
            <Link href="/app/account/wins" className="inline-flex min-h-11 items-center text-sm font-bold text-vx-accent underline underline-offset-4">{t('wins.see')}</Link>
        </div>
        <WinsMixChart creations={data.all.creations} period={t('wins.all')} />
    </section>;
}
