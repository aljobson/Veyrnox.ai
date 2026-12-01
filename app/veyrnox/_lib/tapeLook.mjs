// The colours of a library tape. Chosen from the item's id alone, so a song or a video keeps the same
// tape everywhere, on the web and on the phone (apps/mobile/src/lib/tapeLook.ts holds the same rule).
// No orange or amber: amber is the money colour.
export const TAPE_HUES = [
  { name: 'blue', fill: '#2B6FCB', glow: '#83C5FF' },
  { name: 'purple', fill: '#6A4CDA', glow: '#B7A5FF' },
  { name: 'green', fill: '#1C7B3A', glow: '#8BE09B' },
  { name: 'pink', fill: '#C3446A', glow: '#FF9DAE' },
  { name: 'teal', fill: '#167E8F', glow: '#78DAE6' },
];
export const TAPE_PATTERNS = 3;

// FNV-1a: short, stable, and spreads ids that differ by one character.
export function tapeLook(id) {
  let hash = 2166136261;
  for (const char of String(id ?? '')) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return { ...TAPE_HUES[hash % TAPE_HUES.length], pattern: Math.floor(hash / TAPE_HUES.length) % TAPE_PATTERNS };
}

export const tapeBackdrop = ({ fill, glow }) => `radial-gradient(circle at 85% 10%, ${glow}, ${fill} 70%)`;
