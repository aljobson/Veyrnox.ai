// Track colours are a display preference kept in this browser. They are not part of the saved song,
// so the song format and the cloud copy do not change.
// Every colour is a theme token defined for dark, light and high-contrast modes in globals.css and veyrnox.css.
export const TRACK_COLOURS = Object.freeze(['iris', 'rose', 'sky', 'accent', 'amber', 'green', 'teal', 'orange']);
// Full class names, so the stylesheet scanner can see them.
export const COLOUR_BAR = Object.freeze({ iris: 'border-vx-hue-iris', rose: 'border-vx-hue-rose', sky: 'border-vx-hue-sky', accent: 'border-vx-accent',
  amber: 'border-vx-hue-amber', green: 'border-vx-hue-green', teal: 'border-vx-hue-teal', orange: 'border-vx-hue-orange' });
export const COLOUR_SWATCH = Object.freeze({ iris: 'bg-vx-hue-iris', rose: 'bg-vx-hue-rose', sky: 'bg-vx-hue-sky', accent: 'bg-vx-accent',
  amber: 'bg-vx-hue-amber', green: 'bg-vx-hue-green', teal: 'bg-vx-hue-teal', orange: 'bg-vx-hue-orange' });
export const COLOUR_CLIP = Object.freeze({
  iris: 'bg-gradient-to-br from-vx-hue-iris/80 to-vx-hue-iris/45', rose: 'bg-gradient-to-br from-vx-hue-rose/80 to-vx-hue-rose/45',
  sky: 'bg-gradient-to-br from-vx-hue-sky/80 to-vx-hue-sky/45', accent: 'bg-gradient-to-br from-vx-accent/80 to-vx-accent/45',
  amber: 'bg-gradient-to-br from-vx-hue-amber/80 to-vx-hue-amber/45',
  green: 'bg-gradient-to-br from-vx-hue-green/80 to-vx-hue-green/45',
  teal: 'bg-gradient-to-br from-vx-hue-teal/80 to-vx-hue-teal/45',
  orange: 'bg-gradient-to-br from-vx-hue-orange/80 to-vx-hue-orange/45',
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
