'use client';
import { useId, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { winsMix, shareLabel, mixArcs } from '../_lib/winsCharts.mjs';

const LABEL = { image: 'wins.image', video: 'wins.videoType', audio: 'wins.audio', other: 'wins.other' };
const COLOUR = { image: 'text-vx-accent', video: 'text-vx-warn', audio: 'text-vx-fg-body', other: 'text-vx-fg-muted' };
// Each type also has its own texture, so the ring never relies on colour alone.
const TEXTURE = { video: 'M0 8L8 0M-2 2L2 -2M6 10L10 6', audio: 'M4 3.5v1', other: 'M0 4H8' };

function Textures({ id }) {
    return <defs>{Object.entries(TEXTURE).map(([key, d]) => <pattern key={key} id={`${id}-${key}`} width="8" height="8" patternUnits="userSpaceOnUse"><path d={d} fill="none" className="stroke-vx-panel" strokeWidth={key === 'audio' ? 3 : 1.5} strokeLinecap="round" /></pattern>)}</defs>;
}
function Swatch({ type, id }) {
    return <svg aria-hidden="true" width="16" height="16" className={`shrink-0 ${COLOUR[type]}`}><rect width="16" height="16" rx="4" fill="currentColor" />{TEXTURE[type] && <rect width="16" height="16" rx="4" fill={`url(#${id}-${type})`} />}</svg>;
}

function Arc({ d, wide, stroke }) {
    const Shape = d ? 'path' : 'circle';
    const place = d ? { d } : { cx: 92, cy: 92, r: 77 };
    return <Shape {...place} fill="none" stroke={stroke} strokeWidth={wide ? 30 : 26} className="motion-safe:transition-[stroke-width] motion-safe:duration-150" />;
}

/** Creations by type as a ring with a full text key. `creations` is one period of the Wins data; `period` is its name. */
export function WinsMixChart({ creations, period }) {
    const { t, locale } = useI18n();
    const id = useId().replace(/[^\w-]/g, '');
    const [hovered, setHovered] = useState(null);
    const [pinned, setPinned] = useState(null);
    const { total, valid, complete, parts } = winsMix(creations);
    const nf = new Intl.NumberFormat(locale);
    const charted = valid && total > 0;
    const active = hovered ?? pinned;
    const detail = key => {
        const part = parts.find(item => item.key === key);
        return charted && part ? [t(LABEL[key]), t('wins.mixDetail', { count: nf.format(part.count), total: nf.format(total), share: shareLabel(part.count, total, locale) }), period].join(' · ') : '';
    };
    const toggle = key => setPinned(current => current === key ? null : key);
    const clear = event => { if (event.key === 'Escape') { setHovered(null); setPinned(null); } };
    const slice = ({ key, d }) => <g key={key} data-slice={key} className={`cursor-pointer ${COLOUR[key]} ${active && active !== key ? 'opacity-40' : ''}`}
        onPointerEnter={() => setHovered(key)} onPointerLeave={() => setHovered(null)} onClick={() => toggle(key)}>
        <Arc d={d} wide={active === key} stroke="currentColor" />{TEXTURE[key] && <Arc d={d} wide={active === key} stroke={`url(#${id}-${key})`} />}
    </g>;
    return <div data-testid="wins-mix" onKeyDown={clear} className="@container"><div className="flex flex-col items-center gap-6 @md:flex-row @md:gap-8">
        <div className="relative h-46 w-46 shrink-0">
            <svg aria-hidden="true" viewBox="0 0 184 184" className="h-full w-full"><Textures id={id} />
                {charted ? mixArcs(parts, total).map(slice) : <circle cx="92" cy="92" r="77" fill="none" strokeWidth="26" className="stroke-vx-border" />}
            </svg>
            <p className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">{total === null ? <span className="max-w-28 text-sm font-bold text-vx-fg">{t('wins.totalUnavailable')}</span>
                : <><span className="text-3xl font-bold tabular-nums">{nf.format(total)}</span> <span className="max-w-28 text-xs text-vx-fg-body">{t('wins.creations')}</span></>}</p>
        </div>
        <div className="w-full min-w-0 flex-1">
            {charted ? <>
                <div role="group" aria-label={t('wins.mix')} className="space-y-1">{parts.map(({ key, count }) => <button key={key} type="button" data-mix={key} aria-pressed={pinned === key}
                    onClick={() => toggle(key)} onFocus={() => setHovered(key)} onBlur={() => setHovered(null)} onPointerEnter={() => setHovered(key)} onPointerLeave={() => setHovered(null)}
                    className={`flex min-h-12 w-full items-center gap-2 rounded-xl border px-2 @md:gap-3 @md:px-3 text-start text-sm ${active === key ? 'border-vx-accent bg-vx-accent/10' : 'border-transparent'}`}>
                    <Swatch type={key} id={id} /><span className="min-w-0 flex-1 break-words">{t(LABEL[key])}</span> <span className="font-bold tabular-nums">{nf.format(count)}</span> <span className="min-w-14 text-end tabular-nums text-vx-fg-body">{shareLabel(count, total, locale)}</span>
                </button>)}</div>
                <p data-testid="wins-mix-detail" className="mt-3 min-h-10 px-2 text-sm @md:px-3 tabular-nums text-vx-fg-body" aria-hidden={active ? 'true' : undefined}>{detail(active) || t('wins.mixHint')}</p>
            </> : total === 0 && valid ? <>
                <p className="text-sm text-vx-fg-body">{t('wins.mixEmpty')}</p>
                <Link href="/app/create" className="mt-2 inline-flex min-h-12 min-w-12 items-center font-bold text-vx-accent underline underline-offset-4">{t('label.Create')}</Link>
            </> : <>
                {!(total === null && complete) && <p className="text-sm text-vx-fg-body">{t('wins.mixUnavailable')}</p>}
                <ul className="mt-2 space-y-2 text-sm">{parts.map(({ key, count }) => <li key={key} className="flex items-center gap-3"><Swatch type={key} id={id} />{t(LABEL[key])} <span className="font-bold tabular-nums">{nf.format(count)}</span></li>)}</ul>
            </>}
            <p role="status" className="sr-only">{detail(pinned)}</p>
        </div>
    </div></div>;
}
