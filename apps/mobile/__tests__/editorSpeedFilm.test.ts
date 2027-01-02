import { sequenceTransitionAfter } from '../../../app/veyrnox/_lib/editorSequence.mjs';
import { SPEED_PRESETS } from '../../../app/veyrnox/_lib/editorSpeed.mjs';
import { speedCurve } from '../src/lib/editorSpeedEdit';
import { speedFilm } from '../../../app/veyrnox/_lib/editorSpeedFilm.mjs';
import type { Clip } from '../src/lib/nativeEditorModel';
import { coverAfterSpeed } from '../src/lib/projectCover';
import { SILENT, clip, locked, own, photo, places, row2, said, silently, take, taken, voice, words, type Film } from './fixtures/editorFilms';
import { JOINED, THREE, change, clipAlone, faster, onlyTheClip, project, rate, slower, twiceAndHalf, type Edit } from './fixtures/editorSpeedFilms';

const curve = (name: 'smooth' | 'accelerate'): Edit => (timeline, chosen) => speedCurve(timeline, chosen, SPEED_PRESETS[name]);

describe('what comes later moves with the clip', () => {
    test('so the film stays joined, whichever clip it is', () => {
        expect(twiceAndHalf({})).toEqual(JOINED);
        expect(twiceAndHalf({}, {}, 'v1')).toEqual([{ v1: [0, 45], v2: [45, 90], v3: [135, 90] }, { v1: [0, 180], v2: [180, 90], v3: [270, 90] }]);
        expect(twiceAndHalf({}, {}, 'v3')).toEqual([{ v1: [0, 90], v2: [90, 90], v3: [180, 45] }, { v1: [0, 90], v2: [90, 90], v3: [180, 180] }]);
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
        expect(twiceAndHalf(film)).toEqual([{ ...JOINED[0], ...earlier, v5: [155, 30], a2: [155, 30], t2: [135, 60] }, { ...JOINED[1], ...earlier, v5: [290, 30], a2: [290, 30], t2: [270, 60] }]);
        const marked = project({ markers: [marker('m1', 40), marker('m2', 120), marker('m3', 200)] });
        expect([2, .5].map(times => change(marked, rate(times)).markers.map(({ frame }) => frame))).toEqual([[40, 105, 155], [40, 150, 290]]);
    });
    test('also when the clips lie on two rows by turns', () => {
        expect(twiceAndHalf({ video: [THREE[0], { ...THREE[1], ...row2 }, THREE[2]] })).toEqual(JOINED);
    });
    test('an older gap stays when the clip gets shorter. A longer clip fills it first, as far as nothing lies in it', () => {
        const apart = (start: number) => ({ video: [THREE[0], THREE[1], clip('v3', [start, 90])] });
        expect(twiceAndHalf(apart(240))).toEqual([{ ...JOINED[0], v3: [195, 90] }, { ...JOINED[1], v3: [270, 90] }]);
        expect(slower(apart(300))).toEqual({ ...JOINED[1], v3: [300, 90] });
        expect(twiceAndHalf({ ...apart(240), text: [words('t1', [190, 40])] })).toEqual([{ ...JOINED[0], v3: [195, 90], t1: [145, 40] }, { ...JOINED[1], v3: [320, 90], t1: [270, 40] }]);
        expect(slower({ ...apart(240), text: [words('t1', [235, 40])] })).toEqual({ ...JOINED[1], v3: [275, 90], t1: [270, 40] });
    });
    test('words that run on into that gap need it too, but a title over the whole film and an effect on the cut do not', () => {
        const apart = (more: Film) => slower({ video: [THREE[0], THREE[1], clip('v3', [240, 90])], ...more });
        expect(apart({ text: [words('t1', [160, 30])] })).toEqual({ ...JOINED[1], v3: [330, 90], t1: [230, 50] });
        expect(apart({ text: [words('t1', [0, 330])] })).toEqual({ ...JOINED[1], t1: [0, 360] });
        expect(apart({ audio: [own('a1', 170, 'gentle-notice'), own('a2', 250, 'tap-click')] })).toEqual({ ...JOINED[1], a1: [260, 30], a2: [280, 6] });
    });
    test('also a photo or an end title that begins a moment before the clip ends. It is shown for as long as before', () => {
        const slides = (start: number) => ({ video: [THREE[0], clip('v4', [start, 90], { ...row2, ...photo }), clip('v3', [start + 90, 90])] });
        expect(twiceAndHalf(slides(80), {}, 'v1')).toEqual([{ v1: [0, 45], v4: [35, 90], v3: [125, 90] }, { v1: [0, 180], v4: [170, 90], v3: [260, 90] }]);
        expect(slower(slides(89), {}, 'v1')).toEqual({ v1: [0, 180], v4: [179, 90], v3: [269, 90] });
        expect(twiceAndHalf({ video: [THREE[0]], text: [words('t1', [80, 70])] }, {}, 'v1')).toEqual([{ v1: [0, 45], t1: [40, 70] }, { v1: [0, 180], t1: [170, 70] }]);
    });
    test('and words that run on into an older gap need that gap, so they do not get shorter', () => {
        expect(slower({ video: [THREE[0], clip('v3', [140, 90])], text: [words('t1', [75, 60])] }, {}, 'v1')).toEqual({ v1: [0, 180], v3: [230, 90], t1: [150, 75] });
    });
    test('what is hidden for now moves with the rest, and is as long as it was', () => {
        const words1 = [words('t1', [190, 40])], later = { video: [THREE[0], THREE[1], clip('v3', [240, 90])], text: words1 };
        expect(slower({ ...later, tracks: { 'text-0': { hidden: true } } })).toEqual(slower(later));
        expect(slower({ video: THREE.slice(0, 2), text: words1, tracks: { 'text-0': { hidden: true } } })).toMatchObject({ v2: [90, 180], t1: [270, 40] });
        const behind = [clip('v1', [0, 200], { mediaId: 'photo1' }), clip('v3', [200, 90])];
        expect(slower({ video: [...behind, clip('v2', [90, 90], row2)], tracks: { 'video-0': { hidden: true } } })).toEqual({ v1: [0, 270], v2: [90, 180], v3: [270, 90] });
    });
    test('unless the project could not be saved like that: then only the clip changes', () => {
        for (const times of [2, .5]) { const film = project(), changed = clipAlone(film, rate(times)); expect(speedFilm(film, changed, 'v2', { unseen: {}, waveforms: {}, accepts: () => false })).toEqual(changed); }
        const long = { video: [THREE[0], THREE[1], clip('v3', [180, 17780], { mediaId: 'photo3' })] };
        expect(slower(long)).toEqual(onlyTheClip(long)[1]);
    });
    test('a clip on a hidden row changes nothing else', () => {
        const film = { video: [...THREE, clip('v4', [300, 60], row2), clip('v5', [360, 60], row2)], tracks: { 'video-1': { hidden: true } } };
        expect(twiceAndHalf(film, {}, 'v4')).toEqual(onlyTheClip(film, 'v4'));
    });
});

describe('music under the film', () => {
    test('gets shorter and longer with it, so it still stops with the same picture', () => {
        expect(twiceAndHalf({ audio: [clip('a1', [0, 270])] })).toEqual([{ ...JOINED[0], a1: [0, 225] }, { ...JOINED[1], a1: [0, 360] }]);
        expect(twiceAndHalf({ audio: [clip('a1', [0, 180])] })).toEqual([{ ...JOINED[0], a1: [0, 135] }, { ...JOINED[1], a1: [0, 270] }]);
        expect(twiceAndHalf({ audio: [clip('a1', [0, 270])] }, {}, 'v3')).toMatchObject([{ v3: [180, 45], a1: [0, 225] }, { v3: [180, 180], a1: [0, 360] }]);
    });
    test('as far as its file goes', () => {
        expect(twiceAndHalf({ audio: [clip('a1', [0, 270], { mediaId: 'take300' })] })).toEqual([{ ...JOINED[0], a1: [0, 225] }, { ...JOINED[1], a1: [0, 300] }]);
    });
    test('of one clip does so too, with the logo over it', () => {
        const video = [clip('v1', [0, 90]), clip('v4', [0, 90], { ...row2, ...photo })], audio = [clip('a1', [0, 90])];
        for (const film of [{ video: video.slice(0, 1), audio }, { video, audio }]) for (const next of twiceAndHalf(film, {}, 'v1')) expect(new Set(Object.values(next).map(String)).size).toBe(1);
        expect(twiceAndHalf({ video, audio }, {}, 'v1')).toMatchObject([{ v1: [0, 45] }, { v1: [0, 180] }]);
    });
    test('one song gives way to the next, which begins with the picture that it began with', () => {
        expect(twiceAndHalf({ audio: [clip('a1', [0, 180]), clip('a2', [180, 90], { mediaId: 'song2' })] })).toEqual([{ ...JOINED[0], a1: [0, 135], a2: [135, 90] }, { ...JOINED[1], a1: [0, 270], a2: [270, 90] }]);
    });
    test('one song in two pieces, or played twice, plays on without a break', () => {
        expect(slower({ audio: [clip('a1', [0, 200]), clip('a2', [200, 70], { in: 200 })] })).toEqual({ ...JOINED[1], a1: [0, 200], a2: [200, 160] });
        expect(slower({ audio: [own('a1', 0, 'bright-pluck'), { ...own('a2', 240, 'bright-pluck'), len: 30 }] })).toEqual({ ...JOINED[1], a1: [0, 240], a2: [240, 120] });
        expect(slower({ audio: [clip('a1', [180, 60]), clip('a2', [240, 30], { in: 60 })] })).toEqual({ ...JOINED[1], a1: [270, 60], a2: [330, 30] });
    });
    test('gives way to the next song where it did, also when that one keeps its time', () => {
        expect(slower({ audio: [clip('a1', [0, 200]), clip('a2', [200, 70])] })).toEqual({ ...JOINED[1], a1: [0, 200], a2: [200, 160] });
        expect(slower({ audio: [clip('a1', [0, 200]), clip('a2', [160, 110], { mediaId: 'song2', trackId: 'audio-1' })], tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 200], a2: [160, 200] });
    });
    test('plays on only until the next piece of another song, when that piece keeps its time', () => {
        const pieces = [clip('a2', [90, 120], { mediaId: 'song2', trackId: 'audio-1' }), clip('a3', [210, 60], { mediaId: 'song2', in: 120, trackId: 'audio-1' })];
        expect(slower({ audio: [clip('a1', [0, 190]), ...pieces], tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 210], a2: [90, 120], a3: [210, 150] });
    });
    test('gives way to the same file played again, also one so short that it may be a voice', () => {
        const again = [clip('a1', [0, 180], { mediaId: 'take300' }), clip('a2', [160, 160], { mediaId: 'take300', trackId: 'audio-1' })];
        expect(slower({ audio: again, tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 180], a2: [160, 160] });
    });
    test('does not run on over a sound that begins where it stopped, and is not stopped by a song that ends before it does', () => {
        const line = [clip('a2', [100, 80], { mediaId: 'take160', trackId: 'audio-1' }), clip('a3', [180, 80], { mediaId: 'take160', in: 80, trackId: 'audio-1' })];
        expect(slower({ audio: [clip('a1', [0, 180]), ...line], tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 180], a2: [100, 80], a3: [180, 80] });
        expect(slower({ audio: [clip('a1', [0, 180]), clip('a2', [100, 60], { mediaId: 'song2', trackId: 'audio-1' })], tracks: { 'audio-1': {} } })).toEqual({ ...JOINED[1], a1: [0, 270], a2: [100, 60] });
    });
    test('is not stopped by an effect on the cut where it ends, which goes with the cut', () => {
        expect(slower({ audio: [clip('a1', [0, 180]), own('a2', 180, 'tap-click')] })).toEqual({ ...JOINED[1], a1: [0, 270], a2: [270, 6] });
    });
    test('plays on with the film under a voice that it lies under', () => {
        for (const line of [voice('a2', [150, 130]), take('a2', [150, 130])]) expect(slower({ audio: [clip('a1', [0, 270]), line] })).toEqual({ ...JOINED[1], a1: [0, 360], a2: [150, 130] });
    });
    test('a sound that plays to its own end stays whole. The film makes room under it but never closes', () => {
        const film = { audio: [take('a1', [0, 270])] };
        expect(twiceAndHalf(film)).toEqual([onlyTheClip(film)[0], { ...JOINED[1], a1: [0, 270] }]);
    });
    test('and nowhere but under that clip does so too. A sound that plays to its own end there may be a line, so that keeps its time', () => {
        expect(twiceAndHalf({ audio: [clip('a1', [90, 90])] })).toEqual([{ ...JOINED[0], a1: [90, 45] }, { ...JOINED[1], a1: [90, 180] }]);
        const film = { audio: [take('a1', [90, 90])] };
        expect(twiceAndHalf(film)).toEqual([onlyTheClip(film)[0], { ...JOINED[1], a1: [90, 90] }]);
    });
});

describe('a voice stays whole and keeps its time', () => {
    test('put on the clip: the film closes up behind it', () => {
        for (const line of [voice('a1', [100, 70]), take('a1', [100, 70])]) expect(twiceAndHalf({ audio: [line] })).toEqual([{ ...JOINED[0], v3: [170, 90], a1: [100, 70] }, { ...JOINED[1], a1: [100, 70] }]);
    });
    test('may run on under the next clip for less than half a second, so no flash of black is left', () => {
        for (const line of [voice('a1', [100, 40]), take('a1', [100, 40])]) expect(faster({ audio: [line] })).toEqual({ ...JOINED[0], a1: [100, 40] });
        const [v1, v2, v3] = silently(THREE), little = (film: Film) => places(change(project(film), rate(1.1)));
        expect(little({ video: [v1, v2, v3], audio: [taken('a2', v2), taken('a3', v3)] })).toEqual({ v1: [0, 90], v2: [90, 81], v3: [171, 90], a2: [90, 90], a3: [171, 90] });
        expect(little({ audio: [voice('a1', [0, 270])] })).toEqual({ v1: [0, 90], v2: [90, 81], v3: [180, 90], a1: [0, 270] });
    });
    test('has no room for that before another sound, so the film closes up behind it', () => {
        expect(faster({ audio: [take('a1', [90, 50]), take('a2', [180, 60])] })).toEqual({ ...JOINED[0], v3: [140, 90], a1: [90, 50], a2: [140, 60] });
    });
    test('no longer than that under a dissolve either, so two voices do not speak at once', () => {
        const [v1, v2, v3] = silently([clip('v1', [0, 90]), clip('v2', [90, 150]), clip('v3', [240, 120], { transition: 60 })]), film = project({ video: [v1, v2, v3], audio: [taken('a2', v2), taken('a3', v3)] });
        expect(places(change(film, rate(1.5)))).toEqual(places(clipAlone(film, rate(1.5))));
    });
    test('that begins earlier keeps the film open as far as it goes, unless that is less than half a second', () => {
        expect(faster({ audio: [voice('a1', [30, 120])] })).toEqual({ ...JOINED[0], v3: [150, 90], a1: [30, 120] });
        expect(faster({ audio: [voice('a1', [30, 119])] })).toEqual({ ...JOINED[0], a1: [30, 119] });
    });
    test('also at the start of the film, where it would lose its first words', () => {
        const film = project({ audio: [voice('a1', [77, 60])] });
        expect(places(change(film, rate(8), 'v1'))).toEqual(places(clipAlone(film, rate(8), 'v1')));
    });
    test('recorded over the whole film: that makes room under it but never closes', () => {
        const film = { audio: [voice('a1', [0, 270])] };
        expect(twiceAndHalf(film)).toEqual([onlyTheClip(film)[0], { ...JOINED[1], a1: [0, 270] }]);
    });
    test('that runs across the cut', () => {
        expect(twiceAndHalf({ audio: [voice('a1', [150, 100])] })).toEqual([{ ...JOINED[0], v3: [165, 90], a1: [135, 100] }, { ...JOINED[1], a1: [150, 100] }]);
    });
    test('that begins just before the cut goes with the next clip, unless most of it is heard before that', () => {
        expect(slower({ audio: [voice('a1', [170, 90])] })).toEqual({ ...JOINED[1], a1: [260, 90] });
        expect(slower({ audio: [take('a1', [168, 14])] })).toEqual({ ...JOINED[1], a1: [168, 14] });
    });
    test('and one for each clip goes with its clip', () => {
        expect(twiceAndHalf({ audio: [voice('a1', [5, 80]), voice('a2', [95, 80]), voice('a3', [185, 80])] })).toEqual([{ ...JOINED[0], v3: [175, 90], a1: [5, 80], a2: [95, 80], a3: [180, 80] }, { ...JOINED[1], a1: [5, 80], a2: [95, 80], a3: [275, 80] }]);
    });
    test('in two pieces is never pulled apart in the middle of a picture, only where the clip ended', () => {
        const pieces = (cut: number) => ({ audio: [voice('a1', [0, cut]), { ...voice('a2', [cut, 270 - cut]), in: cut }] });
        expect(slower(pieces(200))).toEqual({ ...JOINED[1], a1: [0, 200], a2: [200, 70] });
        expect(slower(pieces(180))).toEqual({ ...JOINED[1], a1: [0, 180], a2: [270, 90] });
    });
    test('that only its captions give away is one too', () => {
        const pieces = [clip('a1', [0, 180], { mediaId: 'take270' }), clip('a2', [180, 90], { mediaId: 'take270', in: 180 })], text = [said('t1', [20, 40]), said('t2', [200, 40])];
        expect(slower({ audio: pieces, text }, SILENT)).toEqual({ ...JOINED[1], a1: [0, 180], a2: [270, 90], t1: [20, 40], t2: [290, 40] });
        const long = { video: [...THREE, clip('v4', [270, 90])], audio: [clip('a1', [0, 360], { mediaId: 'take700' })], text: [said('t1', [240, 60])] };
        expect(faster(long)).toEqual(onlyTheClip(long)[0]);
    });
});

describe('a locked row cannot follow', () => {
    test('so with anything on it after the clip, only the clip changes', () => {
        const rows = { video: [...THREE, clip('v4', [0, 270], { ...row2, ...photo })], audio: [clip('a1', [0, 270])], text: [words('t1', [200, 30])] };
        for (const row of ['video-1', 'audio-0', 'text-0']) { const film = { ...rows, tracks: { [row]: locked } }; expect(twiceAndHalf(film)).toEqual(onlyTheClip(film)); }
    });
    test('but one that ends before the clip does may stay as it is', () => {
        const ends = { audio: [clip('a1', [0, 90]), own('a2', 120, 'tap-click')], text: [words('t1', [100, 30])], tracks: { 'audio-0': locked, 'text-0': locked } };
        expect(twiceAndHalf(ends)).toEqual(JOINED.map(film => ({ ...film, a1: [0, 90], a2: [120, 6], t1: [100, 30] })));
    });
    test('and so may one that goes on, where the clip only fills the gap after it', () => {
        const apart = { video: [THREE[0], THREE[1], clip('v3', [300, 90])], audio: [clip('a1', [0, 390])], text: [words('t1', [100, 30])], tracks: { 'audio-0': locked } };
        expect(slower(apart)).toEqual({ ...JOINED[1], v3: [300, 90], a1: [0, 390], t1: [110, 60] });
    });
    test('nor can the next clip without the title that is locked on it, also where that ends while this clip still plays', () => {
        const turns = { video: [clip('v1', [0, 105]), clip('v2', [90, 130], row2), clip('v3', [180, 90])], text: [words('t1', [182, 30])] };
        expect(slower(turns)).toEqual({ v1: [0, 105], v2: [90, 260], v3: [310, 90], t1: [312, 30] });
        expect(slower({ ...turns, tracks: { 'text-0': locked } })).toEqual(onlyTheClip(turns)[1]);
    });
});

describe('sound that was taken out of a clip', () => {
    const [v1, v2, v3] = silently(THREE);
    test('stays as it is when that clip changes: the film makes room, but does not close while it still plays', () => {
        const film = { video: [v1, v2, v3], audio: [taken('a2', v2)] };
        expect(twiceAndHalf(film)).toEqual([onlyTheClip(film)[0], { ...JOINED[1], a2: [90, 90] }]);
    });
    test('goes with any other clip, also when it begins well before that', () => {
        expect(twiceAndHalf({ video: [v1, v2, v3], audio: [taken('a3', v3)] })).toEqual([{ ...JOINED[0], a3: [135, 90] }, { ...JOINED[1], a3: [270, 90] }]);
        expect(twiceAndHalf({ video: [v1, v2, { ...v3, in: 100 }], audio: [clip('a3', [160, 110], { mediaId: 'film3', in: 80 })] })).toEqual([{ ...JOINED[0], v3: [155, 90], a3: [135, 110] }, { ...JOINED[1], a3: [250, 110] }]);
    });
    test('and plays on under a cutaway keeps both of its pictures in step: only the cutaway changes', () => {
        const film = { video: [v1, v2, { ...v3, mediaId: 'film1', in: 180 }], audio: [clip('a1', [0, 270], { mediaId: 'film1' })] };
        expect(twiceAndHalf(film)).toEqual(onlyTheClip(film));
    });
});

const withSounds = (...audio: Clip[]) => ({ audio });
test('an effect stays on its cut, or on the same picture of the clip', () => {
    expect(twiceAndHalf(withSounds(own('a1', 75, 'soft-impact'), own('a2', 170, 'gentle-notice'), own('a3', 120, 'tap-click')))).toEqual([{ ...JOINED[0], a1: [75, 30], a2: [125, 30], a3: [105, 6] }, { ...JOINED[1], a1: [75, 30], a2: [260, 30], a3: [150, 6] }]);
    expect(twiceAndHalf(withSounds(own('a1', 150, 'soft-impact')))).toEqual([{ ...JOINED[0], a1: [105, 30] }, { ...JOINED[1], a1: [240, 30] }]);
    expect(twiceAndHalf(withSounds(clip('a1', [125, 60]), clip('a2', [0, 60])))).toEqual([{ ...JOINED[0], a1: [80, 60], a2: [0, 60] }, { ...JOINED[1], a1: [215, 60], a2: [0, 60] }]);
    const short = { video: [clip('v1', [0, 90]), clip('v2', [90, 20]), clip('v3', [110, 90])], ...withSounds(own('a1', 85, 'soft-impact')) };
    expect(twiceAndHalf(short).map(({ a1 }) => a1)).toEqual([[85, 30], [85, 30]]);
});
test('an effect that leads up to the cut may begin before the clip does, but not before the film', () => {
    expect(faster(withSounds(clip('a1', [40, 60]), clip('a2', [200, 60])), {}, 'v1')).toMatchObject({ v1: [0, 45], v2: [45, 90], a1: [0, 60], a2: [155, 60] });
});

test('the cover of the project stays the picture that it was', () => {
    const film = project(), at = (frame: number) => [2, .5].map(times => coverAfterSpeed({ frame, text: 'Hello' }, film, change(film, rate(times)), 'v2', {}));
    expect([40, 120, 200].map(at)).toEqual([[40, 40], [105, 150], [155, 290]].map(frames => frames.map(frame => ({ frame, text: 'Hello' }))));
    const logo = project({ video: [...THREE, clip('v4', [0, 270], { ...row2, ...photo })] });
    expect([120, 200].map(frame => coverAfterSpeed({ frame }, logo, change(logo, rate(2)), 'v2', {}).frame)).toEqual([105, 155]);
    const open = project({ video: logo.video, audio: [voice('a1', [0, 260])] });
    expect([130, 170, 200].map(frame => coverAfterSpeed({ frame }, open, change(open, rate(2)), 'v2', {}).frame)).toEqual([110, 130, 200]);
    const photos = project({ video: [clip('v1', [0, 300]), clip('v2', [50, 50], row2), clip('v3', [150, 50], { ...row2, ...photo })] }), behindPhoto = { v1: [{ from: 50, to: 100 }, { from: 150, to: 200 }] };
    expect([170, 230].map(frame => coverAfterSpeed({ frame }, photos, change(photos, rate(.5), 'v1'), 'v1', behindPhoto).frame)).toEqual([170, 460]);
});
