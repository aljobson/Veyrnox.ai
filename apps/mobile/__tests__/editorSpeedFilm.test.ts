import { sequenceTransitionAfter } from '../../../app/veyrnox/_lib/editorSequence.mjs';
import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { SPEED_PRESETS } from '../../../app/veyrnox/_lib/editorSpeed.mjs';
import { speedCurve, speedRate, type SpeedResult } from '../src/lib/editorSpeedEdit';
import { coverAfterSpeed, speedFilm } from '../src/lib/editorSpeedFilm';
import type { Clip, Selection, Timeline } from '../src/lib/nativeEditorModel';
import { LOUD, SILENT, clip, filmOf, locked, own, photo, places, row2, said, silently, take, taken, voice, words, type Film, type Known, type Place } from './fixtures/editorFilms';

/** v1 0-90, v2 90-180 and v3 180-270 on the main row, unless a test lays them out itself. */
const THREE = [clip('v1', [0, 90]), clip('v2', [90, 90]), clip('v3', [180, 90])];
const project = (film: Film = {}) => filmOf({ video: THREE, ...film });
type Edit = (timeline: Timeline, chosen: Selection) => SpeedResult;
const rate = (times: number): Edit => (timeline, chosen) => speedRate(timeline, chosen, times);
const curve = (name: 'smooth' | 'accelerate'): Edit => (timeline, chosen) => speedCurve(timeline, chosen, SPEED_PRESETS[name]);
/** The film with only the clip changed, as the speed edit itself leaves it. */
function plainly(timeline: Timeline, edit: Edit, id = 'v2'): Timeline {
    const result = edit(timeline, { track: 'video', id });
    if (!('timeline' in result)) throw new Error(result.refused);
    return result.timeline;
}
function change(timeline: Timeline, edit: Edit, id = 'v2', { unseen = {}, waveforms = {} }: Known = {}): Timeline {
    const before = JSON.stringify(timeline);
    const next = speedFilm(timeline, plainly(timeline, edit, id), id, { unseen, waveforms, accepts: film => validateSequence(film) === null });
    expect(JSON.stringify(timeline)).toBe(before);
    expect(validateSequence(next)).toBeNull();
    return next;
}
/** Where everything is once the clip plays twice as fast, and once it plays half as fast. */
const both = (film: Film, known?: Known, id = 'v2') => [2, .5].map(times => places(change(project(film), rate(times), id, known)));
const faster = (film: Film, known?: Known, id?: string) => both(film, known, id)[0], slower = (film: Film, known?: Known, id?: string) => both(film, known, id)[1];
/** Everything where it was, with only the clip itself longer or shorter. */
const alone = (film: Film, id = 'v2') => [2, .5].map(times => places(plainly(project(film), rate(times), id)));
const JOINED = [{ v1: [0, 90], v2: [90, 45], v3: [135, 90] }, { v1: [0, 90], v2: [90, 180], v3: [270, 90] }];

describe('what comes later moves with the clip', () => {
    test('so the film stays joined, whichever clip it is', () => {
        expect(both({})).toEqual(JOINED);
        expect(both({}, {}, 'v1')).toEqual([{ v1: [0, 45], v2: [45, 90], v3: [135, 90] }, { v1: [0, 180], v2: [180, 90], v3: [270, 90] }]);
        expect(both({}, {}, 'v3')).toEqual([{ v1: [0, 90], v2: [90, 90], v3: [180, 45] }, { v1: [0, 90], v2: [90, 90], v3: [180, 180] }]);
    });
    test('and the join itself stays', () => {
        const film = project({ video: [THREE[0], THREE[1], { ...THREE[2], transition: 30 }] });
        for (const times of [2, .5]) { const next = change(film, rate(times)); expect(sequenceTransitionAfter(next, next.video[1])).toBe(30); }
    });
    test('with a curve too', () => {
        expect([curve('accelerate'), curve('smooth')].map(edit => places(change(project(), edit)))).toEqual([{ v1: [0, 90], v2: [90, 72], v3: [162, 90] }, { v1: [0, 90], v2: [90, 120], v3: [210, 90] }]);
    });
    test('on every row: pictures, sounds, words and markers. What comes earlier stays', () => {
        const marker = (id: string, frame: number) => ({ id, frame, label: id, color: '#3ee6c4' });
        const film = { video: [...THREE, clip('v4', [20, 50], row2), clip('v5', [200, 30], row2)], audio: [take('a1', [30, 20]), take('a2', [200, 30])], text: [words('t1', [10, 30]), words('t2', [180, 60])] };
        const earlier = { v4: [20, 50], a1: [30, 20], t1: [10, 30] };
        expect(both(film)).toEqual([{ ...JOINED[0], ...earlier, v5: [155, 30], a2: [155, 30], t2: [135, 60] }, { ...JOINED[1], ...earlier, v5: [290, 30], a2: [290, 30], t2: [270, 60] }]);
        const marked = project({ markers: [marker('m1', 40), marker('m2', 120), marker('m3', 200)] });
        expect([2, .5].map(times => change(marked, rate(times)).markers.map(({ frame }) => frame))).toEqual([[40, 105, 155], [40, 150, 290]]);
    });
    test('also when the clips lie on two rows by turns', () => {
        expect(both({ video: [THREE[0], { ...THREE[1], ...row2 }, THREE[2]] })).toEqual(JOINED);
    });
    test('an older gap stays when the clip gets shorter. A longer clip fills it first, as far as nothing lies in it', () => {
        const apart = (start: number) => ({ video: [THREE[0], THREE[1], clip('v3', [start, 90])] });
        expect(both(apart(240))).toEqual([{ ...JOINED[0], v3: [195, 90] }, { ...JOINED[1], v3: [270, 90] }]);
        expect(slower(apart(300))).toEqual({ ...JOINED[1], v3: [300, 90] });
        expect(both({ ...apart(240), text: [words('t1', [190, 40])] })).toEqual([{ ...JOINED[0], v3: [195, 90], t1: [145, 40] }, { ...JOINED[1], v3: [320, 90], t1: [270, 40] }]);
    });
    test('unless the project could not be saved like that: then only the clip changes', () => {
        for (const times of [2, .5]) { const film = project(), changed = plainly(film, rate(times)); expect(speedFilm(film, changed, 'v2', { unseen: {}, waveforms: {}, accepts: () => false })).toEqual(changed); }
        const long = { video: [THREE[0], THREE[1], clip('v3', [180, 17780], { mediaId: 'photo3' })] };
        expect(slower(long)).toEqual(alone(long)[1]);
    });
    test('a clip on a hidden row changes nothing else', () => {
        const film = { video: [...THREE, clip('v4', [300, 60], row2), clip('v5', [360, 60], row2)], tracks: { 'video-1': { hidden: true } } };
        expect(both(film, {}, 'v4')).toEqual(alone(film, 'v4'));
    });
});

describe('music under the film', () => {
    test('gets shorter and longer with it, so it still stops with the same picture', () => {
        expect(both({ audio: [clip('a1', [0, 270])] })).toEqual([{ ...JOINED[0], a1: [0, 225] }, { ...JOINED[1], a1: [0, 360] }]);
        expect(both({ audio: [clip('a1', [0, 180])] })).toEqual([{ ...JOINED[0], a1: [0, 135] }, { ...JOINED[1], a1: [0, 270] }]);
        expect(both({ audio: [clip('a1', [0, 270])] }, {}, 'v3')).toMatchObject([{ v3: [180, 45], a1: [0, 225] }, { v3: [180, 180], a1: [0, 360] }]);
    });
    test('as far as its file goes', () => {
        expect(both({ audio: [clip('a1', [0, 270], { mediaId: 'take300' })] })).toEqual([{ ...JOINED[0], a1: [0, 225] }, { ...JOINED[1], a1: [0, 300] }]);
    });
    test('of one clip does so too, with the logo over it', () => {
        const video = [clip('v1', [0, 90]), clip('v4', [0, 90], { ...row2, ...photo })], audio = [clip('a1', [0, 90])];
        for (const film of [{ video: video.slice(0, 1), audio }, { video, audio }]) for (const next of both(film, {}, 'v1')) expect(new Set(Object.values(next).map(String)).size).toBe(1);
        expect(both({ video, audio }, {}, 'v1')).toMatchObject([{ v1: [0, 45] }, { v1: [0, 180] }]);
    });
    test('one song gives way to the next, which begins with the picture that it began with', () => {
        expect(both({ audio: [clip('a1', [0, 180]), clip('a2', [180, 90], { mediaId: 'song2' })] })).toEqual([{ ...JOINED[0], a1: [0, 135], a2: [135, 90] }, { ...JOINED[1], a1: [0, 270], a2: [270, 90] }]);
    });
    test('one song in two pieces, or played twice, plays on without a break', () => {
        expect(slower({ audio: [clip('a1', [0, 200]), clip('a2', [200, 70], { in: 200 })] })).toEqual({ ...JOINED[1], a1: [0, 200], a2: [200, 160] });
        expect(slower({ audio: [own('a1', 0, 'bright-pluck'), { ...own('a2', 240, 'bright-pluck'), len: 30 }] })).toEqual({ ...JOINED[1], a1: [0, 240], a2: [240, 120] });
    });
    test('a sound that plays to its own end stays whole. The film makes room under it but never closes', () => {
        const film = { audio: [take('a1', [0, 270])] };
        expect(both(film)).toEqual([alone(film)[0], { ...JOINED[1], a1: [0, 270] }]);
    });
    test('and nowhere but under that clip does so too. A sound that plays to its own end there may be a line, so that keeps its time', () => {
        expect(both({ audio: [clip('a1', [90, 90])] })).toEqual([{ ...JOINED[0], a1: [90, 45] }, { ...JOINED[1], a1: [90, 180] }]);
        const film = { audio: [take('a1', [90, 90])] };
        expect(both(film)).toEqual([alone(film)[0], { ...JOINED[1], a1: [90, 90] }]);
    });
});

describe('a voice stays whole and keeps its time', () => {
    test('put on the clip: the film closes up behind it', () => {
        for (const line of [voice('a1', [100, 70]), take('a1', [100, 70])]) expect(both({ audio: [line] })).toEqual([{ ...JOINED[0], v3: [170, 90], a1: [100, 70] }, { ...JOINED[1], a1: [100, 70] }]);
    });
    test('recorded over the whole film: that makes room under it but never closes', () => {
        const film = { audio: [voice('a1', [0, 270])] };
        expect(both(film)).toEqual([alone(film)[0], { ...JOINED[1], a1: [0, 270] }]);
    });
    test('that runs across the cut', () => {
        expect(both({ audio: [voice('a1', [150, 100])] })).toEqual([{ ...JOINED[0], v3: [165, 90], a1: [135, 100] }, { ...JOINED[1], a1: [150, 100] }]);
    });
    test('and one for each clip goes with its clip', () => {
        expect(both({ audio: [voice('a1', [5, 80]), voice('a2', [95, 80]), voice('a3', [185, 80])] })).toEqual([{ ...JOINED[0], v3: [175, 90], a1: [5, 80], a2: [95, 80], a3: [180, 80] }, { ...JOINED[1], a1: [5, 80], a2: [95, 80], a3: [275, 80] }]);
    });
    test('in two pieces is never pulled apart in the middle of a picture, only where the clip ended', () => {
        const pieces = (cut: number) => ({ audio: [voice('a1', [0, cut]), { ...voice('a2', [cut, 270 - cut]), in: cut }] });
        expect(slower(pieces(200))).toEqual({ ...JOINED[1], a1: [0, 200], a2: [200, 70] });
        expect(slower(pieces(180))).toEqual({ ...JOINED[1], a1: [0, 180], a2: [270, 90] });
    });
});

describe('captions and titles', () => {
    const two = words('t1', [100, 30], { caption: true, text: 'two words', words: [{ text: 'two', start: 0, len: 12 }, { text: 'words', start: 14, len: 16 }], wordsEstimated: false });
    test('of what the clip itself says keep to it, word by word', () => {
        const film = project({ text: [two, said('t2', [200, 30])] }), heard = (times: number) => change(film, rate(times), 'v2', LOUD).text.map(({ start, len, words: timed }) => [start, len, ...timed!.flatMap(word => [word.start, word.len])]);
        expect(heard(2)).toEqual([[95, 15, 0, 6, 7, 8], [155, 30, 0, 30]]);
        expect(heard(.5)).toEqual([[110, 60, 0, 24, 28, 32], [290, 30, 0, 30]]);
    });
    test('of what a recording says keep to the recording', () => {
        const film = { audio: [voice('a1', [95, 80]), voice('a2', [185, 80])], text: [two, said('t2', [190, 30])] };
        expect(both(film, SILENT)).toEqual([{ ...JOINED[0], v3: [175, 90], a1: [95, 80], a2: [180, 80], t1: [100, 30], t2: [185, 30] }, { ...JOINED[1], a1: [95, 80], a2: [275, 80], t1: [100, 30], t2: [280, 30] }]);
    });
    test('that run across a cut stay on the same pictures', () => {
        expect(both({ text: [words('t1', [150, 60]), words('t2', [0, 270]), words('t3', [60, 60])] })).toEqual([{ ...JOINED[0], t1: [120, 45], t2: [0, 225], t3: [60, 45] }, { ...JOINED[1], t1: [210, 90], t2: [0, 360], t3: [60, 90] }]);
    });
    test('still leave at their end, and a picture over the clip moves as it did', () => {
        const title = words('t1', [100, 60], { animation: { in: 'none', out: 'fade', duration: 10, offset: 0, span: 60 } }), key = (frame: number, x: number) => ({ frame, x, y: .5, scale: 1, rotation: 0, opacity: 1, easing: 'linear' });
        const next = change(project({ video: [...THREE, clip('v4', [100, 60], { ...row2, ...photo, keyframes: [key(0, .2), key(50, .8)] })], text: [title] }), rate(.5));
        expect(next.text[0]).toMatchObject({ start: 110, len: 120, animation: { out: 'fade', duration: 10, span: 120 } });
        expect(next.video[3]).toMatchObject({ start: 110, len: 120, keyframes: [{ frame: 0, x: .2 }, { frame: 100, x: .8 }] });
    });
    test('of many short words still have each of them when the clip is over in a moment', () => {
        const spoken = Array.from({ length: 12 }, (_, k) => ({ text: `w${k}`, start: k * 5, len: 4 }));
        const next = change(project({ text: [words('t1', [100, 60], { caption: true, text: spoken.map(({ text }) => text).join(' '), words: spoken, wordsEstimated: false })] }), rate(8), 'v2', LOUD);
        expect(next.text[0].words).toHaveLength(12);
        expect(places(next)).toMatchObject({ v2: [90, 11], v3: [101, 90] });
    });
});

describe('a locked row cannot follow', () => {
    test('so with anything on it after the clip, only the clip changes', () => {
        const rows = { video: [...THREE, clip('v4', [0, 270], { ...row2, ...photo })], audio: [clip('a1', [0, 270])], text: [words('t1', [200, 30])] };
        for (const row of ['video-1', 'audio-0', 'text-0']) { const film = { ...rows, tracks: { [row]: locked } }; expect(both(film)).toEqual(alone(film)); }
    });
    test('but one that ends before the clip does may stay as it is', () => {
        expect(both({ audio: [clip('a1', [0, 90])], text: [words('t1', [100, 30])], tracks: { 'audio-0': locked, 'text-0': locked } })).toEqual(JOINED.map(film => ({ ...film, a1: [0, 90], t1: [100, 30] })));
    });
});

describe('a second video row', () => {
    const over = (place: Place, extra: Partial<Clip> = {}) => ({ video: [...THREE, clip('v4', place, { ...row2, ...extra })] });
    test('a clip over the next one goes with it. One that began on this clip stays whole where it is', () => {
        expect(both(over([200, 30]))).toEqual([{ ...JOINED[0], v4: [155, 30] }, { ...JOINED[1], v4: [290, 30] }]);
        expect(both(over([150, 60]))).toEqual([{ ...JOINED[0], v3: [165, 90], v4: [135, 60] }, { ...JOINED[1], v4: [150, 60] }]);
        // It begins a moment before the next clip and lies mostly on that.
        expect(both(over([172, 60]))).toEqual([{ ...JOINED[0], v3: [143, 90], v4: [135, 60] }, { ...JOINED[1], v4: [262, 60] }]);
    });
    test('a still picture stays on the same pictures, such as a logo or a sticker', () => {
        expect(both(over([0, 270], photo))).toEqual([{ ...JOINED[0], v4: [0, 225] }, { ...JOINED[1], v4: [0, 360] }]);
        expect(both(over([100, 60], photo))).toEqual([{ ...JOINED[0], v4: [95, 30] }, { ...JOINED[1], v4: [110, 120] }]);
        expect(both(over([150, 60], photo))).toEqual([{ ...JOINED[0], v4: [120, 45] }, { ...JOINED[1], v4: [210, 90] }]);
    });
    test('a clip that lies over another one leaves the film alone', () => {
        for (const place of [[100, 60], [120, 60], [150, 60]] as Place[]) expect(both(over(place), {}, 'v4')).toEqual(alone(over(place), 'v4'));
    });
    test('but it does not cover the next one on its own row', () => {
        const talk = (len: number, ...inserts: Place[]) => ({ video: [clip('v1', [0, len]), ...inserts.map((place, k) => clip(`v${k + 2}`, place, row2))] });
        expect(slower(talk(400, [90, 90], [180, 90]))).toEqual({ v1: [0, 400], v2: [90, 180], v3: [270, 90] });
        expect(slower(talk(500, [90, 90], [180, 90], [280, 50], [450, 30]))).toEqual({ v1: [0, 500], v2: [90, 180], v3: [270, 90], v4: [360, 50], v5: [450, 30] });
        // That one would outlast the clip that it lies over.
        for (const film of [talk(300, [90, 90], [180, 90]), talk(400, [90, 90], [300, 90])]) expect(slower(film)).toEqual(alone(film)[1]);
        expect(faster(talk(400, [90, 90], [180, 90]))).toEqual(alone(talk(400, [90, 90], [180, 90]))[0]);
    });
    test('a still picture behind the clips gets longer with them', () => {
        const film = { video: [clip('v1', [0, 270], { mediaId: 'photo1' }), clip('v2', [90, 90], row2), clip('v3', [180, 90], row2)] };
        expect(both(film)).toEqual([alone(film)[0], { v1: [0, 360], v2: [90, 180], v3: [270, 90] }]);
    });
});

describe('sound that was taken out of a clip', () => {
    const [v1, v2, v3] = silently(THREE);
    test('stays as it is when that clip changes: the film makes room, but does not close while it still plays', () => {
        const film = { video: [v1, v2, v3], audio: [taken('a2', v2)] };
        expect(both(film)).toEqual([alone(film)[0], { ...JOINED[1], a2: [90, 90] }]);
    });
    test('goes with any other clip, also when it begins well before that', () => {
        expect(both({ video: [v1, v2, v3], audio: [taken('a3', v3)] })).toEqual([{ ...JOINED[0], a3: [135, 90] }, { ...JOINED[1], a3: [270, 90] }]);
        expect(both({ video: [v1, v2, { ...v3, in: 100 }], audio: [clip('a3', [160, 110], { mediaId: 'film3', in: 80 })] })).toEqual([{ ...JOINED[0], v3: [155, 90], a3: [135, 110] }, { ...JOINED[1], a3: [250, 110] }]);
    });
    test('and plays on under a cutaway keeps both of its pictures in step: only the cutaway changes', () => {
        const film = { video: [v1, v2, { ...v3, mediaId: 'film1', in: 180 }], audio: [clip('a1', [0, 270], { mediaId: 'film1' })] };
        expect(both(film)).toEqual(alone(film));
    });
});

test('an effect stays on its cut, or on the same picture of the clip', () => {
    const film = (...audio: Clip[]) => ({ audio });
    expect(both(film(own('a1', 75, 'soft-impact'), own('a2', 170, 'gentle-notice'), own('a3', 120, 'tap-click')))).toEqual([{ ...JOINED[0], a1: [75, 30], a2: [125, 30], a3: [105, 6] }, { ...JOINED[1], a1: [75, 30], a2: [260, 30], a3: [150, 6] }]);
    expect(both(film(own('a1', 150, 'soft-impact')))).toEqual([{ ...JOINED[0], a1: [105, 30] }, { ...JOINED[1], a1: [240, 30] }]);
});

test('the cover of the project stays the picture that it was', () => {
    const film = project(), at = (frame: number) => [2, .5].map(times => coverAfterSpeed({ frame, text: 'Hello' }, film, change(film, rate(times)), 'v2'));
    expect([40, 120, 200].map(at)).toEqual([[40, 40], [105, 150], [155, 290]].map(frames => frames.map(frame => ({ frame, text: 'Hello' }))));
});
