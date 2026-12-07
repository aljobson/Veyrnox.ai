// Library description of a Music track from the `about` facts music_library_songs returns (0665).
// The style is the person's own words, shown as written; the facts are translated here.
import type { MusicTrackAbout } from './types';

type Translate = (key: string, vars?: Record<string, string | number>) => string;
const KEY_SCALE = /^([A-G]#?) (Major|Minor)$/;

export function formatTrackLength(seconds: unknown): string | null {
    const total = Math.round(Number(seconds));
    if (!Number.isFinite(total) || total <= 0) return null;
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function trackAboutLine(about: MusicTrackAbout | undefined, t: Translate): string | null {
    if (!about || typeof about !== 'object') return null;
    const parts: string[] = [];
    if (typeof about.style === 'string' && about.style.trim()) parts.push(about.style.trim());
    if (about.operation === 'studio_mixdown') parts.push(t('music.about.beatMix'));
    if (about.instrumental === true) parts.push(t('music.about.instrumental'));
    if (about.instrumental === false) parts.push(t('music.about.vocals'));
    if (Number.isInteger(about.bpm) && (about.bpm ?? 0) > 0) parts.push(t('music.about.bpm', { bpm: about.bpm as number }));
    const key = typeof about.key_scale === 'string' ? KEY_SCALE.exec(about.key_scale) : null;
    if (key) parts.push(t(key[2] === 'Major' ? 'music.about.keyMajor' : 'music.about.keyMinor', { note: key[1] }));
    const length = formatTrackLength(about.duration_seconds);
    if (length) parts.push(length);
    return parts.length ? parts.join(' · ') : null;
}
