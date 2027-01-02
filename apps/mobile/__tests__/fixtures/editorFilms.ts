import { validateSequence } from '../../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { originalAudioFrames, originalAudioMedia, originalAudioPreset } from '../../src/lib/editorOriginalAudio';
import type { UnseenClips } from '../../src/lib/editorUnseen';
import { emptyTimeline, type Clip, type EditorTrack, type TextClip, type Timeline } from '../../src/lib/nativeEditorModel';

export type Place = [start: number, len: number];
export type Places = Record<string, Place>;
const ROWS = { v: 'video-0', a: 'audio-0', t: 'text-0' } as Record<string, string>;
/** A sound is a long song that is cut off where its clip ends, unless a test says otherwise. */
export const clip = (id: string, [start, len]: Place, extra: Partial<Clip> = {}): Clip => ({ id, mediaId: id[0] === 'a' ? 'song' : `film${id.slice(1)}`, start, len, in: 0, trackId: ROWS[id[0]], volume: 1, transition: 0, rate: 1, ...extra });
/** A sound that plays to the end of its file. */
export const take = (id: string, place: Place, extra: Partial<Clip> = {}) => clip(id, place, { mediaId: `take${place[1]}`, ...extra });
/** A line that someone speaks, in a file of its own that it plays from beginning to end. */
export const line = (k: number, place: Place) => clip(`a${k}`, place, { mediaId: `take${'0'.repeat(k)}${place[1]}` });
/** One of the Editor's own sounds, from beginning to end. */
export const own = (id: string, start: number, preset: string) => clip(id, [start, originalAudioFrames(preset)], { mediaId: preset });
/** A recording made in the Editor. */
export const voice = (id: string, place: Place) => clip(id, place, { mediaId: 'voice' });
/** The sound of a picture, once it is on a row of its own. */
export const taken = (id: string, picture: Clip, tail = 0) => clip(id, [picture.start, picture.len + tail], { mediaId: picture.mediaId, in: picture.in });
export const words = (id: string, [start, len]: Place, extra: Partial<TextClip> = {}): TextClip => ({ id, text: id, start, len, x: .5, y: .8, size: 7, trackId: ROWS.t, ...extra });
export const typed = (id: string, place: Place) => words(id, place, { caption: true });
/** A caption that the phone made from speech: its words have real times. */
export const said = (id: string, place: Place): TextClip => words(id, place, { caption: true, words: [{ text: id, start: 0, len: place[1] }], wordsEstimated: false });
const mediaOf = (id: string) => originalAudioPreset(id) ? originalAudioMedia(id, id) : ({ id, name: id === 'voice' ? 'Voiceover 12:03' : id, frames: id.startsWith('take') ? Number(id.slice(4)) : 9000, ...(/^(song|take|voice)/.test(id) ? { kind: 'audio', hasAudio: true, width: 0, height: 0 }
    : id.startsWith('photo') ? { kind: 'image', frames: 1, hasAudio: false, width: 1280, height: 720 } : { kind: 'video', hasAudio: true, width: 1280, height: 720 }) });
export const row2 = { trackId: 'video-1' }, photo = { mediaId: 'photo4' }, locked = { locked: true };
export const mask = { version: 1, mediaId: 'mask', category: 'person', sourceFrame: 0 } as Clip['semanticMask'];
export const silently = (pictures: readonly Clip[]) => pictures.map(picture => ({ ...picture, volume: 0 }));
export type Film = Partial<Omit<Timeline, 'tracks'>> & { tracks?: Record<string, Partial<EditorTrack>> };
/** A project with these clips on its rows, which the shared checks accept. */
export function filmOf({ video = [], audio = [], text = [], tracks = {}, ...rest }: Film): Timeline {
    const base = emptyTimeline(), [first] = base.tracks;
    const media = Object.fromEntries([...video, ...audio].flatMap(({ mediaId, semanticMask }) => [mediaId!, ...(semanticMask ? [semanticMask.mediaId] : [])]).map(id => [id, mediaOf(id === 'mask' ? 'photo' : id)]).map(([id, media]) => [id, { ...media as object, id }]));
    const more = Object.keys(tracks).filter(id => id !== 'video-1' && !base.tracks.some(track => track.id === id)).map(id => ({ ...first, id, kind: id.split('-')[0] as EditorTrack['kind'], name: id }));
    const rows = [first, { ...first, id: 'video-1', name: 'Video 2' }, ...more.filter(({ kind }) => kind === 'video'), ...base.tracks.slice(1), ...more.filter(({ kind }) => kind !== 'video')].map(track => ({ ...track, ...tracks[track.id] }));
    const made = { ...base, seq: 20, media, tracks: rows, video, audio, text, ...rest } as Timeline;
    expect(validateSequence(made)).toBeNull();
    return made;
}
export type Known = { unseen?: UnseenClips; waveforms?: Record<string, number[]> };
export const SILENT: Known = { waveforms: { v1: [], v2: [], v3: [] } }, LOUD: Known = { waveforms: { v1: [1], v2: [1], v3: [1] } };
export const places = ({ video, audio, text }: Timeline): Places => Object.fromEntries([...video, ...audio, ...text].map(({ id, start, len }) => [id, [start, len]]));
