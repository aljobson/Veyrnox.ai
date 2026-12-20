'use client';
import { useState } from 'react';
import { biggestSpend, constellation, favouriteModel, usageLevel as levelOf, winsModels } from '../../_lib/winsYear.mjs';
import { CARD, useWinsFormat } from './format';

const COLOUR = { 1: 'bg-vx-accent/12 text-vx-fg', 2: 'bg-vx-accent/45 text-vx-fg', 3: 'bg-vx-accent text-vx-accent-ink' };
// Below this share of the width a bubble shows its number in the list instead of its name.
const NAME_FITS = 0.28;
const Badge = ({ children }) => <span className="rounded-full border border-vx-accent px-2 py-0.5 text-xs">{children}</span>;

/** Bubbles sized by credits spent and coloured by how often a model was used. The list beside them says the same in text. */
export function WinsModels({ models, period }) {
    const { t, number } = useWinsFormat();
    const [active, setActive] = useState(null);
    const rows = winsModels(models), favourite = favouriteModel(models), spend = biggestSpend(models);
    const name = model => (model.model_id === 'other' ? t('wins.otherModels') : model.name);
    const toggle = id => setActive(current => (current === id ? null : id));
    const { ratio, bubbles } = constellation(models);
    return <section data-testid="wins-models" className={CARD}>
        <h2 className="text-xl font-bold">{t('wins.models')} <span className="text-sm font-normal text-vx-fg-body">{period}</span></h2>
        {!rows.length ? <p className="mt-2 text-sm text-vx-fg-body">{t(Array.isArray(models) ? 'wins.mixEmpty' : 'wins.unavailable')}</p> : <>
            <p className="mt-1 text-sm text-vx-fg-body">{t('wins.modelsHint')}</p>
            <div className="mt-5 grid items-center gap-6 lg:grid-cols-2">
                <div>
                    <div aria-hidden="true" className="relative mx-auto w-full max-w-[520px]" style={{ aspectRatio: ratio }}>{bubbles.map(({ model, rank, size, x, y }) => <span key={model.model_id ?? rank} data-bubble={model.model_id} onClick={() => toggle(model.model_id)}
                        style={{ width: `${size * 100}%`, left: `${x * 100}%`, top: `${y * 100}%` }}
                        className={`absolute flex aspect-square -translate-x-1/2 -translate-y-1/2 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-full p-2 text-center motion-safe:transition-opacity ${COLOUR[levelOf(model.creations, rows)]} ${active === model.model_id ? 'ring-2 ring-vx-fg' : active ? 'opacity-50' : ''}`}>
                        {size >= NAME_FITS ? <span className="max-w-full break-words text-sm font-bold leading-tight sm:text-base">{name(model)}</span> : <span className="text-sm font-bold tabular-nums">{number(rank)}</span>}
                    </span>)}</div>
                    <p aria-hidden="true" className="mt-4 flex items-center justify-center gap-2 text-xs text-vx-fg-body">{t('wins.usedLess')}{[1, 2, 3].map(level => <span key={level} className={`h-3 w-3 rounded-full border border-vx-border ${COLOUR[level]}`} />)}{t('wins.usedMore')}</p>
                </div>
                <ol role="list" className="space-y-1">{rows.map((model, index) => <li key={model.model_id ?? index}><button type="button" aria-pressed={active === model.model_id} onClick={() => toggle(model.model_id)}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-xl border px-2 py-2 text-start text-sm ${active === model.model_id ? 'border-vx-accent bg-vx-accent/10' : 'border-transparent hover:bg-vx-accent/5'}`}>
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${COLOUR[levelOf(model.creations, rows)]}`}>{number(index + 1)}</span>
                    <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-bold">{name(model)}</span>
                        {model === favourite && <Badge>{t('wins.mostUsed')}</Badge>}{model === spend && <Badge>{t('wins.biggestSpend')}</Badge>}</span>
                        <span className="mt-0.5 block tabular-nums text-vx-fg-body">{t('wins.creations')}: {number(model.creations)} · {t('wins.creditsSpent')}: {number(model.credits_net)}</span></span>
                </button></li>)}</ol>
            </div>
        </>}
    </section>;
}
