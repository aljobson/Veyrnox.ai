'use client';
import { networkDetails } from '../../../../lib/social/networks.js';
import { winsHighlights } from '../../_lib/winsYear.mjs';
import { useWinsFormat } from './format';

/** Short facts taken from the figures below. A fact without data behind it is left out. */
export function WinsHighlights({ data }) {
    const { t, number, date } = useWinsFormat();
    const items = winsHighlights(data);
    if (!items.length) return null;
    const title = item => item.key === 'firstOn' ? t('wins.firstOn', { network: networkDetails(item.network)?.label ?? item.network }) : t(`wins.${item.key}`);
    const fact = item => item.name ?? (item.week ? t('wins.weekOf', { date: date(item.week) }) : date(item.date));
    return <section data-testid="wins-highlights"><h2 className="mb-4 text-xl font-bold">{t('wins.highlights')}</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{items.map(item => <li key={`${item.key}-${item.network ?? ''}`} className="rounded-2xl border border-vx-border bg-gradient-to-br from-vx-accent/10 to-vx-panel p-4">
            <h3 className="text-sm text-vx-fg-body">{title(item)}</h3>
            <p className="mt-1 break-words text-lg font-bold">{fact(item)}</p>
            {item.unit && <p className="mt-1 text-sm tabular-nums text-vx-fg-body">{t(item.unit)}: {number(item.count)} · {t(item.span)}</p>}
        </li>)}</ul>
    </section>;
}
