import { sequenceTransitionAfter, trimmedEnds } from './editorSequence.mjs';
import { MOMENT, cutToFit, inStep, isEffect, runsPastFilm, stopsWithAnother } from './editorSounds.mjs';
import { end, heldBy, lastSeen, range, shownClips, uncoveredStretches } from './editorSpans.mjs';

/** Two seconds, the longest dissolve. */
const LONGEST_DISSOLVE = 60;

export const shared = (item, { from, to }) => Math.max(0, Math.min(end(item), to) - Math.max(item.start, from));
export const total = stretches => stretches.reduce((sum, { from, to }) => sum + to - from, 0);
const moved = (item, start) => item && { ...item, start };
/** Whether an item was put on these stretches and nowhere else, give or take half a second and never more than this part of it. */
export const liesOn = (item, stretches, part) => item.len - stretches.reduce((sum, stretch) => sum + shared(item, stretch), 0) < Math.min(MOMENT, item.len / part);

/** A picture that can be shown for any time without harm. One that was cut out is made for its own length. */
export const isStill = (timeline, clip) => ['image', 'graphic'].includes(String(timeline.media[clip.mediaId ?? '']?.kind)) && !clip.semanticMask;

/** The item without its first and last frames. Null when nothing of it is left. */
const shortened = (item, head, tail) => head + tail >= item.len ? null : head || tail ? trimmedEnds(item, head, tail) : item;

/** Sound that was taken out of a picture, and a voice, are bound: cutting or moving either would put it out of step. The first runs on under the dissolve after its picture. */
export function soundsLeft(timeline, left, speaks) {
    const locked = heldBy(timeline, 'locked');
    const dissolves = sound => timeline.video.filter(clip => inStep(sound, clip)).map(clip => sequenceTransitionAfter(timeline, clip));
    const bound = new Map(timeline.audio.filter(({ id }) => speaks.has(id)).map(sound => [sound.id, Math.max(MOMENT, ...dissolves(sound).map(frames => frames + 1))]));
    return { bound, music: new Set(left.audio.filter(sound => !locked(sound) && !bound.has(sound.id) && cutToFit(timeline, sound, left.audio)).map(({ id }) => id)),
        effects: new Set(timeline.audio.filter(sound => !bound.has(sound.id) && isEffect(timeline, sound)).map(({ id }) => id)),
        pastFilm: new Set(timeline.audio.filter(sound => runsPastFilm(timeline, sound)).map(({ id }) => id)) };
}

/**
 * Where nothing is left once these clips are gone or shorter. Words on a deleted picture go with it. Anything else that was put there keeps its time,
 * except what can give up some without harm: a still picture in front that is also seen elsewhere, such as a logo, and music that plays through.
 */
function emptied(timeline, left, unseen, { bound, music }) {
    const given = shownClips(timeline).flatMap(clip => uncoveredStretches([range(clip)], left.video.filter(({ id }) => id === clip.id).map(range)).map(stretch => ({ clip, stretch })));
    const sounds = timeline.audio.filter(({ id }) => !left.audio.some(sound => sound.id === id)), picturesWere = uncoveredStretches(given.map(({ clip }) => range(clip)), []);
    const row = ({ trackId }) => timeline.tracks.findIndex(({ id }) => id === trackId), locked = heldBy(timeline, 'locked');
    const still = clip => isStill(timeline, clip) && !liesOn(clip, picturesWere, 2);
    // An effect across a cut belongs to the cut.
    const keepsOpen = (sound, stretch) => shared(sound, stretch) >= Math.min(sound.start < stretch.from ? bound.get(sound.id) : MOMENT, stretch.to - stretch.from);
    const shorter = given.some(({ clip }) => left.video.some(({ id }) => id === clip.id)), goesWithShorter = sound => shorter && music.has(sound.id);
    const putOn = (sound, stretch) => !goesWithShorter(sound) && liesOn(sound, uncoveredStretches([...picturesWere, stretch], []), 4);
    const runsOn = (sound, { from }) => end(sound) - from < (bound.get(sound.id) ?? MOMENT);
    const heardOn = stretch => left.audio.filter(sound => putOn(sound, stretch) || bound.has(sound.id) && keepsOpen(sound, stretch));
    const underPictures = heard => given.flatMap(({ clip, stretch }) => uncoveredStretches([stretch],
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
    const surestFirst = [underPictures(heardOn), untilRunOn, underSounds];
    return surestFirst.flatMap(stretches => uncoveredStretches(stretches, [])).filter(({ from }) => from >= lastLocked);
}

/** What closing these stretches does to the film's time. */
export function closing(holes) {
    const at = frame => frame - holes.reduce((sum, { from, to }) => sum + Math.max(0, Math.min(frame, to) - from), 0);
    return { /** Where a frame goes. */ at, /** How much of an item lies on the stretches. */ lost: item => item.len - (at(end(item)) - at(item.start)),
        /** How much of its start does. */ early: ({ start }) => (holes.find(({ from, to }) => from <= start && start < to)?.to ?? start) - start };
}
/** The markers of a film once its frames have moved. A project of the website may have none. */
export const markersAt = ({ markers }, at) => markers && { markers: markers.map(marker => ({ ...marker, frame: at(marker.frame) })) };
const lastEnd = items => Math.max(0, ...items.map(item => item ? end(item) : 0));

/** Music plays on after the last picture, words or other sound for no longer than it did. */
export function endMusic(before, after, music) {
    const hidden = heldBy(before, 'hidden'), last = ({ video, audio, text }) => lastEnd([...[...video, ...text].filter(item => !hidden(item)), ...audio.filter(({ id }) => !music.has(id))]);
    const was = last(before), now = last(after), wasEnd = new Map(before.audio.map(sound => [sound.id, end(sound)]));
    const late = sound => music.has(sound.id) && sound.start < now ? end(sound) - now - Math.max(0, wasEnd.get(sound.id) - was) : 0;
    return { ...after, audio: after.audio.map(sound => late(sound) > 0 ? shortened(sound, 0, late(sound)) : sound) };
}

/** The sounds once the film has closed up. Music gives way, and any other sound stays whole: null when it has no room for that. */
function soundsAfter(timeline, left, { bound, music, effects, pastFilm }, { at, lost, early }, seen) {
    const effect = ({ id }) => effects.has(id);
    // One that begins just before what it belongs to still does, and an effect across a cut stays on that cut. Only a voice may begin before the film does, and loses that moment.
    const startOf = sound => Math.max(at(sound.start) - (early(sound) < (effect(sound) ? sound.len : MOMENT) ? early(sound) : 0), bound.has(sound.id) ? -Infinity : 0), whole = sound => startOf(sound) + sound.len;
    /** Where a later sound begins. They may lie over each other for as long as they did, and an effect over anything. */
    const nextAt = sound => Math.min(...left.audio.filter(next => !effect(next) && next.start > sound.start && end(next) > end(sound)).map(next => startOf(next) + Math.max(0, end(sound) - next.start)));
    const stop = sound => {
        if (bound.has(sound.id) || effect(sound)) return whole(sound);
        // Music stops with the same picture or sound as before.
        if (music.has(sound.id)) return Math.min(stopsWithAnother(timeline, sound) ? at(end(sound)) : whole(sound), lost(sound) ? nextAt(sound) : Infinity);
        // One that was never cut to fit may play on for longer.
        const last = pastFilm.has(sound.id) ? Infinity : seen.now + Math.max(0, end(sound) - seen.before);
        return !lost(sound) || whole(sound) <= Math.min(nextAt(sound), last) ? whole(sound) : null;
    };
    return left.audio.map(sound => {
        const start = startOf(sound), until = stop(sound);
        return until === null ? null : moved(shortened(sound, Math.max(0, -start), whole(sound) - until), Math.max(0, start));
    });
}

/**
 * The film without these stretches. What comes later moves up. A still picture, a title and music that was cut to fit get shorter when they run
 * across one. Any other sound stays whole. Null when there is no room for that.
 */
function closeUp(timeline, left, holes, sounds) {
    const time = closing(holes), { at, lost, early } = time, hidden = heldBy(timeline, 'hidden'), shown = items => items.filter(item => item && !hidden(item));
    const video = left.video.map(clip => moved(shortened(clip, 0, lost(clip)), at(clip.start)));
    const text = left.text.filter(words => words.len - lost(words) >= Math.min(MOMENT, words.len / 2)).map(words => moved(shortened(words, early(words), lost(words) - early(words)), at(words.start)));
    const audio = soundsAfter(timeline, left, sounds, time, { before: lastSeen(timeline), now: lastEnd(shown([...video, ...text])) });
    const found = items => items.filter(item => item !== null);
    if ([...video, ...audio, ...text].includes(null)) return null;
    const film = { ...left, video: found(video), audio: found(audio), text: found(text), ...markersAt(left, at) };
    return endMusic(timeline, film, sounds.music);
}

/** Whether closing puts a voice over something that it did not lie over in the film as it stands, for longer than it may run on. An effect may play over anything. */
function talksOver(open, closed, { bound, effects }) {
    const items = ({ video, audio }) => [...video, ...audio].filter(({ id }) => !effects.has(id)), was = new Map(items(open).map(item => [item.id, item])), now = items(closed);
    const over = (a, b) => shared(a, range(b)), mayRunOn = ({ id }) => bound.get(id) ?? 0;
    return closed.audio.some(sound => bound.has(sound.id) && now.some(other => other !== sound && over(sound, other) - over(was.get(sound.id), was.get(other.id)) >= Math.max(mayRunOn(sound), mayRunOn(other))));
}

/** Closes the stretches where nothing is left, except where that would harm a sound or make a film that cannot be saved. `finished` completes the film once these stretches are out of it. */
export function closeEmptied(timeline, left, sounds, { unseen, accepts }, finished) {
    const open = finished(left, []);
    const filmWithout = stretches => { const closed = closeUp(timeline, left, stretches, sounds), film = closed && finished(closed, stretches); return film && accepts(film) && !talksOver(open, film, sounds) ? film : null; };
    return emptied(timeline, left, unseen, sounds).reduce((best, hole) => {
        const stretches = uncoveredStretches([...best.stretches, hole], []), film = filmWithout(stretches);
        return film ? { stretches, film } : best;
    }, { stretches: [], film: open });
}
