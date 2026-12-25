import { motionMedia } from './motionMedia.mjs';

// Occasions whose date follows a public, repeatable rule. Nothing here is a
// community listing, a sale or an announced event: dates are calculated from
// the rule for whichever year is next. An occasion with no rule is "any day".
// Each `template` is a motion template id in the reviewed preview catalogue.
export const UPCOMING_DAYS = 60;
export const CATEGORIES = ['season', 'celebrate', 'shop', 'create'];

const fixed = (month, day) => ({ type: 'fixed', month, day });

export const EVENTS = [
  { id: 'new-year', category: 'season', template: 'festival', rule: fixed(1, 1) },
  { id: 'valentines', category: 'celebrate', template: 'romance', rule: fixed(2, 14) },
  { id: 'womens-day', category: 'create', template: 'founder', rule: fixed(3, 8) },
  { id: 'easter', category: 'season', template: 'petals', rule: { type: 'easter' } },
  { id: 'earth-day', category: 'create', template: 'wildlife', rule: fixed(4, 22) },
  { id: 'environment-day', category: 'create', template: 'river', rule: fixed(6, 5) },
  { id: 'photo-day', category: 'create', template: 'flat-lay', rule: fixed(8, 19) },
  { id: 'music-day', category: 'create', template: 'visualizer', rule: fixed(10, 1) },
  { id: 'halloween', category: 'season', template: 'halloween', rule: fixed(10, 31) },
  // Day after the fourth Thursday of November.
  { id: 'black-friday', category: 'shop', template: 'drop-day', rule: { type: 'nth', month: 11, weekday: 4, nth: 4, offset: 1 } },
  { id: 'christmas', category: 'season', template: 'ornament', rule: fixed(12, 25) },
  { id: 'new-years-eve', category: 'celebrate', template: 'midnight', rule: fixed(12, 31) },
  { id: 'launch', category: 'shop', template: 'first-light', rule: null },
  { id: 'offer', category: 'shop', template: 'midnight', rule: null },
  { id: 'birthday', category: 'celebrate', template: 'birthday', rule: null },
  { id: 'wedding', category: 'celebrate', template: 'wedding', rule: null },
  { id: 'graduation', category: 'celebrate', template: 'graduation', rule: null },
  { id: 'podcast', category: 'create', template: 'podcast', rule: null },
];

// Original campaign ideas shown as the visual row on Home.
export const CAMPAIGNS = [
  { id: 'cosy-parcel', kind: 'season', template: 'winter' },
  { id: 'harvest', kind: 'season', template: 'autumn' },
  { id: 'lantern', kind: 'season', template: 'halloween' },
  { id: 'keepsake', kind: 'season', template: 'ornament' },
  { id: 'late-offer', kind: 'business', template: 'midnight' },
  { id: 'drop', kind: 'business', template: 'drop-day' },
];

const pad = (value) => String(value).padStart(2, '0');
const DAY_MS = 86400000;

export function editorLink(templateId) {
  return `/app/templates?motion=${encodeURIComponent(templateId)}#motion-templates`;
}

// Only ids in the reviewed catalogue resolve to a thumbnail.
export function posterFor(templateId) {
  const base = motionMedia(templateId);
  return base ? `${base}.jpg` : null;
}

export function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isoDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Whole calendar days from one local day to another, unaffected by clock changes.
export function daysBetween(from, to) {
  const start = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const end = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((end - start) / DAY_MS);
}

// Western (Gregorian) Easter Sunday, Meeus/Jones/Butcher algorithm.
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function nthWeekday(year, month, weekday, nth) {
  const first = new Date(year, month - 1, 1);
  const shift = (weekday - first.getDay() + 7) % 7;
  return new Date(year, month - 1, 1 + shift + (nth - 1) * 7);
}

export function dateInYear(rule, year) {
  if (!rule) return null;
  if (rule.type === 'fixed') return new Date(year, rule.month - 1, rule.day);
  if (rule.type === 'easter') return easterSunday(year);
  if (rule.type === 'nth') {
    const date = nthWeekday(year, rule.month, rule.weekday, rule.nth);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + (rule.offset || 0));
  }
  return null;
}

// The first date on or after today. A date already past this year rolls to next year.
export function nextOccurrence(rule, today) {
  const from = startOfDay(today);
  for (const year of [from.getFullYear(), from.getFullYear() + 1]) {
    const date = dateInYear(rule, year);
    if (!date) return null;
    const daysAway = daysBetween(from, date);
    if (daysAway >= 0) return { date, daysAway, iso: isoDay(date) };
  }
  return null;
}

// Dated occasions soonest first, then the any-day ones in their listed order.
export function planEvents(events, today) {
  const planned = events.map((event) => ({ ...event, occurrence: nextOccurrence(event.rule, today) }));
  const dated = planned.filter((event) => event.occurrence).sort((a, b) => a.occurrence.daysAway - b.occurrence.daysAway);
  return [...dated, ...planned.filter((event) => !event.occurrence)];
}

export function visibleEvents(plan, { category = 'all', view = 'upcoming' } = {}) {
  return plan.filter((event) => {
    if (category !== 'all' && event.category !== category) return false;
    if (view === 'upcoming') return Boolean(event.occurrence) && event.occurrence.daysAway <= UPCOMING_DAYS;
    return true;
  });
}
