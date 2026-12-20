'use client';
import { networkDetails } from '../../../../lib/social/networks.js';
import { networkRows } from '../../_lib/winsYear.mjs';
import { CARD, useWinsFormat } from './format';

const Row = ({ label, children }) => <div className="flex items-center justify-between gap-4 border-b border-vx-border py-3 last:border-0"><dt className="min-w-0 break-words">{label}</dt><dd className="shrink-0 text-end font-bold tabular-nums">{children}</dd></div>;
const Quiet = ({ children }) => <span className="text-sm font-normal text-vx-fg-body">{children}</span>;

/** Editing figures of one period. Time spent in the editor is not recorded anywhere yet, and the panel says so. */
export function WinsEditing({ editing, period, weekly }) {
    const { t, number, length } = useWinsFormat();
    const figure = (value, show = number, missing = t('wins.notMeasured')) => (Number.isSafeInteger(value) ? show(value) : <Quiet>{missing}</Quiet>);
    const span = ms => length(Math.round(ms / 1000));
    return <section data-testid="wins-editing" className={CARD}>
        <h2 className="text-xl font-bold">{t('wins.editing')} <span className="text-sm font-normal text-vx-fg-body">{period}</span></h2>
        {!editing ? <p className="mt-2 text-sm text-vx-fg-body">{t('wins.unavailable')}</p> : <dl className="mt-2">
            <Row label={t('wins.projectsEdited')}>{figure(editing.projects_edited, number, weekly ? t('wins.notMeasured') : t('wins.weekOnly'))}</Row>
            <Row label={t('wins.exports')}>{figure(editing.exports_rendered)}</Row>
            <Row label={t('wins.exportedLength')}>{figure(editing.exported_ms, span)}</Row>
            <Row label={t('wins.pausesRemoved')}>{figure(editing.pauses_trimmed_ms, span)}</Row>
            <Row label={t('wins.timeEditing')}><Quiet>{t('wins.notMeasuredYet')}</Quiet></Row>
        </dl>}
    </section>;
}

/** One row per network. The total counts a post once; a post sent to two networks is in both rows, so rows can add up to more. */
export function WinsSocial({ posts, networks, period }) {
    const { t, number, known, date } = useWinsFormat();
    const rows = networkRows(networks);
    return <section data-testid="wins-social" className={CARD}>
        <h2 className="text-xl font-bold">{t('wins.social')} <span className="text-sm font-normal text-vx-fg-body">{period}</span></h2>
        <dl className="mt-2"><Row label={t('wins.posts')}>{known(posts)}</Row>
            {rows?.map(row => <Row key={row.network} label={<>{networkDetails(row.network)?.label ?? row.network}{row.last_at && <span className="block text-sm text-vx-fg-body">{t('wins.lastPost', { date: date(row.last_at) })}</span>}</>}>{number(row.posts)}</Row>)}</dl>
        {rows === null ? <p className="mt-2 text-sm text-vx-fg-body">{t('wins.socialUnavailable')}</p>
            : !rows.length ? (posts === 0 && <p className="mt-2 text-sm text-vx-fg-body">{t('wins.socialEmpty')}</p>)
            : <p className="mt-2 text-sm text-vx-fg-body">{t('wins.socialNote')}</p>}
    </section>;
}
