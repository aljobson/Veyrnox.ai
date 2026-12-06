// A short history of the editor's status messages (saved, exported, generated, refused ...).
// Session only: nothing is stored or sent. Newest first.
export const ACTIVITY_MAX = 25;
const TEXT_MAX = 300;

export function pushActivity(list, text, now = Date.now(), max = ACTIVITY_MAX) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);
  if (!clean) return list;
  const last = list[0];
  if (last && last.text === clean) return [{ ...last, at: now, count: last.count + 1 }, ...list.slice(1)];
  return [{ id: `${now}:${list.length}:${clean.length}`, text: clean, at: now, count: 1 }, ...list].slice(0, max);
}

// "2 minutes ago", in the reader's language, from the platform's own formatter.
export function ago(at, now, locale = 'en') {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  let format;
  try { format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }); } catch { format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' }); }
  if (seconds < 45) return format.format(0, 'second');
  if (seconds < 3600) return format.format(-Math.max(1, Math.round(seconds / 60)), 'minute');
  return format.format(-Math.max(1, Math.round(seconds / 3600)), 'hour');
}
