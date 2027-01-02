import { trackAudible } from '../../../../app/veyrnox/_lib/editorSelection.mjs';
import { sourceFrame } from '../../../../app/veyrnox/_lib/editorSpeed.mjs';
import { spokenWords } from './editorCaptionShape';
import { originalAudioPreset } from './editorOriginalAudio';
import { end, overlap, type Span } from './editorUnseen';
import type { Clip, TextClip, Timeline } from './nativeEditorModel';

/** By clip: how loud it is along its length (useEditorTimelineWaveforms). */
export type Waveforms = Readonly<Record<string, readonly number[]>>;
/** Half a second: what is shorter than this was not meant. */
export const MOMENT = 15;

const loudness = (clip: Clip) => clip.volume ?? 1;
const idsOf = (sounds: readonly Clip[]): ReadonlySet<string> => new Set(sounds.map(({ id }) => id));
const played = (timeline: Timeline, clip: Clip) => trackAudible(timeline, clip) && loudness(clip) > 0;

/** Whether two clips play the same moment of the same file, as a sound does once it is taken out of its clip. */
export function inStep(a: Clip, b: Clip): boolean {
    const first = Math.max(a.start, b.start), last = Math.min(end(a), end(b)) - 1;
    return a.mediaId === b.mediaId && last >= first && [first, last].every(frame => Math.abs(sourceFrame(a, frame - a.start) - sourceFrame(b, frame - b.start)) <= 1);
}

/** Whether a sound stops in the same frame as a picture or another sound, or where one begins. */
export const stopsWithAnother = (timeline: Timeline, sound: Clip) => [...timeline.video, ...timeline.audio].some(item => item.id !== sound.id && [item.start, end(item)].includes(end(sound)));

/** What one of the Editor's own sounds is, which a project names: music or an effect. Nobody speaks in either. Undefined for any other sound. */
const ownSound = (timeline: Timeline, sound: Clip) => originalAudioPreset(timeline.media[sound.mediaId ?? '']?.originalAudio?.presetId ?? '')?.category;

/** In frames of a sound's file: how many it plays, and how many come after those. */
function fileUse(timeline: Timeline, sound: Clip) {
    const first = sourceFrame(sound, 0), last = sourceFrame(sound, sound.len - 1);
    return { played: Math.abs(last - first) + 1, unplayed: sound.reverse ? last : (timeline.media[sound.mediaId ?? '']?.frames ?? 0) - 1 - last };
}
/** A long song under a short film plays little of its file. A voice plays most of it. */
export const mayBeVoice = (timeline: Timeline, sound: Clip) => { const { played, unplayed } = fileUse(timeline, sound); return unplayed < played && !ownSound(timeline, sound); };

/**
 * Whether a sound was cut to fit, as the Editor does with every song that is longer than the film: its file goes on after its end, and no
 * later clip plays that part. Such an end can move, and so can that of the Editor's own music. Any other sound that plays to the end of its
 * file has to stay whole, and so does one that was trimmed by hand, which stops on its own with most of its file played. So does an effect.
 */
export function cutToFit(timeline: Timeline, sound: Clip, others: readonly Clip[] = timeline.audio): boolean {
    const last = sourceFrame(sound, sound.len - 1);
    const goesOn = (later: Clip) => later.mediaId === sound.mediaId && later.start >= end(sound) && (sourceFrame(later, 0) > last) !== !!sound.reverse;
    const cut = fileUse(timeline, sound).unplayed >= MOMENT && (stopsWithAnother(timeline, sound) || !mayBeVoice(timeline, sound));
    return !isEffect(timeline, sound) && (cut || ownSound(timeline, sound) === 'Music') && !others.some(goesOn);
}

/** Two seconds. */
const EFFECT = 60;
/** One of the Editor's own effects, or a sound that plays more than once from the same point in its file and is always short, such as one swish on every cut. Any other that is heard once may be a line that someone speaks. */
export function isEffect(timeline: Timeline, sound: Clip): boolean {
    const again = timeline.audio.filter(other => other.id !== sound.id && other.mediaId === sound.mediaId);
    return ownSound(timeline, sound) === 'Sound effects' || sound.len <= EFFECT && again.length > 0 && again.every(other => other.len <= EFFECT && sourceFrame(other, 0) === sourceFrame(sound, 0));
}

/** How the website and the phone begin the name of a recording, in every language. A project keeps the name from the language that it was recorded in. */
const RECORDING = /^(voiceover|voz en off|voix off|narração|озвучка|旁白|配音|ナレーション|ボイスオーバー|보이스오버|वॉइसओवर|تعليق صوتي)/i;
/** Whether someone surely speaks in a sound: a recording made in the Editor, or sound that was taken out of a video. */
export function isSpoken(timeline: Timeline, sound: Clip): boolean {
    const media = timeline.media[sound.mediaId ?? ''];
    return media?.kind === 'video' || [media?.name, media?.sourceName].some(name => RECORDING.test(name ?? ''));
}

/** The clips that can be heard. One whose sound was not read yet, which for one that is not on the phone never happens, may be heard. */
export const heardClips = (timeline: Timeline, waveforms: Waveforms): readonly Clip[] => timeline.video.filter(clip =>
    played(timeline, clip) && timeline.media[clip.mediaId ?? '']?.hasAudio && (waveforms[clip.id] ?? [1]).some(level => level > 0));

/** The clips that can be heard, and where their words end: with the clip, or with its last piece when it was split. */
function talkingClips(timeline: Timeline, waveforms: Waveforms): readonly { readonly clip: Clip; readonly until: number }[] {
    const clips = heardClips(timeline, waveforms);
    const playsOn = (clip: Clip, next: Clip) => next.mediaId === clip.mediaId && next.start === end(clip) && Math.abs(sourceFrame(next, 0) - sourceFrame(clip, clip.len)) <= 1;
    const lastPiece = (clip: Clip): Clip => { const next = clips.find(other => playsOn(clip, other)); return next ? lastPiece(next) : clip; };
    return clips.map(clip => ({ clip, until: end(lastPiece(clip)) }));
}

/**
 * By caption: the added sounds that can speak it, those that are heard first, and then the shortest. A project does not say which sound a caption
 * belongs to. A louder clip under it always speaks it. A sound that is no voice, such as a song, leaves it to a clip that is just as loud, and has
 * no part in captions without word times, which were typed or imported. A caption that runs on into another clip belongs to the sound.
 */
function captionSpeakers(timeline: Timeline, waveforms: Waveforms, voices: ReadonlySet<string>, isTimed: (caption: TextClip) => boolean): ReadonlyMap<string, readonly Clip[]> {
    const talking = talkingClips(timeline, waveforms);
    const speaks = (sound: Clip, text: TextClip) => {
        const voice = voices.has(sound.id);
        return !ownSound(timeline, sound) && sound.start <= text.start && end(sound) >= end(text) && (voice || isTimed(text)) && !talking.some(({ clip, until }) => loudness(clip) > loudness(sound) ? overlap(clip, text)
            : !voice && loudness(clip) === loudness(sound) && clip.start <= text.start && until >= end(text));
    };
    return new Map(timeline.text.filter(({ caption }) => caption).map(text => [text.id,
        timeline.audio.filter(sound => speaks(sound, text)).sort((a, b) => Number(played(timeline, b)) - Number(played(timeline, a)) || a.len - b.len)]));
}

/**
 * The added sounds that someone may speak: recordings made in the Editor, sound that was taken out of a video, and sounds with captions. Of
 * several sounds under a caption the shortest speaks, and a longer one is the music under it. One that is muted for now may be the voice as well.
 */
export function speakingSounds(timeline: Timeline, waveforms: Waveforms): ReadonlySet<string> {
    const able = captionSpeakers(timeline, waveforms, idsOf(timeline.audio.filter(sound => mayBeVoice(timeline, sound))), ({ words }) => !!words?.length);
    const speakers = [...able.values()].flatMap(sounds => sounds.filter((sound, k) => k === 0 || !played(timeline, sound)));
    return idsOf([...timeline.audio.filter(sound => isSpoken(timeline, sound)), ...speakers]);
}

/** In frames: as far as rounding can put a word past the clip that says it. */
const SLACK = 2;
/**
 * By caption: the added sound that it goes with, if one speaks it. A recording comes before any other sound. One that was cut to fit the film is
 * most likely a song. It only counts as a voice where the clips are silent or at most half as loud, where captions run across at least half of the
 * cuts, as lyrics do, or where it plays most of its file and a caption has words that no single clip can say. One caption that runs on past its
 * clip is not enough: that is also left when two were joined, or the clip was trimmed.
 */
export function captionVoices(timeline: Timeline, waveforms: Waveforms): ReadonlyMap<string, Clip> {
    const spoken = (sound: Clip) => isSpoken(timeline, sound), voices = idsOf(timeline.audio.filter(sound => spoken(sound) || mayBeVoice(timeline, sound) && !cutToFit(timeline, sound)));
    const isTimed = ({ wordsEstimated }: TextClip) => wordsEstimated === false, talking = talkingClips(timeline, waveforms);
    const wordsOf = (text: TextClip): readonly Span[] => { const said = spokenWords(text); return said.length ? said.map(({ start, len }) => ({ start: text.start + start, len })) : [text]; };
    const byOneClip = (text: TextClip) => talking.some(({ clip, until }) => wordsOf(text).every(word => clip.start - word.start <= SLACK && end(word) - until <= SLACK));
    const cuts = talking.map(({ clip }) => clip.start).filter(cut => talking.some(({ clip }) => clip.start < cut) && !talking.some(({ clip, until }) => clip.start < cut && until > cut));
    const crossed = cuts.filter(cut => timeline.text.some(text => isTimed(text) && cut - text.start > SLACK && end(text) - cut > SLACK)), areLyrics = crossed.length >= Math.max(1, cuts.length / 2);
    const drowns = (sound: Clip, text: TextClip) => talking.every(({ clip }) => !overlap(clip, text) || loudness(clip) <= loudness(sound) / 2);
    const speakers = (known: ReadonlySet<string>) => {
        const able = captionSpeakers(timeline, waveforms, known, isTimed);
        return new Map(timeline.text.flatMap((text): [string, Clip][] => {
            const sounds = able.get(text.id) ?? [], isVoice = (sound: Clip) => areLyrics || drowns(sound, text) || mayBeVoice(timeline, sound) && !byOneClip(text);
            const speaker = sounds.find(spoken) ?? sounds.find(({ id }) => known.has(id)) ?? sounds.find(isVoice);
            return speaker ? [[text.id, speaker]] : [];
        }));
    };
    return speakers(new Set([...voices, ...idsOf([...speakers(voices).values()])]));
}
