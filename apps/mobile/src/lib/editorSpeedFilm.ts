import { closeEmptied, closing, isStill, liesOn, shared, soundsLeft, total, type Closing, type Sounds } from './editorCloseGap';
import { retimed, sameMoment, type FilmTime } from './editorFilmTime';
import { activeEditorMedia } from './editorPreview';
import { MOMENT, captionVoices, cutToFit, heardClips, inStep, isSpoken, mayBeVoice, speakingSounds, type Waveforms } from './editorSounds';
import { trimItem } from './editorTimeline';
import { end, heldBy, overlap, range, shownClips, uncoveredStretches, type Span, type Stretch, type UnseenClips } from './editorUnseen';
import type { Clip, TextClip, Timeline } from './nativeEditorModel';
import { coverAfter } from './projectCover';

type Item = Clip | TextClip;
type Change = {
    readonly timeline: Timeline; readonly changed: Timeline;
    readonly was: Clip; readonly now: Clip; readonly sounds: Sounds; readonly unseen: UnseenClips;
    /** Words, still pictures in front and effects, which are placed once everything else has its place. */ readonly laidOver: ReadonlySet<string>;
    /** By words, still picture in front or effect: the picture that it was put on, or the sound that speaks it. */ readonly hostOf: ReadonlyMap<string, string>;
    /** Whether other pictures play behind the clip all along. */ readonly isOverFilm: boolean;
    /** Where the rest of the film begins: at the end of the clip, or behind it when the next one begins before that. */ readonly next: number;
};
const all = ({ video, audio, text }: Timeline): readonly Item[] => [...video, ...audio, ...text];
const rowOf = (timeline: Timeline, { trackId }: Item) => timeline.tracks.findIndex(({ id }) => id === trackId);
const blackFrames = (film: Timeline) => total(uncoveredStretches([{ from: 0, to: Math.max(...shownClips(film).map(end)) }], shownClips(film).map(range)));

/** A faster clip can cut a sound short, so there a sound counts as a voice when it may be one. A slower clip cuts nothing, and music that only may be one plays on. */
function voicesOf(timeline: Timeline, waveforms: Waveforms, speakers: readonly Clip[], shorter: boolean): ReadonlySet<string> {
    const surely = [...timeline.audio.filter(sound => isSpoken(timeline, sound)), ...speakers.filter(sound => !cutToFit(timeline, sound))];
    return new Set([...surely.map(({ id }) => id), ...(shorter ? speakingSounds(timeline, waveforms) : [])]);
}

/**
 * The picture that an item was put on: of several the one that begins nearest to it. A caption goes with the clip that says it. That one can
 * be heard, if any there can, and holds the whole caption. Of two such clips it is the one behind a cutaway, where speech goes on.
 */
function pictureUnder(item: Item, rearFirst: readonly Clip[], heard: readonly Clip[]): Clip | undefined {
    const isCaption = 'caption' in item && !!item.caption, isHeard = (clip: Clip) => heard.includes(clip), under = rearFirst.filter(clip => liesOn(item, [range(clip)], 2));
    const able = isCaption && under.some(isHeard) ? rearFirst.filter(isHeard) : rearFirst, on = under.filter(clip => able.includes(clip));
    const holds = (clip: Clip) => clip.start <= item.start && end(clip) >= end(item), goesOn = (clip: Clip) => !liesOn(clip, uncoveredStretches(able.slice(0, able.indexOf(clip)).map(range), []), 2);
    const away = (clip: Clip) => Math.abs(clip.start - item.start);
    const surest = isCaption ? [on.filter(holds).filter(goesOn), on.filter(holds), on.filter(goesOn)].find(({ length }) => length > 0) ?? [] : on;
    return surest.reduce<Clip | undefined>((nearest, clip) => nearest && away(nearest) < away(clip) ? nearest : clip, undefined);
}

function changeOf(timeline: Timeline, changed: Timeline, was: Clip, now: Clip, { unseen, waveforms }: Closing): Change {
    const row = rowOf(timeline, was), locked = heldBy(timeline, 'locked'), free = <T extends Item>(items: readonly T[]) => items.filter(item => !locked(item));
    const speakers = captionVoices(timeline, waveforms), sounds = soundsLeft(timeline, changed, voicesOf(timeline, waveforms, [...speakers.values()], end(now) < end(was))), effects = timeline.audio.filter(({ id }) => sounds.effects.has(id));
    const still = (clip: Clip) => rowOf(timeline, clip) > row && isStill(timeline, clip) && !locked(clip);
    const sharesClip = timeline.video.some(clip => clip.id !== was.id && rowOf(timeline, clip) >= row && !still(clip) && overlap(clip, was)), overAllOfClip = (clip: Clip) => clip.start <= was.start && end(clip) >= end(was);
    const stills = timeline.video.filter(clip => still(clip) && (!sharesClip || overAllOfClip(clip))), laidOver = new Set([...free(timeline.text), ...stills, ...free(effects)].map(({ id }) => id));
    // A still picture behind the clip is a background, which gets longer with the film.
    const rearFirst = shownClips(timeline).filter(clip => !(rowOf(timeline, clip) < row && isStill(timeline, clip))).sort((a, b) => rowOf(timeline, a) - rowOf(timeline, b)), pictures = rearFirst.filter(({ id }) => !laidOver.has(id));
    const heard = heardClips(timeline, waveforms), behind = (clip: Clip) => pictures.filter(other => rearFirst.indexOf(other) < rearFirst.indexOf(clip));
    const putOn = (item: Item, rest: readonly Clip[]): [string, string][] => { const host = speakers.get(item.id) ?? pictureUnder(item, rest, heard); return host ? [[item.id, host.id]] : []; };
    const hostOf = new Map([...[...timeline.text, ...effects].flatMap(item => putOn(item, pictures)), ...rearFirst.filter(clip => isStill(timeline, clip)).flatMap(clip => putOn(clip, behind(clip)))]);
    const alone = uncoveredStretches([range(was)], pictures.filter(clip => rowOf(timeline, clip) < row).map(range)).filter(({ from, to }) => to - from >= MOMENT);
    return { timeline, changed, was, now, sounds, unseen, laidOver, hostOf, isOverFilm: !alone.length, next: alone[alone.length - 1]?.to ?? end(was) };
}

const belongsAfter = (item: Span, start: number) => item.start >= start || start - item.start < Math.min(MOMENT, item.len / 2);

/** Where the clip, now at another speed, shows what it showed in this frame. */
const onClip = ({ was, now }: Change, frame: number) => frame <= was.start ? frame : sameMoment(was, now, frame);

/**
 * Titles on one row that did not lie over each other still do not. Those that go with the clip give way: one that has no room to get longer before
 * the next keeps its length, and once the clip gets shorter they begin after the ones before them. There one that leads up to the next clip does not
 * come before the picture that it began with either. Captions go with what is said.
 */
function titlesApart(change: Change, placed: readonly TextClip[]): TextClip[] {
    const { timeline: { text: old }, was, now, hostOf } = change, slower = end(now) > end(was), givesWay = ({ id }: TextClip) => (hostOf.get(id) ?? was.id) === was.id;
    const inTurn = old.map((_, k) => k).filter(k => !old[k].caption).sort((a, b) => slower ? old[b].start - old[a].start : old[a].start - old[b].start);
    return inTurn.reduce<TextClip[]>((done, k) => {
        const words = done[k], others = (isBeside: (other: TextClip) => boolean) => givesWay(old[k]) ? done.filter((_, n) => !old[n].caption && old[n].trackId === words.trackId && isBeside(old[n])) : [];
        const until = Math.min(...others(other => other.start >= end(old[k])).map(({ start }) => start)), first = Math.max(...others(other => end(other) <= old[k].start).map(end));
        const kept = end(words) > until && words.len > old[k].len ? old[k] : words, begun = words.start < old[k].start ? onClip(change, old[k].start) : 0;
        const start = slower ? Math.min(words.start, until - kept.len) : Math.max(words.start, begun, first);
        return done.map((other, n) => n === k ? { ...kept, start } : other);
    }, [...placed]);
}
const titlesMeet = (before: Timeline, after: Timeline) => after.text.some((a, k) => after.text.some((b, n) => n > k && !a.caption && !b.caption && a.trackId === b.trackId && shared(a, range(b)) >= MOMENT && !overlap(before.text[k], before.text[n])));

/** Puts what lies over the film in its new place. `filmTime` says where the frames of the film go, those of the clip aside. */
function withLaid(change: Change, film: Timeline, filmTime: FilmTime): Timeline {
    const { timeline, was, now, laidOver, hostOf, isOverFilm, next } = change, join = end(was), afterClip = (frame: number) => Math.max(end(now), filmTime.to(frame));
    const withClip = (after: FilmTime['to']): FilmTime => ({ from: frame => frame < join ? onClip(change, frame) : filmTime.from(frame), to: frame => frame < join ? onClip(change, frame) : frame === join ? end(now) : after(frame) });
    const wholeBy = (item: Span, shift: number): FilmTime => { const move = (frame: number) => frame + Math.max(-item.start, shift); return { from: move, to: move }; };
    const itemIn = ({ video, audio }: Timeline, id: string) => [...video, ...audio].find(other => other.id === id)!, isWhole = (id: string) => itemIn(film, id).len >= itemIn(timeline, id).len;
    const fillsGap = (item: Span) => end(now) < join && end(item) > join && afterClip(end(item)) - onClip(change, item.start) > item.len;
    const timeOf = (item: Span, host?: string): FilmTime => {
        if (host === was.id) return withClip(frame => end(now) + frame - join);
        if (host && isWhole(host)) return wholeBy(item, itemIn(film, host).start - itemIn(timeline, host).start);
        const first = Math.max(join, item.start);
        if (belongsAfter(item, next)) return wholeBy(item, filmTime.from(first) - first);
        return isOverFilm || fillsGap(item) ? filmTime : withClip(afterClip);
    };
    const isOnCut = (sound: Clip) => sound.start > was.start && sound.start < join && end(sound) >= join;
    const laid = <T extends Item>(item: T) => retimed(item, timeOf(item, hostOf.get(item.id)));
    const effect = (sound: Clip) => ({ ...sound, start: (isOnCut(sound) ? wholeBy(sound, end(now) - join) : timeOf(sound, hostOf.get(sound.id))).from(sound.start) });
    return { ...film, video: timeline.video.map(clip => laidOver.has(clip.id) ? laid(clip) : film.video.find(({ id }) => id === clip.id)!),
        audio: timeline.audio.map(sound => laidOver.has(sound.id) ? effect(sound) : film.audio.find(({ id }) => id === sound.id)!),
        text: titlesApart(change, timeline.text.map(words => laidOver.has(words.id) ? laid(words) : words)),
        markers: timeline.markers.map(marker => ({ ...marker, frame: timeOf({ start: marker.frame, len: 1 }).from(marker.frame) })) };
}

function closedUp(change: Change): Timeline {
    const { timeline, changed, sounds, laidOver } = change, without = <T extends Item>(items: readonly T[]) => items.filter(({ id }) => !laidOver.has(id));
    const rest = (film: Timeline): Timeline => ({ ...film, video: without(film.video), audio: without(film.audio), text: without(film.text) });
    const finished = (film: Timeline, stretches: readonly Stretch[]) => { const { at } = closing(stretches); return withLaid(change, film, { from: at, to: at }); };
    const wholeVoices = (film: Timeline) => film.audio.every(({ id, len }) => !sounds.bound.has(id) || timeline.audio.some(sound => sound.id === id && sound.len === len));
    const bound = new Map([...sounds.bound.keys()].map(id => [id, MOMENT]));
    return closeEmptied(rest(timeline), rest(changed), { ...sounds, bound, effects: new Set([...sounds.effects, ...laidOver]) }, { unseen: {}, accepts: wholeVoices }, finished).film;
}

/** Whether something that cannot move by itself would be left behind by the picture that it was put on. */
const partsAny = ({ laidOver, hostOf }: Change, shiftOf: ReadonlyMap<string, number>) => [...hostOf].some(([id, host]) => !laidOver.has(id) && shiftOf.has(host) && shiftOf.get(id) !== shiftOf.get(host));

function movers({ timeline, was, next, sounds: { bound }, laidOver, hostOf }: Change): ReadonlySet<string> | null {
    const hidesCut = (clip: Clip) => rowOf(timeline, clip) >= rowOf(timeline, was) && clip.start > was.start && end(clip) > end(was);
    const pictures = timeline.video.filter(({ id }) => !laidOver.has(id)), sounds = timeline.audio.filter(({ id }) => !laidOver.has(id));
    const goesAlong = (clip: Clip): boolean => { const host = pictures.find(({ id }) => id === hostOf.get(clip.id)); return host && host.id !== was.id ? goesAlong(host) : belongsAfter(clip, next) || hidesCut(clip); };
    const moving = new Set(pictures.filter(clip => clip.id !== was.id && goesAlong(clip)).map(({ id }) => id));
    const comesLater = (sound: Clip): boolean => {
        const pieceBefore = sounds.find(other => other.id !== sound.id && other.mediaId === sound.mediaId && end(other) === sound.start);
        const voiceCutHere = bound.has(sound.id) && Math.abs(sound.start - next) < MOMENT;
        return belongsAfter(sound, next) && (!pieceBefore || voiceCutHere || soundMoves(pieceBefore));
    };
    const matesOf = (sound: Clip) => pictures.filter(clip => inStep(sound, clip)).map(({ id }) => moving.has(id));
    const soundMoves = (sound: Clip): boolean => { const mates = matesOf(sound); return mates.length ? mates.every(Boolean) : comesLater(sound); };
    return sounds.some(sound => new Set(matesOf(sound)).size > 1) ? null : new Set([...moving, ...sounds.filter(soundMoves).map(({ id }) => id)]);
}

function madeRoom(change: Change, moving: ReadonlySet<string>): Timeline | null {
    const { timeline, changed, was, now, sounds, laidOver, hostOf } = change, join = end(was), locked = heldBy(timeline, 'locked');
    const stays = (host?: string) => !!host && host !== was.id && !moving.has(host);
    const goesOn = (item: Item) => !stays(hostOf.get(item.id)) && (item.start >= join || !sounds.effects.has(item.id) && item.start > was.start && end(item) > join);
    const waiting = all(timeline).filter(item => moving.has(item.id) || laidOver.has(item.id) && goesOn(item));
    const shift = Math.max(0, end(now) - Math.min(...waiting.map(({ start }) => Math.max(join, start)))), later = (frame: number) => Math.max(end(now), frame + shift);
    if (shift > 0 && (all(timeline).some(item => locked(item) && end(item) > join) || partsAny(change, new Map([...moving].map(id => [id, shift]))))) return null;
    const filmTime: FilmTime = { from: frame => frame < join ? frame : later(frame), to: frame => frame <= join ? frame : later(frame) };
    const longer = (clip: Clip) => retimed(clip, { from: filmTime.from, to: filmTime.from });
    const isSong = (sound: Clip) => !sounds.bound.has(sound.id) && !mayBeVoice(timeline, sound);
    const takesOver = (next: Clip, sound: Clip) => next.start === end(sound) || (next.mediaId === sound.mediaId || isSong(next)) && next.start > sound.start + sound.len / 2 && end(next) > end(sound);
    const stop = (sound: Clip) => Math.min(later(end(sound)), ...timeline.audio.filter(next => !moving.has(next.id) && !laidOver.has(next.id) && takesOver(next, sound)).map(({ start }) => Math.max(end(sound), start)));
    const playedOn = (sound: Clip) => trimItem({ ...timeline, video: [], audio: [sound], text: [] }, { track: 'audio', id: sound.id }, 'out', stop(sound) - end(sound), false, 0)?.audio[0] ?? sound;
    const placed = (item: Clip, grow: (item: Clip) => Clip, grows: boolean) => moving.has(item.id) ? { ...item, start: item.start + shift } : grows && end(item) >= join ? grow(item) : item;
    const behind = (clip: Clip) => rowOf(timeline, clip) < rowOf(timeline, was) && isStill(timeline, clip) && !locked(clip);
    const film = { ...changed, video: changed.video.map(clip => clip.id === was.id ? now : placed(clip, longer, behind(clip))), audio: changed.audio.map(sound => placed(sound, playedOn, sounds.music.has(sound.id))) };
    return withLaid(change, film, filmTime);
}

function pushedAlong(change: Change): Timeline | null {
    const { timeline, changed, was, now, laidOver, sounds: { bound } } = change;
    const push = (clips: readonly Clip[], until: number): Clip[] => !clips.length || clips[0].start >= until ? [] : [{ ...clips[0], start: until }, ...push(clips.slice(1), until + clips[0].len)];
    const pushed = push(timeline.video.filter(clip => clip.trackId === was.trackId && clip.start >= end(was)).sort((a, b) => a.start - b.start), end(now));
    const locked = heldBy(timeline, 'locked'), before = new Map(timeline.video.map(clip => [clip.id, clip])), shiftOf = new Map(pushed.map(clip => [clip.id, clip.start - before.get(clip.id)!.start]));
    const [lower, front] = [-1, 1].map(side => shownClips(timeline).filter(clip => Math.sign(rowOf(timeline, clip) - rowOf(timeline, was)) === side));
    const shiftsOf = (sound: Clip) => [...new Set(timeline.video.filter(clip => inStep(sound, clip)).map(({ id }) => shiftOf.get(id) ?? 0))];
    const held = timeline.audio.some(sound => shiftsOf(sound).length > 1 || locked(sound) && shiftsOf(sound).some(Boolean));
    const playsBehind = uncoveredStretches(lower.map(range), []), isCutaway = (clip: Clip) => liesOn(clip, playsBehind, 2);
    const overSameClips = (clip: Clip, old: Clip) => isCutaway(old) && isCutaway(clip) && lower.every(other => !overlap(clip, other) || overlap(old, other)), noMoreHidden = (clip: Clip, old: Clip) => front.every(other => shared(clip, range(other)) <= shared(old, range(other)));
    if (held || partsAny(change, shiftOf) || !pushed.every(clip => [overSameClips, noMoreHidden].every(fits => fits(clip, before.get(clip.id)!)))) return null;
    const film = { ...changed, video: changed.video.map(clip => pushed.find(({ id }) => id === clip.id) ?? clip), audio: changed.audio.map(sound => ({ ...sound, start: sound.start + (shiftsOf(sound)[0] ?? 0) })) };
    const seenFor = (clip: Clip, film: Timeline) => total(uncoveredStretches([range(clip)], shownClips(film).filter(other => !laidOver.has(other.id) && rowOf(timeline, other) > rowOf(timeline, clip)).map(range)));
    const hidesOne = lower.some(clip => seenFor(clip, film) < Math.min(MOMENT, seenFor(clip, changed)));
    const next = withLaid(change, film, { from: frame => frame, to: frame => frame });
    const voices = ({ audio }: Timeline) => audio.filter(({ id }) => bound.has(id)), [before1, after1] = [voices(timeline), voices(next)];
    return hidesOne || after1.some((a, k) => after1.some((b, n) => n > k && shared(a, range(b)) - shared(before1[k], range(before1[n])) >= MOMENT)) ? null : next;
}

function openedUp(change: Change): Timeline | null {
    const { timeline, was, now, next, unseen, isOverFilm } = change, join = end(was), moving = movers(change), locked = heldBy(timeline, 'locked');
    const seenLast = (clip: Clip) => end(clip) === join && !(unseen[clip.id] ?? []).some(({ from, to }) => from < join && join <= to);
    const lower = shownClips(timeline).filter(clip => rowOf(timeline, clip) < rowOf(timeline, was) && (!isStill(timeline, clip) || locked(clip)));
    const goesOnBehind = (clip: Clip) => isOverFilm && overlap(clip, was) && end(clip) - end(now) >= MOMENT;
    const isCutaway = lower.some(clip => (end(clip) > join || seenLast(clip)) && !belongsAfter(clip, next));
    return isCutaway ? pushedAlong(change) : lower.some(goesOnBehind) && pushedAlong(change) || moving && madeRoom(change, moving);
}

/** Whether the film shows no more black than before, or than when only the clip changes. A still picture such as a logo does not hide the black behind it, so this also holds for the rows up to each one without the still pictures above them. */
function noMoreBlack({ timeline, changed }: Change, film: Timeline): boolean {
    return timeline.tracks.every((_, top) => {
        const [after, before, alone] = [film, timeline, changed].map(one => blackFrames({ ...one, video: one.video.filter(clip => !isStill(timeline, clip) || rowOf(timeline, clip) <= top) }));
        return after <= Math.max(before, alone);
    });
}

/** The film once a clip plays at another speed: what comes later moves with the end of the clip (ADR-0283). Where the rest has no safe way to move, it is `changed`, with only the clip itself at its new speed. */
export function speedFilm(timeline: Timeline, changed: Timeline, id: string, closing: Closing): Timeline {
    const [was, now] = [timeline, changed].map(film => shownClips(film).find(clip => clip.id === id));
    if (!was || !now) return changed;
    const change = changeOf(timeline, changed, was, now, closing), film = end(now) < end(was) ? closedUp(change) : openedUp(change);
    return film && closing.accepts(film) && !titlesMeet(timeline, film) && noMoreBlack(change, film) ? film : changed;
}

/** The cover once a clip plays at another speed: it stays the picture that it was. */
export function coverAfterSpeed<T extends { readonly frame: number }>(cover: T, before: Timeline, after: Timeline, id: string, unseen: UnseenClips): T {
    const playing = before.video.filter(clip => !isStill(before, clip)), isHidden = unseen[id]?.some(({ from, to }) => from <= cover.frame && cover.frame < to);
    const was = activeEditorMedia({ ...before, video: playing }, cover.frame)?.clip, now = after.video.find(clip => clip.id === id);
    return was?.id === id && now && !isHidden ? { ...cover, frame: sameMoment(was, now, cover.frame) } : coverAfter(cover, before, after);
}
