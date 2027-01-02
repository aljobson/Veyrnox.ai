import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { deletedWith, removeAndClose, shortenedVoice } from '../src/lib/editorCloseGap';
import { originalAudioFrames, originalAudioMedia, originalAudioPreset } from '../src/lib/editorOriginalAudio';
import type { UnseenClips } from '../src/lib/editorUnseen';
import { chooseLocale, t as say } from '../src/lib/i18n';
import { LOCALE_CODES } from '../src/lib/i18n/locales';
import { emptyTimeline, type Clip, type EditorTrack, type Selection, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';

type Place = [start: number, len: number];
type Places = Record<string, Place>;
const ROWS = { v: 'video-0', a: 'audio-0', t: 'text-0' } as Record<string, string>;
/** A sound is a long song that is cut off where its clip ends, unless a test says otherwise. */
const clip = (id: string, [start, len]: Place, extra: Partial<Clip> = {}): Clip => ({ id, mediaId: id[0] === 'a' ? 'song' : `film${id.slice(1)}`, start, len, in: 0, trackId: ROWS[id[0]], volume: 1, transition: 0, rate: 1, ...extra });
/** A sound that plays to the end of its file. */
const take = (id: string, place: Place, extra: Partial<Clip> = {}) => clip(id, place, { mediaId: `take${place[1]}`, ...extra });
/** A line that someone speaks, in a file of its own that it plays from beginning to end. */
const line = (k: number, place: Place) => clip(`a${k}`, place, { mediaId: `take${'0'.repeat(k)}${place[1]}` });
/** One of the Editor's own sounds, from beginning to end. */
const own = (id: string, start: number, preset: string) => clip(id, [start, originalAudioFrames(preset)], { mediaId: preset });
/** A recording made in the Editor. */
const voice = (id: string, place: Place) => clip(id, place, { mediaId: 'voice' });
/** The sound of a picture, once it is on a row of its own. */
const taken = (id: string, picture: Clip, tail = 0) => clip(id, [picture.start, picture.len + tail], { mediaId: picture.mediaId, in: picture.in });
const words = (id: string, [start, len]: Place, extra: Partial<TextClip> = {}): TextClip => ({ id, text: id, start, len, x: .5, y: .8, size: 7, trackId: ROWS.t, ...extra });
const typed = (id: string, place: Place) => words(id, place, { caption: true });
/** A caption that the phone made from speech: its words have real times. */
const said = (id: string, place: Place): TextClip => words(id, place, { caption: true, words: [{ text: id, start: 0, len: place[1] }], wordsEstimated: false });
const mediaOf = (id: string) => originalAudioPreset(id) ? originalAudioMedia(id, id) : ({ id, name: id === 'voice' ? 'Voiceover 12:03' : id, frames: id.startsWith('take') ? Number(id.slice(4)) : 9000, ...(/^(song|take|voice)/.test(id) ? { kind: 'audio', hasAudio: true, width: 0, height: 0 }
    : id.startsWith('photo') ? { kind: 'image', frames: 1, hasAudio: false, width: 1280, height: 720 } : { kind: 'video', hasAudio: true, width: 1280, height: 720 }) });
const row2 = { trackId: 'video-1' }, photo = { mediaId: 'photo4' }, locked = { locked: true };
const mask = { version: 1, mediaId: 'mask', category: 'person', sourceFrame: 0 } as Clip['semanticMask'];
/** v1 0-90, v2 90-150, v3 150-240 on the main row, unless a test lays them out itself. */
const THREE = [clip('v1', [0, 90]), clip('v2', [90, 60]), clip('v3', [150, 90])];
const silently = (pictures: readonly Clip[]) => pictures.map(picture => ({ ...picture, volume: 0 }));
const PHOTOS = THREE.map((picture, k) => ({ ...picture, mediaId: `photo${k + 1}` }));
/** v1, v2 and so on, each 150 long, one after another. */
const inARow = (count: number) => Array.from({ length: count }, (_, k) => clip(`v${k + 1}`, [k * 150, 150], { mediaId: `photo${k + 1}` }));
type Film = Partial<Omit<Timeline, 'tracks'>> & { tracks?: Record<string, Partial<EditorTrack>> };
function project({ video = THREE, audio = [], text = [], tracks = {}, ...rest }: Film = {}): Timeline {
    const base = emptyTimeline(), [first] = base.tracks;
    const media = Object.fromEntries([...video, ...audio].flatMap(({ mediaId, semanticMask }) => [mediaId!, ...(semanticMask ? [semanticMask.mediaId] : [])]).map(id => [id, mediaOf(id === 'mask' ? 'photo' : id)]).map(([id, media]) => [id, { ...media as object, id }]));
    const more = Object.keys(tracks).filter(id => id !== 'video-1' && !base.tracks.some(track => track.id === id)).map(id => ({ ...first, id, kind: id.split('-')[0] as EditorTrack['kind'], name: id }));
    const rows = [first, { ...first, id: 'video-1', name: 'Video 2' }, ...more.filter(({ kind }) => kind === 'video'), ...base.tracks.slice(1), ...more.filter(({ kind }) => kind !== 'video')].map(track => ({ ...track, ...tracks[track.id] }));
    const made = { ...base, seq: 20, media, tracks: rows, video, audio, text, ...rest } as Timeline;
    expect(validateSequence(made)).toBeNull();
    return made;
}
type Known = { unseen?: UnseenClips; waveforms?: Record<string, number[]> };
const SILENT: Known = { waveforms: { v1: [], v2: [], v3: [] } }, LOUD: Known = { waveforms: { v1: [1], v2: [1], v3: [1] } };
function remove(timeline: Timeline, ids: string, { unseen = {}, waveforms = {} }: Known = {}) {
    const before = JSON.stringify(timeline);
    const targets: Selection[] = ids.split(' ').map(id => ({ track: id[0] === 'v' ? 'video' : id[0] === 'a' ? 'audio' : 'text', id }));
    const next = removeAndClose(timeline, targets, { unseen, waveforms, accepts: film => validateSequence(film) === null });
    expect(JSON.stringify(timeline)).toBe(before);
    expect(validateSequence(next)).toBeNull();
    return next;
}
const places = ({ video, audio, text }: Timeline): Places => Object.fromEntries([...video, ...audio, ...text].map(({ id, start, len }) => [id, [start, len]]));
const after = (film: Film, ids: string, known?: Known) => places(remove(project(film), ids, known));
/** As it was, less the clips that were picked. */
const only = (film: Film, ids: string) => Object.fromEntries(Object.entries(places(project(film))).filter(([id]) => !ids.split(' ').includes(id)));

describe('the film closes up where nothing is left', () => {
    test('in the middle, at the start and at the end', () => {
        expect(after({}, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90] });
        expect(after({}, 'v1')).toEqual({ v2: [0, 60], v3: [60, 90] });
        expect(after({}, 'v3')).toEqual({ v1: [0, 90], v2: [90, 60] });
    });
    test('for several clips at once, and on whatever row they lay', () => {
        expect(after({ video: [...THREE, clip('v4', [240, 30])] }, 'v1 v3')).toEqual({ v2: [0, 60], v4: [60, 30] });
        const spread = [THREE[0], { ...THREE[1], ...row2 }, THREE[2]];
        expect(after({ video: spread }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90] });
        expect(after({ video: spread }, 'v1')).toEqual({ v2: [0, 60], v3: [60, 90] });
    });
    test('and everything that comes later follows: pictures on other rows, sounds, words and markers', () => {
        const marker = (id: string, frame: number) => ({ id, frame, label: id, color: '#3ee6c4' });
        const film = { video: [...THREE, clip('v4', [20, 50], row2), clip('v5', [170, 30], row2)], audio: [take('a1', [30, 20]), take('a2', [170, 20])], text: [words('t1', [10, 30]), words('t2', [150, 90])] };
        expect(after(film, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], v4: [20, 50], v5: [110, 30], a1: [30, 20], a2: [110, 20], t1: [10, 30], t2: [90, 90] });
        expect(remove(project({ markers: [marker('m1', 40), marker('m2', 120), marker('m3', 200)] }), 'v2').markers.map(({ frame }) => frame)).toEqual([40, 90, 140]);
    });
    test('and a gap that was there before is left alone', () => {
        expect(after({ video: [THREE[0], THREE[1], clip('v3', [200, 90])] }, 'v2')).toEqual({ v1: [0, 90], v3: [140, 90] });
    });
    test('but deleting the only picture leaves the words and the music where they are', () => {
        const film = { video: [THREE[0]], audio: [clip('a1', [0, 120])], text: [words('t1', [10, 30])] };
        expect(after(film, 'v1')).toEqual(only(film, 'v1'));
    });
    test('unless the project could not be saved like that: then only the clip goes', () => {
        const film = { audio: [clip('a1', [0, 240])] };
        expect(places(removeAndClose(project(film), [{ track: 'video', id: 'v2' }], { unseen: {}, waveforms: {}, accepts: () => false }))).toEqual(only(film, 'v2'));
    });
});

describe('only the clip goes while another picture is there', () => {
    test('behind it', () => {
        const film = { video: [...THREE, clip('v4', [100, 30], row2)], audio: [clip('a1', [0, 240])], text: [words('t1', [160, 30])] }, sameRow = { video: [...THREE, clip('v4', [90, 60])] };
        for (const stays of [film, sameRow]) expect(after(stays, 'v4')).toEqual(only(stays, 'v4'));
    });
    test('in front of it: the next clip does not slide under that one', () => {
        for (const extra of [{}, photo, { semanticMask: mask }, { ...photo, semanticMask: mask }]) {
            const film = { video: [...inARow(3), clip('v4', [150, 150], { ...row2, ...extra })] };
            expect(after(film, 'v2')).toEqual(only(film, 'v2'));
        }
    });
    test('as when a backdrop goes from behind a whole film: the clips, their words and the music stay', () => {
        const front = [clip('v2', [0, 300], row2), clip('v3', [300, 300], row2), clip('v4', [600, 300], row2)];
        const film = { video: [clip('v1', [0, 900], { mediaId: 'photo1' }), ...front], audio: [clip('a1', [0, 900])], text: [words('t1', [30, 60]), said('t2', [330, 60]), words('t3', [640, 60])] };
        expect(after(film, 'v1')).toEqual(only(film, 'v1'));
    });
    test('on a row that is hidden', () => {
        const film = { video: [...THREE, clip('v4', [90, 60], row2)], tracks: { 'video-1': { hidden: true } } };
        for (const id of ['v2', 'v4']) expect(after(film, id)).toEqual(only(film, id));
    });
    test('and where that one ends, the rest closes up', () => {
        expect(after({ video: [THREE[0], clip('v2', [90, 150]), clip('v3', [60, 90], { ...row2, semanticMask: mask })], text: [words('t1', [10, 30]), words('t2', [100, 30])] }, 'v1')).toEqual({ v2: [30, 150], v3: [0, 90], t2: [40, 30] });
        expect(after({ video: [...THREE, clip('v4', [120, 90], row2)] }, 'v2', { unseen: { v2: [{ from: 120, to: 150 }], v3: [{ from: 150, to: 210 }] } })).toEqual({ v1: [0, 90], v3: [120, 90], v4: [90, 90] });
    });
    test('but a still picture in front that runs across, such as a logo, gets shorter, and so does the music', () => {
        const film = { video: [...PHOTOS, clip('v4', [0, 240], { ...row2, ...photo })], audio: [clip('a1', [0, 240])] };
        expect(after(film, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], v4: [0, 180], a1: [0, 180] });
        // One with its background cut out cannot be shortened without losing that.
        const person = { ...film, video: [...PHOTOS, clip('v4', [0, 240], { ...row2, ...photo, semanticMask: mask })] };
        expect(after(person, 'v2')).toEqual(only(person, 'v2'));
        // It filled the frame, so there was nothing to see behind it.
        expect(after(film, 'v2', { unseen: { v2: [{ from: 90, to: 150 }] } })).toEqual(only(film, 'v2'));
    });
    test('and not one that was put on the deleted clip alone, give or take half a second', () => {
        const laid = (place: Place) => ({ video: [...THREE, clip('v4', place, { ...row2, ...photo })] });
        for (const place of [[90, 60], [80, 70], [90, 74]] as Place[]) expect(after(laid(place), 'v2')).toEqual(only(laid(place), 'v2'));
        expect(after(laid([60, 90]), 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], v4: [60, 30] });
    });
});

describe('only the clip goes while its time is still needed by a sound', () => {
    test('taken out of the clip, until that is deleted too, in either order', () => {
        const pictures = silently(THREE), film = { video: pictures, audio: pictures.map((picture, k) => taken(`a${k + 1}`, picture)), text: [typed('t1', [100, 30]), typed('t2', [160, 30])] };
        const closed = { v1: [0, 90], v3: [90, 90], a1: [0, 90], a3: [90, 90], t2: [100, 30] };
        expect(after(film, 'v2')).toEqual(only(film, 'v2'));
        expect(after(film, 'v2 a2')).toEqual(closed);
        expect(places(remove(remove(project(film), 'a2'), 'v2'))).toEqual(closed);
        expect(places(remove(remove(project({ ...film, text: [film.text[1]] }), 'v2'), 'a2'))).toEqual(closed);
    });
    test('taken out of a clip that dissolved into the next one', () => {
        const pictures = silently([THREE[0], THREE[1], { ...THREE[2], transition: 30 }]), film = { video: pictures, audio: [taken('a2', pictures[1], 30)] };
        expect(after(film, 'v2')).toEqual(only(film, 'v2'));
        expect(places(remove(remove(project(film), 'v2'), 'a2'))).toEqual({ v1: [0, 90], v3: [90, 90] });
        // The end of the first clip's sound runs on under the dissolve, and now it does so under the next clip.
        const before = { video: silently([THREE[0], { ...THREE[1], transition: 30 }, THREE[2]]), audio: [taken('a1', THREE[0], 30), { ...taken('a3', THREE[2]), trackId: 'audio-1' }], tracks: { 'audio-1': {} } };
        expect(after(before, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 120], a3: [90, 90] });
    });
    test('taken out of a picture that it begins well before, or runs on well after, so no one is cut short or speaks over someone else', () => {
        const [v1, v2, v3] = silently(THREE), later = { ...v3, in: 100 }, early = clip('a3', [105, 135], { mediaId: 'film3', in: 55 });
        expect(after({ video: [v1, v2, later], audio: [taken('a1', v1), early] }, 'v2')).toEqual({ v1: [0, 90], v3: [135, 90], a1: [0, 90], a3: [90, 135] });
        expect(after({ video: [v1, { ...later, start: 90 }], audio: [{ ...early, start: 45 }] }, 'v1')).toEqual({ v3: [45, 90], a3: [0, 135] });
        // Only its end runs on under a dissolve, so one that comes after its picture changes nothing.
        expect(after({ video: [v1, { ...later, start: 90 }, clip('v4', [180, 60], { volume: 0, transition: 60 })], audio: [{ ...early, start: 45 }] }, 'v1')).toEqual({ v3: [45, 90], v4: [135, 60], a3: [0, 135] });
        expect(after({ video: [v1, v2, v3], audio: [taken('a1', v1, 45), taken('a3', v3)] }, 'v2')).toEqual({ v1: [0, 90], v3: [135, 90], a1: [0, 135], a3: [135, 90] });
    });
    test('that would part from its own picture: it began under the clip, before its picture did', () => {
        const [v1, v2] = silently([THREE[0], clip('v2', [90, 200])]), v4 = clip('v4', [130, 170], { ...row2, in: 70, volume: 0 });
        const film = { video: [v1, v2, v4], audio: [clip('a1', [60, 80], { mediaId: 'film4' })] };
        expect(after(film, 'v2')).toEqual(only(film, 'v2'));
    });
    test('that runs on under several pieces of one clip', () => {
        const pieces = silently(THREE).map(piece => ({ ...piece, mediaId: 'film1', in: piece.start })), film = { video: pieces, audio: [clip('a1', [0, 240], { mediaId: 'film1' })] };
        expect(after(film, 'v2')).toEqual(only(film, 'v2'));
    });
    test('taken out of a video, once its picture is gone too', () => {
        const film = { video: PHOTOS, audio: [clip('a1', [0, 240], { mediaId: 'film9' })] };
        for (const id of ['v2', 'v3']) expect(after(film, id)).toEqual(only(film, id));
    });
    test('that was put on the clip and nowhere else, until that is deleted too', () => {
        const film = { video: PHOTOS, audio: [take('a1', [90, 60])] };
        expect(after(film, 'v2')).toEqual(only(film, 'v2'));
        expect(places(remove(remove(project(film), 'v2'), 'a1'))).toEqual({ v1: [0, 90], v3: [90, 90] });
        expect(after({ ...film, audio: [take('a1', [150, 90])] }, 'v3')).toEqual({ v1: [0, 90], v2: [90, 60], a1: [150, 90] });
        expect(after({ ...film, audio: [take('a1', [100, 20])] }, 'v2')).toEqual({ v1: [0, 90], v3: [110, 90], a1: [90, 20] });
        // Most of this one lies on the clip before.
        expect(after({ ...film, audio: [take('a1', [78, 20])] }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [78, 20] });
    });
    test('recorded in the Editor, here or on the website, in any language and whatever it is called now', () => {
        const film = { video: PHOTOS, audio: [voice('a1', [0, 170])], text: [typed('t1', [160, 40])] };
        expect(after(film, 'v2')).toEqual(only(film, 'v2'));
        const named = (name: string, sourceName?: string) => { const made = project(film); return { ...made, media: { ...made.media, voice: { ...made.media.voice, name, ...(sourceName ? { sourceName } : {}) } } }; };
        const here = LOCALE_CODES.map(locale => { chooseLocale(locale); return say('editorVoiceover.name', { time: '12:03' }); }); chooseLocale('en');
        const website = LOCALE_CODES.map(locale => /voiceover\.name": "([^"]+) \{time\}"/.exec(readFileSync(join(__dirname, '../../../lib/i18n/messages/app', locale, 'editor-voiceover.mjs'), 'utf8'))![1]);
        for (const name of [...here, ...website, 'voiceover-2026-12-31T10-00-00-000Z.webm']) expect([name, places(remove(named(name), 'v2'))]).toEqual([name, only(film, 'v2')]);
        expect(places(remove(named('Second take', here[3]), 'v2'))).toEqual(only(film, 'v2'));
        expect(places(remove(named('Rain on a roof'), 'v2'))).toMatchObject({ v3: [90, 90], a1: [0, 170] });
    });
    test('recorded in the Editor, as far as that goes and however short the clip', () => {
        expect(after({ video: PHOTOS, audio: [voice('a1', [30, 100]), voice('a2', [150, 90])] }, 'v2')).toEqual({ v1: [0, 90], v3: [130, 90], a1: [30, 100], a2: [130, 90] });
        // One that only just reaches onto the clip keeps its place by its own picture, as long as two of them do not speak at once for it.
        expect(after({ video: PHOTOS, audio: [voice('a1', [5, 90]), voice('a2', [143, 80])] }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [5, 90], a2: [83, 80] });
        const close = { video: PHOTOS, audio: [voice('a1', [5, 95]), voice('a2', [140, 80])] };
        const blink = { video: [PHOTOS[0], { ...PHOTOS[1], len: 10 }, { ...PHOTOS[2], start: 100 }], audio: [voice('a1', [0, 190])] };
        for (const film of [close, blink]) expect(after(film, 'v2')).toEqual(only(film, 'v2'));
    });
    test('and two recordings that each reach a moment onto the clip meet for less than half a second', () => {
        const film = (len: number) => ({ video: inARow(3), audio: [voice('a1', [20, len]), voice('a3', [292, 100])] });
        expect(after(film(136), 'v2')).toEqual({ v1: [0, 150], v3: [150, 150], a1: [20, 136], a3: [142, 100] });
        expect(after(film(137), 'v2')).toEqual(only(film(137), 'v2'));
    });
    test('and an older gap closes too, once the last sound on it is deleted', () => {
        const film = { video: [THREE[0], THREE[2]], audio: [take('a1', [95, 20]), take('a2', [125, 20])] };
        expect(after({ ...film, audio: [take('a1', [105, 20])] }, 'a1')).toEqual({ v1: [0, 90], v3: [90, 90] });
        expect(after(film, 'a1 a2')).toEqual({ v1: [0, 90], v3: [90, 90] });
        expect(after(film, 'a1')).toEqual({ v1: [0, 90], v3: [130, 90], a2: [105, 20] });
        // What the deleted sound played under the pictures beside the gap stays.
        expect(after({ ...film, audio: [take('a1', [80, 40]), film.audio[1]] }, 'a1')).toEqual({ v1: [0, 90], v3: [120, 90], a2: [95, 20] });
        expect(after({ ...film, audio: [film.audio[0], take('a2', [125, 40])] }, 'a2')).toEqual({ v1: [0, 90], v3: [125, 90], a1: [95, 20] });
    });
    test('but deleting a sound closes nothing else: not a gap that it only played across, nor one with words on it', () => {
        const gap = [THREE[0], THREE[2]], across = { video: gap, audio: [clip('a1', [0, 240])] }, title = { video: gap, audio: [take('a1', [90, 60])], text: [words('t1', [95, 50])] };
        const end = { audio: [clip('a1', [0, 320]), take('a2', [250, 40]), take('a3', [300, 40])] };
        const plain = { audio: [take('a1', [0, 60]), take('a2', [60, 60])], text: [words('t1', [0, 30]), words('t2', [30, 30])] };
        for (const [film, id] of [[across, 'a1'], [title, 'a1'], [end, 'a2'], [plain, 'a1'], [plain, 't1']] as [Film, string][]) expect(after(film, id)).toEqual(only(film, id));
    });
});

describe('a voice is told from music by its captions', () => {
    const captions = [said('t1', [10, 60]), said('t2', [95, 50]), said('t3', [160, 70])], closed = { t1: [10, 60], t3: [100, 70] };
    test('made from the sound when the pictures are silent, or are not as loud', () => {
        const film = { audio: [clip('a1', [0, 240])], text: captions }, quiet = { ...film, video: THREE.map(picture => ({ ...picture, volume: .3 })) }, muted = { ...film, tracks: { 'video-0': { muted: true } } };
        for (const [spoken, known] of [[film, SILENT], [quiet, LOUD], [muted, LOUD]] as [Film, Known][]) expect(after(spoken, 'v2', known)).toEqual(only(spoken, 'v2'));
    });
    test('and when it is as loud as the pictures but plays most of its file, which a song under a short film does not', () => {
        // The second one is a memo that was cut where the film ends.
        for (const film of [{ audio: [take('a1', [0, 170])], text: captions.slice(0, 2) }, { audio: [clip('a1', [0, 240], { mediaId: 'take400' })], text: captions }]) expect(after(film, 'v2', LOUD)).toEqual(only(film, 'v2'));
        expect(after({ audio: [clip('a1', [0, 240])], text: captions }, 'v2', LOUD)).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 180], ...closed });
    });
    test('and when one of its captions runs from one clip into another, as the words of a clip cannot', () => {
        for (const place of [[75, 40], [60, 31], [89, 61]] as Place[]) {
            const film = { audio: [clip('a1', [0, 240])], text: [captions[2], said('t4', place)] };
            expect(after(film, 'v2', LOUD)).toEqual(only(film, 'v2'));
            expect(after({ ...film, audio: [clip('a1', [0, 240], { volume: .2 })] }, 'v2', LOUD)).toMatchObject({ v3: [90, 90], a1: [0, 180] });
        }
        // A clip that was split plays on, and so do its words.
        const talk = THREE.map(piece => ({ ...piece, mediaId: 'film1', in: piece.start + 20 })), film = { video: talk, audio: [clip('a1', [0, 240])], text: [captions[0], said('t4', [75, 90])] };
        expect(after(film, 'v2', LOUD)).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 180], t1: [10, 60], t4: [75, 30] });
        for (const other of [{ in: 400 }, { mediaId: 'film2' }]) { const jump = { ...film, video: [talk[0], { ...talk[1], ...other }, talk[2]] }; expect(after(jump, 'v2', LOUD)).toEqual(only(jump, 'v2')); }
    });
    test('and when the pictures turn out to be silent. Until their sound is read, as it never is for a clip that is only in the Library, they may be what speaks', () => {
        const film = { audio: [clip('a1', [0, 240])], text: captions }, memo = { ...film, audio: [clip('a1', [0, 240], { mediaId: 'take400' })] };
        for (const levels of [[], [0, 0]]) expect(after(film, 'v2', { waveforms: { v1: levels, v2: levels, v3: levels } })).toEqual(only(film, 'v2'));
        expect(after(film, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 180], ...closed });
        expect(after(memo, 'v2')).toEqual(only(memo, 'v2'));
    });
    test('and when they were translated, typed or imported, as long as it is not a song under a short film', () => {
        const translated = captions.map(text => ({ ...text, wordsEstimated: true })), plain = captions.map(({ id, start, len }) => typed(id, [start, len]));
        for (const text of [translated.slice(0, 2), plain.slice(0, 2)]) for (const sound of [take('a1', [0, 170]), clip('a1', [0, 240], { mediaId: 'take400' })]) { const film = { video: PHOTOS, audio: [sound], text }; expect(after(film, 'v2')).toEqual(only(film, 'v2')); }
        expect(after({ video: PHOTOS, audio: [clip('a1', [0, 240])], text: plain }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 180], ...closed });
        // The phone gives the words of a translation times, worked out from the ones that were said.
        const memo = { video: PHOTOS, audio: [clip('a1', [0, 240])], text: translated };
        expect(after(memo, 'v2')).toEqual(only(memo, 'v2'));
        // A title says nothing about who speaks.
        expect(after({ video: PHOTOS, audio: [take('a1', [0, 170])], text: [words('t1', [10, 60])] }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 170], t1: [10, 60] });
    });
    test("but never the Editor's own music, which a project names, however much of it plays", () => {
        for (const text of [captions, captions.map(({ id, start, len }) => typed(id, [start, len]))]) for (const known of [LOUD, SILENT, {}])
            expect(after({ audio: [own('a1', 0, 'bright-pluck')], text }, 'v2', known)).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 180], ...closed });
    });
    test('and from longer music under it', () => {
        const film = { audio: [clip('a1', [0, 240]), clip('a2', [5, 230], { trackId: 'audio-1' })], text: captions, tracks: { 'audio-1': {} } };
        expect(after(film, 'v2', SILENT)).toEqual(only(film, 'v2'));
        expect(after({ ...film, audio: [film.audio[0], clip('a2', [5, 80], { trackId: 'audio-1' })], text: captions.slice(0, 1) }, 'v2', SILENT)).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 180], a2: [5, 80], t1: [10, 60] });
    });
    test('and a piece for each scene goes with its scene', () => {
        const film = { video: PHOTOS, audio: THREE.map(({ start, len }, k) => take(`a${k + 1}`, [start, len])), text: captions };
        expect(after(film, 'v2')).toEqual(only(film, 'v2'));
        expect(after(film, 'v2 a2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 90], a3: [90, 90], ...closed });
    });
    test('but music under clips that talk is not the voice, from whatever row they talk', () => {
        const music = clip('a9', [0, 240], { trackId: 'audio-1' }), tracks = { 'audio-1': {} }, pictures = silently(THREE), talk = { waveforms: { a1: [1], a2: [1], a3: [1], v4: [1], v5: [1] } };
        expect(after({ video: pictures, audio: [...pictures.map((picture, k) => taken(`a${k + 1}`, picture)), music], text: captions, tracks }, 'v2 a2', talk)).toMatchObject({ a9: [0, 180], ...closed });
        // A talking clip on a hidden row is still heard.
        expect(after({ video: [...PHOTOS, clip('v4', [0, 90], row2), clip('v5', [150, 90], row2)], audio: [music], text: [captions[0], captions[2]], tracks: { ...tracks, 'video-1': { hidden: true } } }, 'v2', talk)).toMatchObject({ a9: [0, 180], ...closed });
    });
    test('and a voice that is muted or turned down for now is still one, as is the voice that is heard instead', () => {
        const film = { video: PHOTOS, audio: [clip('a1', [0, 240])], text: captions }, tracks = { 'audio-0': { muted: true }, 'audio-1': {} };
        expect(after({ ...film, tracks }, 'v2')).toEqual(only(film, 'v2'));
        expect(after({ ...film, audio: [clip('a1', [0, 240], { volume: 0 })] }, 'v2')).toEqual(only(film, 'v2'));
        // Of two takes with one of them silenced, the longer one keeps its time, whichever it is.
        for (const len of [85, 240]) for (const silenced of [{ tracks }, { tracks: { 'audio-1': {} }, volume: 0 }]) {
            const takes = { ...film, audio: [clip('a1', [0, len], silenced.volume === 0 ? { volume: 0 } : {}), clip('a2', [0, 325 - len], { trackId: 'audio-1', mediaId: 'song2' })], text: captions.slice(0, 1), tracks: silenced.tracks };
            expect(after(takes, 'v2')).toEqual(only(takes, 'v2'));
        }
        expect(after({ ...film, video: THREE, audio: [clip('a1', [0, 240], { volume: 0 })] }, 'v2', LOUD)).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 180], ...closed });
    });
});

describe('music and effects', () => {
    test('music under the film plays on without a jump and still stops with it', () => {
        const [music, ...more] = remove(project({ audio: [clip('a1', [0, 240], { fadeOut: 30 })] }), 'v2').audio;
        expect([music.start, music.len, music.in, music.fadeOut, more.length]).toEqual([0, 180, 0, 30, 0]);
        expect(after({ audio: [clip('a1', [0, 240])], text: [words('t1', [100, 100]), words('t2', [160, 30])] }, 'v3')).toMatchObject({ a1: [0, 150] });
    });
    test('music that stopped with a picture still stops with it', () => {
        expect(after({ audio: [clip('a1', [0, 150])] }, 'v2')).toMatchObject({ a1: [0, 90] });
        // An older gap comes before the last clip. Without that clip it is no longer part of the film.
        const late = { video: [THREE[0], THREE[1], clip('v3', [200, 90])] };
        expect(after({ ...late, audio: [clip('a1', [0, 290])] }, 'v3')).toMatchObject({ a1: [0, 150] });
        expect(after({ ...late, audio: [clip('a1', [0, 290])], text: [words('t1', [160, 30])] }, 'v3')).toMatchObject({ a1: [0, 190], t1: [160, 30] });
    });
    test('music that is deleted with a clip does not hold on to the music that is left', () => {
        const film = { audio: [clip('a1', [0, 240]), clip('a2', [110, 130], { trackId: 'audio-1' })], tracks: { 'audio-1': {} } };
        expect(after(film, 'v2 a1')).toEqual({ v1: [0, 90], v3: [90, 90], a2: [90, 90] });
    });
    test('music goes on under a voice that was left on the last clip', () => {
        const film = { video: PHOTOS, audio: [clip('a1', [0, 240]), voice('a2', [100, 100])], tracks: { 'audio-1': {} } };
        expect(after({ ...film, audio: [film.audio[0], { ...film.audio[1], trackId: 'audio-1' }] }, 'v3')).toEqual({ v1: [0, 90], v2: [90, 60], a1: [0, 200], a2: [100, 100] });
    });
    test('music that stopped anywhere else never outlasts the last picture by more than it did', () => {
        for (const [len, left] of [[230, 180], [200, 180], [170, 170], [270, 210]]) expect(after({ audio: [clip('a1', [0, len])] }, 'v2')).toMatchObject({ a1: [0, left] });
    });
    test('one song gives way to the next, which begins with its own beginning', () => {
        const songs = [clip('a5', [0, 300]), clip('a6', [300, 300], { in: 40 })], next = remove(project({ video: inARow(4), audio: songs }), 'v2');
        expect(next.audio.map(({ start, len, in: from }) => [start, len, from])).toEqual([[0, 150, 0], [150, 300, 40]]);
        expect(after({ video: inARow(3), audio: [clip('a4', [0, 150]), clip('a5', [160, 290])], text: [typed('t6', [320, 60])] }, 'v2')).toEqual({ v1: [0, 150], v3: [150, 150], a4: [0, 150], a5: [150, 150], t6: [170, 60] });
        expect(after({ audio: [clip('a1', [0, 120]), clip('a2', [145, 95])] }, 'v2')).toMatchObject({ a1: [0, 85], a2: [85, 95] });
    });
    test('a sound that plays to its own end stays whole, or the gap stays', () => {
        for (const audio of [[take('a1', [0, 240])], [take('a1', [0, 200])], [take('a1', [0, 120]), take('a2', [150, 70])], [take('a1', [115, 65]), take('a2', [180, 65])], [take('a1', [20, 250])]]) {
            const film = { video: PHOTOS, audio };
            expect(after(film, 'v2')).toEqual(only(film, 'v2'));
        }
        const takes = { video: Array.from({ length: 4 }, (_, k) => clip(`v${k + 1}`, [k * 90, 90], { mediaId: `photo${k}` })), audio: [take('a5', [0, 200]), take('a6', [200, 100]), take('a7', [300, 60])] };
        expect(after(takes, 'v1')).toEqual(only(takes, 'v1'));
        expect(after({ video: PHOTOS, audio: [take('a1', [0, 170])] }, 'v2')).toMatchObject({ v3: [90, 90], a1: [0, 170] });
    });
    test("but the Editor's own music stops with the film, and stays whole only while there is room", () => {
        expect(after({ audio: [own('a1', 0, 'bright-pluck')] }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 180] });
        expect(after({ video: inARow(4), audio: [own('a5', 0, 'slow-bells')] }, 'v2')).toEqual({ v1: [0, 150], v3: [150, 150], v4: [300, 150], a5: [0, 360] });
        // Played twice to fill the film, it begins again where it did.
        expect(after({ video: inARow(4), audio: [own('a5', 0, 'slow-bells'), { ...own('a6', 360, 'slow-bells'), len: 240 }] }, 'v2')).toEqual({ v1: [0, 150], v3: [150, 150], v4: [300, 150], a5: [0, 210], a6: [210, 240] });
        const pieces = { audio: [{ ...own('a1', 0, 'bright-pluck'), len: 120 }, { ...own('a2', 120, 'bright-pluck'), in: 120, len: 120 }] };
        expect(after(pieces, 'v2')).toEqual(only(pieces, 'v2'));
    });
    test('and so does one that was trimmed by hand, which stops where nothing else does with most of its file played', () => {
        const trimmed = (place: Place, file: string) => ({ video: PHOTOS, audio: [clip('a1', place, { mediaId: file })] });
        expect(after(trimmed([0, 230], 'take260'), 'v2')).toEqual(only(trimmed([0, 230], 'take260'), 'v2'));
        expect(after(trimmed([0, 230], 'take600'), 'v2')).toMatchObject({ v3: [90, 90], a1: [0, 180] });
        expect(after(trimmed([0, 240], 'take260'), 'v2')).toMatchObject({ v3: [90, 90], a1: [0, 180] });
        expect(after(trimmed([0, 240], 'take250'), 'v2')).toEqual(only(trimmed([0, 240], 'take250'), 'v2'));
        const backwards = (from: number) => ({ video: PHOTOS, audio: [clip('a1', [0, 240], { in: from, reverse: true })] });
        expect(after(backwards(2000), 'v2')).toMatchObject({ v3: [90, 90], a1: [0, 180] });
        expect(after(backwards(239), 'v2')).toEqual(only(backwards(239), 'v2'));
    });
    test('one gap that has to stay does not hold back another', () => {
        const film = { video: inARow(4), audio: [take('a1', [310, 280])] };
        expect(after(film, 'v3')).toEqual(only(film, 'v3'));
        expect(after(film, 'v1 v3')).toEqual({ v2: [0, 150], v4: [300, 150], a1: [160, 280] });
    });
    test('nor does an older gap beside it', () => {
        const film = { video: [PHOTOS[0], PHOTOS[1], { ...PHOTOS[2], start: 200 }], audio: [take('a1', [152, 16]), take('a2', [170, 125])] };
        expect(after(film, 'v2 a1')).toEqual({ v1: [0, 90], v3: [140, 90], a2: [110, 125] });
        // Where both close they are one stretch: this sound began well before the next clip, not just before it.
        expect(after({ ...film, audio: [film.audio[0], take('a2', [140, 85])] }, 'v2 a1')).toEqual({ v1: [0, 90], v3: [90, 90], a2: [90, 85] });
    });
    test('the first piece of a song gives way once the second is deleted too', () => {
        expect(after({ audio: [clip('a1', [10, 190]), clip('a2', [200, 40], { in: 190 })] }, 'v1 a2')).toEqual({ v2: [0, 60], v3: [60, 90], a1: [0, 110] });
    });
    test('a song in two pieces is never left without the end of the first', () => {
        const film = { video: PHOTOS, audio: [clip('a1', [0, 120]), clip('a2', [120, 120], { in: 120, volume: .4 })] };
        expect(after(film, 'v2')).toEqual(only(film, 'v2'));
    });
    test('one that began on the deleted clip begins where that was, whole while there is room', () => {
        for (const sound of [take('a1', [120, 80]), clip('a1', [120, 80])]) expect(after({ audio: [sound] }, 'v2')).toMatchObject({ a1: [90, 80] });
    });
    test('a sound taken out of a picture still begins as long before it as it did', () => {
        const [v1, v2, v3] = silently(THREE), sound = clip('a3', [140, 100], { mediaId: 'film3', in: 90 });
        expect(after({ video: [v1, v2, { ...v3, in: 100 }], audio: [sound] }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a3: [80, 100] });
        // Nothing comes before the film begins, and it stays in step.
        const [first] = remove(project({ video: [v1, { ...v3, start: 90, in: 100 }], audio: [{ ...sound, start: 80 }] }), 'v1').audio;
        expect([first.start, first.len, first.in]).toEqual([0, 90, 100]);
    });
    test('one that begins just before a later clip still does', () => {
        for (const sound of [take('a1', [140, 60]), clip('a1', [140, 100])]) expect(after({ audio: [sound] }, 'v2')).toMatchObject({ v3: [90, 90], a1: [80, sound.len] });
        expect(after({ audio: [take('a1', [80, 60])] }, 'v1')).toMatchObject({ v2: [0, 60], a1: [0, 60] });
    });
    test.each([[135, 30], [138, 30], [132, 30], [120, 60]])('the same short effect on every cut stays on its cut, and two may play at once (%i, %i)', (start, len) => {
        const film = { video: inARow(4), audio: [0, 1, 2].map(k => take(`a${k + 5}`, [start + k * 150, len])) };
        expect(after(film, 'v2')).toEqual({ v1: [0, 150], v3: [150, 150], v4: [300, 150], a5: [start, len], a6: [start, len], a7: [start + 150, len] });
        expect(after(film, 'v4')).toEqual({ v1: [0, 150], v2: [150, 150], v3: [300, 150], a5: [start, len], a6: [start + 150, len], a7: [start + 300, len] });
    });
    test('such an effect may play over a voice too', () => {
        const swish = (id: string, start: number) => take(id, [start, 30], { trackId: 'audio-1' }), film = { video: inARow(3), audio: [0, 1, 2].map(k => voice(`a${k + 1}`, [k * 150, 150])).concat(swish('a8', 135), swish('a9', 285)), tracks: { 'audio-1': {} } };
        expect(after(film, 'v2 a2')).toEqual({ v1: [0, 150], v3: [150, 150], a1: [0, 150], a3: [150, 150], a8: [135, 30], a9: [135, 30] });
    });
    test('such an effect rings out after the last clip, also when it was trimmed: it is never cut like music', () => {
        const whole = own('a5', 140, 'glass-shimmer'), sweep = own('a5', 130, 'rising-sweep');
        for (const sound of [whole, { ...sweep, len: 60 }, { ...sweep, len: 45 }, { ...sweep, start: 100, len: 75 }]) expect(after({ video: inARow(2), audio: [sound] }, 'v2')).toEqual({ v1: [0, 150], a5: [sound.start, sound.len] });
        expect(after({ video: inARow(3), audio: [clip('a5', [135, 30]), clip('a6', [285, 30])] }, 'v3')).toEqual({ v1: [0, 150], v2: [150, 150], a5: [135, 30], a6: [285, 30] });
    });
    test('but a short piece of a longer sound is not an effect, so it never lies over the next piece', () => {
        const pieces = { video: inARow(3), audio: [take('a5', [110, 50]), take('a6', [290, 50])].map((piece, k) => ({ ...piece, mediaId: 'take100', in: k * 50 })) };
        expect(after(pieces, 'v2')).toEqual(only(pieces, 'v2'));
    });
    test('nor is a short last piece of a song that was laid twice, so the two never play at once', () => {
        expect(after({ video: inARow(3), audio: [clip('a5', [0, 190]), clip('a6', [200, 40])] }, 'v1')).toEqual({ v2: [0, 150], v3: [150, 150], a5: [0, 50], a6: [50, 40] });
        expect(after({ video: inARow(3), audio: [own('a5', 0, 'bright-pluck'), { ...own('a6', 245, 'bright-pluck'), len: 45 }] }, 'v1')).toEqual({ v2: [0, 150], v3: [150, 150], a5: [0, 95], a6: [95, 45] });
    });
    test('nor does such an effect keep the gap under the end or the start of a longer sound', () => {
        const rest = { v1: [0, 150], v3: [150, 150], v4: [300, 150] };
        expect(after({ video: inARow(4), audio: [take('a5', [60, 140]), take('a6', [285, 30]), take('a7', [435, 30])] }, 'v2')).toEqual({ ...rest, a5: [60, 140], a6: [135, 30], a7: [285, 30] });
        expect(after({ video: inARow(4), audio: [take('a5', [135, 30]), take('a6', [300, 100]), take('a7', [435, 30])] }, 'v2')).toEqual({ ...rest, a5: [135, 30], a6: [150, 100], a7: [285, 30] });
    });
    test('but a short sound that is heard once may be a line that someone speaks: it stays whole and clear of the others', () => {
        const spoken = (...lines: Place[]) => ({ video: inARow(3), audio: lines.map((place, k) => line(k + 1, place)) });
        expect(after(spoken([20, 50], [126, 50], [276, 50]), 'v1 a1')).toEqual({ v2: [0, 150], v3: [150, 150], a2: [0, 50], a3: [126, 50] });
        expect(after(spoken([105, 60]), 'v1')).toEqual({ v2: [0, 150], v3: [150, 150], a1: [0, 60] });
        for (const film of [spoken([20, 50], [138, 45], [288, 55]), spoken([60, 120], [290, 45])]) expect(after(film, 'v2')).toEqual(only(film, 'v2'));
    });
    test("one of the Editor's own effects stays on its cut although it is heard once", () => {
        // It rises for two seconds before the cut.
        expect(after({ video: inARow(3), audio: [own('a5', 240, 'rising-sweep')] }, 'v2')).toEqual({ v1: [0, 150], v3: [150, 150], a5: [90, 90] });
        const talk = { video: inARow(3), audio: [voice('a1', [0, 150]), voice('a3', [300, 150]), { ...own('a5', 240, 'rising-sweep'), trackId: 'audio-1' }], tracks: { 'audio-1': {} } };
        expect(after(talk, 'v2')).toEqual({ v1: [0, 150], v3: [150, 150], a1: [0, 150], a3: [150, 150], a5: [90, 90] });
    });
    test('a notice says when a sound that may be a voice got shorter, not when music did', () => {
        const told = (sound: Clip) => { const film = project({ audio: [sound] }), next = remove(film, 'v2'); expect(next.audio[0].len).toBe(180); return shortenedVoice(film, next); };
        expect([clip('a1', [0, 240], { mediaId: 'take260' }), clip('a1', [0, 240]), own('a1', 0, 'bright-pluck')].map(told)).toEqual([true, false, false]);
    });
    test('two sounds that lay over each other do so for no longer than before', () => {
        const film = { video: PHOTOS, audio: [take('a1', [60, 80]), take('a2', [120, 80])] };
        expect(after(film, 'v2')).toEqual(only(film, 'v2'));
        expect(after({ video: PHOTOS, audio: [clip('a1', [60, 80]), take('a2', [120, 70])] }, 'v2')).toMatchObject({ v3: [90, 90], a1: [60, 50], a2: [90, 70] });
    });
});

describe('words', () => {
    test('on the clip go with it and later ones follow their pictures', () => {
        expect(after({ text: [typed('t1', [10, 30]), typed('t2', [100, 30]), typed('t3', [160, 30])] }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], t1: [10, 30], t3: [100, 30] });
        expect(after({ text: [words('t1', [85, 70])] }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90] });
    });
    test('that run across the cut stay in one piece and get shorter', () => {
        expect(after({ text: [words('t1', [60, 120]), words('t2', [60, 60]), words('t3', [120, 60]), words('t4', [0, 240])] }, 'v2')).toMatchObject({ t1: [60, 60], t2: [60, 30], t3: [90, 30], t4: [0, 180] });
    });
    test('of a caption that loses its start keep their timing', () => {
        const spoken = words('t1', [120, 60], { caption: true, text: 'gone kept', words: [{ text: 'gone', start: 0, len: 30 }, { text: 'kept', start: 30, len: 30 }] });
        const [left] = remove(project({ text: [spoken] }), 'v2').text;
        expect([left.start, left.len, left.words?.find(({ text }) => text === 'kept')?.start]).toEqual([90, 30, 0]);
    });
    test('set behind a person go when that person is deleted, and move when they move', () => {
        const film = { video: [THREE[0], THREE[1], { ...THREE[2], semanticMask: mask }], text: [words('t1', [160, 30], { behindSubject: 'v3' })] };
        expect(after(film, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], t1: [100, 30] });
        expect(after(film, 'v3')).toEqual({ v1: [0, 90], v2: [90, 60] });
        const behind = project({ ...film, text: [...film.text, words('t2', [160, 30])] });
        expect(deletedWith(behind, [{ track: 'video', id: 'v3' }])).toEqual([{ track: 'video', id: 'v3' }, { track: 'text', id: 't1' }]);
        expect(deletedWith(behind, [{ track: 'video', id: 'v2' }])).toEqual([{ track: 'video', id: 'v2' }]);
    });
});

describe('a locked row cannot follow', () => {
    test('so nothing closes before its last picture, sound or words', () => {
        const rows = { video: [...THREE, clip('v4', [0, 240], { ...row2, ...photo })], audio: [clip('a1', [0, 240])], text: [words('t1', [160, 30])] };
        for (const row of ['video-1', 'audio-0', 'text-0']) expect(after({ ...rows, tracks: { [row]: locked } }, 'v2')).toEqual(only(rows, 'v2'));
        const apart = { video: [THREE[0], THREE[1], { ...THREE[2], ...row2 }], tracks: { 'video-1': locked } };
        expect(after(apart, 'v2')).toEqual(only(apart, 'v2'));
    });
    test('but it may end before the clip that goes', () => {
        expect(after({ audio: [clip('a1', [0, 90])], text: [words('t1', [10, 30])], tracks: { 'audio-0': locked, 'text-0': locked } }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [0, 90], t1: [10, 30] });
    });
});

describe('a freeze frame gives back the time that it took', () => {
    const frozen = { ...THREE[1], freezeFrame: 10, volume: 0 };
    test('on its own row only, which is all that adding one pushed along', () => {
        const film = { video: [THREE[0], frozen, THREE[2], clip('v4', [200, 20], row2)], audio: [clip('a1', [0, 180])], text: [words('t1', [160, 20]), words('t2', [100, 20])] };
        expect(after(film, 'v2')).toEqual({ ...only(film, 'v2'), v3: [90, 90] });
        expect(after({ video: film.video.slice(0, 3) }, 'v1 v2')).toEqual({ v3: [0, 90] });
    });
    test('as far as no other clip on its row fills it', () => {
        expect(after({ video: [clip('v1', [0, 120]), frozen, THREE[2]] }, 'v2')).toEqual({ v1: [0, 120], v3: [120, 90] });
    });
    test('and music that stopped with the film still does', () => {
        const film = { video: [THREE[0], frozen, THREE[2]] }, back = { v1: [0, 90], v3: [90, 90] };
        expect(after({ ...film, audio: [clip('a1', [0, 240])] }, 'v2')).toEqual({ ...back, a1: [0, 180] });
        expect(after({ ...film, audio: [clip('a1', [0, 260])] }, 'v2')).toEqual({ ...back, a1: [0, 200] });
        // Added before the freeze frame, it was not pushed along and has nothing to give back. A recording is never cut.
        expect(after({ ...film, audio: [clip('a1', [0, 180])] }, 'v2')).toEqual({ ...back, a1: [0, 180] });
        expect(after({ ...film, audio: [voice('a1', [0, 240])] }, 'v2')).toEqual({ ...back, a1: [0, 240] });
        expect(after({ ...film, audio: [clip('a1', [0, 240])], tracks: { 'audio-0': locked } }, 'v2')).toEqual({ ...back, a1: [0, 240] });
    });
    test('with the sound taken out of the pictures that come back', () => {
        const sound = taken('a1', THREE[2]), film = { video: silently([THREE[0], frozen, THREE[2]]), audio: [sound] };
        expect(after(film, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [90, 90] });
        expect(after({ ...film, tracks: { 'audio-0': locked } }, 'v2')).toEqual({ v1: [0, 90], v3: [90, 90], a1: [150, 90] });
    });
    test('and the sound that was under it keeps clear of the next clip when what came after the freeze frame goes too', () => {
        const whole = clip('v2', [90, 120], { mediaId: 'film2', volume: 0 }), pieces = [{ ...whole, len: 60 }, { ...whole, id: 'v5', start: 150, len: 60, in: 59, freezeFrame: 59 }, { ...whole, id: 'v6', start: 210, len: 60, in: 60 }];
        const film = { video: [THREE[0], ...pieces, clip('v7', [270, 90])], audio: [taken('a2', whole)] };
        expect(after(film, 'v5')).toEqual({ v1: [0, 90], v2: [90, 60], v6: [150, 60], v7: [210, 90], a2: [90, 120] });
        expect(after(film, 'v5 v6')).toEqual({ v1: [0, 90], v2: [90, 60], v7: [210, 90], a2: [90, 120] });
        expect(after({ ...film, audio: [] }, 'v5 v6')).toEqual({ v1: [0, 90], v2: [90, 60], v7: [150, 90] });
    });
});
