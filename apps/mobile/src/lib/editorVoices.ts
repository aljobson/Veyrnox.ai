import { trackAudible } from '../../../../app/veyrnox/_lib/editorSelection.mjs';
import { sourceFrame } from '../../../../app/veyrnox/_lib/editorSpeed.mjs';
import { showsOwnSound } from './editorTimelineLayout';
import { end, overlap } from './editorUnseen';
import type { Clip, TextClip, Timeline } from './nativeEditorModel';

export type Waveforms = Readonly<Record<string, readonly number[]>>;
/** `of`: by caption, the added sound that may be speaking it. `sure`: the sounds that do speak, because a caption of theirs was made from speech. */
export type Voices = { readonly of: ReadonlyMap<string, string>; readonly sure: ReadonlySet<string> };

const loudness = (clip: Clip) => clip.volume ?? 1;
const madeFromSpeech = (text: TextClip) => !!text.words?.length && text.wordsEstimated === false;

/** Whether two clips play the same moment of the same file, as a sound does once it is taken out of its clip. */
export function inStep(a: Clip, b: Clip): boolean {
    const first = Math.max(a.start, b.start), last = Math.min(end(a), end(b)) - 1;
    return a.mediaId === b.mediaId && last >= first && [first, last].every(frame => Math.abs(sourceFrame(a, frame - a.start) - sourceFrame(b, frame - b.start)) <= 1);
}

/**
 * Which added sound each caption belongs to. A clip that is heard under a caption speaks it, unless the added sound is louder:
 * music under people who talk is not their voice. Sound taken out of a clip still speaks for that clip, and a hidden row is still heard.
 * Of several added sounds the shortest is the voice and a longer one the music under it.
 * A typed caption may belong to the picture just as well, so on its own it makes no sound a voice for sure.
 */
export function voicesOf(timeline: Timeline, waveforms: Waveforms): Voices {
    const heard = timeline.audio.filter(sound => trackAudible(timeline, sound) && loudness(sound) > 0), ofClips = new Set(heard.filter(sound => timeline.video.some(clip => inStep(sound, clip))));
    const talking = [...timeline.video.filter(clip => trackAudible(timeline, clip) && showsOwnSound(timeline, clip, waveforms)), ...ofClips];
    const sounds = heard.filter(sound => !ofClips.has(sound)).sort((a, b) => a.len - b.len);
    const speaker = (text: TextClip) => sounds.find(sound => sound.start <= text.start && end(sound) >= end(text)
        && !talking.some(clip => overlap(clip, text) && loudness(clip) >= loudness(sound)));
    const captions = timeline.text.flatMap(text => { const sound = text.caption ? speaker(text) : undefined; return sound ? [{ text, sound }] : []; });
    return { of: new Map(captions.map(({ text, sound }) => [text.id, sound.id])), sure: new Set(captions.filter(({ text }) => madeFromSpeech(text)).map(({ sound }) => sound.id)) };
}
