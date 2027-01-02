import { closeEmptied, closing, isStill, liesOn, markersAt, shared, soundsLeft, total } from './editorClosing.mjs';
import { retimed, sameMoment } from './editorFilmTime.mjs';
import { SEQUENCE_MAX, trimmedEnds } from './editorSequence.mjs';
import { validateSequence } from './editorSequenceValidation.mjs';
import { MOMENT, captionVoices, cutToFit, heardClips, inStep, isSpoken, mayBeVoice, speakingSounds } from './editorSounds.mjs';
import { end, heldBy, overlap, range, shownClips, uncoveredStretches } from './editorSpans.mjs';
import { sourceRange } from './editorSpeed.mjs';

const all = ({ video, audio, text }) => [...video, ...audio, ...text];
const rowOf = (timeline, { trackId }) => timeline.tracks.findIndex(({ id }) => id === trackId);
const blackFrames = film => total(uncoveredStretches([{ from: 0, to: Math.max(...shownClips(film).map(end)) }], shownClips(film).map(range)));

/** A faster clip can cut a sound short, so there a sound counts as a voice when it may be one. A slower clip cuts nothing, and music that only may be one plays on. */
function voicesOf(timeline, waveforms, speakers, shorter) {
    const surely = [...timeline.audio.filter(sound => isSpoken(timeline, sound)), ...speakers.filter(sound => !cutToFit(timeline, sound))];
    return new Set([...surely.map(({ id }) => id), ...(shorter ? speakingSounds(timeline, waveforms) : [])]);
}

/**
 * The picture that an item was put on: of several the one that begins nearest to it. A caption goes with the clip that says it. That one can
 * be heard, if any there can, and holds the whole caption. Of two such clips it is the one behind a cutaway, where speech goes on.
 */
function pictureUnder(item, rearFirst, heard) {
    const isCaption = 'caption' in item && !!item.caption, isHeard = clip => heard.includes(clip), under = rearFirst.filter(clip => liesOn(item, [range(clip)], 2));
    const able = isCaption && under.some(isHeard) ? rearFirst.filter(isHeard) : rearFirst, on = under.filter(clip => able.includes(clip));
    const holds = clip => clip.start <= item.start && end(clip) >= end(item), goesOn = clip => !liesOn(clip, uncoveredStretches(able.slice(0, able.indexOf(clip)).map(range), []), 2);
    const away = clip => Math.abs(clip.start - item.start);
    const surest = isCaption ? [on.filter(holds).filter(goesOn), on.filter(holds), on.filter(goesOn)].find(({ length }) => length > 0) ?? [] : on;
    return surest.reduce((nearest, clip) => nearest && away(nearest) < away(clip) ? nearest : clip, undefined);
}

function changeOf(timeline, changed, was, now, { unseen, waveforms }) {
    const row = rowOf(timeline, was), locked = heldBy(timeline, 'locked'), free = items => items.filter(item => !locked(item));
    const speakers = captionVoices(timeline, waveforms), sounds = soundsLeft(timeline, changed, voicesOf(timeline, waveforms, [...speakers.values()], end(now) < end(was))), effects = timeline.audio.filter(({ id }) => sounds.effects.has(id));
    const still = clip => rowOf(timeline, clip) > row && isStill(timeline, clip) && !locked(clip);
    const sharesClip = timeline.video.some(clip => clip.id !== was.id && rowOf(timeline, clip) >= row && !still(clip) && overlap(clip, was)), overAllOfClip = clip => clip.start <= was.start && end(clip) >= end(was);
    const stills = timeline.video.filter(clip => still(clip) && (!sharesClip || overAllOfClip(clip))), laidOver = new Set([...free(timeline.text), ...stills, ...free(effects)].map(({ id }) => id));
    // A still picture behind the clip is a background, which gets longer with the film.
    const rearFirst = shownClips(timeline).filter(clip => !(rowOf(timeline, clip) < row && isStill(timeline, clip))).sort((a, b) => rowOf(timeline, a) - rowOf(timeline, b)), pictures = rearFirst.filter(({ id }) => !laidOver.has(id));
    const heard = heardClips(timeline, waveforms), behind = clip => pictures.filter(other => rearFirst.indexOf(other) < rearFirst.indexOf(clip));
    const putOn = (item, rest) => { const host = speakers.get(item.id) ?? pictureUnder(item, rest, heard); return host ? [[item.id, host.id]] : []; };
    const hostOf = new Map([...[...timeline.text, ...effects].flatMap(item => putOn(item, pictures)), ...rearFirst.filter(clip => isStill(timeline, clip)).flatMap(clip => putOn(clip, behind(clip)))]);
    const alone = uncoveredStretches([range(was)], pictures.filter(clip => rowOf(timeline, clip) < row).map(range)).filter(({ from, to }) => to - from >= MOMENT);
    return { timeline, changed, was, now, sounds, unseen, laidOver, hostOf, isOverFilm: !alone.length, next: alone[alone.length - 1]?.to ?? end(was) };
}

const belongsAfter = (item, start) => item.start >= start || start - item.start < Math.min(MOMENT, item.len / 2);

/** Where the clip, now at another speed, shows what it showed in this frame. */
const onClip = ({ was, now }, frame) => frame <= was.start ? frame : sameMoment(was, now, frame);

/**
 * Titles on one row that did not lie over each other still do not. Those that go with the clip give way: one that has no room to get longer before
 * the next keeps its length, and once the clip gets shorter they begin after the ones before them. There one that leads up to the next clip does not
 * come before the picture that it began with either. Captions go with what is said.
 */
function titlesApart(change, placed) {
    const { timeline: { text: old }, was, now, hostOf } = change, slower = end(now) > end(was), givesWay = ({ id }) => (hostOf.get(id) ?? was.id) === was.id;
    const inTurn = old.map((_, k) => k).filter(k => !old[k].caption).sort((a, b) => slower ? old[b].start - old[a].start : old[a].start - old[b].start);
    return inTurn.reduce((done, k) => {
        const words = done[k], others = isBeside => givesWay(old[k]) ? done.filter((_, n) => !old[n].caption && old[n].trackId === words.trackId && isBeside(old[n])) : [];
        const until = Math.min(...others(other => other.start >= end(old[k])).map(({ start }) => start)), first = Math.max(...others(other => end(other) <= old[k].start).map(end));
        const kept = end(words) > until && words.len > old[k].len ? old[k] : words, begun = words.start < old[k].start ? onClip(change, old[k].start) : 0;
        const start = slower ? Math.min(words.start, until - kept.len) : Math.max(words.start, begun, first);
        return done.map((other, n) => n === k ? { ...kept, start } : other);
    }, [...placed]);
}
const titlesMeet = (before, after) => after.text.some((a, k) => after.text.some((b, n) => n > k && !a.caption && !b.caption && a.trackId === b.trackId && shared(a, range(b)) >= MOMENT && !overlap(before.text[k], before.text[n])));

/** Puts what lies over the film in its new place. `filmTime` says where the frames of the film go, those of the clip aside. */
function withLaid(change, film, filmTime) {
    const { timeline, was, now, laidOver, hostOf, isOverFilm, next } = change, join = end(was), afterClip = frame => Math.max(end(now), filmTime.to(frame));
    const withClip = after => ({ from: frame => frame < join ? onClip(change, frame) : filmTime.from(frame), to: frame => frame < join ? onClip(change, frame) : frame === join ? end(now) : after(frame) });
    const wholeBy = (item, shift) => { const move = frame => frame + Math.max(-item.start, shift); return { from: move, to: move }; };
    const itemIn = ({ video, audio }, id) => [...video, ...audio].find(other => other.id === id), isWhole = id => itemIn(film, id).len >= itemIn(timeline, id).len;
    const fillsGap = item => end(now) < join && end(item) > join && afterClip(end(item)) - onClip(change, item.start) > item.len;
    const timeOf = (item, host) => {
        if (host === was.id) return withClip(frame => end(now) + frame - join);
        if (host && isWhole(host)) return wholeBy(item, itemIn(film, host).start - itemIn(timeline, host).start);
        const first = Math.max(join, item.start);
        if (belongsAfter(item, next)) return wholeBy(item, filmTime.from(first) - first);
        return isOverFilm || fillsGap(item) ? filmTime : withClip(afterClip);
    };
    const isOnCut = sound => sound.start > was.start && sound.start < join && end(sound) >= join;
    const laid = item => retimed(item, timeOf(item, hostOf.get(item.id)));
    const effect = sound => ({ ...sound, start: (isOnCut(sound) ? wholeBy(sound, end(now) - join) : timeOf(sound, hostOf.get(sound.id))).from(sound.start) });
    return { ...film, video: timeline.video.map(clip => laidOver.has(clip.id) ? laid(clip) : film.video.find(({ id }) => id === clip.id)),
        audio: timeline.audio.map(sound => laidOver.has(sound.id) ? effect(sound) : film.audio.find(({ id }) => id === sound.id)),
        text: titlesApart(change, timeline.text.map(words => laidOver.has(words.id) ? laid(words) : words)),
        ...markersAt(timeline, frame => timeOf({ start: frame, len: 1 }).from(frame)) };
}

function closedUp(change) {
    const { timeline, changed, sounds, laidOver } = change, without = items => items.filter(({ id }) => !laidOver.has(id));
    const rest = film => ({ ...film, video: without(film.video), audio: without(film.audio), text: without(film.text) });
    const finished = (film, stretches) => { const { at } = closing(stretches); return withLaid(change, film, { from: at, to: at }); };
    const wholeVoices = film => film.audio.every(({ id, len }) => !sounds.bound.has(id) || timeline.audio.some(sound => sound.id === id && sound.len === len));
    const bound = new Map([...sounds.bound.keys()].map(id => [id, MOMENT]));
    return closeEmptied(rest(timeline), rest(changed), { ...sounds, bound, effects: new Set([...sounds.effects, ...laidOver]) }, { unseen: {}, accepts: wholeVoices }, finished).film;
}

/** Whether something that cannot move by itself would be left behind by the picture that it was put on. */
const partsAny = ({ laidOver, hostOf }, shiftOf) => [...hostOf].some(([id, host]) => !laidOver.has(id) && shiftOf.has(host) && shiftOf.get(id) !== shiftOf.get(host));

function movers({ timeline, was, next, sounds: { bound }, laidOver, hostOf }) {
    const hidesCut = clip => rowOf(timeline, clip) >= rowOf(timeline, was) && clip.start > was.start && end(clip) > end(was);
    const pictures = timeline.video.filter(({ id }) => !laidOver.has(id)), sounds = timeline.audio.filter(({ id }) => !laidOver.has(id));
    const goesAlong = clip => { const host = pictures.find(({ id }) => id === hostOf.get(clip.id)); return host && host.id !== was.id ? goesAlong(host) : belongsAfter(clip, next) || hidesCut(clip); };
    const moving = new Set(pictures.filter(clip => clip.id !== was.id && goesAlong(clip)).map(({ id }) => id));
    const comesLater = sound => {
        const pieceBefore = sounds.find(other => other.id !== sound.id && other.mediaId === sound.mediaId && end(other) === sound.start);
        const voiceCutHere = bound.has(sound.id) && Math.abs(sound.start - next) < MOMENT;
        return belongsAfter(sound, next) && (!pieceBefore || voiceCutHere || soundMoves(pieceBefore));
    };
    const matesOf = sound => pictures.filter(clip => inStep(sound, clip)).map(({ id }) => moving.has(id));
    const soundMoves = sound => { const mates = matesOf(sound); return mates.length ? mates.every(Boolean) : comesLater(sound); };
    return sounds.some(sound => new Set(matesOf(sound)).size > 1) ? null : new Set([...moving, ...sounds.filter(soundMoves).map(({ id }) => id)]);
}

/** A sound that plays on up to this frame, or for as long as its file goes. */
function playedOn(timeline, sound, until) {
    const { frames } = timeline.media[sound.mediaId], lasts = len => { const { from, to } = sourceRange({ ...sound, len }); return from >= 0 && to < frames; };
    let len = sound.len, most = Math.min(until, SEQUENCE_MAX) - sound.start;
    while (len < most) { const middle = Math.ceil((len + most) / 2); if (lasts(middle)) len = middle; else most = middle - 1; }
    return len > sound.len ? trimmedEnds(sound, 0, sound.len - len) : sound;
}

function madeRoom(change, moving) {
    const { timeline, changed, was, now, sounds, laidOver, hostOf } = change, join = end(was), locked = heldBy(timeline, 'locked');
    const stays = host => !!host && host !== was.id && !moving.has(host);
    const goesOn = item => !stays(hostOf.get(item.id)) && (item.start >= join || !sounds.effects.has(item.id) && item.start > was.start && end(item) > join);
    const waiting = all(timeline).filter(item => moving.has(item.id) || laidOver.has(item.id) && goesOn(item));
    const shift = Math.max(0, end(now) - Math.min(...waiting.map(({ start }) => Math.max(join, start)))), later = frame => Math.max(end(now), frame + shift);
    if (shift > 0 && (all(timeline).some(item => locked(item) && end(item) > join) || partsAny(change, new Map([...moving].map(id => [id, shift]))))) return null;
    const filmTime = { from: frame => frame < join ? frame : later(frame), to: frame => frame <= join ? frame : later(frame) };
    const longer = clip => retimed(clip, { from: filmTime.from, to: filmTime.from });
    const isSong = sound => !sounds.bound.has(sound.id) && !mayBeVoice(timeline, sound);
    const takesOver = (next, sound) => next.start === end(sound) || (next.mediaId === sound.mediaId || isSong(next)) && next.start > sound.start + sound.len / 2 && end(next) > end(sound);
    const stop = sound => Math.min(later(end(sound)), ...timeline.audio.filter(next => !moving.has(next.id) && !laidOver.has(next.id) && takesOver(next, sound)).map(({ start }) => Math.max(end(sound), start)));
    const placed = (item, grow, grows) => moving.has(item.id) ? { ...item, start: item.start + shift } : grows && end(item) >= join ? grow(item) : item;
    const behind = clip => rowOf(timeline, clip) < rowOf(timeline, was) && isStill(timeline, clip) && !locked(clip);
    const film = { ...changed, video: changed.video.map(clip => clip.id === was.id ? now : placed(clip, longer, behind(clip))), audio: changed.audio.map(sound => placed(sound, song => playedOn(timeline, song, stop(song)), sounds.music.has(sound.id))) };
    return withLaid(change, film, filmTime);
}

function pushedAlong(change) {
    const { timeline, changed, was, now, laidOver, sounds: { bound } } = change;
    const push = (clips, until) => !clips.length || clips[0].start >= until ? [] : [{ ...clips[0], start: until }, ...push(clips.slice(1), until + clips[0].len)];
    const pushed = push(timeline.video.filter(clip => clip.trackId === was.trackId && clip.start >= end(was)).sort((a, b) => a.start - b.start), end(now));
    const locked = heldBy(timeline, 'locked'), before = new Map(timeline.video.map(clip => [clip.id, clip])), shiftOf = new Map(pushed.map(clip => [clip.id, clip.start - before.get(clip.id).start]));
    const [lower, front] = [-1, 1].map(side => shownClips(timeline).filter(clip => Math.sign(rowOf(timeline, clip) - rowOf(timeline, was)) === side));
    const shiftsOf = sound => [...new Set(timeline.video.filter(clip => inStep(sound, clip)).map(({ id }) => shiftOf.get(id) ?? 0))];
    const held = timeline.audio.some(sound => shiftsOf(sound).length > 1 || locked(sound) && shiftsOf(sound).some(Boolean));
    const playsBehind = uncoveredStretches(lower.map(range), []), isCutaway = clip => liesOn(clip, playsBehind, 2);
    const overSameClips = (clip, old) => isCutaway(old) && isCutaway(clip) && lower.every(other => !overlap(clip, other) || overlap(old, other)), noMoreHidden = (clip, old) => front.every(other => shared(clip, range(other)) <= shared(old, range(other)));
    if (held || partsAny(change, shiftOf) || !pushed.every(clip => [overSameClips, noMoreHidden].every(fits => fits(clip, before.get(clip.id))))) return null;
    const film = { ...changed, video: changed.video.map(clip => pushed.find(({ id }) => id === clip.id) ?? clip), audio: changed.audio.map(sound => ({ ...sound, start: sound.start + (shiftsOf(sound)[0] ?? 0) })) };
    const seenFor = (clip, film) => total(uncoveredStretches([range(clip)], shownClips(film).filter(other => !laidOver.has(other.id) && rowOf(timeline, other) > rowOf(timeline, clip)).map(range)));
    const hidesOne = lower.some(clip => seenFor(clip, film) < Math.min(MOMENT, seenFor(clip, changed)));
    const next = withLaid(change, film, { from: frame => frame, to: frame => frame });
    const voices = ({ audio }) => audio.filter(({ id }) => bound.has(id)), [before1, after1] = [voices(timeline), voices(next)];
    return hidesOne || after1.some((a, k) => after1.some((b, n) => n > k && shared(a, range(b)) - shared(before1[k], range(before1[n])) >= MOMENT)) ? null : next;
}

function openedUp(change) {
    const { timeline, was, now, next, unseen, isOverFilm } = change, join = end(was), moving = movers(change), locked = heldBy(timeline, 'locked');
    const seenLast = clip => end(clip) === join && !(unseen[clip.id] ?? []).some(({ from, to }) => from < join && join <= to);
    const lower = shownClips(timeline).filter(clip => rowOf(timeline, clip) < rowOf(timeline, was) && (!isStill(timeline, clip) || locked(clip)));
    const goesOnBehind = clip => isOverFilm && overlap(clip, was) && end(clip) - end(now) >= MOMENT;
    const isCutaway = lower.some(clip => (end(clip) > join || seenLast(clip)) && !belongsAfter(clip, next));
    return isCutaway ? pushedAlong(change) : lower.some(goesOnBehind) && pushedAlong(change) || moving && madeRoom(change, moving);
}

/** Whether the film shows no more black than before, or than when only the clip changes. A still picture such as a logo does not hide the black behind it, so this also holds for the rows up to each one without the still pictures above them. */
function noMoreBlack({ timeline, changed }, film) {
    return timeline.tracks.every((_, top) => {
        const [after, before, alone] = [film, timeline, changed].map(one => blackFrames({ ...one, video: one.video.filter(clip => !isStill(timeline, clip) || rowOf(timeline, clip) <= top) }));
        return after <= Math.max(before, alone);
    });
}

/**
 * The film once a clip plays at another speed: what comes later moves with the end of the clip (ADR-0283). `changed` is the film with only the clip
 * itself at its new speed. That is also the answer where the rest has no safe way to move, for a sound, and for a change that was refused.
 */
export function speedFilm(timeline, changed, id, { unseen = {}, waveforms = {}, accepts = film => validateSequence(film) === null } = {}) {
    const [was, now] = changed.error ? [] : [timeline, changed].map(film => shownClips(film).find(clip => clip.id === id));
    if (!was || !now) return changed;
    const change = changeOf(timeline, changed, was, now, { unseen, waveforms }), film = end(now) < end(was) ? closedUp(change) : openedUp(change);
    return film && accepts(film) && !titlesMeet(timeline, film) && noMoreBlack(change, film) ? film : changed;
}

const speedOf = (timeline, id) => { const { rate = 1, speedCurve = [] } = [...timeline.video, ...timeline.audio].find(clip => clip.id === id); return JSON.stringify([rate, speedCurve]); };
/**
 * One more try at the speed of a clip. As long as nothing else was edited since the last one, it starts from the film before the first: what had to
 * get shorter for one speed does not stay short at the next, and the first speed brings back the first film. `last` is the film to show.
 */
export function speedTry(tried, film, id, edit) {
    const again = tried?.id === id && tried.last === film, first = again ? tried.first : film, changed = edit(first);
    return { id, first, last: again && !changed.error && speedOf(changed, id) === speedOf(first, id) ? first : speedFilm(first, changed, id) };
}
