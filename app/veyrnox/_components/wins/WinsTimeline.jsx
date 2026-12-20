'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { gatewayFetch } from '../../_lib/gateway';
import { METRICS, barShare, dayJobsPath, dayMetrics, onDay, openingDay, previewable, winsDays } from '../../_lib/winsYear.mjs';
import { JobThumb } from '../JobThumb';
import { CARD, useWinsFormat } from './format';

const SHOWN = 8;

/** The real results of one day. The list is read only for a day that has creations. */
function DayPreviews({ date }) {
    const { t } = useWinsFormat();
    const [read, setRead] = useState({ date: null });
    useEffect(() => {
        let live = true;
        gatewayFetch(dayJobsPath(date)).then(
            body => { if (live) setRead({ date, jobs: onDay(previewable(body?.jobs), date).slice(0, SHOWN) }); },
            () => { if (live) setRead({ date, failed: true }); });
        return () => { live = false; };
    }, [date]);
    const jobs = read.date === date ? read.jobs : undefined;
    if (jobs?.length) return <>
        <ul className="mt-4 flex flex-wrap gap-2">{jobs.map(job => <li key={job.job_id}><JobThumb jobId={job.job_id} label={job.label || t('wins.creations')} size={80} /></li>)}</ul>
        <Link href="/app/library" className="mt-2 inline-flex min-h-12 items-center text-sm font-bold text-vx-accent underline underline-offset-4">{t('wins.openLibrary')}</Link>
    </>;
    return <p className="mt-4 text-sm text-vx-fg-body">{t(read.date !== date ? 'wins.loading' : read.failed ? 'wins.previewsFailed' : 'wins.noPreviews')}</p>;
}

/** The last 30 UTC days as bars. Each day is a button; the panel below gives that day's exact figures and results. */
export function WinsTimeline({ daily }) {
    const { t, number, known, dayName, dayShort } = useWinsFormat();
    const days = winsDays(daily), metrics = dayMetrics(days);
    const [chosenMetric, setMetric] = useState('creations');
    const [picked, setPicked] = useState(null);
    const scroller = useRef(null);
    useEffect(() => {
        const node = scroller.current;
        // Start at the newest day. In a right-to-left page the newest day is on the left, at a negative offset.
        if (node) node.scrollLeft = getComputedStyle(node).direction === 'rtl' ? -node.scrollWidth : node.scrollWidth;
    }, []);
    if (!metrics.length) return <section className={CARD}><h2 className="text-xl font-bold">{t('wins.timeline')}</h2><p className="mt-2 text-sm text-vx-fg-body">{t('wins.unavailable')}</p></section>;
    const metric = metrics.includes(chosenMetric) ? chosenMetric : metrics[0];
    const selected = days.find(day => day.date === picked) ?? days.find(day => day.date === openingDay(days));
    const move = event => {
        const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
        const at = days.indexOf(selected);
        const next = { ArrowLeft: at + (rtl ? 1 : -1), ArrowRight: at + (rtl ? -1 : 1), Home: 0, End: days.length - 1 }[event.key];
        if (next === undefined || !days[next]) return;
        event.preventDefault(); setPicked(days[next].date);
        event.currentTarget.querySelector(`[data-day="${days[next].date}"]`)?.focus();
    };
    return <section data-testid="wins-timeline" className={CARD}>
        <h2 className="text-xl font-bold">{t('wins.timeline')}</h2>
        <p className="mt-1 text-sm text-vx-fg-body">{t('wins.last30')} · {t('wins.timelineHint')}</p>
        <div role="group" aria-label={t('wins.timeline')} className="mt-4 flex flex-wrap gap-2">{metrics.map(key => <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)} className={`min-h-12 rounded-full border px-4 text-sm ${metric === key ? 'border-vx-accent bg-vx-accent/10 font-bold' : 'border-vx-border'}`}>{t(METRICS[key])}</button>)}</div>
        <div ref={scroller} className="mt-4 overflow-x-auto pb-2"><div role="group" aria-label={`${t('wins.timeline')}: ${t(METRICS[metric])}`} onKeyDown={move} className="flex w-max min-w-full gap-1 lg:w-full">
            {days.map((day, index) => { const on = day === selected, height = barShare(days, metric, day[metric]);
                return <button key={day.date} type="button" data-day={day.date} aria-pressed={on} tabIndex={on ? 0 : -1} onClick={() => setPicked(day.date)} aria-label={`${dayName(day.date)} · ${t(METRICS[metric])}: ${known(day[metric])}`}
                    className={`flex w-12 shrink-0 flex-col items-center rounded-lg border px-1 pb-1 pt-2 lg:w-auto lg:min-w-0 lg:flex-1 ${on ? 'border-vx-accent bg-vx-accent/10' : 'border-transparent hover:bg-vx-accent/5'}`}>
                    <span aria-hidden="true" className="flex h-36 w-full items-end justify-center"><span data-bar style={{ height: height ? `${Math.max(4, height * 100)}%` : '2px' }} className={`w-full max-w-6 rounded-t-md ${!height ? 'bg-vx-border' : on ? 'bg-vx-accent' : 'bg-vx-accent/55'}`} /></span>
                    <span aria-hidden="true" className={`mt-1 whitespace-nowrap text-[11px] text-vx-fg-body ${(days.length - 1 - index) % 5 === 0 ? '' : 'lg:invisible'}`}>{dayShort(day.date)}</span>
                </button>; })}
        </div></div>
        <div data-testid="wins-day" className="mt-4 rounded-xl border border-vx-border p-4">
            <div aria-live="polite"><h3 className="font-bold">{dayName(selected.date)}</h3>
                <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-2 text-sm">{metrics.map(key => <div key={key}><dt className="text-vx-fg-body">{t(METRICS[key])}</dt><dd className="text-lg font-bold tabular-nums">{Number.isSafeInteger(selected[key]) ? number(selected[key]) : t('wins.notMeasured')}</dd></div>)}</dl></div>
            {selected.creations > 0 ? <DayPreviews date={selected.date} /> : selected.creations === 0 && <p className="mt-4 text-sm text-vx-fg-body">{t('wins.noDay')}</p>}
        </div>
    </section>;
}
