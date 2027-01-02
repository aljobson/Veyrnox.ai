import { uncoveredStretches } from '../../../app/veyrnox/_lib/editorSpans.mjs';
import { unseenClips } from '../src/lib/editorUnseen';
import { emptyTimeline, type Clip, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';

const WIDE = { width: 1920, height: 1080 }, TALL = { width: 1080, height: 1920 };
const clip = (id: string, start: number, len: number, row: 1 | 2 = 1, extra: Partial<Clip> = {}): Clip =>
    ({ id, mediaId: id, start, len, in: 0, trackId: `video-${row - 1}`, volume: 1, transition: 0, rate: 1, ...extra });
/** A 16:9 film with two picture rows. Row 2 is the lower one on the timeline, so it is drawn in front. */
function film(...video: Clip[]): Timeline {
    const base = emptyTimeline(), [first] = base.tracks;
    return { ...base, aspect: '16:9', tracks: [first, { ...first, id: 'video-1', name: 'Video 2' }, ...base.tracks.slice(1)],
        media: Object.fromEntries(video.map(({ id }) => [id, { id, kind: 'video', name: id, frames: 9000, hasAudio: true }])), video };
}
const shapes = (timeline: Timeline, shape = WIDE) => Object.fromEntries(Object.keys(timeline.media).map(id => [id, shape]));
const unseen = (timeline: Timeline, known = shapes(timeline)) => unseenClips(timeline, known);

test('a clip is unseen for as long as a full picture lies in front of it', () => {
    expect(unseen(film(clip('v1', 0, 300), clip('v2', 0, 300, 2)))).toEqual({ v1: [{ from: 0, to: 300 }] });
    expect(unseen(film(clip('v1', 0, 300), clip('v2', 100, 50, 2)))).toEqual({ v1: [{ from: 100, to: 150 }] });
    expect(unseen(film(clip('v1', 100, 100), clip('v2', 0, 150, 2), clip('v3', 180, 90, 2)))).toEqual({ v1: [{ from: 100, to: 150 }, { from: 180, to: 200 }] });
});
test('a picture set behind a person is drawn with that person, so a clip on a row between them does not cover it', () => {
    const between = clip('v2', 0, 300), person = clip('v3', 0, 300, 2, { transform: { scale: .5 } });
    expect(unseen(film(clip('v1', 0, 300), between, person))).toEqual({ v1: [{ from: 0, to: 300 }] });
    expect(unseen(film(clip('v1', 0, 300, 1, { behindSubject: 'v3' }), between, person))).toEqual({});
});
test('two full pictures in a row in front of a clip make one unseen stretch, with no seam between them', () => {
    expect(unseen(film(clip('v1', 0, 300), clip('v2', 50, 50, 2), clip('v3', 100, 50, 2)))).toEqual({ v1: [{ from: 50, to: 150 }] });
});
test('the lower row is the one in front, whatever order the clips were added in', () => {
    expect(unseen(film(clip('v2', 0, 300, 2), clip('v1', 0, 300)))).toEqual({ v1: [{ from: 0, to: 300 }] });
});
test('of two clips at the same time on one row, the later one is in front', () => {
    expect(unseen(film(clip('v1', 0, 300), clip('v2', 60, 100)))).toEqual({ v1: [{ from: 60, to: 160 }] });
});
test('clips one after another hide nothing', () => {
    expect(unseen(film(clip('v1', 0, 100), clip('v2', 100, 100, 2), clip('v3', 200, 100)))).toEqual({});
});

describe('a picture that leaves room around it hides nothing', () => {
    const over = (extra: Partial<Clip>, shape = WIDE) => { const timeline = film(clip('v1', 0, 300), clip('v2', 0, 300, 2, extra)); return unseen(timeline, { v1: WIDE, v2: shape }); };
    const whole = { v1: [{ from: 0, to: 300 }] };
    test('when it is small, moved aside or turned a little', () => {
        expect(over({ transform: { scale: .4 } })).toEqual({});
        expect(over({ transform: { x: .7 } })).toEqual({});
        for (const scale of [1, 2]) expect(over({ transform: { scale, rotation: 20 } })).toEqual({});
        expect(over({ transform: { scale: 1.2, x: .55 } })).toEqual(whole);
    });
    test('when it is tall and the film is wide, unless it fills the frame or has a background of its own', () => {
        expect(over({}, TALL)).toEqual({});
        expect(over({ fit: 'cover' }, TALL)).toEqual(whole);
        expect(over({ background: { type: 'blur', color: '#000000', blur: 18, mediaId: '' } }, TALL)).toEqual(whole);
        expect(over({ transform: { rotation: 90, scale: 1.8 } }, TALL)).toEqual(whole);
        expect(over({ transform: { rotation: 90 } })).toEqual({});
    });
    test('when a background of its own fades, is see-through or is still being revealed', () => {
        const background: Clip['background'] = { type: 'solid', color: '#000000', blur: 18, mediaId: '' };
        expect(over({ background }, TALL)).toEqual(whole);
        expect(over({ background, transform: { opacity: .3 } }, TALL)).toEqual({});
        expect(over({ background, keyframes: [{ frame: 0, x: .5, y: .5, scale: 1, rotation: 0, opacity: 0, easing: 'linear' }, { frame: 299, x: .5, y: .5, scale: 1, rotation: 0, opacity: 1, easing: 'linear' }] }, TALL)).toEqual({});
        expect(over({ background, animation: { in: 'fade', out: 'none', duration: 30, offset: 0, span: 300 } }, TALL).v1[0].from).toBeGreaterThanOrEqual(29);
        expect(over({ background, animation: { in: 'wipe-left', out: 'none', duration: 30, offset: 0, span: 300 } }, TALL).v1[0].from).toBeGreaterThanOrEqual(29);
    });
    test('when it is broken up into moving tiles, which leave strips between them', () => {
        expect(over({ effect: { type: 'tiles', intensity: .8 } })).toEqual({});
        expect(over({ effect: { type: 'tiles', intensity: 0 } })).toEqual(whole);
        expect(over({ effect: { type: 'mono', intensity: 1 } })).toEqual(whole);
    });
    test('when it is cropped to another shape', () => {
        expect(over({ crop: { x: .25, y: 0, width: .5, height: 1 } })).toEqual({});
    });
    test('but a clip a few lines short of the film still hides what is behind it', () => {
        expect(over({}, { width: 1280, height: 704 })).toEqual(whole);
        expect(over({}, { width: 1280, height: 640 })).toEqual({});
    });
    test('and a clip whose shape is not known yet is never said to hide anything', () => {
        const timeline = film(clip('v1', 0, 300), clip('v2', 0, 300, 2));
        expect(unseen(timeline, { v1: WIDE })).toEqual({});
        expect(unseen({ ...timeline, media: { v2: timeline.media.v2 } })).toEqual({});
    });
});

describe('a picture that can be seen through hides nothing', () => {
    const over = (extra: Partial<Clip>) => unseen(film(clip('v1', 0, 300), clip('v2', 0, 300, 2, extra)));
    test.each<[string, Partial<Clip>]>([
        ['half clear', { transform: { opacity: .9 } }], ['blended', { blend: 'screen' }], ['cut to a circle', { mask: 'circle' }],
        ['a person cut out', { semanticMask: { version: 1, mediaId: 'v1', category: 'person', sourceFrame: 0 } as Clip['semanticMask'] }],
        ['a colour removed', { smartPicture: { denoise: 0, keyEnabled: true, keyColor: '#00ff00', keyTolerance: .12, keyFeather: .1, despill: .5, light: 0, lightX: .5, lightY: .5, lightRadius: .6 } }],
        ['behind a person', { behindSubject: 'v1' }], ['always moving', { animation: { in: 'none', out: 'none', duration: 15, combo: 'sway' } }],
        ['moved along a path', { keyframes: [{ frame: 0, x: .5, y: .5, scale: 1, rotation: 0, opacity: 1, easing: 'linear' }, { frame: 90, x: .9, y: .5, scale: 1, rotation: 0, opacity: 1, easing: 'linear' }] }],
    ])('%s', (_, extra) => expect(over(extra)).toEqual({}));
    test('one that moves away and comes back: in its first and last frame it fills the picture', () => {
        const path = [.5, .9, .5].map((x, k) => ({ frame: k * 60, x, y: .5, scale: 1, rotation: 0, opacity: 1, easing: 'linear' }));
        const over = (extra: Partial<Clip>) => unseen(film(clip('v1', 0, 300), clip('v2', 0, 121, 2, extra)));
        expect(over({ keyframes: path } as Partial<Clip>)).toEqual({});
        expect(over({ animation: { in: 'none', out: 'none', duration: 30, combo: 'sway' } })).toEqual({});
        expect(over({})).toEqual({ v1: [{ from: 0, to: 121 }] });
    });
    test('a shape drawn in the Editor', () => {
        const timeline = film(clip('v1', 0, 300), clip('v2', 0, 300, 2));
        expect(unseen({ ...timeline, media: { ...timeline.media, v2: { ...timeline.media.v2, kind: 'graphic' } } })).toEqual({});
    });
    test('a see-through clip made on the phone has the size of the film, so a clip like that is never said to hide anything', () => {
        const timeline = film(clip('v1', 0, 300), clip('l-made', 0, 300, 2));
        const sized = (width: number, height: number) => unseen({ ...timeline, media: { ...timeline.media, 'l-made': { ...timeline.media['l-made'], width, height } } });
        expect(sized(1280, 720)).toEqual({});
        expect(sized(1920, 1080)).toEqual({ v1: [{ from: 0, to: 300 }] });
    });
});

test('while the clip in front comes and goes, the one behind it can be seen', () => {
    const fading = (animation: Clip['animation']) => unseen(film(clip('v1', 0, 300), clip('v2', 60, 120, 2, { animation })));
    expect(fading({ in: 'fade', out: 'none', duration: 15 })).toEqual({ v1: [{ from: 75, to: 180 }] });
    expect(fading({ in: 'none', out: 'slide-left', duration: 15 })).toEqual({ v1: [{ from: 60, to: 165 }] });
    expect(fading({ in: 'wipe-left', out: 'wipe-up', duration: 15 })).toEqual({ v1: [{ from: 75, to: 165 }] });
    // A slow camera move enlarges the picture first, so its edges never show.
    expect(fading({ in: 'none', out: 'none', duration: 15, combo: 'camera-left' })).toEqual({ v1: [{ from: 60, to: 180 }] });
});
test('a join in front keeps the clip behind it hidden, unless the join goes through black', () => {
    const joined = (transitionType: string) => unseen(film(clip('v1', 0, 300), clip('v2', 0, 100, 2), clip('v3', 100, 100, 2, { transition: 20, transitionType } as Partial<Clip>)));
    expect(joined('dissolve')).toEqual({ v1: [{ from: 0, to: 200 }] });
    expect(joined('dip-black')).toEqual({ v1: [{ from: 0, to: 100 }, { from: 120, to: 200 }] });
});
test('everything on a row hidden by hand is unseen, and a clip there hides nothing', () => {
    const base = film(clip('v1', 0, 300), clip('v2', 50, 100, 2));
    const title: TextClip = { id: 't1', text: 'Hello', start: 10, len: 40, x: .5, y: .5, size: 6, trackId: 'text-0' };
    const timeline = { ...base, text: [title], tracks: base.tracks.map(track => ({ ...track, hidden: track.id !== 'video-0' })) };
    expect(unseen(timeline)).toEqual({ v2: [{ from: 50, to: 150 }], t1: [{ from: 10, to: 50 }] });
});
test('a project at its clip limit is worked out fast enough to follow every edit', () => {
    const busy = film(...Array.from({ length: 40 }, (_, k) => clip(`v${k + 1}`, k * 200, 430, k % 2 ? 2 : 1, { animation: { in: 'fade', out: 'fade', duration: 15 }, transition: 20 })));
    unseen(busy);
    const from = performance.now(); unseen(busy);
    expect(performance.now() - from).toBeLessThan(200);
});

test('stretches: what is left of some after others are taken away, in order and without seams', () => {
    expect(uncoveredStretches([{ from: 0, to: 10 }, { from: 10, to: 20 }], [])).toEqual([{ from: 0, to: 20 }]);
    expect(uncoveredStretches([{ from: 30, to: 40 }, { from: 0, to: 20 }], [{ from: 5, to: 10 }, { from: 35, to: 90 }])).toEqual([{ from: 0, to: 5 }, { from: 10, to: 20 }, { from: 30, to: 35 }]);
    expect(uncoveredStretches([{ from: 0, to: 20 }], [{ from: 0, to: 20 }])).toEqual([]);
});
