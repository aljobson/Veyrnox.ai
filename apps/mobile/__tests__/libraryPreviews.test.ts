import { MAX_PLAYING, MAX_REMEMBERED, playingPreviews, remember } from '../src/lib/libraryPreviews';
import { MAX_POSTERS, clearPosters, posterFor } from '../src/lib/videoPoster';

describe('which Library videos play', () => {
    const ids = Array.from({ length: 15 }, (_, i) => `v${i}`);
    test('never more than three at once', () => {
        expect(MAX_PLAYING).toBe(3);
        expect(playingPreviews(ids, () => true)).toHaveLength(3);
    });
    test('they are the ones in the middle of the screen', () => {
        expect(playingPreviews(ids, () => true)).toEqual(['v6', 'v7', 'v8']);
    });
    test('pictures and songs take no place, and a short list plays in full', () => {
        expect(playingPreviews(ids, id => id === 'v0' || id === 'v14')).toEqual(['v0', 'v14']);
        expect(playingPreviews([], () => true)).toEqual([]);
    });
});

describe('what the Library remembers', () => {
    test('the oldest entry goes first, and the original is left alone', () => {
        const start = { a: 1, b: 2 };
        expect(remember(start, 'c', 3, [], 2)).toEqual({ b: 2, c: 3 });
        expect(start).toEqual({ a: 1, b: 2 });
    });
    test('an entry on screen is never dropped', () => {
        expect(remember({ a: 1, b: 2 }, 'c', 3, ['a'], 2)).toEqual({ a: 1, c: 3 });
    });
    test('writing an entry again makes it the newest', () => {
        expect(Object.keys(remember({ a: 1, b: 2 }, 'a', 9, [], 2))).toEqual(['b', 'a']);
    });
    test('the limit is larger than any screenful', () => { expect(MAX_REMEMBERED).toBeGreaterThanOrEqual(30); });
});

describe('poster memory', () => {
    const made: string[] = [];
    const deps = (id: string) => ({
        isDarkFrame: () => false,
        createPlayer: () => ({
            duration: 4, status: 'readyToPlay', muted: true, release: () => {}, addListener: () => ({ remove: () => {} }), replaceAsync: async () => {},
            generateThumbnailsAsync: async () => { made.push(id); return [{ width: 10, height: 10, id }]; },
        }),
    }) as any;
    const ask = (id: string) => posterFor(id, `https://x/${id}.mp4`, deps(id));
    beforeEach(() => { clearPosters(); made.length = 0; });
    test('a poster is made once while it is remembered', async () => {
        await ask('a'); await ask('a');
        expect(made).toEqual(['a']);
    });
    test('past the limit the poster used longest ago is made again, and one used lately is not', async () => {
        for (let i = 0; i < MAX_POSTERS; i++) await ask(`p${i}`);
        await ask('p0');
        await ask('one-more');
        made.length = 0;
        await ask('p0'); await ask('p1');
        expect(made).toEqual(['p1']);
    });
});
