import { pictureAt, shortLength, stripTiles, stripWindow, waveformBars } from '../src/lib/timelineStrip';
import { pullTrimHandle } from '../src/lib/editorTimeline';
import { emptyTimeline, type Clip, type Timeline } from '../src/lib/nativeEditorModel';

const everything = { from: 0, to: 1e6 };
const clip = (change: Partial<Clip> = {}): Clip => ({ id: 'a', mediaId: 'm', trackId: 'video-0', start: 0, in: 0, len: 110, ...change });
const seconds = (c: Clip, frames = 300) => stripTiles(c, { frames }, 2, c.len * 2, 30, everything).map(tile => Math.round(tile.seconds * 30));

describe('strip pictures', () => {
    test('tiles cover the clip exactly and each shows the moment it sits over', () => {
        const tiles = stripTiles(clip(), { frames: 300 }, 2, 200, 30, everything);
        expect(tiles.map(tile => [tile.left, tile.width])).toEqual([[0, 44], [44, 44], [88, 44], [132, 44], [176, 24]]);
        expect(seconds(clip())).toEqual([0, 22, 44, 66, 88]);
    });
    test('a trimmed, reversed or sped-up clip shows the part of the file it plays', () => {
        expect(seconds(clip({ in: 50 }))[0]).toBe(50);
        expect(seconds(clip({ in: 200, reverse: true })).slice(0, 2)).toEqual([200, 178]);
        expect(seconds(clip({ rate: 2 })).slice(0, 2)).toEqual([0, 44]);
    });
    test('a clip off the screen has no tiles, and a moment never falls outside the file', () => {
        expect(stripTiles(clip({ start: 5000 }), { frames: 300 }, 2, 220, 30, stripWindow(0, 300))).toEqual([]);
        expect(Math.max(...seconds(clip({ in: 290 })))).toBe(299);
    });
    test('lengths read as tenths of a second, then minutes', () => {
        expect(shortLength(84, 30)).toEqual({ seconds: 2.8 });
        expect(shortLength(30 * 190, 30)).toEqual({ clock: '3:10' });
        expect(shortLength(1799, 30)).toEqual({ clock: '1:00' });
    });
});

describe('pulling a trim handle', () => {
    const film = (first: Partial<Clip> = {}): Timeline => {
        const base = emptyTimeline(), a = clip({ in: 30, len: 60, ...first });
        return { ...base, media: { m: { id: 'm', kind: 'video', frames: 300, name: 'Shot' } }, video: [a, { ...a, id: 'b', start: a.start + a.len }] };
    };
    const pull = (timeline: Timeline, edge: 'in' | 'out', by: number, closeUp = true) => pullTrimHandle(timeline, { track: 'video', id: 'a' }, edge, by, false, 0, 'lane', closeUp);
    const places = (timeline?: Timeline) => timeline?.video.map(c => [c.start, c.in, c.len]);

    test('inward: the edge follows the finger, and the hole closes when it lifts', () => {
        const pulled = pull(film(), 'in', 10);
        expect(places(pulled?.preview)).toEqual([[10, 40, 50], [60, 30, 60]]);
        expect(places(pulled?.saved)).toEqual([[0, 40, 50], [50, 30, 60]]);
    });
    test('outward: a clip at the very start of the film can be pulled back out, as far as its file goes', () => {
        expect(places(pull(film(), 'in', -10)?.saved)).toEqual([[0, 20, 70], [70, 30, 60]]);
        expect(places(pull(film(), 'in', -500)?.saved)).toEqual([[0, 0, 90], [90, 30, 60]]);
    });
    test('a clip on another track, or the pro timeline, keeps its own times', () => {
        const over = film({ start: 40 }); over.tracks.push({ ...over.tracks[0], id: 'video-9' }); over.video[0].trackId = 'video-9';
        expect(places(pull(over, 'in', 10)?.saved)?.[0]).toEqual([50, 40, 50]);
        expect(places(pull(film(), 'in', 10, false)?.saved)).toEqual([[10, 40, 50], [60, 30, 60]]);
    });
    test('a handle already at its limit changes nothing, so there is nothing to undo', () => {
        expect(pull(film({ in: 0, len: 300 }), 'out', 50)).toBeNull();
        expect(pull(film({ in: 0 }), 'in', -50)).toBeNull();
    });
    test('the end handle moves the clips after it either way', () => {
        expect(places(pull(film(), 'out', -20)?.saved)).toEqual([[0, 30, 40], [40, 30, 60]]);
    });
});

describe('waveformBars', () => {
    const all = { from: 0, to: 100_000 };
    test('runs the full width of a long clip, with the loud part over the loud moment', () => {
        const peaks = [0, 0, 1, 0], bars = waveformBars(peaks, 0, 4000, all);
        expect(bars.at(-1)!.left).toBe(3996);
        const loud = bars.filter(bar => bar.peak === 1);
        expect([loud[0].left, loud.at(-1)!.left]).toEqual([2000, 2996]);
    });
    test('keeps the loudest moment when there are more peaks than bars', () => {
        expect(waveformBars([0, .9, 0, 0, 0, .3, 0, 0], 0, 8, all).map(bar => bar.peak)).toEqual([.9, .3]);
    });
    test('draws only the bars near the screen, wherever the clip starts', () => {
        const bars = waveformBars([.5], 1000, 8000, { from: 3000, to: 3400 });
        expect([bars[0].left, bars.at(-1)!.left, bars.length]).toEqual([2000, 2396, 100]);
        expect(waveformBars([.5], 1000, 400, { from: 3000, to: 3400 })).toEqual([]);
    });
});

describe('the picture behind a panel', () => {
    const media = { a: { id: 'a', kind: 'video', frames: 300 }, b: { id: 'b', kind: 'video', frames: 300 } };
    const project = (video: Clip[], hidden = false) => ({ fps: 30, media, video, tracks: [{ id: 'main', hidden }] }) as unknown as Timeline;
    const first = clip({ mediaId: 'a', trackId: 'main', start: 0, len: 60, in: 30 }), second = clip({ mediaId: 'b', trackId: 'main', start: 90, len: 60, in: 0 });
    test('is the clip under the playhead, at the moment of its file on screen', () => {
        expect(pictureAt(project([first, second]), 15)).toEqual({ media: media.a, seconds: 1.5 });
        expect(pictureAt(project([first, second]), 120)).toEqual({ media: media.b, seconds: 1 });
    });
    test('is the nearest clip in a gap or past the end, and nothing without a visible clip', () => {
        expect(pictureAt(project([first, second]), 85)?.media).toBe(media.b);
        expect(pictureAt(project([first, second]), 900)?.media).toBe(media.b);
        expect(pictureAt(project([first], true), 10)).toBeNull(); expect(pictureAt(project([]), 0)).toBeNull();
    });
    test('is the video itself, not a picture or title laid over it', () => {
        const over = clip({ mediaId: 'b', trackId: 'over', start: 0, len: 60, in: 0 }), tl = { ...project([over, first]), tracks: [{ id: 'main' }, { id: 'over' }] } as unknown as Timeline;
        expect(pictureAt(tl, 15)?.media).toBe(media.a);
        const title = { ...tl, media: { ...media, b: { ...media.b, kind: 'graphic' } }, tracks: [{ id: 'over' }, { id: 'main' }] } as unknown as Timeline;
        expect(pictureAt(title, 15)?.media.id).toBe('a');
    });
});
