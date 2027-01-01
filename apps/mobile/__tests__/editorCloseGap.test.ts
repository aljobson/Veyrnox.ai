import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { deletedWith, removeAndClose } from '../src/lib/editorCloseGap';
import type { UnseenClips } from '../src/lib/editorUnseen';
import { emptyTimeline, type Clip, type EditorTrack, type Selection, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';

type Place = [start: number, len: number];
const clip = (id: string, [start, len]: Place, extra: Partial<Clip> = {}): Clip => ({ id, mediaId: id[0] === 'a' ? 'song' : `film${id.slice(1)}`, start, len, in: 0, trackId: id[0] === 'a' ? 'audio-0' : 'video-0', volume: 1, transition: 0, rate: 1, ...extra });
const words = (id: string, [start, len]: Place, extra: Partial<TextClip> = {}): TextClip => ({ id, text: id, start, len, x: .5, y: .8, size: 7, trackId: 'text-0', ...extra });
/** A caption that the phone made from speech: its words have real times. */
const said = (id: string, place: Place): TextClip => words(id, place, { caption: true, words: [{ text: id, start: 0, len: place[1] }], wordsEstimated: false });
const mediaOf = (id: string) => ({ id, name: id, frames: 9000, ...(id === 'song' ? { kind: 'audio', hasAudio: true, width: 0, height: 0 }
    : id.startsWith('photo') ? { kind: 'image', frames: 1, hasAudio: false, width: 1280, height: 720 } : { kind: 'video', hasAudio: true, width: 1280, height: 720 }) });
const row2 = { trackId: 'video-1' };
/** v1 0-90, v2 90-150, v3 150-240 on the main row, unless a test lays them out itself. */
const THREE = [clip('v1', [0, 90]), clip('v2', [90, 60]), clip('v3', [150, 90])];
const PHOTOS = THREE.map((picture, k) => ({ ...picture, mediaId: `photo${k + 1}` }));
function project({ video = THREE, audio = [], text = [], tracks = {}, ...rest }: Partial<Omit<Timeline, 'tracks'>> & { tracks?: Record<string, Partial<EditorTrack>> }): Timeline {
    const base = emptyTimeline(), [first] = base.tracks;
    const media = Object.fromEntries([...video, ...audio].map(({ mediaId }) => [mediaId!, mediaOf(mediaId!)]));
    const more = Object.keys(tracks).filter(id => id !== 'video-1' && !base.tracks.some(track => track.id === id)).map(id => ({ ...first, id, kind: id.split('-')[0] as EditorTrack['kind'], name: id }));
    const rows = [first, { ...first, id: 'video-1', name: 'Video 2' }, ...more.filter(({ kind }) => kind === 'video'), ...base.tracks.slice(1), ...more.filter(({ kind }) => kind !== 'video')].map(track => ({ ...track, ...tracks[track.id] }));
    const made = { ...base, seq: 20, media, tracks: rows, video, audio, text, ...rest } as Timeline;
    expect(validateSequence(made)).toBeNull();
    return made;
}
function remove(timeline: Timeline, ids: string, { unseen = {}, waveforms = {} }: { unseen?: UnseenClips; waveforms?: Record<string, number[]> } = {}) {
    const before = JSON.stringify(timeline);
    const targets: Selection[] = ids.split(' ').map(id => ({ track: id[0] === 'v' ? 'video' : id[0] === 'a' ? 'audio' : 'text', id }));
    const next = removeAndClose(timeline, targets, { unseen, waveforms, accepts: film => validateSequence(film) === null });
    expect(JSON.stringify(timeline)).toBe(before);
    expect(validateSequence(next)).toBeNull();
    return next;
}
const rowOf = (timeline: Timeline, id: string) => timeline.tracks.findIndex(track => track.id === [...timeline.video, ...timeline.audio, ...timeline.text].find(item => item.id === id)?.trackId);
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
    test('and a freeze frame gives back only the time that no other clip on its row fills, and the music stops with the film', () => {
        const frozen = project({ video: [clip('v1', [0, 120]), { ...THREE[1], freezeFrame: 10, volume: 0 }, THREE[2]], audio: [clip('a1', [0, 240])] });
        const next = remove(frozen, 'v2');
        expect([places(next.video), places(next.audio)]).toEqual([{ v1: [0, 120], v3: [120, 90] }, { a1: [0, 210] }]);
    });
    test('and sound taken out of a picture that a freeze frame had pushed along comes back with it', () => {
        const taken = clip('a1', [150, 90], { mediaId: 'film3' }), video = [THREE[0], { ...THREE[1], freezeFrame: 10, volume: 0 }, THREE[2]];
        expect(places(remove(project({ video, audio: [taken] }), 'v2').audio)).toEqual({ a1: [90, 90] });
        const busy = remove(project({ video, audio: [taken, clip('a2', [0, 150])] }), 'v2');
        expect([places(busy.audio), rowOf(busy, 'a1')]).toEqual([{ a1: [90, 90], a2: [0, 150] }, rowOf(busy, 'a2') + 1]);
        expect(places(remove(project({ video, audio: [taken], tracks: { 'audio-0': { locked: true } } }), 'v2').audio)).toEqual({ a1: [150, 90] });
    });
    test('unless the project could not be saved like that: then only the clip goes', () => {
        const film = project({ audio: [clip('a1', [0, 240])] });
        const next = removeAndClose(film, [{ track: 'video', id: 'v2' }], { unseen: {}, waveforms: {}, accepts: () => false });
        expect([places(next.video), places(next.audio)]).toEqual([{ v1: [0, 90], v3: [150, 90] }, { a1: [0, 240] }]);
    });
    test('when the clip was the only picture there, on whatever row it lay', () => {
        const spread = [THREE[0], { ...THREE[1], ...row2 }, THREE[2]];
        expect(places(remove(project({ video: spread }), 'v2').video)).toEqual({ v1: [0, 90], v3: [90, 90] });
    });
    test('but deleting the only picture leaves the words and the music where they are', () => {
        const next = remove(project({ video: [THREE[0]], audio: [clip('a1', [0, 120])], text: [words('t1', [10, 30])] }), 'v1');
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [0, 120] }, { t1: [10, 30] }]);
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
    test('music never outlasts the last picture by more than it did', () => {
        for (const [len, left] of [[230, 180], [200, 180], [170, 170], [270, 210]]) expect(places(remove(project({ audio: [clip('a1', [0, len])] }), 'v2').audio)).toEqual({ a1: [0, left] });
    });
    test('a sound that only just reaches the new end of the film is not cut to nothing', () => {
        expect(places(remove(project({ audio: [clip('a1', [140, 60])] }), 'v3').audio)).toEqual({ a1: [140, 60] });
    });
    test('an effect on a later clip moves with it', () => {
        expect(places(remove(project({ audio: [clip('a1', [170, 20])] }), 'v2').audio)).toEqual({ a1: [110, 20] });
    });
    test('sound taken out of the deleted clip is kept', () => {
        expect(places(remove(project({ audio: [clip('a1', [90, 60], { mediaId: 'film2' })] }), 'v2').audio)).toEqual({ a1: [90, 60] });
    });
    test('when every clip has its sound on a row of its own, the later ones stay with their pictures', () => {
        const audio = THREE.map((picture, k) => clip(`a${k + 1}`, [picture.start, picture.len], { mediaId: picture.mediaId }));
        const next = remove(project({ audio }), 'v2');
        expect(places(next.audio)).toEqual({ a1: [0, 90], a2: [90, 60], a3: [90, 90] });
        expect(rowOf(next, 'a2')).toBe(rowOf(next, 'a3') + 1);
    });
    test('one long sound taken out of the pictures is cut where they are, so lips and words stay together', () => {
        const pieces = THREE.map(piece => ({ ...piece, mediaId: 'film1', in: piece.start }));
        const next = remove(project({ video: pieces, audio: [clip('a1', [0, 240], { mediaId: 'film1' })] }), 'v2');
        expect(next.audio.map(({ start, len, in: from }) => [start, len, from])).toEqual([[0, 90, 0], [90, 90, 150]]);
        expect(new Set(next.audio.map(({ id }) => id)).size).toBe(2);
    });
    test('a recording that began on the deleted clip begins where the clip was, whole', () => {
        expect(places(remove(project({ audio: [clip('a1', [120, 80])] }), 'v2').audio)).toEqual({ a1: [90, 80] });
    });
    test('sounds that lay wholly on the deleted clip follow the cut one after another', () => {
        const next = remove(project({ audio: [clip('a1', [100, 10]), clip('a2', [130, 10]), clip('a3', [200, 30])] }), 'v2');
        expect([places(next.audio), next.tracks.length]).toEqual([{ a1: [90, 10], a2: [100, 10], a3: [140, 30] }, 4]);
    });
    test('a sound that a later one now runs into stays whole, on a row of its own', () => {
        const long = remove(project({ audio: [clip('a1', [0, 120]), clip('a2', [150, 30])] }), 'v2');
        expect([places(long.audio), rowOf(long, 'a1')]).toEqual([{ a1: [0, 120], a2: [90, 30] }, rowOf(long, 'a2') + 1]);
        const late = remove(project({ audio: [clip('a1', [120, 60]), clip('a2', [180, 30])] }), 'v2');
        expect([places(late.audio), rowOf(late, 'a1')]).toEqual([{ a1: [90, 60], a2: [120, 30] }, rowOf(late, 'a2') + 1]);
    });
    test('that row is as loud as the one it came from, and a locked row is never used for it', () => {
        const next = remove(project({ audio: [clip('a1', [0, 120]), clip('a2', [150, 30])], tracks: { 'audio-0': { muted: true, solo: true }, 'audio-1': { muted: true, solo: true, locked: true } } }), 'v2');
        expect(next.tracks[rowOf(next, 'a1')]).toMatchObject({ kind: 'audio', muted: true, solo: true, locked: false });
    });
    test('two sounds that lay over each other before may still do so', () => {
        const film = project({ audio: [clip('a1', [0, 120]), clip('a2', [100, 40])] }), next = remove(film, 'v2');
        expect([places(next.audio), next.tracks.length]).toEqual([{ a1: [0, 120], a2: [100, 40] }, film.tracks.length]);
    });
    test('a locked row stays as it is', () => {
        const next = remove(project({ audio: [clip('a1', [0, 240])], text: [words('t1', [160, 30])], tracks: { 'audio-0': { locked: true }, 'text-0': { locked: true } } }), 'v2');
        expect([places(next.video), places(next.audio), places(next.text)]).toEqual([{ v1: [0, 90], v3: [90, 90] }, { a1: [0, 240] }, { t1: [160, 30] }]);
    });
});

describe('a narration', () => {
    const captions = [said('t1', [10, 60]), said('t2', [95, 50]), said('t3', [160, 70])];
    const silent = { waveforms: { v1: [], v2: [], v3: [] } };
    test('keeps its captions and its last words when a silent picture goes', () => {
        const next = remove(project({ audio: [clip('a1', [0, 240])], text: captions }), 'v2', silent);
        expect([places(next.video), places(next.audio), places(next.text)]).toEqual([{ v1: [0, 90], v3: [90, 90] }, { a1: [0, 240] }, places(captions)]);
    });
    test('with a piece for each scene loses the captions of the scene that went, and keeps its piece on a row of its own', () => {
        const audio = THREE.map(({ start, len }, k) => clip(`a${k + 1}`, [start, len]));
        const next = remove(project({ audio, text: captions }), 'v2', silent);
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [0, 90], a2: [90, 60], a3: [90, 90] }, { t1: [10, 60], t3: [100, 70] }]);
        expect(rowOf(next, 'a2')).toBe(rowOf(next, 'a3') + 1);
    });
    test('that began on the deleted clip takes its captions with it', () => {
        const next = remove(project({ audio: [clip('a1', [120, 120])], text: [said('t1', [200, 30])] }), 'v2', silent);
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [90, 120] }, { t1: [170, 30] }]);
    });
    test('with typed captions keeps in step too: it loses what lay on the deleted clip', () => {
        const next = remove(project({ audio: [clip('a1', [120, 120])], text: [words('t1', [170, 30], { caption: true })] }), 'v2', silent);
        expect([next.audio.map(({ start, len, in: from }) => [start, len, from]), places(next.text)]).toEqual([[[90, 90, 30]], { t1: [110, 30] }]);
    });
    test('over clips with sound of their own counts as the voice when it is the louder one', () => {
        const quiet = project({ video: THREE.map(picture => ({ ...picture, volume: .3 })), audio: [clip('a1', [0, 240])], text: captions });
        const next = remove(quiet, 'v2', { waveforms: { v1: [1], v2: [1], v3: [1] } });
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [0, 240] }, places(captions)]);
    });
    test('stops with the film once it has said its last caption', () => {
        expect(places(remove(project({ audio: [clip('a1', [0, 240])], text: captions.slice(0, 2) }), 'v2', silent).audio)).toEqual({ a1: [0, 180] });
    });
    test('is not the music when the clips talk from another row', () => {
        const row = { 'audio-1': {} }, music = clip('a9', [0, 240], { trackId: 'audio-1' });
        const taken = THREE.map((picture, k) => clip(`a${k + 1}`, [picture.start, picture.len], { mediaId: picture.mediaId }));
        const apart = remove(project({ video: THREE.map(picture => ({ ...picture, volume: 0 })), audio: [...taken, music], text: captions, tracks: row }), 'v2');
        expect([places(apart.audio).a9, places(apart.text)]).toEqual([[0, 180], { t1: [10, 60], t3: [100, 70] }]);
        const unseenTalk = remove(project({ video: [...PHOTOS, clip('v4', [0, 240], row2)], audio: [music], text: captions, tracks: { ...row, 'video-1': { hidden: true } } }), 'v2');
        expect([places(unseenTalk.audio).a9, places(unseenTalk.text)]).toEqual([[0, 180], { t1: [10, 60], t3: [100, 70] }]);
    });
    test('is told from longer music under it', () => {
        const next = remove(project({ audio: [clip('a1', [0, 240]), clip('a2', [5, 230], { trackId: 'audio-1' })], text: captions, tracks: { 'audio-1': {} } }), 'v2', silent);
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [0, 180], a2: [5, 230] }, places(captions)]);
    });
    test('has to be heard, and is not the clips once their row is muted', () => {
        const unheard = remove(project({ audio: [clip('a1', [0, 240])], text: captions, tracks: { 'audio-0': { muted: true } } }), 'v2', silent);
        expect([places(unheard.audio), places(unheard.text)]).toEqual([{ a1: [0, 180] }, { t1: [10, 60], t3: [100, 70] }]);
        const over = remove(project({ audio: [clip('a1', [0, 240])], text: captions, tracks: { 'video-0': { muted: true } } }), 'v2', { waveforms: { v1: [1], v2: [1], v3: [1] } });
        expect([places(over.audio), places(over.text)]).toEqual([{ a1: [0, 240] }, places(captions)]);
    });
    test('is not mistaken for music under clips that talk', () => {
        const next = remove(project({ audio: [clip('a1', [0, 240])], text: captions }), 'v2', { waveforms: { v1: [1], v2: [1], v3: [1] } });
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [0, 180] }, { t1: [10, 60], t3: [100, 70] }]);
    });
});

describe('pictures on other rows', () => {
    test('move with the clips they lie on, or stay when they were there already', () => {
        expect(places(remove(project({ video: [...THREE, clip('v4', [170, 30], row2)] }), 'v2').video).v4).toEqual([110, 30]);
        expect(places(remove(project({ video: [...THREE, clip('v4', [20, 50], row2)] }), 'v2').video).v4).toEqual([20, 50]);
    });
    test('a still picture that runs across the cut gets shorter, so a logo and the music stop with the film', () => {
        const next = remove(project({ video: [...PHOTOS, clip('v4', [0, 240], { ...row2, mediaId: 'photo4' })], audio: [clip('a1', [0, 240])] }), 'v2');
        expect([places(next.video), places(next.audio)]).toEqual([{ v1: [0, 90], v3: [90, 90], v4: [0, 180] }, { a1: [0, 180] }]);
    });
    test('a video that runs across the cut loses the same stretch, and so does its own sound on another row', () => {
        const talk = { ...row2, mediaId: 'film4' }, next = remove(project({ video: [...THREE, clip('v4', [60, 120], { ...talk, volume: 0, transition: 10 })], audio: [clip('a1', [60, 120], { mediaId: 'film4' })] }), 'v2');
        const parts = (items: readonly Clip[]) => items.filter(({ mediaId }) => mediaId === 'film4').map(({ start, len, in: from, transition }) => [start, len, from, transition]);
        expect([parts(next.video), parts(next.audio)]).toEqual([[[60, 30, 0, 10], [90, 30, 90, 0]], [[60, 30, 0, 0], [90, 30, 90, 0]]]);
    });
    test('that lay on the deleted clip stay whole, in front of the picture that follows', () => {
        const next = remove(project({ video: [...THREE, clip('v4', [20, 40], row2), clip('v5', [90, 60], row2)] }), 'v1');
        expect([places(next.video), rowOf(next, 'v4')]).toEqual([{ v2: [0, 60], v3: [60, 90], v4: [0, 40], v5: [0, 60] }, rowOf(next, 'v5') + 1]);
        expect(next.tracks[rowOf(next, 'v4')]).toMatchObject({ kind: 'video', locked: false, hidden: false });
    });
    test('keep their own sound with them, and a row that is hidden gets a hidden one', () => {
        const film = project({ video: [...THREE, clip('v4', [110, 30], row2), clip('v5', [150, 90], row2)], audio: [clip('a1', [95, 10]), clip('a2', [110, 30], { mediaId: 'film4' })], tracks: { 'video-1': { hidden: true } } });
        const next = remove(film, 'v2');
        expect([places(next.video).v4, places(next.audio).a2, places(next.audio).a1]).toEqual([[90, 30], [90, 30], [90, 10]]);
        expect([rowOf(next, 'a1') === rowOf(next, 'a2'), rowOf(next, 'v4') === rowOf(next, 'v5') + 1, next.tracks[rowOf(next, 'v4')].hidden]).toEqual([false, true, true]);
    });
    test('that stick out of the deleted clip by less than half a second count as lying on it', () => {
        const laid = (place: Place) => remove(project({ video: [...THREE, clip('v4', place, row2)], text: [words('t1', place)] }), 'v2');
        expect([places(laid([85, 70]).video).v4, places(laid([85, 70]).text)]).toEqual([[85, 70], {}]);
        expect([places(laid([60, 90]).video).v4, places(laid([60, 90]).text)]).toEqual([[60, 30], { t1: [60, 30] }]);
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

describe('nothing that was not picked is lost', () => {
    test('music and typed captions under photos: the music stops with the film and the captions follow their photos', () => {
        const next = remove(project({ video: PHOTOS, audio: [clip('a1', [0, 240])], text: [words('t1', [10, 50], { caption: true }), words('t2', [160, 50], { caption: true })] }), 'v2');
        expect([places(next.audio), places(next.text)]).toEqual([{ a1: [0, 180] }, { t1: [10, 50], t2: [100, 50] }]);
    });
    test('a clip moves to another row that is free before a new row is made', () => {
        const roomy = project({ video: [...THREE, clip('v4', [20, 40], row2), clip('v5', [90, 60], row2), clip('v6', [200, 40], { trackId: 'video-2' })], tracks: { 'video-2': {} } });
        const next = remove(roomy, 'v1');
        expect([next.tracks.length, next.video.find(({ id }) => id === 'v4')?.trackId]).toEqual([roomy.tracks.length, 'video-2']);
    });
    test('but never to a row further in front, where it could cover something else', () => {
        const rows = { 'video-2': {}, 'video-3': {} }, video = [...THREE, clip('v4', [20, 40], row2), clip('v5', [90, 60], row2), clip('v6', [60, 60], { trackId: 'video-2' }), clip('v7', [200, 40], { trackId: 'video-3' })];
        const next = remove(project({ video, tracks: rows }), 'v1');
        expect([rowOf(next, 'v4'), rowOf(next, 'v6')]).toEqual([rowOf(next, 'v5') + 1, rowOf(next, 'v5') + 2]);
    });
    test('a project with all the clips it can hold gets a shorter clip, not one more', () => {
        const main = Array.from({ length: 38 }, (_, k) => clip(`v${k + 1}`, [k * 20, 20])), across = (id: string, trackId: string) => clip(id, [0, 760], { trackId, mediaId: 'film1' });
        const next = remove(project({ video: [...main, across('v39', 'video-1'), across('v40', 'video-2')], tracks: { 'video-2': {} }, seq: 40 }), 'v5');
        expect([next.video.length, places(next.video).v6, places(next.video).v39, places(next.video).v40]).toEqual([40, [80, 20], [0, 80], [0, 740]]);
    });
    test('when the project has no row left for a clip, the gap stays instead', () => {
        const rows = Object.fromEntries(Array.from({ length: 12 }, (_, k) => [`text-${k + 1}`, {}]));
        const full = project({ video: [...THREE, clip('v4', [20, 40], row2), clip('v5', [90, 60], row2)], text: ['text-0', ...Object.keys(rows)].map((trackId, k) => words(`t${k}`, [200, 20], { trackId })), tracks: rows });
        expect(full.tracks).toHaveLength(16);
        const next = remove(full, 'v1');
        expect(places(next.video)).toEqual({ v2: [90, 60], v3: [150, 90], v4: [20, 40], v5: [90, 60] });
    });
    test('what goes with a person is known beforehand, so a locked row can stop the delete', () => {
        const behind = { ...project({}), text: [words('t1', [160, 30], { behindSubject: 'v3' }), words('t2', [160, 30])] };
        expect(deletedWith(behind, [{ track: 'video', id: 'v3' }])).toEqual([{ track: 'video', id: 'v3' }, { track: 'text', id: 't1' }]);
        expect(deletedWith(behind, [{ track: 'video', id: 'v2' }])).toEqual([{ track: 'video', id: 'v2' }]);
    });
});
