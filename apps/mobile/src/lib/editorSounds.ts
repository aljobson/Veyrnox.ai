import { trackAudible } from '../../../../app/veyrnox/_lib/editorSelection.mjs';
import { sourceFrame } from '../../../../app/veyrnox/_lib/editorSpeed.mjs';
import { end, overlap } from './editorUnseen';
import type { Clip, TextClip, Timeline } from './nativeEditorModel';

/** By clip: how loud it is along its length (useEditorTimelineWaveforms). */
export type Waveforms = Readonly<Record<string, readonly number[]>>;
/** Half a second: what is shorter than this was not meant. */
export const MOMENT = 15;

const loudness = (clip: Clip) => clip.volume ?? 1;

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

/** Two seconds. */
const EFFECT = 60;
/** A short sound that plays more than once from the same point in its file, such as one swish on every cut. One that is heard once may be a line that someone speaks. */
export function isEffect(timeline: Timeline, sound: Clip): boolean {
    const again = timeline.audio.filter(other => other.id !== sound.id && other.mediaId === sound.mediaId);
    return sound.len <= EFFECT && again.length > 0 && again.every(other => sourceFrame(other, 0) === sourceFrame(sound, 0));
}

/** How the website and the phone begin the name of a recording, in every language. A project keeps the name from the language that it was recorded in. */
const RECORDING = /^(voiceover|voz en off|voix off|narração|озвучка|旁白|配音|ナレーション|ボイスオーバー|보이스오버|वॉइसओवर|تعليق صوتي)/i;
function recorded(timeline: Timeline, sound: Clip): boolean {
    const media = timeline.media[sound.mediaId ?? ''];
    return [media?.name, media?.sourceName].some(name => RECORDING.test(name ?? ''));
}

/**
 * The added sounds that someone speaks: recordings made in the Editor, sound that was taken out of a video, and sounds with captions. A project
 * does not say which sound a caption belongs to. A louder clip under it always speaks it. A sound that plays little of its file, as a song does,
 * leaves it to a clip that is just as loud, and has no part in captions without word times, which were typed or imported. The words of a clip end
 * with that clip, or with its last piece when it was split, so a caption that runs on into another clip belongs to the sound. Of several added
 * sounds the shortest speaks, and a longer one is the music under it. One that is muted for now may be the voice as well.
 */
export function speakingSounds(timeline: Timeline, waveforms: Waveforms): ReadonlySet<string> {
    const played = (clip: Clip) => trackAudible(timeline, clip) && loudness(clip) > 0, ofVideo = (sound: Clip) => timeline.media[sound.mediaId ?? '']?.kind === 'video';
    // A clip whose sound was not read yet, which for one that is not on the phone never happens, may be what speaks.
    const clips = timeline.video.filter(clip => played(clip) && timeline.media[clip.mediaId ?? '']?.hasAudio && (waveforms[clip.id] ?? [1]).some(level => level > 0));
    const playsOn = (clip: Clip, next: Clip) => next.mediaId === clip.mediaId && next.start === end(clip) && Math.abs(sourceFrame(next, 0) - sourceFrame(clip, clip.len)) <= 1;
    const lastPiece = (clip: Clip): Clip => { const next = clips.find(other => playsOn(clip, other)); return next ? lastPiece(next) : clip; };
    const talking = clips.map(clip => ({ clip, until: end(lastPiece(clip)) }));
    const speaks = (sound: Clip, text: TextClip) => {
        const voice = playsMostOfIt(timeline, sound);
        return sound.start <= text.start && end(sound) >= end(text) && (voice || !!text.words?.length) && !talking.some(({ clip, until }) => loudness(clip) > loudness(sound) ? overlap(clip, text)
            : !voice && loudness(clip) === loudness(sound) && clip.start <= text.start && until >= end(text));
    };
    const speakers = timeline.text.filter(({ caption }) => caption).flatMap(text => {
        const able = timeline.audio.filter(sound => speaks(sound, text)).sort((a, b) => a.len - b.len);
        return [...able.filter(played).slice(0, 1), ...able.filter(sound => !played(sound))];
    });
    return new Set([...timeline.audio.filter(sound => ofVideo(sound) || recorded(timeline, sound)), ...speakers].map(({ id }) => id));
}
