import { sequenceTransitionAfter } from '../../../../app/veyrnox/_lib/editorSequence.mjs';
import { MOMENT, cutToFit, inStep, isEffect, mayBeVoice, speakingSounds, stopsWithAnother, type Waveforms } from './editorSounds';
import { trimItem } from './editorTimeline';
import { end, heldBy, range, shownClips, uncoveredStretches, type Span, type Stretch, type UnseenClips } from './editorUnseen';
import { clipAt, pruneEmptiedExtraTracks, type Clip, type Selection, type TextClip, type Timeline, type TrackKind } from './nativeEditorModel';

type Item = Clip | TextClip;
export type Sounds = { /** By sound that has to keep its time: from how many frames on its end keeps a stretch open. */ readonly bound: ReadonlyMap<string, number>; /** Those that were cut to fit, and can be cut again. */ readonly music: ReadonlySet<string>;
    /** Those that belong to a cut or a moment, and may be heard or seen with anything. */ readonly effects: ReadonlySet<string> };
/** Two seconds, the longest dissolve. */
const LONGEST_DISSOLVE = 60;

export const shared = (item: Span, { from, to }: Stretch) => Math.max(0, Math.min(end(item), to) - Math.max(item.start, from));
export const total = (stretches: readonly Stretch[]) => stretches.reduce((sum, { from, to }) => sum + to - from, 0);
const moved = <T extends Item>(item: T | null, start: number): T | null => item && { ...item, start };
/** Whether an item was put on these stretches and nowhere else, give or take half a second and never more than this part of it. */
const liesOn = (item: Item, stretches: readonly Stretch[], part: number) => item.len - stretches.reduce((sum, stretch) => sum + shared(item, stretch), 0) < Math.min(MOMENT, item.len / part);

/** A picture that can be shown for any time without harm. One that was cut out is made for its own length. */
export const isStill = (timeline: Timeline, clip: Clip) => ['image', 'graphic'].includes(String(timeline.media[clip.mediaId ?? '']?.kind)) && !clip.semanticMask;

/** The item without its first and last frames. Null when nothing of it is left. */
function shortened<T extends Item>(timeline: Timeline, kind: TrackKind, item: T, head: number, tail: number): T | null {
    if (head + tail >= item.len) return null;
    const target = { track: kind, id: item.id }, alone: Timeline = { ...timeline, video: [], audio: [], text: [], [kind]: [item] };
    const begun = head > 0 ? trimItem(alone, target, 'in', head, false, 0) : alone;
    const done = begun && (tail > 0 ? trimItem(begun, target, 'out', -tail, false, 0) : begun);
    return done && done[kind][0] as T;
}

/** Sound that was taken out of a picture, and a voice, are bound: cutting or moving either would put it out of step. The first runs on under the dissolve after its picture. */
export function soundsLeft(timeline: Timeline, left: Timeline, waveforms: Waveforms): Sounds {
    const speaks = speakingSounds(timeline, waveforms), locked = heldBy(timeline, 'locked');
    const dissolves = (sound: Clip) => timeline.video.filter(clip => inStep(sound, clip)).map(clip => sequenceTransitionAfter(timeline, clip));
    const bound = new Map(timeline.audio.filter(({ id }) => speaks.has(id)).map(sound => [sound.id, Math.max(MOMENT, ...dissolves(sound).map(frames => frames + 1))]));
    return { bound, music: new Set(left.audio.filter(sound => !locked(sound) && !bound.has(sound.id) && cutToFit(timeline, sound, left.audio)).map(({ id }) => id)),
        effects: new Set(timeline.audio.filter(sound => !bound.has(sound.id) && isEffect(timeline, sound)).map(({ id }) => id)) };
}

/**
 * Where nothing is left once these clips are gone or shorter. Words on a deleted picture go with it. Anything else that was put there keeps its time,
 * except what can give up some without harm: a still picture in front that is also seen elsewhere, such as a logo, and music that plays through.
 */
function emptied(timeline: Timeline, left: Timeline, unseen: UnseenClips, { bound, music }: Sounds): Stretch[] {
    const given = shownClips(timeline).flatMap(clip => uncoveredStretches([range(clip)], left.video.filter(({ id }) => id === clip.id).map(range)).map(stretch => ({ clip, stretch })));
    const sounds = timeline.audio.filter(({ id }) => !left.audio.some(sound => sound.id === id)), picturesWere = uncoveredStretches(given.map(({ clip }) => range(clip)), []);
    const row = ({ trackId }: Item) => timeline.tracks.findIndex(({ id }) => id === trackId), locked = heldBy(timeline, 'locked');
    const still = (clip: Clip) => isStill(timeline, clip) && !liesOn(clip, picturesWere, 2);
    // An effect across a cut belongs to the cut.
    const keepsOpen = (sound: Clip, stretch: Stretch) => shared(sound, stretch) >= Math.min(sound.start < stretch.from ? bound.get(sound.id)! : MOMENT, stretch.to - stretch.from);
    // Music that was cut to fit a clip which only gets shorter goes with it. Any other sound may run on for a moment after that clip, where there is room.
    const shorter = given.some(({ clip }) => left.video.some(({ id }) => id === clip.id)), putOn = (sound: Clip, stretch: Stretch) => !(shorter && music.has(sound.id)) && liesOn(sound, uncoveredStretches([...picturesWere, stretch], []), 4);
    const runsOn = (sound: Clip, { from }: Stretch) => end(sound) - from < (bound.get(sound.id) ?? MOMENT);
    const heardOn = (stretch: Stretch) => left.audio.filter(sound => putOn(sound, stretch) || bound.has(sound.id) && keepsOpen(sound, stretch));
    const underPictures = (heard: (stretch: Stretch) => readonly Clip[]) => given.flatMap(({ clip, stretch }) => uncoveredStretches([stretch],
        [...left.video.filter(other => !(row(other) > row(clip) && still(other))).map(range), ...(unseen[clip.id] ?? []), ...heard(stretch).map(range)]));
    const untilRunOn = shorter ? underPictures(stretch => heardOn(stretch).filter(sound => !runsOn(sound, stretch))) : [];
    // An older gap closes with the last sound on it, and until then by what a deleted sound took. One that also played elsewhere leaves it alone.
    const gaps = uncoveredStretches([{ from: 0, to: Math.max(...shownClips(left).map(end)) }], [...timeline.video, ...left.text].map(range));
    const underSounds = sounds.flatMap(sound => {
        const gap = gaps.find(gap => sound.len - shared(sound, gap) < Math.min(LONGEST_DISSOLVE, sound.len / 2)), others = gap ? heardOn(gap).map(range) : [];
        return gap ? uncoveredStretches([others.length ? { from: Math.max(gap.from, sound.start), to: Math.min(gap.to, end(sound)) } : gap], others) : [];
    });
    // Nothing on a locked row can follow, and then the film would be out of step with it.
    const lastLocked = Math.max(0, ...[...left.video, ...left.audio, ...left.text].filter(locked).map(end));
    // The surest come first. One that has to stay does not hold back the others.
    return [underPictures(heardOn), untilRunOn, underSounds].flatMap(stretches => uncoveredStretches(stretches, [])).filter(({ from }) => from >= lastLocked);
}

/** What closing these stretches does to the film's time. */
export function closing(holes: readonly Stretch[]) {
    const at = (frame: number) => frame - holes.reduce((sum, { from, to }) => sum + Math.max(0, Math.min(frame, to) - from), 0);
    return { /** Where a frame goes. */ at, /** How much of an item lies on the stretches. */ lost: (item: Item) => item.len - (at(end(item)) - at(item.start)),
        /** How much of its start does. */ early: ({ start }: Item) => (holes.find(({ from, to }) => from <= start && start < to)?.to ?? start) - start };
}
const lastEnd = (items: readonly (Item | null)[]) => Math.max(0, ...items.map(item => item ? end(item) : 0));

/** Music plays on after the last picture, words or other sound for no longer than it did. */
function endMusic(before: Timeline, after: Timeline, music: ReadonlySet<string>): Timeline {
    const hidden = heldBy(before, 'hidden'), last = ({ video, audio, text }: Timeline) => lastEnd([...[...video, ...text].filter(item => !hidden(item)), ...audio.filter(({ id }) => !music.has(id))]);
    const was = last(before), now = last(after), wasEnd = new Map(before.audio.map(sound => [sound.id, end(sound)]));
    const late = (sound: Clip) => music.has(sound.id) && sound.start < now ? end(sound) - now - Math.max(0, wasEnd.get(sound.id)! - was) : 0;
    return { ...after, audio: after.audio.map(sound => late(sound) > 0 ? shortened(after, 'audio', sound, 0, late(sound))! : sound) };
}

/** The sounds once the film has closed up. Music gives way, and any other sound stays whole: null when it has no room for that. */
function soundsAfter(timeline: Timeline, left: Timeline, { bound, music, effects }: Sounds, { at, lost, early }: ReturnType<typeof closing>, seen: { readonly before: number; readonly now: number }): (Clip | null)[] {
    const effect = ({ id }: Clip) => effects.has(id);
    // One that begins just before what it belongs to still does, and an effect across a cut stays on that cut. Only a voice may begin before the film does, and loses that moment.
    const startOf = (sound: Clip) => Math.max(at(sound.start) - (early(sound) < (effect(sound) ? sound.len : MOMENT) ? early(sound) : 0), bound.has(sound.id) ? -Infinity : 0), whole = (sound: Clip) => startOf(sound) + sound.len;
    /** Where a later sound begins. They may lie over each other for as long as they did, and an effect over anything. */
    const nextAt = (sound: Clip) => Math.min(...left.audio.filter(next => !effect(next) && next.start > sound.start && end(next) > end(sound)).map(next => startOf(next) + Math.max(0, end(sound) - next.start)));
    const stop = (sound: Clip): number | null => {
        if (bound.has(sound.id) || effect(sound)) return whole(sound);
        // Music stops with the same picture or sound as before.
        if (music.has(sound.id)) return Math.min(stopsWithAnother(timeline, sound) ? at(end(sound)) : whole(sound), lost(sound) ? nextAt(sound) : Infinity);
        return !lost(sound) || whole(sound) <= Math.min(nextAt(sound), seen.now + Math.max(0, end(sound) - seen.before)) ? whole(sound) : null;
    };
    return left.audio.map(sound => {
        const start = startOf(sound), until = stop(sound);
        return until === null ? null : moved(shortened(left, 'audio', sound, Math.max(0, -start), whole(sound) - until), Math.max(0, start));
    });
}

/**
 * The film without these stretches. What comes later moves up. A still picture, a title and music that was cut to fit get shorter when they run
 * across one. Any other sound stays whole. Null when there is no room for that.
 */
function closeUp(timeline: Timeline, left: Timeline, holes: readonly Stretch[], sounds: Sounds): Timeline | null {
    const time = closing(holes), { at, lost, early } = time, hidden = heldBy(timeline, 'hidden'), shown = <T extends Item>(items: readonly (T | null)[]) => items.filter(item => item && !hidden(item));
    const video = left.video.map(clip => moved(shortened(left, 'video', clip, 0, lost(clip)), at(clip.start)));
    const text = left.text.filter(words => words.len - lost(words) >= Math.min(MOMENT, words.len / 2)).map(words => moved(shortened(left, 'text', words, early(words), lost(words) - early(words)), at(words.start)));
    const audio = soundsAfter(timeline, left, sounds, time, { before: lastEnd(shown<Item>([...timeline.video, ...timeline.text])), now: lastEnd(shown<Item>([...video, ...text])) });
    const found = <T extends Item>(items: readonly (T | null)[]) => items.filter((item): item is T => item !== null);
    if ([...video, ...audio, ...text].includes(null)) return null;
    const film = { ...left, video: found(video), audio: found(audio), text: found(text), markers: left.markers.map(marker => ({ ...marker, frame: at(marker.frame) })) };
    return endMusic(timeline, film, sounds.music);
}

/** Whether closing puts a voice over something that it did not lie over in the film as it stands, for longer than it may run on. An effect may play over anything. */
function talksOver(open: Timeline, closed: Timeline, { bound, effects }: Sounds): boolean {
    const items = ({ video, audio }: Timeline) => [...video, ...audio].filter(({ id }) => !effects.has(id)), was = new Map(items(open).map(item => [item.id, item])), now = items(closed);
    const over = (a: Clip, b: Clip) => shared(a, range(b)), mayRunOn = ({ id }: Clip) => bound.get(id) ?? 0;
    return closed.audio.some(sound => bound.has(sound.id) && now.some(other => other !== sound && over(sound, other) - over(was.get(sound.id)!, was.get(other.id)!) >= Math.max(mayRunOn(sound), mayRunOn(other))));
}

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
 * The film without as many of the stretches where nothing is left as it can lose: where that would harm a sound or make a film that cannot be
 * saved, a stretch stays, and does not hold back the others. `finished` completes the film once these stretches are out of it.
 */
export function closeEmptied(timeline: Timeline, left: Timeline, sounds: Sounds, { unseen, accepts }: Omit<Closing, 'waveforms'>, finished: (film: Timeline, stretches: readonly Stretch[]) => Timeline) {
    const open = finished(left, []);
    const filmWithout = (stretches: readonly Stretch[]) => { const closed = closeUp(timeline, left, stretches, sounds), film = closed && finished(closed, stretches); return film && accepts(film) && !talksOver(open, film, sounds) ? film : null; };
    return emptied(timeline, left, unseen, sounds).reduce<{ readonly stretches: readonly Stretch[]; readonly film: Timeline }>((best, hole) => {
        const stretches = uncoveredStretches([...best.stretches, hole], []), film = filmWithout(stretches);
        return film ? { stretches, film } : best;
    }, { stretches: [], film: open });
}

export type Closing = { readonly unseen: UnseenClips; readonly waveforms: Waveforms; /** Whether the project could be saved with this film. */ readonly accepts: (timeline: Timeline) => boolean };

/**
 * Deletes clips and closes the film up where nothing is left, as one change. Where something else is left, and where closing would harm a sound
 * or make a film that cannot be saved, the clips go and the rest stays where it is. Rows that this leaves empty go too.
 */
export function removeAndClose(timeline: Timeline, targets: readonly Selection[], { unseen, waveforms, accepts }: Closing): Timeline {
    const all = deletedWith(timeline, targets), rows = [...timeline.video, ...timeline.audio, ...timeline.text].map(({ trackId }) => trackId);
    const frozen = all.filter(target => clipAt(timeline, target)?.freezeFrame !== undefined), dropped = new Set(all.filter(target => !frozen.includes(target)).map(({ id }) => id));
    const kept = ({ id }: { id: string }) => !dropped.has(id), left: Timeline = { ...timeline, video: timeline.video.filter(kept), audio: timeline.audio.filter(kept), text: timeline.text.filter(kept) };
    const sounds = soundsLeft(timeline, left, waveforms), finished = (film: Timeline) => pruneEmptiedExtraTracks(frozen.reduce((before, { id }) => giveBack(before, id, sounds), film), rows);
    return shownClips(left).some(({ id }) => !frozen.some(target => target.id === id)) ? closeEmptied(timeline, left, sounds, { unseen, accepts }, finished).film : finished(left);
}

/** Whether a delete shortened a sound that may be a voice. That music stops with a shorter film is what anyone expects, so it is not worth a notice. */
export const shortenedVoice = (before: Timeline, after: Timeline) => before.audio.some(sound => mayBeVoice(before, sound) && after.audio.some(({ id, len }) => id === sound.id && len < sound.len));
