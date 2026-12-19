'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { gatewayFetch } from '../../_lib/gateway';
import { winsMix } from '../../_lib/winsCharts.mjs';
import { previewable } from '../../_lib/winsYear.mjs';
import { JobThumb } from '../JobThumb';
import { useWinsFormat } from './format';

/** The newest finished creations with their real pictures. Nothing is shown when there are none or the list fails. */
function LatestCreations() {
    const { t } = useWinsFormat();
    const [jobs, setJobs] = useState([]);
    useEffect(() => {
        let live = true;
        gatewayFetch('/jobs?limit=12').then(body => { if (live) setJobs(previewable(body?.jobs).slice(0, 8)); }, () => { /* The figures above stand on their own. */ });
        return () => { live = false; };
    }, []);
    if (!jobs.length) return null;
    return <div className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4"><h3 className="text-sm font-bold">{t('wins.latest')}</h3>
            <Link href="/app/library" className="inline-flex min-h-12 items-center text-sm font-bold text-vx-accent underline underline-offset-4">{t('wins.openLibrary')}</Link></div>
        <ul className="flex gap-2 overflow-x-auto pb-1">{jobs.map(job => <li key={job.job_id} className="shrink-0"><JobThumb jobId={job.job_id} label={job.label || t('wins.latest')} size={104} /></li>)}</ul>
    </div>;
}

/** The two big totals of the chosen period, with video length, posts and views below them. */
export function WinsHero({ value, period }) {
    const { t, number, known, length } = useWinsFormat();
    const { total } = winsMix(value.creations);
    const big = [
        ['creations', t('wins.creations'), total === null ? t('wins.totalUnavailable') : number(total), total !== null],
        ['credits', t('wins.credits'), known(value.credits_used), Number.isSafeInteger(value.credits_used)],
    ];
    const small = [[t('wins.video'), Number.isSafeInteger(value.video_seconds) ? length(value.video_seconds) : t('wins.notMeasured')], [t('wins.posts'), known(value.posts)], ...(value.views ? [[t('wins.views'), known(value.views.total)]] : [])];
    return <section data-testid="wins-hero" className="overflow-hidden rounded-3xl border border-vx-border bg-gradient-to-br from-vx-accent/20 via-vx-panel to-vx-hue-iris/20 p-5 sm:p-8">
        <h2 className="text-sm font-bold text-vx-fg-body">{period}</h2>
        <dl className="mt-3 grid gap-6 sm:grid-cols-2">{big.map(([key, label, figure, measured]) => <div key={key} className="flex flex-col-reverse justify-end">
            <dt className="mt-1 text-sm text-vx-fg-body">{label}</dt>
            <dd className={`break-words font-black tabular-nums ${measured ? 'text-5xl sm:text-7xl' : 'text-2xl'}`}>{figure}</dd>
        </div>)}</dl>
        <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3 border-t border-vx-border pt-4 text-sm">{small.map(([label, figure]) => <div key={label}><dt className="text-vx-fg-body">{label}</dt><dd className="text-lg font-bold tabular-nums">{figure}</dd></div>)}</dl>
        {value.views && <p className="mt-2 text-sm text-vx-fg-body">{t('wins.reported', { networks: value.views.networks.join(', ') })}</p>}
        <LatestCreations />
    </section>;
}
