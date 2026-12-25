'use client';
import { useState } from 'react';
import { useI18n } from '../../../../../components/I18nProvider';
import { pluralKey } from '../../../../../lib/i18n/translate.mjs';
import { AppNav } from '../../../_components/NavBar';
import { Main } from '../../../_components/Main';
import { YourWinsCelebration } from '../../../_components/YourWinsCelebration';
import { WinsMixChart } from '../../../_components/WinsMixChart';
import { WinsHero } from '../../../_components/wins/WinsHero';
import { WinsHighlights } from '../../../_components/wins/WinsHighlights';
import { WinsTimeline } from '../../../_components/wins/WinsTimeline';
import { WinsModels } from '../../../_components/wins/WinsModels';
import { WinsEditing, WinsSocial } from '../../../_components/wins/WinsPanels';
import { RecapLink } from '../../../_components/recap/RecapLink';
import { useYourWins } from '../../../_lib/yourWins';
export default function YourWins() {
    const { t, locale } = useI18n();
    const { owner, data, loading, celebrationData } = useYourWins({ detail: true });
    const [range, setRange] = useState('all');
    const nf = new Intl.NumberFormat(locale);
    const days = count => t(pluralKey(t, locale, 'wins.days', count), { count: nf.format(count) });
    const value = data?.[range];
    return <><AppNav /><Main className="mx-auto max-w-[1100px] space-y-6 px-4 py-10 sm:px-8">
        <h1 className="text-3xl font-black">{t('wins.title')}</h1>
        {data?.recap === true && <RecapLink />}
        {!value ? <p className="text-vx-fg-muted">{t(loading ? 'wins.loading' : 'wins.unavailable')}</p> : <>
            <div role="group" aria-label={t('wins.title')} className="flex gap-2">{Object.entries({ week: t('wins.week'), all: t('wins.all') }).map(([key, label]) => <button key={key} type="button" aria-pressed={range === key} onClick={() => setRange(key)} className={`min-h-12 rounded-full border px-5 ${range === key ? 'border-vx-accent bg-vx-accent/10' : 'border-vx-border'}`}>{label}</button>)}</div>
            <WinsHero value={value} period={t(`wins.${range}`)} />
            <WinsHighlights data={data} />
            <WinsTimeline daily={data.daily} />
            <WinsModels key={range} models={value.by_model} period={t(`wins.${range}`)} />
            <section className="rounded-2xl border border-vx-border bg-vx-panel p-6">
                <h2 className="mb-5 text-xl font-bold">{t('wins.mix')}</h2>
                <WinsMixChart creations={value.creations} period={t(`wins.${range}`)} />
            </section>
            <div className="grid items-start gap-6 lg:grid-cols-2">
                <WinsEditing editing={value.editing} period={t(`wins.${range}`)} weekly={range === 'week'} />
                <WinsSocial posts={value.posts} networks={value.posts_by_network} period={t(`wins.${range}`)} />
            </div>
            {data.streak && <section><h2 className="text-xl font-bold">{t('wins.streak')}</h2><p className="my-3 tabular-nums">{t('wins.current')}: {days(data.streak.current)} · {t('wins.best')}: {days(data.streak.best)}</p><div className="flex gap-2">{data.streak.last7.map((filled, i) => {
                const date = new Date(); date.setUTCDate(date.getUTCDate() - 6 + i);
                const label = `${new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date)}: ${t(filled ? 'wins.checked' : 'wins.empty')}`;
                return <span key={i} role="img" aria-label={label} title={label} className={`h-8 w-8 rounded-md border border-vx-border ${filled ? 'bg-vx-accent' : 'bg-vx-panel'}`} />;
            })}</div></section>}
            <section><h2 className="mb-4 text-xl font-bold">{t('wins.milestones')}</h2><ul className="grid gap-3 sm:grid-cols-2">{data.milestones.map(m => <li key={m.key} className="rounded-2xl border border-vx-border bg-vx-panel p-4"><h3 className="font-bold">{t(`wins.${m.key}`)}</h3><p className="mt-2 text-sm tabular-nums text-vx-fg-body">{m.reached_at ? t('wins.reached', { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(m.reached_at)) }) : t('wins.locked', { progress: nf.format(m.progress), target: nf.format(m.target) })}</p></li>)}</ul></section>
            <p className="text-sm text-vx-fg-muted">{t('wins.footer')}</p>
            <YourWinsCelebration owner={owner} data={celebrationData} />
        </>}
    </Main></>;
}
