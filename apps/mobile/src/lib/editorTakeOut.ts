import { cutSequenceRange } from '../../../../app/veyrnox/_lib/editorCaptions.mjs';
import { SEQUENCE_LIMITS } from '../../../../app/veyrnox/_lib/editorSequence.mjs';
import { withTopTrack } from './editorInsertMedia';
import { trimItem } from './editorTimeline';
import { end, heldBy, overlap, range, uncoveredStretches, type Stretch } from './editorUnseen';
import { inStep, type Voices } from './editorVoices';
import { updateClip, type Clip, type EditorTrack, type TextClip, type Timeline, type TrackKind } from './nativeEditorModel';

type Item = Clip | TextClip;
type ClipKind = 'video' | 'audio';
/** Half a second. What sticks out of the stretch by less was meant to lie on it, and a shorter piece of sound is no use to anyone. */
export const MOMENT = 15;

const only = (timeline: Timeline, kind: TrackKind, item: Item): Timeline => ({ ...timeline, video: [], audio: [], text: [], [kind]: [item] });

/** The item without its first and last frames. Null when nothing of it is left. */
export function shortened<T extends Item>(timeline: Timeline, kind: TrackKind, item: T, head: number, tail: number): T | null {
    if (head + tail >= item.len) return null;
    const target = { track: kind, id: item.id }, alone = only(timeline, kind, item);
    const begun = head > 0 ? trimItem(alone, target, 'in', head, false, 0) : alone;
    const done = begun && tail > 0 ? trimItem(begun, target, 'out', -tail, false, 0) : begun;
    return (done ?? alone)[kind][0] as T;
}

function liesOn(item: Item, { from, to }: Stretch): boolean {
    const outside = item.len - Math.max(0, Math.min(end(item), to) - Math.max(item.start, from));
    return outside < Math.min(MOMENT, item.len / 2);
}

/** A clip without the stretch, moved up. A video or a sound that runs across it is cut in two, so both parts stay in step. A still picture only gets shorter. */
function withoutStretch(timeline: Timeline, kind: ClipKind, clip: Clip, { from, to }: Stretch, room: boolean): { pieces: readonly Clip[]; seq: number } {
    const { seq } = timeline, by = to - from, across = clip.start < from && end(clip) > to;
    if (clip.start >= to) return { pieces: [{ ...clip, start: clip.start - by }], seq };
    const still = clip.freezeFrame !== undefined || ['image', 'graphic'].includes(String(timeline.media[clip.mediaId ?? '']?.kind));
    if (across && (still || !room)) return { pieces: [shortened(timeline, kind, clip, 0, by) ?? clip], seq };
    const cut = cutSequenceRange(only(timeline, kind, clip), from, to) as Timeline;
    return { pieces: cut[kind].map((piece, k) => k > 0 && kind === 'video' ? { ...piece, transition: 0 } : piece), seq: cut.seq };
}

/** The clips of one kind without the stretch. `whole` gives back a clip that is not cut, where it is to lie, and null for one that follows the film. */
function cutClips(timeline: Timeline, kind: ClipKind, hole: Stretch, whole: (clip: Clip) => Clip | null): { clips: Clip[]; seq: number } {
    const limit = kind === 'video' ? SEQUENCE_LIMITS.maxVideoClips : SEQUENCE_LIMITS.maxAudioClips;
    return timeline[kind].reduce<{ clips: Clip[]; seq: number }>(({ clips, seq }, clip, index) => {
        const kept = whole(clip), room = clips.length + timeline[kind].length - index < limit;
        const { pieces, seq: next } = kept ? { pieces: [kept], seq } : withoutStretch({ ...timeline, seq }, kind, clip, hole, room);
        return { clips: [...clips, ...pieces], seq: next };
    }, { clips: [], seq: timeline.seq });
}

/** Clips that began on the stretch and stay whole come right after the cut, one after another on their row, so that no hole opens before them. */
function packed(clips: readonly Clip[], from: number): ReadonlyMap<string, Clip> {
    const placed = [...clips].sort((a, b) => a.start - b.start).reduce<readonly Clip[]>((before, clip) => [...before,
        { ...clip, start: Math.min(clip.start, Math.max(from, ...before.filter(({ trackId }) => trackId === clip.trackId).map(end))) }], []);
    return new Map(placed.map(clip => [clip.id, clip]));
}

/** Words never come back in two pieces: a title that runs across the cut gets shorter, and a caption keeps the times of the words that are left. */
function cutText(timeline: Timeline, text: TextClip, { from, to }: Stretch): TextClip | null {
    const at = (frame: number) => frame <= from ? frame : Math.max(from, frame - (to - from));
    const start = at(text.start), head = text.start > from && text.start < to ? to - text.start : 0;
    const left = shortened(timeline, 'text', text, head, text.len - head - (at(end(text)) - start));
    return left && { ...left, start };
}

/** The sounds that are not cut with the film, and where they start once the stretch is gone. */
function wholeSounds(timeline: Timeline, hole: Stretch, voices: Voices, pictures: ReadonlyMap<string, Clip>): ReadonlyMap<string, Clip> {
    const { from, to } = hole, locked = heldBy(timeline, 'locked'), sounds = timeline.audio.filter(sound => !locked(sound) && end(sound) > from && sound.start < to);
    const partner = (sound: Clip) => timeline.video.find(clip => !locked(clip) && end(clip) > from && inStep(sound, clip));
    // A typed caption follows the film. A sound that it may belong to has to lose what lay on the stretch too, or it would fall out of step.
    const captioned = (sound: Clip) => sound.start > from && !voices.sure.has(sound.id) && timeline.text.some(text => text.start >= to && voices.of.get(text.id) === sound.id);
    const together = sounds.flatMap(sound => { const was = partner(sound), is = was && pictures.get(was.id); return was && is ? [{ ...sound, start: Math.max(0, sound.start + is.start - was.start) }] : []; });
    const alone = sounds.filter(sound => !together.some(({ id }) => id === sound.id) && (liesOn(sound, hole) || !partner(sound) && !captioned(sound)));
    return new Map([...packed(alone, from), ...together.map((sound): [string, Clip] => [sound.id, sound])]);
}

/** A new row right after another one, in the same state. Null when the project has all the rows it can hold. */
function rowAfter(timeline: Timeline, { id, kind, muted, hidden, solo }: EditorTrack): { timeline: Timeline; trackId: string } | null {
    const grown = withTopTrack(timeline, kind); if (!grown) return null;
    const made = { ...grown.tracks[grown.tracks.length - 1], muted, hidden, ...(solo === undefined ? {} : { solo }) }, others = grown.tracks.slice(0, -1);
    const at = others.findIndex(track => track.id === id) + 1;
    return { timeline: { ...grown, tracks: [...others.slice(0, at), made, ...others.slice(at)] }, trackId: made.id };
}

/** Gives a row of its own to each of the `loose` items that now lies on another one it was clear of before. Null when there is no row to give. */
function giveRoom(before: Timeline, after: Timeline, loose: ReadonlySet<string>): Timeline | null {
    return (['video', 'audio', 'text'] as const).flatMap(track => (after[track] as readonly Item[]).filter(({ id }) => loose.has(id)).map(({ id }) => ({ track, id }))).reduce<Timeline | null>((film, { track, id }) => {
        if (!film) return null;
        const items = film[track] as readonly Item[], was = (of: string) => (before[track] as readonly Item[]).find(item => item.id === of);
        const item = items.find(other => other.id === id)!, others = items.filter(other => other.id !== id && overlap(other, item));
        const clear = (other: Item) => { const [a, b] = [was(id), was(other.id)]; return !a || !b || a.trackId !== b.trackId || !overlap(a, b); };
        if (!others.some(other => other.trackId === item.trackId && clear(other))) return film;
        const own = film.tracks.find(row => row.id === item.trackId)!, rows = film.tracks.filter(row => row.kind === track);
        // A picture may only go to the row in front of its own: further on it could come to lie over others.
        const near = track === 'video' ? rows.slice(rows.indexOf(own) + 1, rows.indexOf(own) + 2) : rows;
        const free = near.find(row => !row.locked && row.muted === own.muted && row.hidden === own.hidden && !!row.solo === !!own.solo && !others.some(other => other.trackId === row.id));
        const place = free ? { timeline: film, trackId: free.id } : rowAfter(film, own);
        return place && updateClip(place.timeline, { track, id }, { trackId: place.trackId });
    }, after);
}

/**
 * Takes one stretch out of the film, and what comes after it moves up. Pictures, words and sounds taken out of a picture lose what lay on it.
 * A picture or a sound that lay wholly on it stays whole, right after the cut. Any other sound plays on, and a voice keeps its captions.
 * Nothing happens when a clip would have to go for want of a row.
 */
export function takeOut(timeline: Timeline, hole: Stretch, voices: Voices): Timeline {
    const { from, to } = hole, by = to - from, locked = heldBy(timeline, 'locked'), stays = (item: Item) => locked(item) || end(item) <= from;
    const pictures = packed(timeline.video.filter(clip => !stays(clip) && liesOn(clip, hole)), from), sounds = wholeSounds(timeline, hole, voices, pictures);
    const video = cutClips(timeline, 'video', hole, clip => stays(clip) ? clip : pictures.get(clip.id) ?? null);
    const audio = cutClips({ ...timeline, seq: video.seq }, 'audio', hole, sound => stays(sound) ? sound : sounds.get(sound.id) ?? null);
    const voice = (text: TextClip) => { const sound = timeline.audio.find(({ id }) => id === voices.of.get(text.id)); return sound && voices.sure.has(sound.id) && !liesOn(sound, hole) ? sound : null; };
    const spoken = new Map(timeline.text.filter(text => !stays(text)).flatMap((text): [string, TextClip][] => {
        const was = voice(text), is = was && audio.clips.find(({ id }) => id === was.id);
        return was && is ? [[text.id, { ...text, start: text.start + is.start - was.start }]] : [];
    }));
    const text = timeline.text.flatMap(item => stays(item) ? [item] : spoken.get(item.id) ?? (liesOn(item, hole) ? [] : cutText(timeline, item, hole) ?? []));
    const markers = timeline.markers.map(marker => marker.frame <= from ? marker : { ...marker, frame: Math.max(from, marker.frame - by) });
    return giveRoom(timeline, { ...timeline, seq: audio.seq, video: video.clips, audio: audio.clips, text, markers }, new Set([...pictures.keys(), ...sounds.keys(), ...spoken.keys()])) ?? timeline;
}

/**
 * Deletes a freeze frame. Adding one pushes only its own row along, so only that row comes back, by the time that nothing else on it fills,
 * with any sound taken out of its pictures. Everything else stays where it is when such a sound would have no row to go to.
 */
export function giveBack(timeline: Timeline, id: string): Timeline {
    const frozen = timeline.video.find(clip => clip.id === id), others = timeline.video.filter(clip => clip.id !== id); if (!frozen) return timeline;
    const row = others.filter(({ trackId }) => trackId === frozen.trackId), free = uncoveredStretches([range(frozen)], row.map(range)), locked = heldBy(timeline, 'locked');
    const back = ({ start }: Clip) => free.filter(({ to }) => to <= start).reduce((sum, { from, to }) => sum + to - from, 0);
    const sounds = new Map(timeline.audio.filter(sound => !locked(sound)).flatMap((sound): [string, number][] => { const picture = row.find(clip => inStep(sound, clip)); return picture ? [[sound.id, back(picture)]] : []; }));
    const moved: Timeline = { ...timeline, video: others.map(clip => row.includes(clip) ? { ...clip, start: clip.start - back(clip) } : clip),
        audio: timeline.audio.map(sound => ({ ...sound, start: Math.max(0, sound.start - (sounds.get(sound.id) ?? 0)) })) };
    return giveRoom(timeline, moved, new Set(sounds.keys())) ?? { ...timeline, video: others };
}
