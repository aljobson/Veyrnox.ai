import { closeEmptied, closing, isStill, shared, soundsLeft, total, type Closing, type Sounds } from './editorCloseGap';
import { retimed, sameMoment, type FilmTime } from './editorFilmTime';
import { activeEditorMedia } from './editorPreview';
import { MOMENT, captionSpeakers, inStep, mayBeVoice } from './editorSounds';
import { trimItem } from './editorTimeline';
import { end, heldBy, overlap, range, shownClips, uncoveredStretches, type Span, type Stretch, type UnseenClips } from './editorUnseen';
import type { Clip, TextClip, Timeline } from './nativeEditorModel';
import { coverAfter } from './projectCover';

type Item = Clip | TextClip;
type Change = {
    readonly timeline: Timeline; /** With only the clip itself at its new speed. */ readonly changed: Timeline;
    readonly was: Clip; readonly now: Clip; readonly sounds: Sounds; readonly unseen: UnseenClips;
    /** By caption: the added sound that speaks it, which it goes with. */ readonly spoken: ReadonlyMap<string, string>;
    /** Titles, captions, still pictures and effects that lie over the film. They go with the pictures under them. */ readonly laid: ReadonlySet<string>;
};
const all = ({ video, audio, text }: Timeline): readonly Item[] => [...video, ...audio, ...text];
const rowOf = (timeline: Timeline, { trackId }: Item) => timeline.tracks.findIndex(({ id }) => id === trackId);
/** How many frames of a film show no picture. */
const black = (film: Timeline) => total(uncoveredStretches([{ from: 0, to: Math.max(...shownClips(film).map(end)) }], shownClips(film).map(range)));

function changeOf(timeline: Timeline, changed: Timeline, was: Clip, now: Clip, { unseen, waveforms }: Closing): Change {
    const sounds = soundsLeft(timeline, changed, waveforms), locked = heldBy(timeline, 'locked');
    const free = <T extends Item>(items: readonly T[]) => items.filter(item => !locked(item));
    const spoken = new Map(free(timeline.text).flatMap(({ id }): [string, string][] => (captionSpeakers(timeline, waveforms).get(id) ?? []).slice(0, 1).map(sound => [id, sound.id])));
    const row = rowOf(timeline, was), still = (clip: Clip) => rowOf(timeline, clip) > row && isStill(timeline, clip) && !locked(clip);
    // Beside a clip that stays whole, a still picture stays whole too, or the two could come to lie on each other. One that lies over all of this clip cannot.
    const beside = timeline.video.some(clip => clip.id !== was.id && rowOf(timeline, clip) >= row && !still(clip) && overlap(clip, was));
    const stills = timeline.video.filter(clip => still(clip) && (!beside || clip.start <= was.start && end(clip) >= end(was)));
    const laid = [...free(timeline.text).filter(({ id }) => !spoken.has(id)), ...stills, ...free(timeline.audio).filter(({ id }) => sounds.effects.has(id))];
    return { timeline, changed, was, now, sounds, unseen, spoken, laid: new Set(laid.map(({ id }) => id)) };
}

/** The pictures behind the clip that do not wait for it. */
const playsBehind = ({ timeline, was }: Change) => shownClips(timeline).filter(clip => rowOf(timeline, clip) < rowOf(timeline, was) && !isStill(timeline, clip));

/**
 * The film with everything that is laid over it at its new time. On the clip that is the frame that shows the same moment, unless another picture
 * plays behind the clip there, which it then belongs to. `later` says where a frame after the clip goes, and `elsewhere` where any goes that has
 * nothing to do with the clip. A caption goes with the sound that speaks it.
 */
function withLaid({ timeline, was, now, spoken, laid, ...change }: Change, film: Timeline, later: (frame: number) => number, elsewhere: FilmTime): Timeline {
    const join = end(was), alone = uncoveredStretches([range(was)], playsBehind({ timeline, was, now, spoken, laid, ...change }).map(range));
    const onClip = (frame: number) => frame <= was.start ? frame : sameMoment(was, now, frame);
    const withClip: FilmTime = { from: frame => frame < join ? onClip(frame) : later(frame), to: frame => frame < join ? onClip(frame) : frame === join ? end(now) : later(frame) };
    // What lies across the end of a faster clip does not get longer to fill a gap that stays there.
    const fills = (item: Span) => end(now) < join && end(item) > join && later(end(item)) - onClip(item.start) > item.len;
    const timeOf = (item: Span) => {
        const on = shared(item, range(was)), behindIt = on - alone.reduce((sum, stretch) => sum + shared(item, stretch), 0);
        return behindIt < Math.min(MOMENT, on) && !fills(item) ? withClip : elsewhere;
    };
    // An effect across the end of the clip belongs to that cut.
    const effectAt = (sound: Clip) => sound.start > was.start && sound.start < join && end(sound) >= join ? Math.max(0, end(now) - (join - sound.start)) : timeOf(sound).from(sound.start);
    const sound = (id?: string) => film.audio.find(other => other.id === id)!;
    const shiftOf = (id: string) => sound(spoken.get(id)).start - timeline.audio.find(other => other.id === spoken.get(id))!.start;
    return { ...film, video: timeline.video.map(clip => laid.has(clip.id) ? retimed(clip, timeOf(clip)) : film.video.find(({ id }) => id === clip.id)!),
        audio: timeline.audio.map(other => laid.has(other.id) ? { ...other, start: effectAt(other) } : sound(other.id)),
        text: timeline.text.map(words => spoken.has(words.id) ? { ...words, start: words.start + shiftOf(words.id) } : laid.has(words.id) ? retimed(words, timeOf(words)) : words),
        markers: timeline.markers.map(marker => ({ ...marker, frame: timeOf({ start: marker.frame, len: 1 }).from(marker.frame) })) };
}

/** A shorter clip: the film closes up behind it, by the rules for a clip that is deleted. */
function closedUp(change: Change, accepts: Closing['accepts']): Timeline {
    const { timeline, changed, sounds, spoken, laid } = change;
    const rest = (film: Timeline): Timeline => ({ ...film, video: film.video.filter(({ id }) => !laid.has(id)),
        audio: film.audio.filter(({ id }) => !laid.has(id)), text: film.text.filter(({ id }) => !laid.has(id) && !spoken.has(id)) });
    const finished = (film: Timeline, stretches: readonly Stretch[]) => { const { at } = closing(stretches); return withLaid(change, film, at, { from: at, to: at }); };
    // At the start of the film a voice could lose its first words.
    const wholeVoices = (film: Timeline) => film.audio.every(({ id, len }) => !sounds.bound.has(id) || timeline.audio.some(sound => sound.id === id && sound.len === len));
    return closeEmptied(rest(timeline), rest(changed), { ...sounds, effects: new Set([...sounds.effects, ...laid]) }, { unseen: {}, accepts: film => wholeVoices(film) && accepts(film) }, finished).film;
}

/** Whether an item belongs after the clip: it begins there, or only just before. */
const isAfter = (item: Item, join: number) => item.start >= join || join - item.start < Math.min(MOMENT, item.len / 2);

/** The pictures and sounds that move when the clip gets longer. Null when a sound plays on under a picture that moves and one that does not. */
function movers({ timeline, was, sounds: { bound }, laid }: Change): ReadonlySet<string> | null {
    // A picture in front that lies across the end of the clip hides that cut, or the gap behind it.
    const across = (clip: Clip) => rowOf(timeline, clip) >= rowOf(timeline, was) && clip.start > was.start && end(clip) > end(was);
    const join = end(was), pictures = timeline.video.filter(({ id }) => !laid.has(id)), sounds = timeline.audio.filter(({ id }) => !laid.has(id));
    const moving = new Set(pictures.filter(clip => clip.id !== was.id && (isAfter(clip, join) || across(clip))).map(({ id }) => id));
    // The next piece of a sound, or the same one again, stays with it. Only a voice that was cut where the clip ends was cut there to go with the next one.
    const follows = (sound: Clip): boolean => {
        const first = sounds.find(other => other.id !== sound.id && other.mediaId === sound.mediaId && end(other) === sound.start);
        return isAfter(sound, join) && (!first || bound.has(sound.id) && Math.abs(sound.start - join) < MOMENT || soundMoves(first));
    };
    const matesOf = (sound: Clip) => pictures.filter(clip => inStep(sound, clip)).map(({ id }) => moving.has(id));
    const soundMoves = (sound: Clip): boolean => { const mates = matesOf(sound); return mates.length ? mates.every(Boolean) : follows(sound); };
    return sounds.some(sound => new Set(matesOf(sound)).size > 1) ? null : new Set([...moving, ...sounds.filter(soundMoves).map(({ id }) => id)]);
}

/** A longer clip: what comes later makes room for it, after any room that there is. Null where something cannot move. */
function madeRoom(change: Change, moving: ReadonlySet<string>): Timeline | null {
    const { timeline, changed, was, now, sounds, laid } = change, join = end(was), locked = heldBy(timeline, 'locked');
    const waiting = all(timeline).filter(item => moving.has(item.id) || laid.has(item.id) && item.start >= join);
    const shift = Math.max(0, end(now) - Math.min(...waiting.map(({ start }) => Math.max(join, start)))), later = (frame: number) => Math.max(end(now), frame + shift);
    if (shift > 0 && all(timeline).some(item => locked(item) && end(item) > join)) return null;
    const longer = (clip: Clip) => retimed(clip, { from: frame => frame, to: frame => frame < join ? frame : later(frame) });
    // Music gives way to a sound that began where it stopped, and one song to the next, also when that one keeps its time.
    const isSong = (sound: Clip) => !sounds.bound.has(sound.id) && !mayBeVoice(timeline, sound);
    const follows = (next: Clip, sound: Clip) => next.start === end(sound) || (next.mediaId === sound.mediaId || isSong(next)) && next.start > sound.start + sound.len / 2 && end(next) > end(sound);
    const stop = (sound: Clip) => Math.min(later(end(sound)), ...timeline.audio.filter(next => !moving.has(next.id) && !laid.has(next.id) && follows(next, sound)).map(({ start }) => Math.max(end(sound), start)));
    const playedOn = (sound: Clip) => trimItem({ ...timeline, video: [], audio: [sound], text: [] }, { track: 'audio', id: sound.id }, 'out', stop(sound) - end(sound), false, 0)?.audio[0] ?? sound;
    const placed = (item: Clip, grow: (item: Clip) => Clip, grows: boolean) => moving.has(item.id) ? { ...item, start: item.start + shift } : grows && end(item) >= join ? grow(item) : item;
    const behind = (clip: Clip) => rowOf(timeline, clip) < rowOf(timeline, was) && isStill(timeline, clip) && !locked(clip);
    const film = { ...changed, video: changed.video.map(clip => clip.id === was.id ? now : placed(clip, longer, behind(clip))), audio: changed.audio.map(sound => placed(sound, playedOn, sounds.music.has(sound.id))) };
    return withLaid(change, film, later, { from: frame => frame < join ? frame : later(frame), to: frame => frame <= join ? frame : later(frame) });
}

/**
 * A longer clip that lies over another one, such as a cutaway, leaves the film alone. It pushes the next ones on its own row along, as far as they
 * have to, while they still lie over the same clips and no more of them is hidden.
 */
function pushedAlong(change: Change): Timeline | null {
    const { timeline, changed, was, now } = change;
    const push = (clips: readonly Clip[], until: number): Clip[] => !clips.length || clips[0].start >= until ? [] : [{ ...clips[0], start: until }, ...push(clips.slice(1), until + clips[0].len)];
    const pushed = push(timeline.video.filter(clip => clip.trackId === was.trackId && clip.start >= end(was)).sort((a, b) => a.start - b.start), end(now));
    const locked = heldBy(timeline, 'locked'), before = new Map(timeline.video.map(clip => [clip.id, clip])), shiftOf = (clip: Clip) => clip.start - before.get(clip.id)!.start;
    const [lower, front] = [-1, 1].map(side => shownClips(timeline).filter(clip => Math.sign(rowOf(timeline, clip) - rowOf(timeline, was)) === side)), bare = (clip: Clip) => total(uncoveredStretches([range(clip)], lower.map(range)));
    const mates = (sound: Clip) => timeline.video.filter(clip => inStep(sound, clip)).map(({ id }) => pushed.find(clip => clip.id === id));
    const held = timeline.audio.some(sound => mates(sound).some(Boolean) && (locked(sound) || !mates(sound).every(Boolean)));
    const fits = (clip: Clip, old: Clip) => lower.every(other => !overlap(clip, other) || overlap(old, other)) && bare(clip) <= bare(old) && front.every(other => shared(clip, range(other)) <= shared(old, range(other)));
    if (held || !pushed.every(clip => fits(clip, before.get(clip.id)!))) return null;
    const film = { ...changed, video: changed.video.map(clip => pushed.find(({ id }) => id === clip.id) ?? clip), audio: changed.audio.map(sound => { const [mate] = mates(sound); return mate ? { ...sound, start: sound.start + shiftOf(mate) } : sound; }) };
    return withLaid(change, film, frame => Math.max(end(now), frame), { from: frame => frame, to: frame => frame });
}

/** What a longer clip does to the film. */
function opened(change: Change): Timeline | null {
    const { timeline, was, unseen } = change, join = end(was), moving = movers(change), locked = heldBy(timeline, 'locked');
    const stays = (clip: Clip) => clip.id !== was.id && !moving?.has(clip.id), seenLast = (clip: Clip) => end(clip) === join && !(unseen[clip.id] ?? []).some(({ from, to }) => from < join && join <= to);
    const lower = shownClips(timeline).filter(clip => rowOf(timeline, clip) < rowOf(timeline, was) && (!isStill(timeline, clip) || locked(clip)));
    if (lower.some(clip => stays(clip) && (end(clip) > join || seenLast(clip)) && !isAfter(clip, join))) return pushedAlong(change);
    return moving && madeRoom(change, moving);
}

/**
 * The film once a clip plays at another speed, as one change. What comes later moves with the end of the clip, so the film stays joined. Words,
 * still pictures and effects stay with the pictures under them, and music that was cut to fit still stops with the film. A voice keeps its time and
 * stays whole. Where the rest has no safe way to move, only the clip changes.
 */
export function speedFilm(timeline: Timeline, changed: Timeline, id: string, closing: Closing): Timeline {
    const [was, now] = [timeline, changed].map(film => shownClips(film).find(clip => clip.id === id));
    if (!was || !now) return changed;
    const change = changeOf(timeline, changed, was, now, closing), film = end(now) < end(was) ? closedUp(change, closing.accepts) : opened(change);
    return film && closing.accepts(film) && black(film) <= Math.max(black(timeline), black(changed)) ? film : changed;
}

/** The cover once a clip plays at another speed: it stays the picture that it was. */
export function coverAfterSpeed<T extends { readonly frame: number }>(cover: T, before: Timeline, after: Timeline, id: string): T {
    const same = before.video.filter(clip => clip.id === id || after.video.some(other => other.id === clip.id && other.len === clip.len));
    const was = activeEditorMedia({ ...before, video: same }, cover.frame)?.clip, now = after.video.find(clip => clip.id === id);
    return was?.id === id && now ? { ...cover, frame: sameMoment(was, now, cover.frame) } : coverAfter(cover, before, after);
}
