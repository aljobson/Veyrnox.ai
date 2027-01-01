import { MOMENT, giveBack, shortened, takeOut } from './editorTakeOut';
import { end, heldBy, range, shownClips, uncoveredStretches, type Stretch, type UnseenClips } from './editorUnseen';
import { voicesOf, type Voices, type Waveforms } from './editorVoices';
import { clipAt, pruneEmptiedExtraTracks, type Clip, type Selection, type Timeline } from './nativeEditorModel';

/** Where the film would show nothing once these clips are gone. A clip over another one, or one that was not seen, leaves no hole. */
function holesLeft(timeline: Timeline, gone: ReadonlySet<string>, unseen: UnseenClips): Stretch[] {
    const locked = heldBy(timeline, 'locked'), row = (clip: Clip) => timeline.tracks.findIndex(({ id }) => id === clip.trackId);
    const shown = shownClips(timeline), left = shown.filter(({ id }) => !gone.has(id));
    const holes = shown.filter(({ id }) => gone.has(id)).flatMap(clip =>
        uncoveredStretches([range(clip)], [...left.filter(other => row(other) <= row(clip)).map(range), ...(unseen[clip.id] ?? [])]));
    // A later picture that cannot follow would leave the film out of step, so the hole stays.
    return uncoveredStretches(holes, []).filter(({ to }) => !timeline.video.some(clip => locked(clip) && clip.start >= to));
}

/** No sound outlasts the last picture by more than it did before, so the film does not end in black. Only a voice may finish what its captions say. */
function endWithFilm(was: Timeline, now: Timeline, voices: Voices): Timeline {
    const last = (timeline: Timeline) => Math.max(0, ...shownClips(timeline).map(end)), old = last(was), film = last(now), locked = heldBy(now, 'locked');
    const said = ({ id }: Clip) => voices.sure.has(id) ? Math.max(0, ...now.text.filter(text => voices.of.get(text.id) === id).map(end)) + MOMENT : 0;
    if (!film) return now;
    return { ...now, audio: now.audio.map(sound => {
        const before = was.audio.find(({ id }) => id === sound.id), latest = before ? Math.max(film + Math.max(0, end(before) - old), said(sound)) : Infinity;
        if (locked(sound) || end(sound) <= latest || latest - sound.start < MOMENT) return sound;
        return shortened(now, 'audio', sound, 0, end(sound) - latest) ?? sound;
    }) };
}

/** What a delete takes away: the clips that were picked, and words and pictures set behind a person who goes, which have no place without that person. */
export function deletedWith(timeline: Timeline, targets: readonly Selection[]): Selection[] {
    const gone = new Set(targets.map(({ id }) => id));
    return [...targets, ...(['video', 'text'] as const).flatMap(track => (timeline[track] as readonly { id: string; behindSubject?: string }[])
        .filter(({ behindSubject, id }) => !!behindSubject && gone.has(behindSubject) && !gone.has(id)).map(({ id }) => ({ track, id })))];
}

type Closing = { readonly unseen: UnseenClips; readonly waveforms: Waveforms; /** Whether the project could be saved with this film. */ readonly accepts: (timeline: Timeline) => boolean };

/**
 * Deletes clips and closes the film up where they were, as one change. Only a stretch that would show nothing closes, so deleting
 * a picture that lies over the film, or one behind another, moves nothing. Rows that this leaves empty go too. When the closed film
 * could not be saved, as in a project that is nearly full, the clips go and the rest stays where it is.
 */
export function removeAndClose(timeline: Timeline, targets: readonly Selection[], { unseen, waveforms, accepts }: Closing): Timeline {
    const all = deletedWith(timeline, targets), rows = [...timeline.video, ...timeline.audio, ...timeline.text].map(({ trackId }) => trackId);
    const frozen = all.filter(target => clipAt(timeline, target)?.freezeFrame !== undefined), dropped = new Set(all.filter(target => !frozen.includes(target)).map(({ id }) => id));
    const kept = ({ id }: { id: string }) => !dropped.has(id), voices = voicesOf(timeline, waveforms);
    const left: Timeline = { ...timeline, video: timeline.video.filter(kept), audio: timeline.audio.filter(kept), text: timeline.text.filter(kept) };
    const finished = (film: Timeline) => pruneEmptiedExtraTracks(frozen.reduce((left, { id }) => giveBack(left, id), film), rows);
    const holes = shownClips(timeline).some(({ id }) => !all.some(target => target.id === id)) ? holesLeft(timeline, dropped, unseen) : [];
    const closed = endWithFilm(timeline, finished([...holes].reverse().reduce((film, hole) => takeOut(film, hole, voices), left)), voices);
    return accepts(closed) ? closed : finished(left);
}
