import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import messages from '../src/lib/i18n/messages/en/music';
import { CATALOGS } from '../src/lib/i18n';
import { isMusicSongRow } from '../src/lib/music/validate';
import { formatTrackLength, trackAboutLine } from '../src/lib/music/trackAbout';

const en = messages as Record<string, string>;
const t = (key: string, vars: Record<string, string | number> = {}) => {
    const text = en[key];
    if (typeof text !== 'string') throw new Error(`missing key ${key}`);
    return text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name]));
};

test('a generated track reads as its style plus vocals, tempo, key and length', () => {
    const about = { style: 'lo-fi chill beat with soft piano', instrumental: true, bpm: 92, key_scale: 'A Minor', duration_seconds: 61, operation: 'generation' };
    expect(trackAboutLine(about, t)).toBe('lo-fi chill beat with soft piano · Instrumental · 92 BPM · A minor · 1:01');
    expect(trackAboutLine({ instrumental: false, key_scale: 'F# Major' }, t)).toBe('Vocals · F# major');
});

test('a beat editor mix names where it came from', () => {
    expect(trackAboutLine({ operation: 'studio_mixdown', duration_seconds: 45 }, t)).toBe('Beat editor mix · 0:45');
});

test('nothing known gives no line, so the screen keeps the workspace name', () => {
    expect(trackAboutLine(undefined, t)).toBeNull();
    expect(trackAboutLine({ style: ' ', bpm: 0, key_scale: 'H Minor', duration_seconds: -1 }, t)).toBeNull();
    expect(formatTrackLength(125.4)).toBe('2:05');
});

test('a song row with about still validates', () => {
    expect(isMusicSongRow({ id: 's1', title: 'Title', about: { style: 'calm', instrumental: true } })).toBe(true);
});

const ABOUT_KEYS = Object.keys(en).filter(key => key.startsWith('music.about.'));
const slots = (value: string) => [...value.matchAll(/\{([^}]+)\}/g)].map(m => m[1]).sort();
test.each(['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'] as const)('%s translates every description fact and keeps its placeholders', locale => {
    const catalog = CATALOGS[locale] as Record<string, string>;
    const review = JSON.parse(readFileSync(resolve(__dirname, `../src/lib/i18n/review/${locale}-equal.json`), 'utf8'));
    expect(ABOUT_KEYS).toHaveLength(6);
    for (const key of ABOUT_KEYS) {
        expect(typeof catalog[key]).toBe('string'); expect(catalog[key].trim()).not.toBe(''); expect(slots(catalog[key])).toEqual(slots(en[key]));
        if (catalog[key] === en[key]) expect(review[key]).toEqual(expect.any(String));
    }
});
