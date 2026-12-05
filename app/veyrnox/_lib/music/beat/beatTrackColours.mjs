// Track colours are a display preference kept in this browser. They are not part of the saved song,
// so the song format and the cloud copy do not change.
// Only colours the theme already defines for every light, dark and high-contrast mode.
export const TRACK_COLOURS = Object.freeze(['iris', 'rose', 'sky', 'accent']);
// Full class names, so the stylesheet scanner can see them.
export const COLOUR_BAR = Object.freeze({ iris: 'border-vx-hue-iris', rose: 'border-vx-hue-rose', sky: 'border-vx-hue-sky', accent: 'border-vx-accent' });
export const COLOUR_SWATCH = Object.freeze({ iris: 'bg-vx-hue-iris', rose: 'bg-vx-hue-rose', sky: 'bg-vx-hue-sky', accent: 'bg-vx-accent' });
export const COLOUR_CLIP = Object.freeze({
  iris: 'bg-gradient-to-br from-vx-hue-iris/80 to-vx-hue-iris/45', rose: 'bg-gradient-to-br from-vx-hue-rose/80 to-vx-hue-rose/45',
  sky: 'bg-gradient-to-br from-vx-hue-sky/80 to-vx-hue-sky/45', accent: 'bg-gradient-to-br from-vx-accent/80 to-vx-accent/45',
});
const KEY = 'veyrnox.beat.trackColours.v1';
const ID = /^t[0-9a-z]{1,12}$/;

export function parseColours(raw) {
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([id, c]) => ID.test(id) && TRACK_COLOURS.includes(c)));
  } catch { return {}; }
}
export function readColours(projectId, storage = globalThis.localStorage) {
  try { return parseColours(storage?.getItem(`${KEY}:${projectId}`)); } catch { return {}; }
}
export function writeColours(projectId, map, storage = globalThis.localStorage) {
  try { storage?.setItem(`${KEY}:${projectId}`, JSON.stringify(map)); return true; } catch { return false; }
}
