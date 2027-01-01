import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { removeAndClose } from '../src/lib/editorCloseGap';
import type { UnseenClips } from '../src/lib/editorUnseen';
import { emptyTimeline, type Clip, type EditorTrack, type Selection, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';

type Place = [start: number, len: number];
const clip = (id: string, [start, len]: Place, extra: Partial<Clip> = {}): Clip => ({ id, mediaId: id[0] === 'a' ? 'song' : `film${id.slice(1)}`, start, len, in: 0, trackId: id[0] === 'a' ? 'audio-0' : 'video-0', volume: 1, transition: 0, rate: 1, ...extra });
const words = (id: string, [start, len]: Place, extra: Partial<TextClip> = {}): TextClip => ({ id, text: id, start, len, x: .5, y: .8, size: 7, trackId: 'text-0', ...extra });
const row2 = { trackId: 'video-1' };
/** v1 0-90, v2 90-150, v3 150-240 on the main row, unless a test lays them out itself. */
const THREE = [clip('v1', [0, 90]), clip('v2', [90, 60]), clip('v3', [150, 90])];
function project({ video = THREE, audio = [], text = [], tracks = {}, ...rest }: Partial<Omit<Timeline, 'tracks'>> & { tracks?: Record<string, Partial<EditorTrack>> }): Timeline {
    const base = emptyTimeline(), [first] = base.tracks;
    const media = Object.fromEntries([...video, ...audio].map(({ mediaId }) => [mediaId!, { id: mediaId!, kind: mediaId === 'song' ? 'audio' : 'video', name: mediaId!, frames: 9000, hasAudio: true, width: mediaId === 'song' ? 0 : 1280, height: mediaId === 'song' ? 0 : 720 }]));
    const rows = [first, { ...first, id: 'video-1', name: 'Video 2' }, ...base.tracks.slice(1)].map(track => ({ ...track, ...tracks[track.id] }));
    const made = { ...base, seq: 20, media, tracks: rows, video, audio, text, ...rest } as Timeline;
    expect(validateSequence(made)).toBeNull();
    return made;
}
function remove(timeline: Timeline, ids: string, { unseen = {}, waveforms = {} }: { unseen?: UnseenClips; waveforms?: Record<string, number[]> } = {}) {
    const before = JSON.stringify(timeline);
    const targets: Selection[] = ids.split(' ').map(id => ({ track: id[0] === 'v' ? 'video' : id[0] === 'a' ? 'audio' : 'text', id }));
    const next = removeAndClose(timeline, targets, { unseen, waveforms });
    expect(JSON.stringify(timeline)).toBe(before);
    expect(validateSequence(next)).toBeNull();
    return next;
}
const places = (items: readonly { id: string; start: number; len: number }[]) => Object.fromEntries(items.map(({ id, start, len }) => [id, [start, len]]));

describe('the film closes up where the clip was', () => {
    test('in the middle, at the start and at the end', () => {
        expect(places(remove(project({}), 'v2').video)).toEqual({ v1: [0, 90], v3: [90, 90] });
        expect(places(remove(project({}), 'v1').video)).toEqual({ v2: [0, 60], v3: [60, 90] });
        expect(places(remove(project({}), 'v3').video)).toEqual({ v1: [0, 90], v2: [90, 60] });
    });
    test('for several clips at once', () => {
        const four = [...THREE, clip('v4', [240, 30])];
        expect(places(remove(project({ video: four }), 'v1 v3').video)).toEqual({ v2: [0, 60], v4: [60, 30] });
    });
    test('and a gap that was there before is left alone', () => {
        expect(places(remove(project({ video: [THREE[0], THREE[1], clip('v3', [200, 90])] }), 'v2').video)).toEqual({ v1: [0, 90], v3: [140, 90] });
    });
    test('on its own row only for a freeze frame, which is all that adding one pushed along', () => {
        const frozen = project({ video: [THREE[0], { ...THREE[1], freezeFrame: 10, volume: 0 }, THREE[2]], audio: [clip('a1', [0, 180])], text: [words('t1', [160, 20]), words('t2', [100, 20])] });
        const next = remove(frozen, 'v2');
        expect([places(next.video), places(next.audio), places(next.text)]).toEqual([{ v1: [0, 90], v3: [90, 90] }, { a1: [0, 180] }, { t1: [160, 20], t2: [100, 20] }]);
        expect(places(remove(frozen, 'v1 v2').video)).toEqual({ v3: [0, 90] });
    });
    test('when the clip was the only picture there, on whatever row it lay', () => {
        const spread = [THREE[0], { ...THREE[1], ...row2 }, THREE[2]];
        expect(places(remove(project({ video: spread }), 'v2').video)).toEqual({ v1: [0, 90], v3: [90, 90] });
    });
    test('but deleting the only picture leaves the words and the music where they are', () => {
        const next = remove(project({ video: [THREE[0]], audio: [clip('a1', [0, 90])], text: [words('t1', [10, 30])] }), 'v1');
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [0, 90] }, { t1: [10, 30] }]);
    });
});

describe('nothing closes where the film still has a picture', () => {
    test('a picture laid over the film is deleted without moving anything', () => {
        const next = remove(project({ video: [...THREE, clip('v4', [100, 30], row2)], audio: [clip('a1', [0, 240])], text: [words('t1', [160, 30])] }), 'v4');
        expect([places(next.video), places(next.audio), places(next.text)]).toEqual([{ v1: [0, 90], v2: [90, 60], v3: [150, 90] }, { a1: [0, 240] }, { t1: [160, 30] }]);
    });
    test('a clip that was hidden behind another one leaves no hole, and one hidden in part closes up by what was seen', () => {
        const over = project({ video: [...THREE, clip('v4', [90, 60], row2)] });
        expect(places(remove(over, 'v2', { unseen: { v2: [{ from: 90, to: 150 }] } }).video)).toEqual({ v1: [0, 90], v3: [150, 90], v4: [90, 60] });
        const half = project({ video: [...THREE, clip('v4', [120, 90], row2)] });
        expect(places(remove(half, 'v2', { unseen: { v2: [{ from: 120, to: 150 }], v3: [{ from: 150, to: 210 }] } }).video)).toEqual({ v1: [0, 90], v3: [120, 90], v4: [90, 90] });
    });
    test('clips left on top of each other on one row, by older versions, keep their places', () => {
        expect(places(remove(project({ video: [...THREE, clip('v4', [90, 60])] }), 'v4').video)).toEqual({ v1: [0, 90], v2: [90, 60], v3: [150, 90] });
    });
    test('deleting a title or a sound moves nothing', () => {
        const timeline = project({ audio: [clip('a1', [0, 60]), clip('a2', [60, 60])], text: [words('t1', [0, 30]), words('t2', [30, 30])] });
        expect(places(remove(timeline, 't1').text)).toEqual({ t2: [30, 30] });
        expect(places(remove(timeline, 'a1').audio)).toEqual({ a2: [60, 60] });
    });
});

describe('words keep to their pictures', () => {
    test('those on the clip go with it and later ones follow theirs', () => {
        const text = [words('t1', [10, 30], { caption: true }), words('t2', [100, 30], { caption: true }), words('t3', [160, 30], { caption: true }), words('t4', [150, 90])];
        expect(places(remove(project({ text }), 'v2').text)).toEqual({ t1: [10, 30], t3: [100, 30], t4: [90, 90] });
    });
    test('one that runs across the cut stays in one piece and gets shorter', () => {
        const text = [words('t1', [60, 120]), words('t2', [60, 60]), words('t3', [120, 60]), words('t4', [0, 240])];
        expect(places(remove(project({ text }), 'v2').text)).toEqual({ t1: [60, 60], t2: [60, 30], t3: [90, 30], t4: [0, 180] });
    });
    test('a caption that loses its start keeps the timing of the words that are left', () => {
        const spoken = words('t1', [120, 60], { caption: true, text: 'gone kept', words: [{ text: 'gone', start: 0, len: 30 }, { text: 'kept', start: 30, len: 30 }] });
        const [left] = remove(project({ text: [spoken] }), 'v2').text;
        expect([left.start, left.len, left.words?.find(({ text }) => text === 'kept')?.start]).toEqual([90, 30, 0]);
    });
    test('a marker stays with its moment', () => {
        const marker = (id: string, frame: number) => ({ id, frame, label: id, color: '#3ee6c4' });
        expect(remove(project({ markers: [marker('m1', 40), marker('m2', 120), marker('m3', 200)] }), 'v2').markers.map(({ frame }) => frame)).toEqual([40, 90, 140]);
    });
    test('words set behind a person go when that person is deleted, and move when they move', () => {
        const person = { ...THREE[2], semanticMask: { version: 1, mediaId: 'mask', category: 'person', sourceFrame: 0 } as Clip['semanticMask'] };
        const plain = project({ video: [THREE[0], THREE[1], { ...THREE[2], mediaId: 'photo' }], text: [words('t1', [160, 30])] }), still = { kind: 'image' as const, frames: 1, hasAudio: false, width: 1280, height: 720 };
        const masked: Timeline = { ...plain, media: { ...plain.media, photo: { id: 'photo', name: 'photo', ...still }, mask: { id: 'mask', name: 'mask', ...still } },
            video: [THREE[0], THREE[1], { ...person, mediaId: 'photo' }], text: [words('t1', [160, 30], { behindSubject: 'v3' })] };
        expect(validateSequence(masked)).toBeNull();
        expect(places(remove(masked, 'v2').text)).toEqual({ t1: [100, 30] });
        expect(places(remove(masked, 'v3').text)).toEqual({});
    });
});

describe('sound', () => {
    test('music under the film plays on without a jump and still stops with it', () => {
        const [music, ...more] = remove(project({ audio: [clip('a1', [0, 240], { fadeOut: 30 })] }), 'v2').audio;
        expect([music.start, music.len, music.in, music.fadeOut, more.length]).toEqual([0, 180, 0, 30, 0]);
    });
    test('music stops with the film when its last clip goes', () => {
        expect(places(remove(project({ audio: [clip('a1', [0, 240])], text: [words('t1', [100, 100]), words('t2', [160, 30])] }), 'v3').audio)).toEqual({ a1: [0, 150] });
    });
    test('a sound that stopped before the film did is left whole', () => {
        expect(places(remove(project({ audio: [clip('a1', [0, 200])] }), 'v2').audio)).toEqual({ a1: [0, 200] });
    });
    test('an effect on a later clip moves with it', () => {
        expect(places(remove(project({ audio: [clip('a1', [170, 20])] }), 'v2').audio)).toEqual({ a1: [110, 20] });
    });
    test('sound taken out of the deleted clip is kept', () => {
        expect(places(remove(project({ audio: [clip('a1', [90, 60], { mediaId: 'film2' })] }), 'v2').audio)).toEqual({ a1: [90, 60] });
    });
    test('when every clip has its sound on a row of its own, the later ones stay with their pictures', () => {
        const audio = THREE.map((picture, k) => clip(`a${k + 1}`, [picture.start, picture.len], { mediaId: picture.mediaId }));
        expect(places(remove(project({ audio }), 'v2').audio)).toEqual({ a1: [0, 90], a3: [90, 90] });
    });
    test('one long sound taken out of the pictures is cut where they are, so lips and words stay together', () => {
        const pieces = THREE.map(piece => ({ ...piece, mediaId: 'film1', in: piece.start }));
        const next = remove(project({ video: pieces, audio: [clip('a1', [0, 240], { mediaId: 'film1' })] }), 'v2');
        expect(next.audio.map(({ start, len, in: from }) => [start, len, from])).toEqual([[0, 90, 0], [90, 90, 150]]);
        expect(new Set(next.audio.map(({ id }) => id)).size).toBe(2);
    });
    test('a recording that began on the deleted clip begins where the clip was, whole', () => {
        expect(places(remove(project({ audio: [clip('a1', [120, 100])] }), 'v2').audio)).toEqual({ a1: [90, 100] });
    });
    test('sounds that lay wholly on the deleted clip keep their places and the time between them', () => {
        expect(places(remove(project({ audio: [clip('a1', [100, 10]), clip('a2', [130, 10])] }), 'v2').audio)).toEqual({ a1: [100, 10], a2: [130, 10] });
        expect(places(remove(project({ audio: [clip('a1', [130, 20]), clip('a2', [200, 30])] }), 'v2').audio)).toEqual({ a1: [120, 20], a2: [140, 30] });
    });
    test('a sound gives up its end only where one that moved needs the room', () => {
        expect(places(remove(project({ audio: [clip('a1', [0, 120]), clip('a2', [150, 30])] }), 'v2').audio)).toEqual({ a1: [0, 90], a2: [90, 30] });
        expect(places(remove(project({ audio: [clip('a1', [120, 60]), clip('a2', [180, 30])] }), 'v2').audio)).toEqual({ a1: [90, 30], a2: [120, 30] });
    });
    test('a locked row stays as it is', () => {
        const next = remove(project({ audio: [clip('a1', [0, 240])], text: [words('t1', [160, 30])], tracks: { 'audio-0': { locked: true }, 'text-0': { locked: true } } }), 'v2');
        expect([places(next.video), places(next.audio), places(next.text)]).toEqual([{ v1: [0, 90], v3: [90, 90] }, { a1: [0, 240] }, { t1: [160, 30] }]);
    });
});

describe('a narration', () => {
    const captions = [words('t1', [10, 60], { caption: true }), words('t2', [95, 50], { caption: true }), words('t3', [160, 70], { caption: true })];
    const silent = { waveforms: { v1: [], v2: [], v3: [] } };
    test('keeps its captions and its last words when a silent picture goes', () => {
        const next = remove(project({ audio: [clip('a1', [0, 240])], text: captions }), 'v2', silent);
        expect([places(next.video), places(next.audio), places(next.text)]).toEqual([{ v1: [0, 90], v3: [90, 90] }, { a1: [0, 240] }, places(captions)]);
    });
    test('with a piece for each scene loses the piece and the captions of the scene that went', () => {
        const audio = THREE.map(({ start, len }, k) => clip(`a${k + 1}`, [start, len]));
        const next = remove(project({ audio, text: captions }), 'v2', silent);
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [0, 90], a3: [90, 90] }, { t1: [10, 60], t3: [100, 70] }]);
    });
    test('is not mistaken for music under clips that talk', () => {
        const next = remove(project({ audio: [clip('a1', [0, 240])], text: captions }), 'v2', { waveforms: { v1: [1], v2: [1], v3: [1] } });
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [0, 180] }, { t1: [10, 60], t3: [100, 70] }]);
    });
});

describe('pictures on other rows', () => {
    test('move with the clips they lie on, or stay when they were there already', () => {
        expect(places(remove(project({ video: [...THREE, clip('v4', [170, 30], row2)] }), 'v2').video).v4).toEqual([110, 30]);
        expect(places(remove(project({ video: [...THREE, clip('v4', [60, 120], row2)] }), 'v2').video).v4).toEqual([60, 120]);
    });
    test('that lay on the last clip follow the film without a hole between them', () => {
        const next = remove(project({ video: [...THREE, clip('v4', [160, 20], row2), clip('v5', [200, 20], row2)] }), 'v3');
        expect(places(next.video)).toEqual({ v1: [0, 90], v2: [90, 60], v4: [150, 20], v5: [170, 20] });
    });
    test('keep the hole open when a later picture is on a locked row and cannot follow', () => {
        const held = project({ video: [THREE[0], THREE[1], { ...THREE[2], ...row2 }], text: [words('t1', [160, 30])], tracks: { 'video-1': { locked: true } } });
        const next = remove(held, 'v2');
        expect([places(next.video), places(next.text)]).toEqual([{ v1: [0, 90], v3: [150, 90] }, { t1: [160, 30] }]);
    });
});
