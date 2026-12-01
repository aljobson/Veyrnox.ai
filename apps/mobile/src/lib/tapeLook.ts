import { vividHue, type VividHue } from '../theme';

// The same rule as app/veyrnox/_lib/tapeLook.mjs, so an item keeps one tape on the web and the phone.
// No orange: amber is the money colour.
export const TAPE_HUES: readonly VividHue[] = ['blue', 'purple', 'green', 'pink', 'teal'];
export const TAPE_PATTERNS = 3;

export function tapeLook(id: string) {
    let hash = 2166136261;
    for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    const name = TAPE_HUES[hash % TAPE_HUES.length];
    const { fill, glow } = vividHue(name, 'dark');
    return { name, fill, glow, pattern: Math.floor(hash / TAPE_HUES.length) % TAPE_PATTERNS };
}
