import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LICENSED_DIRECTIONS, LICENSED_TRACKS } from '../src/lib/music/licensedTracks';
import { LICENSED_ALL, LICENSED_CATEGORIES, formatDuration, licensedArtworkUrl, licensedAudioUrl, licensedStart, tracksIn } from '../src/lib/music/licensedLibrary';

// The web modules are pure data. Evaluate the repo files only; never import them in the app bundle.
const read = (file: string) => readFileSync(resolve(__dirname, `../../../lib/${file}`), 'utf8');
const catalog = new Function(`${read('licensedMusicCatalog.js').replace(/export /g, '')}; return { tracks: LICENSED_MUSIC_TRACKS, categories: LICENSED_MUSIC_CATEGORIES };`)();
const directions = new Function(`const LICENSED_MUSIC_TRACKS = [];const MUSIC_SAMPLE_DIRECTION_MAX = 200;${read('licensedTrackTemplates.js').replace(/^import .*$/gm, '').replace(/export /g, '')}; return LICENSED_CATEGORY_DIRECTIONS;`)();

test('every web licensed track is on the phone with the same fields', () => {
    expect(LICENSED_TRACKS).toHaveLength(catalog.tracks.length);
    expect(LICENSED_TRACKS).toEqual(catalog.tracks.map((track: Record<string, unknown>) => Object.fromEntries(Object.keys(LICENSED_TRACKS[0]).map((key) => [key, track[key]]))));
    expect(LICENSED_CATEGORIES).toEqual(catalog.categories);
    expect(LICENSED_DIRECTIONS).toEqual(directions);
});

test('every track has a direction, a credit line and a unique id', () => {
    expect(new Set(LICENSED_TRACKS.map((track) => track.id)).size).toBe(LICENSED_TRACKS.length);
    for (const track of LICENSED_TRACKS) {
        expect(licensedStart(track)).toEqual({ templatePrompt: expect.any(String), templateTitle: track.title });
        expect(licensedStart(track)!.templatePrompt.length).toBeLessThanOrEqual(200);
        expect(track.attribution.length).toBeGreaterThan(10);
        expect(track.licenseUrl).toMatch(/^https:\/\//);
    }
});

test('filters by category and by title or artist, and builds site URLs', () => {
    expect(tracksIn(LICENSED_ALL)).toHaveLength(LICENSED_TRACKS.length);
    const first = LICENSED_TRACKS[0];
    expect(tracksIn(first.category).every((track) => track.category === first.category)).toBe(true);
    expect(tracksIn(LICENSED_ALL, ` ${first.title.toUpperCase()} `).map((track) => track.id)).toContain(first.id);
    expect(tracksIn(LICENSED_ALL, 'zzzz-no-such')).toEqual([]);
    expect(licensedAudioUrl(first, 'https://x.test')).toBe(`https://x.test/music-licensed/${first.file}`);
    expect(licensedArtworkUrl(first, 'https://x.test')).toBe(`https://x.test/music-licensed/${first.artwork}`);
    expect(formatDuration(260)).toBe('4:20');
    expect(formatDuration(65)).toBe('1:05');
});
