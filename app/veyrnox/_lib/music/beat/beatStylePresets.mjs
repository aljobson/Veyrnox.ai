// Saved styles for the beat editor's prompt dock. A style is a short phrase ("dusty lo-fi, vinyl
// crackle") added to the end of the prompt. It is text only: the request, the model and the price
// are the same with or without one.
export const STYLE_STORAGE_KEY = 'veyrnox.beat.stylePresets.v1';
export const STYLE_NAME_MAX = 40;
export const STYLE_TEXT_MAX = 120;
export const STYLE_COUNT_MAX = 12;
export const PROMPT_MAX = 400;

const clean = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Keeps only well-formed presets, so a hand-edited or old value in storage can never reach a request. */
export function parsePresets(raw) {
  let list;
  try { list = JSON.parse(raw || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const seen = new Set(), out = [];
  for (const item of list) {
    const id = typeof item?.id === 'string' && item.id.length <= 64 ? item.id : '';
    const name = clean(item?.name, STYLE_NAME_MAX), text = clean(item?.text, STYLE_TEXT_MAX);
    if (!id || !name || !text || seen.has(id)) continue;
    seen.add(id); out.push({ id, name, text });
    if (out.length === STYLE_COUNT_MAX) break;
  }
  return out;
}

/** Returns { ok: true, list } or { ok: false, error } with a short code the UI turns into words. */
export function addPreset(list, { id, name, text }) {
  const n = clean(name, STYLE_NAME_MAX), s = clean(text, STYLE_TEXT_MAX);
  if (!n || !s) return { ok: false, error: 'empty' };
  if (list.length >= STYLE_COUNT_MAX) return { ok: false, error: 'full' };
  if (!id || list.some(p => p.id === id)) return { ok: false, error: 'id' };
  return { ok: true, list: [...list, { id, name: n, text: s }] };
}

export const removePreset = (list, id) => list.filter(p => p.id !== id);

/** The prompt the sheet receives: what you typed, then the style. The style is kept whole; the typed
 *  text gives way if the two together would pass the prompt limit. */
export function composePrompt(prompt, style) {
  const p = clean(prompt, PROMPT_MAX), s = clean(style, STYLE_TEXT_MAX);
  if (!s) return p;
  return `${p.slice(0, Math.max(0, PROMPT_MAX - s.length - 2)).trim()}, ${s}`;
}

export function readPresets(storage = globalThis.localStorage) {
  try { return parsePresets(storage?.getItem(STYLE_STORAGE_KEY)); } catch { return []; }
}

export function writePresets(list, storage = globalThis.localStorage) {
  try { storage?.setItem(STYLE_STORAGE_KEY, JSON.stringify(list)); return true; } catch { return false; }
}
