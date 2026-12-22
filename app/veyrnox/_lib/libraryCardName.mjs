import { localeTag } from '../../../lib/i18n/locales.mjs';

const clip = (text, max) => {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

/**
 * The accessible name of a Library card's Add to edit button (UAT 22 Dec L-1 / G-6).
 * Cards made from one prompt share a title, so the name adds the model, the time and a short job id:
 * "Add to edit: A cat on a roof · Kling 2.5 · 22 Dec, 10:41 · a1b2c3d4". The same name serves grid and list.
 */
export function addToEditName(action, { title, model, submittedAt, jobId, locale = 'en' } = {}) {
  let when = '';
  if (Number.isFinite(submittedAt)) {
    try {
      when = new Intl.DateTimeFormat(localeTag(locale), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(submittedAt));
    } catch { when = ''; }
  }
  const short = String(jobId ?? '').slice(0, 8);
  const head = clip(title, 80);
  const parts = [head, clip(model, 40), when].filter(Boolean);
  if (short && short !== head) parts.push(short);
  return parts.length ? `${action}: ${parts.join(' · ')}` : action;
}
