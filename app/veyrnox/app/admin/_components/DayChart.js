'use client';
import { useCallback, useState } from 'react';
import { compact, dayLabel, labelledDays, number, stack, ticks } from '../../../_lib/adminCharts.mjs';
import { ChartCard, Swatch, TONES } from './ChartCard';

const HEIGHT = 240, TOP = 12, BOTTOM = 28, LEFT = 44, RIGHT = 12;
const MAX_COLUMN = 24, GAP = 2, CORNER = 4, TOOLTIP_WIDTH = 176;
const PLOT = HEIGHT - TOP - BOTTOM;

/** A callback ref, because the card's table view unmounts the chart and brings back a new element. */
function useWidth() {
  const [width, setWidth] = useState(640);
  const box = useCallback((node) => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [box, width];
}

/** A column segment: square at the bottom, rounded on top when nothing sits above it. */
function segment(x, top, width, height, rounded) {
  const r = rounded ? Math.min(CORNER, height, width / 2) : 0;
  return `M${x} ${top + height}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + width - r}Q${x + width} ${top} ${x + width} ${top + r}V${top + height}Z`;
}

/**
 * One value per UTC day, as stacked columns or lines on one shared axis.
 * Pointer, touch and arrow keys read a day; the card's table view holds every value.
 */
export function DayChart({ title, note, rows, series, kind = 'columns', format = number, axis = compact, emptyText = 'Nothing recorded in this period.' }) {
  const [box, width] = useWidth();
  const [active, setActive] = useState(null);
  const plot = width - LEFT - RIGHT, slot = plot / rows.length;
  const highest = Math.max(0, ...rows.map((row) => (kind === 'columns' ? stack(row, series).at(-1).to : Math.max(...series.map((s) => Number(row[s.key]) || 0)))));
  const steps = ticks(highest), limit = steps.at(-1);
  const y = (value) => TOP + PLOT - (value / limit) * PLOT;
  const x = (i) => LEFT + slot * (i + 0.5);
  const empty = highest === 0;
  const day = active === null ? null : rows[active];
  const read = (row) => `${dayLabel(row.day)}: ${series.map((s) => `${s.label} ${format(row[s.key])}`).join(', ')}`;

  function point(event) {
    const at = Math.floor((event.clientX - event.currentTarget.getBoundingClientRect().left - LEFT) / slot);
    setActive(Math.min(rows.length - 1, Math.max(0, at)));
  }
  function key(event) {
    const last = rows.length - 1, from = active ?? last + 1;
    const next = { ArrowLeft: Math.max(0, from - 1), ArrowRight: Math.min(last, active === null ? last : active + 1), Home: 0, End: last }[event.key];
    if (event.key === 'Escape') setActive(null);
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  }

  return <ChartCard title={title} note={note} legend={series.length > 1 ? series : null}
    columns={[{ key: 'day', label: 'Day (UTC)', render: dayLabel }, ...series.map((s) => ({ key: s.key, label: s.label, render: format, numeric: true }))]}
    rows={[...rows].reverse()}>
    <div ref={box} className="relative touch-pan-y rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent"
      role="group" aria-roledescription="chart" aria-label={`${title}. Use the arrow keys to read each day.`} tabIndex={empty ? -1 : 0}
      onKeyDown={key} onBlur={() => setActive(null)} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setActive(null)}>
      <svg aria-hidden="true" width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} className="block max-w-full">
        {steps.map((step) => <g key={step}>
          <line x1={LEFT} x2={width - RIGHT} y1={y(step)} y2={y(step)} className="stroke-vx-border" strokeWidth="1" shapeRendering="crispEdges" />
          <text x={LEFT - 8} y={y(step)} dy="0.32em" textAnchor="end" className="fill-vx-fg-muted text-xs tabular-nums">{axis(step)}</text>
        </g>)}
        {labelledDays(rows.length, plot).map((i) => <text key={i} x={i === rows.length - 1 ? width - RIGHT : x(i)} y={HEIGHT - 8}
          textAnchor={i === rows.length - 1 ? 'end' : 'middle'} className="fill-vx-fg-muted text-xs">{dayLabel(rows[i].day)}</text>)}
        {active !== null && !empty && (kind === 'columns'
          ? <rect x={LEFT + slot * active} y={TOP} width={slot} height={PLOT} className="fill-vx-fg/[0.06]" />
          : <line x1={x(active)} x2={x(active)} y1={TOP} y2={TOP + PLOT} className="stroke-vx-border-boost" strokeWidth="1" />)}
        {!empty && (kind === 'columns' ? <Columns {...{ rows, series, slot, x, y }} /> : <Lines {...{ rows, series, x, y, active }} />)}
      </svg>
      {empty && <p className="absolute inset-0 flex items-center justify-center pb-7 pl-11 text-sm text-vx-fg-muted">{emptyText}</p>}
      {day && !empty && <div className="pointer-events-none absolute top-2 z-10 rounded-xl border border-vx-border-boost bg-vx-base p-3 text-xs shadow-lg"
        style={{ width: TOOLTIP_WIDTH, left: x(active) + TOOLTIP_WIDTH + 12 > width ? Math.max(0, x(active) - TOOLTIP_WIDTH - 12) : x(active) + 12 }}>
        <p className="font-semibold text-vx-fg">{dayLabel(day.day)}</p>
        {series.map((s) => <p key={s.key} className="mt-1 flex items-center gap-2 text-vx-fg-body"><Swatch tone={s.tone} />{s.label}<span className="ml-auto font-semibold tabular-nums text-vx-fg">{format(day[s.key])}</span></p>)}
      </div>}
      <p className="sr-only" role="status">{day && !empty ? read(day) : ''}</p>
    </div>
  </ChartCard>;
}

function Columns({ rows, series, slot, x, y }) {
  const wide = Math.max(1, Math.min(MAX_COLUMN, slot - GAP));
  return rows.map((row, i) => {
    const parts = stack(row, series).filter((part) => part.to > part.from);
    return <g key={row.day}>{parts.map((part, n) => {
      const top = y(part.to), base = y(part.from) - (n ? GAP : 0);
      return <path key={part.key} className={TONES[series.find((s) => s.key === part.key).tone].fill}
        d={segment(x(i) - wide / 2, Math.min(top, base - 1), wide, Math.max(1, base - top), n === parts.length - 1)} />;
    })}</g>;
  });
}

function Lines({ rows, series, x, y, active }) {
  const at = active ?? rows.length - 1;
  return series.map((s) => <g key={s.key}>
    <path d={rows.map((row, i) => `${i ? 'L' : 'M'}${x(i)} ${y(Number(row[s.key]) || 0)}`).join('')} fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" className={TONES[s.tone].stroke} />
    <circle cx={x(at)} cy={y(Number(rows[at][s.key]) || 0)} r="5" strokeWidth="2" className={`${TONES[s.tone].fill} stroke-vx-panel`} />
  </g>);
}
