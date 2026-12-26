'use client';
import { useId, useState } from 'react';
import { Icon } from '../../../_components/Icon';
import { change, compact, number, sparkline } from '../../../_lib/adminCharts.mjs';

/** Chart colours are their own tokens: the text colours are too bright to tell apart as filled shapes. */
export const TONES = {
  mint: { fill: 'fill-vx-chart-mint', stroke: 'stroke-vx-chart-mint', bg: 'bg-vx-chart-mint' },
  sky: { fill: 'fill-vx-chart-sky', stroke: 'stroke-vx-chart-sky', bg: 'bg-vx-chart-sky' },
  fail: { fill: 'fill-vx-chart-fail', stroke: 'stroke-vx-chart-fail', bg: 'bg-vx-chart-fail' },
  money: { fill: 'fill-vx-chart-money', stroke: 'stroke-vx-chart-money', bg: 'bg-vx-chart-money' },
};
const CARD = 'min-w-0 rounded-2xl border border-vx-border bg-vx-panel p-5';

export function Swatch({ tone }) { return <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-xs ${TONES[tone].bg}`} />; }

/** The frame every chart sits in: title, one-line note, legend, and a table with the same values. */
export function ChartCard({ title, note, legend, columns, rows, children, className = '' }) {
  const id = useId();
  const [table, setTable] = useState(false);
  return <section aria-labelledby={id} className={`${CARD} ${className}`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 id={id} className="font-vx text-base font-bold text-vx-fg">{title}</h3>
        {note && <p className="mt-1 text-sm text-vx-fg-muted">{note}</p>}
      </div>
      <button type="button" aria-pressed={table} onClick={() => setTable(!table)} aria-label={`${table ? 'Show chart' : 'Show table'}: ${title}`}
        className="-mr-2 -mt-2 inline-flex min-h-11 shrink-0 items-center rounded-xl px-2 text-sm text-vx-fg-muted hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent">{table ? 'Chart' : 'Table'}</button>
    </div>
    {legend && !table && <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-vx-fg-body">{legend.map((s) => <li key={s.key} className="flex items-center gap-2"><Swatch tone={s.tone} />{s.label}</li>)}</ul>}
    <div className="mt-4">{table ? <ValueTable title={title} columns={columns} rows={rows} /> : children}</div>
  </section>;
}

function ValueTable({ title, columns, rows }) {
  return <div className="max-h-72 overflow-auto rounded-xl focus-visible:outline-2 focus-visible:outline-vx-accent" tabIndex={0} role="region" aria-label={`${title}, table`}>
    <table className="w-full text-left text-sm">
      <thead><tr>{columns.map((c) => <th key={c.key} scope="col" className={`sticky top-0 bg-vx-panel py-2 pr-3 font-semibold text-vx-fg-muted ${c.numeric ? 'text-right' : ''}`}>{c.label}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i} className="border-t border-vx-border">{columns.map((c) => <td key={c.key} className={`py-2 pr-3 text-vx-fg-body ${c.numeric ? 'text-right tabular-nums' : ''}`}>{c.render ? c.render(row[c.key]) : row[c.key]}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

/** Named amounts on one baseline, largest first unless the order means something. */
export function RankedBars({ title, note, rows, tone = 'mint', format = number, empty = 'Nothing recorded in this period.', className }) {
  const most = Math.max(1, ...rows.map((row) => Number(row.value) || 0));
  return <ChartCard title={title} note={note} className={className} rows={rows}
    columns={[{ key: 'label', label: 'Name' }, { key: 'value', label: 'Amount', render: format, numeric: true }, ...(rows.some((r) => r.detail) ? [{ key: 'detail', label: 'Detail' }] : [])]}>
    {rows.length === 0 ? <p className="text-sm text-vx-fg-muted">{empty}</p> : <ul className="space-y-4">{rows.map((row) => <li key={row.key}>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate text-vx-fg-body" title={row.label}>{row.label}{row.detail && <span className="text-vx-fg-muted"> · {row.detail}</span>}</span>
        <span className="font-semibold tabular-nums text-vx-fg">{format(row.value)}</span>
      </div>
      <div className="mt-2 h-2">{Number(row.value) > 0 && <div className={`h-2 min-w-1 rounded-r-sm ${TONES[tone].bg}`} style={{ width: `${(row.value / most) * 100}%` }} />}</div>
    </li>)}</ul>}
  </ChartCard>;
}

const MOVED = { good: 'text-vx-accent', bad: 'text-vx-danger', neutral: 'text-vx-fg-muted' };

/** One headline figure, how it moved, and its shape over the period. */
export function StatTile({ label, value, previous, days, trend, upIsGood = true, money = false, format = compact, note }) {
  const moved = previous === undefined ? null : change(value, previous, days, upIsGood);
  const path = trend ? sparkline(trend, 120, 32) : '';
  return <div className={`${CARD} flex flex-col`}>
    <p className="text-sm text-vx-fg-muted">{label}</p>
    <p className={`mt-1 font-vx text-3xl font-bold ${money ? 'text-vx-money' : 'text-vx-fg'}`}>{format(value)}</p>
    {moved && <p className={`mt-1 flex items-start gap-1 text-xs ${MOVED[moved.tone]}`}>
      {moved.direction !== 'flat' && <Icon name={moved.direction === 'up' ? 'arrowUp' : 'arrowDown'} size={12} className="mt-0.5" />}{moved.text}</p>}
    {note && <p className="mt-1 text-xs text-vx-fg-muted">{note}</p>}
    {path && <svg aria-hidden="true" viewBox="0 0 120 32" preserveAspectRatio="none" className="mt-auto h-8 w-full pt-2">
      <path d={path} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" className={TONES[money ? 'money' : 'mint'].stroke} />
    </svg>}
  </div>;
}
