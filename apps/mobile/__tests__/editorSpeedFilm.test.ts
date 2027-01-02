import { parameterKeyframe } from '../../../app/veyrnox/_lib/editorAnimation.mjs';
import { sequenceTransitionAfter } from '../../../app/veyrnox/_lib/editorSequence.mjs';
import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { SPEED_PRESETS } from '../../../app/veyrnox/_lib/editorSpeed.mjs';
import { speedCurve, speedRate, type SpeedResult } from '../src/lib/editorSpeedEdit';
import { coverAfterSpeed, speedFilm } from '../src/lib/editorSpeedFilm';
import type { Clip, Selection, Timeline } from '../src/lib/nativeEditorModel';
import { LOUD, SILENT, clip, filmOf, locked, mask, own, photo, places, row2, said, silently, take, taken, voice, words, type Film, type Known, type Place } from './fixtures/editorFilms';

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
    test('what is hidden for now moves with the rest, and is as long as it was', () => {
        const words1 = [words('t1', [190, 40])], later = { video: [THREE[0], THREE[1], clip('v3', [240, 90])], text: words1 };
        expect(slower({ ...later, tracks: { 'text-0': { hidden: true } } })).toEqual(slower(later));
        expect(slower({ video: THREE.slice(0, 2), text: words1, tracks: { 'text-0': { hidden: true } } })).toMatchObject({ v2: [90, 180], t1: [270, 40] });
        const behind = [clip('v1', [0, 200], { mediaId: 'photo1' }), clip('v3', [200, 90])];
        expect(slower({ video: [...behind, clip('v2', [90, 90], row2)], tracks: { 'video-0': { hidden: true } } })).toEqual({ v1: [0, 270], v2: [90, 180], v3: [270, 90] });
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
    test('gives way to the next song where it did, also when that one keeps its time', () => {
        expect(slower({ audio: [clip('a1', [0, 200]), clip('a2', [200, 70])] })).toEqual({ ...JOINED[1], a1: [0, 200], a2: [200, 160] });
        expect(slower({ audio: [clip('a1', [0, 200]), clip('a2', [160, 110], { mediaId: 'song2', trackId: 'audio-1' })], tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 200], a2: [160, 200] });
        // The second piece of the other song keeps its time, so the first song may play on only until then.
        const pieces = [clip('a2', [90, 120], { mediaId: 'song2', trackId: 'audio-1' }), clip('a3', [210, 60], { mediaId: 'song2', in: 120, trackId: 'audio-1' })];
        expect(slower({ audio: [clip('a1', [0, 190]), ...pieces], tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 210], a2: [90, 120], a3: [210, 150] });
        // So does the same file again, also one that is so short that it may be a voice.
        const again = [clip('a1', [0, 180], { mediaId: 'take300' }), clip('a2', [160, 160], { mediaId: 'take300', trackId: 'audio-1' })];
        expect(slower({ audio: again, tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 180], a2: [160, 160] });
    });
    test('does not run on over a sound that begins where it stopped, and is not stopped by a song that ends before it does', () => {
        const line = [clip('a2', [100, 80], { mediaId: 'take160', trackId: 'audio-1' }), clip('a3', [180, 80], { mediaId: 'take160', in: 80, trackId: 'audio-1' })];
        expect(slower({ audio: [clip('a1', [0, 180]), ...line], tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 180], a2: [100, 80], a3: [180, 80] });
        expect(slower({ audio: [clip('a1', [0, 180]), clip('a2', [100, 60], { mediaId: 'song2', trackId: 'audio-1' })], tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 270], a2: [100, 60] });
    });
    test('plays on with the film under a voice that it lies under', () => {
        for (const line of [voice('a2', [150, 130]), take('a2', [150, 130])]) expect(slower({ audio: [clip('a1', [0, 270]), line] })).toEqual({ ...JOINED[1], a1: [0, 360], a2: [150, 130] });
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
    test('may run on under the next clip for less than half a second, so no flash of black is left', () => {
        for (const line of [voice('a1', [100, 40]), take('a1', [100, 40])]) expect(faster({ audio: [line] })).toEqual({ ...JOINED[0], a1: [100, 40] });
        const [v1, v2, v3] = silently(THREE), little = (film: Film) => places(change(project(film), rate(1.1)));
        expect(little({ video: [v1, v2, v3], audio: [taken('a2', v2), taken('a3', v3)] })).toEqual({ v1: [0, 90], v2: [90, 81], v3: [171, 90], a2: [90, 90], a3: [171, 90] });
        expect(little({ audio: [voice('a1', [0, 270])] })).toEqual({ v1: [0, 90], v2: [90, 81], v3: [180, 90], a1: [0, 270] });
        // Another sound that follows has no room for that. Then the film closes up behind the first one.
        expect(faster({ audio: [take('a1', [90, 50]), take('a2', [180, 60])] })).toEqual({ ...JOINED[0], v3: [140, 90], a1: [90, 50], a2: [140, 60] });
    });
    test('that begins earlier keeps the film open as far as it goes, unless that is less than half a second', () => {
        expect(faster({ audio: [voice('a1', [30, 120])] })).toEqual({ ...JOINED[0], v3: [150, 90], a1: [30, 120] });
        expect(faster({ audio: [voice('a1', [30, 119])] })).toEqual({ ...JOINED[0], a1: [30, 119] });
    });
    test('also at the start of the film, where it would lose its first words', () => {
        const film = project({ audio: [voice('a1', [77, 60])] });
        expect(places(change(film, rate(8), 'v1'))).toEqual(places(plainly(film, rate(8), 'v1')));
    });
    test('recorded over the whole film: that makes room under it but never closes', () => {
        const film = { audio: [voice('a1', [0, 270])] };
        expect(both(film)).toEqual([alone(film)[0], { ...JOINED[1], a1: [0, 270] }]);
    });
    test('that runs across the cut', () => {
        expect(both({ audio: [voice('a1', [150, 100])] })).toEqual([{ ...JOINED[0], v3: [165, 90], a1: [135, 100] }, { ...JOINED[1], a1: [150, 100] }]);
    });
    test('that begins just before the cut goes with the next clip, unless most of it is heard before that', () => {
        expect(slower({ audio: [voice('a1', [170, 90])] })).toEqual({ ...JOINED[1], a1: [260, 90] });
        expect(slower({ audio: [take('a1', [168, 14])] })).toEqual({ ...JOINED[1], a1: [168, 14] });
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
    test('of a clip that plays backwards do so too', () => {
        const film = project({ video: [THREE[0], { ...THREE[1], in: 89, reverse: true }, THREE[2]], text: [said('t1', [100, 30])] });
        expect([2, .5].map(times => places(change(film, rate(times), 'v2', LOUD)).t1)).toEqual([[95, 15], [111, 60]]);
    });
    test('of what a recording says keep to the recording', () => {
        const film = { audio: [voice('a1', [95, 80]), voice('a2', [185, 80])], text: [two, said('t2', [190, 30])] };
        expect(both(film, SILENT)).toEqual([{ ...JOINED[0], v3: [175, 90], a1: [95, 80], a2: [180, 80], t1: [100, 30], t2: [185, 30] }, { ...JOINED[1], a1: [95, 80], a2: [275, 80], t1: [100, 30], t2: [280, 30] }]);
    });
    test('that run across a cut stay on the same pictures', () => {
        expect(both({ text: [words('t1', [150, 60]), words('t2', [0, 270]), words('t3', [60, 60])] })).toEqual([{ ...JOINED[0], t1: [120, 45], t2: [0, 225], t3: [60, 45] }, { ...JOINED[1], t1: [210, 90], t2: [0, 360], t3: [60, 90] }]);
    });
    test('and a picture in front do not get longer to fill a gap that stays behind a faster clip', () => {
        const across = (len: number) => ({ video: [...THREE, clip('v4', [150, 60], { ...row2, ...photo })], audio: [voice('a1', [100, len])], text: [words('t1', [150, 60])] });
        expect(faster(across(80))).toEqual(alone(across(80))[0]);
        expect(faster(across(60))).toEqual({ v1: [0, 90], v2: [90, 45], v3: [160, 90], v4: [150, 40], a1: [100, 60], t1: [150, 40] });
        expect(faster(across(50))).toEqual({ v1: [0, 90], v2: [90, 45], v3: [150, 90], v4: [120, 60], a1: [100, 50], t1: [120, 60] });
        expect(faster(across(40))).toEqual({ ...JOINED[0], v4: [120, 45], a1: [100, 40], t1: [120, 45] });
    });
    test('go with the clip also where a voice keeps the whole gap behind it open', () => {
        expect(faster({ audio: [voice('a1', [100, 80])], text: [words('t1', [100, 30]), words('t2', [150, 30])] })).toEqual({ v1: [0, 90], v2: [90, 45], v3: [180, 90], a1: [100, 80], t1: [95, 15], t2: [120, 15] });
    });
    test('keep to the same frame when the numbers do not come out even', () => {
        const film = { video: [THREE[0], { ...THREE[1], len: 81, rate: 1.1 }, clip('v3', [171, 90])], text: [words('t1', [140, 20])] };
        expect(places(change(project(film), rate(1)))).toMatchObject({ t1: [145, 22] });
    });
    test('still leave at their end, and a picture over the clip moves as it did', () => {
        const title = words('t1', [100, 60], { animation: { in: 'none', out: 'fade', duration: 10, offset: 0, span: 60 } }), key = (frame: number, x: number) => ({ frame, x, y: .5, scale: 1, rotation: 0, opacity: 1, easing: 'linear' });
        const next = change(project({ video: [...THREE, clip('v4', [100, 60], { ...row2, ...photo, keyframes: [key(0, .2), key(50, .8)] })], text: [title] }), rate(.5));
        expect(next.text[0]).toMatchObject({ start: 110, len: 120, animation: { out: 'fade', duration: 10, span: 120 } });
        expect(next.video[3]).toMatchObject({ start: 110, len: 120, keyframes: [{ frame: 0, x: .2 }, { frame: 100, x: .8 }] });
        // Points of a movement that would come to the same frame of a very fast clip keep one each.
        const quick = change(project({ video: [...THREE, clip('v4', [100, 60], { ...row2, ...photo, keyframes: [key(0, .2), key(2, .4), key(4, .6), key(59, .8)] })] }), rate(8));
        expect([quick.video[3].len, quick.video[3].keyframes!.map(({ frame }) => frame)]).toEqual([7, [0, 1, 2, 7]]);
        // So does a mask that moves, and a title whose way out was made for a shorter time.
        const masks = [0, 40].map(frame => ({ frame, x: .5, y: .5, width: .5 + frame / 100, height: .5, rotation: 0, feather: 0, easing: 'linear' })), looks = [0, 40].map(frame => parameterKeyframe(THREE[0], frame));
        const early = { ...title, animation: { ...title.animation!, span: 20 } };
        const moving = change(project({ video: [...THREE, clip('v4', [100, 60], { ...row2, ...photo, mask: 'circle', maskKeyframes: masks, parameterKeyframes: looks })], text: [early] }), rate(4));
        expect([moving.video[3].len, ...[moving.video[3].maskKeyframes, moving.video[3].parameterKeyframes].map(points => points!.map(({ frame }) => frame)), moving.text[0].animation!.span]).toEqual([15, [0, 10], [0, 10], 1]);
    });
    test('of many short words still have each of them when the clip is over in a moment', () => {
        const spoken = Array.from({ length: 12 }, (_, k) => ({ text: `w${k}`, start: k * 5, len: 4 }));
        const next = change(project({ text: [words('t1', [100, 60], { caption: true, text: spoken.map(({ text }) => text).join(' '), words: spoken, wordsEstimated: false })] }), rate(8), 'v2', LOUD);
        expect(next.text[0].words).toHaveLength(12);
        expect(places(next)).toMatchObject({ v2: [90, 11], v3: [101, 90] });
    });
    test('in the last frames of a very fast clip do not reach the next ones', () => {
        expect(places(change(project({ text: [words('t1', [175, 5]), words('t2', [180, 30])] }), rate(8)))).toMatchObject({ v2: [90, 11], t1: [100, 1], t2: [101, 30] });
        expect(places(change(project({ text: [words('t1', [100, 2])] }), rate(8)))).toMatchObject({ t1: [92, 1] });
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
    test('a clip over the next one goes with it, and so does one that lies across the cut. One that lies on this clip stays', () => {
        expect(both(over([200, 30]))).toEqual([{ ...JOINED[0], v4: [155, 30] }, { ...JOINED[1], v4: [290, 30] }]);
        expect(both(over([150, 60]))).toEqual([{ ...JOINED[0], v3: [165, 90], v4: [135, 60] }, { ...JOINED[1], v4: [240, 60] }]);
        expect(slower(over([100, 60]))).toEqual({ ...JOINED[1], v4: [100, 60] });
        // It begins a moment before the next clip and lies mostly on that.
        expect(both(over([172, 60]))).toEqual([{ ...JOINED[0], v3: [143, 90], v4: [135, 60] }, { ...JOINED[1], v4: [262, 60] }]);
    });
    test('the next clip may begin there before this one ends, and what lies on it goes with it', () => {
        const film = { video: [clip('v1', [0, 90]), clip('v2', [70, 60], row2), clip('v3', [140, 90])], audio: [own('a1', 100, 'tap-click')], text: [words('t1', [100, 30])] };
        expect(slower(film, {}, 'v1')).toEqual({ v1: [0, 180], v2: [160, 60], v3: [230, 90], a1: [190, 6], t1: [190, 30] });
    });
    test('a clip there that began first and hides a gap keeps hiding it, so only the clip changes', () => {
        const film = { video: [...THREE.slice(0, 2), clip('v3', [240, 90]), clip('v4', [60, 180], row2)], text: [words('t1', [200, 30])] };
        expect(slower(film)).toEqual(alone(film)[1]);
    });
    test('a still picture stays on the same pictures, such as a logo or a sticker', () => {
        expect(both(over([0, 270], photo))).toEqual([{ ...JOINED[0], v4: [0, 225] }, { ...JOINED[1], v4: [0, 360] }]);
        expect(both(over([100, 60], photo))).toEqual([{ ...JOINED[0], v4: [95, 30] }, { ...JOINED[1], v4: [110, 120] }]);
        expect(both(over([150, 60], photo))).toEqual([{ ...JOINED[0], v4: [120, 45] }, { ...JOINED[1], v4: [210, 90] }]);
        // Beside a clip that stays whole it is one of several pictures, and stays as that one does.
        const beside = (place: Place, trackId: string) => ({ video: [...over([100, 60]).video, clip('v5', place, { ...photo, trackId })], tracks: { 'video-2': {} } });
        for (const row of ['video-1', 'video-2']) {
            expect(both(beside([160, 20], row))).toEqual([alone(beside([160, 20], row))[0], { ...JOINED[1], v4: [100, 60], v5: [160, 20] }]);
            expect(both(beside([160, 50], row))).toEqual([{ ...JOINED[0], v3: [160, 90], v4: [100, 60], v5: [160, 30] }, { ...JOINED[1], v4: [100, 60], v5: [250, 50] }]);
        }
        expect(both(beside([0, 270], 'video-2'))).toMatchObject([{ v3: [160, 90], v5: [0, 250] }, { v3: [270, 90], v5: [0, 360] }]);
        // Two of them keep the same time as well, also where one lies under that clip.
        const two = { ...beside([90, 20], 'video-1'), tracks: { 'video-2': {}, 'video-3': {} } }, under = clip('v6', [120, 20], { ...photo, trackId: 'video-2' });
        expect(places(change(project({ ...two, video: [...THREE, clip('v4', [115, 65], { trackId: 'video-3' }), two.video[4], under] }), rate(.5)))).toMatchObject({ v4: [115, 65], v5: [90, 20], v6: [120, 20] });
        // So does one beside a clip, or another picture, that was put over this one on its own row.
        for (const extra of [{}, photo]) expect(faster({ video: [...THREE, clip('v4', [90, 30], extra), clip('v5', [130, 20], { ...photo, ...row2 })] })).toEqual({ v1: [0, 90], v2: [90, 45], v3: [150, 90], v4: [90, 30], v5: [130, 20] });
        // One that was cut out is made for its own length.
        expect(both(over([100, 60], { ...photo, semanticMask: mask }))).toEqual(both(over([100, 60])));
    });
    test('a clip that lies over another one leaves the film alone', () => {
        for (const place of [[100, 60], [120, 60], [150, 60]] as Place[]) { const film = { ...over(place), text: [said('t1', [125, 30])] }; expect(both(film, LOUD, 'v4')).toEqual(alone(film, 'v4')); }
    });
    test('unless it hides how that one ends: then it is the one before the next', () => {
        expect(both(over([120, 60]), { unseen: { v2: [{ from: 120, to: 180 }] } }, 'v4')[1]).toEqual({ v1: [0, 90], v2: [90, 90], v3: [240, 90], v4: [120, 120] });
    });
    test('but it does not cover the next one on its own row', () => {
        const talk = (len: number, ...inserts: Place[]) => ({ video: [clip('v1', [0, len]), ...inserts.map((place, k) => clip(`v${k + 2}`, place, row2))] });
        expect(slower(talk(400, [90, 90], [180, 90]))).toEqual({ v1: [0, 400], v2: [90, 180], v3: [270, 90] });
        expect(slower(talk(500, [90, 90], [180, 90], [280, 50], [450, 30]))).toEqual({ v1: [0, 500], v2: [90, 180], v3: [270, 90], v4: [360, 50], v5: [450, 30] });
        expect(slower(talk(500, [90, 90], [280, 50], [180, 90]))).toEqual({ v1: [0, 500], v2: [90, 180], v3: [360, 50], v4: [270, 90] });
        const two = talk(180, [90, 60], [150, 60]);
        expect(slower({ video: [...two.video, clip('v4', [180, 300])] })).toEqual({ v1: [0, 180], v2: [90, 120], v3: [210, 60], v4: [180, 300] });
        // That one would outlast the clip that it lies over.
        for (const film of [talk(300, [90, 90], [180, 90]), talk(400, [90, 90], [300, 90])]) expect(slower(film)).toEqual(alone(film)[1]);
        expect(faster(talk(400, [90, 90], [180, 90]))).toEqual(alone(talk(400, [90, 90], [180, 90]))[0]);
        // Nor may one in front come to hide it, or hide more of it.
        const behind = (place: Place) => { const film = talk(500, [90, 60], [150, 60]); return { video: [...film.video, clip('v4', place, { trackId: 'video-2' })], tracks: { 'video-2': {} } }; };
        for (const place of [[230, 30], [200, 60]] as Place[]) expect(slower(behind(place))).toEqual(alone(behind(place))[1]);
        for (const place of [[100, 30], [155, 30]] as Place[]) expect(slower(behind(place))).toEqual({ v1: [0, 500], v2: [90, 120], v3: [210, 60], v4: place });
    });
    test('words on it go with it only where nothing plays behind it, and an effect stays on its end', () => {
        const film = (...next: Clip[]) => ({ video: [clip('v0', [0, 90]), clip('v1', [200, 400]), clip('v2', [90, 180], row2), ...next], audio: [own('a1', 262, 'soft-impact')], text: [words('t1', [110, 40]), words('t2', [210, 40])] });
        const rest = { v0: [0, 90], v1: [200, 400], t2: [210, 40] };
        expect(both(film())).toEqual([{ v0: [0, 90], v1: [180, 400], v2: [90, 90], a1: [172, 30], t1: [100, 20], t2: [190, 40] }, { ...rest, v2: [90, 360], a1: [442, 30], t1: [130, 80] }]);
        expect(slower(film(clip('v3', [270, 60], row2)))).toEqual({ ...rest, v2: [90, 360], v3: [450, 60], a1: [442, 30], t1: [130, 80] });
    });
    test('the next one there takes its own sound along', () => {
        const [, v2, v3] = silently(THREE).map(picture => ({ ...picture, ...row2 })), cutaways = (more: Film = {}) => ({ video: [clip('v1', [0, 400]), v2, v3], audio: [taken('a3', v3)], ...more });
        expect(slower(cutaways())).toEqual({ v1: [0, 400], v2: [90, 180], v3: [270, 90], a3: [270, 90] });
        // Not when that sound is locked, or belongs to another picture too, or when the cutaway would come over another clip.
        const held = [cutaways({ tracks: { 'audio-0': locked } }), cutaways({ video: [clip('v1', [0, 400]), v2, v3, { ...v3, id: 'v4', start: 300, in: 120 }], audio: [clip('a3', [180, 210], { mediaId: 'film3' })] }),
            cutaways({ video: [clip('v1', [0, 300]), v2, v3, clip('v4', [300, 100])] })];
        for (const film of held) expect(slower(film)).toEqual(alone(film)[1]);
    });
    test('a still picture behind the clips gets longer with them, and words on a clip there belong to the clip', () => {
        const film = { video: [clip('v1', [0, 270], { mediaId: 'photo1' }), clip('v2', [90, 90], row2), clip('v3', [180, 90], row2)], text: [words('t1', [100, 30])] };
        expect(both(film)).toEqual([{ ...alone(film)[0], t1: [95, 15] }, { v1: [0, 360], v2: [90, 180], v3: [270, 90], t1: [110, 60] }]);
        const key = (frame: number) => ({ frame, x: .5, y: .5, scale: 1 + frame / 1000, rotation: 0, opacity: 1, easing: 'linear' }), [photo1, ...rest] = film.video;
        expect(change(project({ video: [{ ...photo1, keyframes: [0, 45, 269].map(key) }, ...rest] }), rate(.5)).video[0].keyframes!.map(({ frame }) => frame)).toEqual([0, 45, 359]);
        // One on a locked row cannot, so the clip only pushes the next one in front of it along.
        const held = { video: [clip('v1', [0, 600], { mediaId: 'photo1' }), clip('v2', [90, 180], row2), clip('v3', [270, 60], row2)], text: [words('t1', [200, 100])], tracks: { 'video-0': locked } };
        expect(slower(held)).toEqual({ v1: [0, 600], v2: [90, 360], v3: [450, 60], t1: [310, 140] });
    });
    test('words that begin while the clip behind still plays belong to that one, unless it ends a moment later', () => {
        const film = (start: number) => ({ video: [clip('v1', [0, 120]), clip('v2', [90, 90], row2), clip('v3', [180, 90])], text: [words('t1', [start, 40])] }), rest = JOINED.map(places => ({ ...places, v1: [0, 120] }));
        expect(both(film(100))).toEqual([{ ...rest[0], t1: [100, 35] }, { ...rest[1], t1: [100, 40] }]);
        expect(both(film(110))).toEqual([{ ...rest[0], t1: [100, 20] }, { ...rest[1], t1: [130, 80] }]);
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
    // One that leads up to the cut may begin before the clip does, but not before the film.
    expect(both(film(clip('a1', [125, 60]), clip('a2', [0, 60])))).toEqual([{ ...JOINED[0], a1: [80, 60], a2: [0, 60] }, { ...JOINED[1], a1: [215, 60], a2: [0, 60] }]);
    expect(faster(film(clip('a1', [40, 60]), clip('a2', [200, 60])), {}, 'v1')).toMatchObject({ v1: [0, 45], v2: [45, 90], a1: [0, 60], a2: [155, 60] });
});

test('the cover of the project stays the picture that it was', () => {
    const film = project(), at = (frame: number) => [2, .5].map(times => coverAfterSpeed({ frame, text: 'Hello' }, film, change(film, rate(times)), 'v2'));
    expect([40, 120, 200].map(at)).toEqual([[40, 40], [105, 150], [155, 290]].map(frames => frames.map(frame => ({ frame, text: 'Hello' }))));
    const logo = project({ video: [...THREE, clip('v4', [0, 270], { ...row2, ...photo })] });
    expect([120, 200].map(frame => coverAfterSpeed({ frame }, logo, change(logo, rate(2)), 'v2').frame)).toEqual([105, 155]);
});
