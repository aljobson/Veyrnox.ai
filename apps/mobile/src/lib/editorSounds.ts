import { trackAudible } from '../../../../app/veyrnox/_lib/editorSelection.mjs';
import { sourceFrame } from '../../../../app/veyrnox/_lib/editorSpeed.mjs';
import { showsOwnSound } from './editorTimelineLayout';
import { end, overlap } from './editorUnseen';
import { rawText, t } from './i18n';
import type { Clip, TextClip, Timeline } from './nativeEditorModel';

/** By clip: how loud it is along its length (useEditorTimelineWaveforms). */
export type Waveforms = Readonly<Record<string, readonly number[]>>;
/** Half a second: what is shorter than this was not meant. */
export const MOMENT = 15;

const loudness = (clip: Clip) => clip.volume ?? 1;
const madeFromSpeech = (text: TextClip) => !!text.caption && !!text.words?.length && text.wordsEstimated === false;

/** Whether two clips play the same moment of the same file, as a sound does once it is taken out of its clip. */
export function inStep(a: Clip, b: Clip): boolean {
    const first = Math.max(a.start, b.start), last = Math.min(end(a), end(b)) - 1;
    return a.mediaId === b.mediaId && last >= first && [first, last].every(frame => Math.abs(sourceFrame(a, frame - a.start) - sourceFrame(b, frame - b.start)) <= 1);
}

/** Whether a sound stops in the same frame as a picture or another sound, or where one begins. */
export const stopsWithAnother = (timeline: Timeline, sound: Clip) => [...timeline.video, ...timeline.audio].some(item => item.id !== sound.id && [item.start, end(item)].includes(end(sound)));

/** In frames of a sound's file: how many it plays, and how many come after those. */
function fileUse(timeline: Timeline, sound: Clip) {
    const first = sourceFrame(sound, 0), last = sourceFrame(sound, sound.len - 1);
    return { played: Math.abs(last - first) + 1, unplayed: sound.reverse ? last : (timeline.media[sound.mediaId ?? '']?.frames ?? 0) - 1 - last };
}
/** A long song under a short film plays little of its file. A voice plays most of it. */
export const playsMostOfIt = (timeline: Timeline, sound: Clip) => { const { played, unplayed } = fileUse(timeline, sound); return unplayed < played; };

/**
 * Whether a sound was cut to fit, as the Editor does with every song that is longer than the film: its file goes on after its end, and no
 * later clip plays that part. Such an end can move. A sound that plays to the end of its file has to stay whole, and so does one that
 * was trimmed by hand, which stops on its own with most of its file played.
 */
export function cutToFit(timeline: Timeline, sound: Clip, others: readonly Clip[] = timeline.audio): boolean {
    const last = sourceFrame(sound, sound.len - 1);
    const goesOn = (later: Clip) => later.mediaId === sound.mediaId && later.start >= end(sound) && (sourceFrame(later, 0) > last) !== !!sound.reverse;
    return fileUse(timeline, sound).unplayed >= MOMENT && (stopsWithAnother(timeline, sound) || !playsMostOfIt(timeline, sound)) && !others.some(goesOn);
}

/** A recording made in the Editor carries the name that the Editor gave it, on the website or on the phone. */
function recorded(timeline: Timeline, sound: Clip): boolean {
    const name = rawText(timeline.media[sound.mediaId ?? '']?.name ?? ''), [given] = rawText(t('editorVoiceover.name', { time: '\n' })).split('\n');
    return /^voiceover/i.test(name) || name.startsWith(given);
}

/**
 * The added sounds that someone speaks: recordings made in the Editor, and those that captions were made from. A project does not say where
 * a caption came from. A clip that is heard under it speaks it when it is louder than the added sound, or just as loud while that sound was
 * cut to fit, as a song is. Of several added sounds the shortest speaks, and a longer one is the music under it.
 */
export function speakingSounds(timeline: Timeline, waveforms: Waveforms): ReadonlySet<string> {
    const heard = timeline.audio.filter(sound => trackAudible(timeline, sound) && loudness(sound) > 0), ofClips = new Set(heard.filter(sound => timeline.video.some(clip => inStep(sound, clip))));
    const clips = [...timeline.video.filter(clip => trackAudible(timeline, clip) && showsOwnSound(timeline, clip, waveforms)), ...ofClips];
    const sounds = heard.filter(sound => !ofClips.has(sound)).sort((a, b) => a.len - b.len);
    const clipSpeaks = (text: TextClip, sound: Clip) => clips.some(clip => overlap(clip, text)
        && (loudness(clip) > loudness(sound) || loudness(clip) === loudness(sound) && cutToFit(timeline, sound)));
    const speakers = timeline.text.filter(madeFromSpeech).flatMap(text => sounds.find(sound => sound.start <= text.start && end(sound) >= end(text) && !clipSpeaks(text, sound)) ?? []);
    return new Set([...timeline.audio.filter(sound => recorded(timeline, sound)), ...speakers].map(({ id }) => id));
}
