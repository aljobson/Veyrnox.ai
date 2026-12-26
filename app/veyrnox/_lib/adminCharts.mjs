// Shape and wording for the admin charts. No figure is made up here: every value comes from the API response.
const nf = new Intl.NumberFormat('en-US');
const compactNf = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const dayNf = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const COMPACT_FROM = 10_000;

export const number = (value) => nf.format(Number(value) || 0);
export const compact = (value) => (Math.abs(Number(value) || 0) >= COMPACT_FROM ? compactNf.format(value) : number(value));
export const usd = (cents) => `$${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format((Number(cents) || 0) / 100)}`;
export const dayLabel = (day) => dayNf.format(new Date(`${day}T00:00:00Z`));
export const share = (part, whole) => (Number(whole) > 0 ? `${((Number(part) / Number(whole)) * 100).toFixed(1)}%` : '—');

/** Round axis values from zero up to at least `max`; whole numbers only, because everything counted here is whole. */
export function ticks(max, count = 4) {
  const top = Math.max(1, Math.ceil(Number(max) || 0));
  const rough = top / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5].map((n) => n * power).find((n) => n >= rough) ?? 10 * power);
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step);
}

/** Which days get a label: evenly spaced, the last one always, never closer than `gap` pixels. */
export function labelledDays(length, width, gap = 64) {
  if (length < 1) return [];
  const every = Math.max(1, Math.ceil(length / Math.max(1, Math.floor(width / gap))));
  return Array.from({ length }, (_, i) => i).filter((i) => (length - 1 - i) % every === 0);
}

/** Stacked heights for one day, bottom first. */
export function stack(row, series) {
  return series.reduce((parts, { key }) => {
    const from = parts.length ? parts[parts.length - 1].to : 0;
    return [...parts, { key, from, to: from + (Number(row[key]) || 0) }];
  }, []);
}

/** How a figure moved against the earlier window. `upIsGood` null means neither direction is good or bad. */
export function change(current, previous, days, upIsGood = true) {
  const now = Number(current) || 0, then = Number(previous) || 0;
  const period = `previous ${days} days`;
  if (then === 0) return { direction: 'flat', tone: 'neutral', text: now === 0 ? `None in the ${period} either` : `None in the ${period}` };
  const percent = Math.round(((now - then) / then) * 100);
  if (percent === 0) return { direction: 'flat', tone: 'neutral', text: `Level with the ${period}` };
  const direction = percent > 0 ? 'up' : 'down';
  const tone = upIsGood === null ? 'neutral' : (percent > 0) === upIsGood ? 'good' : 'bad';
  return { direction, tone, text: `${direction === 'up' ? 'Up' : 'Down'} ${nf.format(Math.abs(percent))}% on the ${period}` };
}

/** Points for a small trend line, as an SVG path in a width by height box. */
export function sparkline(values, width, height, inset = 2) {
  if (values.length < 2) return '';
  const max = Math.max(1, ...values);
  return values.map((value, i) => {
    const x = (i / (values.length - 1)) * (width - inset * 2) + inset;
    const y = height - inset - (value / max) * (height - inset * 2);
    return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join('');
}

/** One row per day of the window: the purchase report only has days with a sale. */
export function fillDays(rows, key, days, until = new Date()) {
  const byDay = new Map(rows.map((row) => [row[key], row]));
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(Date.UTC(until.getUTCFullYear(), until.getUTCMonth(), until.getUTCDate() - (days - 1 - i))).toISOString().slice(0, 10);
    return { ...byDay.get(day), day };
  });
}
