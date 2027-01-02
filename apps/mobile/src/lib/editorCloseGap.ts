import { closeEmptied, endMusic, soundsLeft, total, type Closing, type Sounds } from '../../../../app/veyrnox/_lib/editorClosing.mjs';
import { inStep, mayBeVoice, speakingSounds } from '../../../../app/veyrnox/_lib/editorSounds.mjs';
import { heldBy, range, shownClips, uncoveredStretches } from '../../../../app/veyrnox/_lib/editorSpans.mjs';
import { clipAt, pruneEmptiedExtraTracks, type Clip, type Selection, type Timeline } from './nativeEditorModel';

/**
 * Deletes a freeze frame. Adding one pushes only its own row along, so only that row comes back, by the time that nothing else on it fills,
 * with any sound taken out of its pictures. Music still stops with the film.
 */
function giveBack(timeline: Timeline, id: string, { music }: Sounds): Timeline {
    const frozen = timeline.video.find(clip => clip.id === id), others = timeline.video.filter(clip => clip.id !== id); if (!frozen) return timeline;
    const row = others.filter(({ trackId }) => trackId === frozen.trackId), free = uncoveredStretches([range(frozen)], row.map(range)), locked = heldBy(timeline, 'locked');
    const back = (clip?: Clip) => clip ? total(free.filter(({ to }) => to <= clip.start)) : 0;
    const audio = timeline.audio.map(sound => locked(sound) ? sound : { ...sound, start: Math.max(0, sound.start - back(row.find(clip => inStep(sound, clip)))) });
    return endMusic(timeline, { ...timeline, video: others.map(clip => row.includes(clip) ? { ...clip, start: clip.start - back(clip) } : clip), audio }, music);
}

/** What a delete takes away: the clips that were picked, and words and pictures set behind a person who goes, which have no place without that person. */
export function deletedWith(timeline: Timeline, targets: readonly Selection[]): Selection[] {
    const gone = new Set(targets.map(({ id }) => id));
    return [...targets, ...(['video', 'text'] as const).flatMap(track => (timeline[track] as readonly { id: string; behindSubject?: string }[])
        .filter(({ behindSubject, id }) => !!behindSubject && gone.has(behindSubject) && !gone.has(id)).map(({ id }) => ({ track, id })))];
}

/**
 * Deletes clips and closes the film up where nothing is left, as one change. Where something else is left, and where closing would harm a sound
 * or make a film that cannot be saved, the clips go and the rest stays where it is. Rows that this leaves empty go too.
 */
export function removeAndClose(timeline: Timeline, targets: readonly Selection[], { unseen, waveforms, accepts }: Closing): Timeline {
    const all = deletedWith(timeline, targets), rows = [...timeline.video, ...timeline.audio, ...timeline.text].map(({ trackId }) => trackId);
    const frozen = all.filter(target => clipAt(timeline, target)?.freezeFrame !== undefined), dropped = new Set(all.filter(target => !frozen.includes(target)).map(({ id }) => id));
    const kept = ({ id }: { id: string }) => !dropped.has(id), left: Timeline = { ...timeline, video: timeline.video.filter(kept), audio: timeline.audio.filter(kept), text: timeline.text.filter(kept) };
    const sounds = soundsLeft(timeline, left, speakingSounds(timeline, waveforms)), finished = (film: Timeline) => pruneEmptiedExtraTracks(frozen.reduce((before, { id }) => giveBack(before, id, sounds), film), rows);
    return shownClips(left).some(({ id }) => !frozen.some(target => target.id === id)) ? closeEmptied(timeline, left, sounds, { unseen, accepts }, finished).film : finished(left);
}

/** Whether a delete shortened a sound that may be a voice. That music stops with a shorter film is what anyone expects, so it is not worth a notice. */
export const shortenedVoice = (before: Timeline, after: Timeline) => before.audio.some(sound => mayBeVoice(before, sound) && after.audio.some(({ id, len }) => id === sound.id && len < sound.len));
