import { cutSequenceRange } from '../../../../app/veyrnox/_lib/editorCaptions.mjs';
import { trackAudible } from '../../../../app/veyrnox/_lib/editorSelection.mjs';
import { SEQUENCE_LIMITS } from '../../../../app/veyrnox/_lib/editorSequence.mjs';
import { sourceFrame } from '../../../../app/veyrnox/_lib/editorSpeed.mjs';
import { trimItem } from './editorTimeline';
import { showsOwnSound } from './editorTimelineLayout';
import { uncoveredStretches, type Stretch, type UnseenClips } from './editorUnseen';
import { clipAt, pruneEmptiedExtraTracks, removeSelections, type Clip, type Selection, type TextClip, type Timeline, type TrackKind } from './nativeEditorModel';

type Item = Clip | TextClip;
type Waveforms = Readonly<Record<string, readonly number[]>>;
/** By caption: the sounds that hold all of it, when a sound of its own speaks it and no clip does. */
type Voices = ReadonlyMap<string, readonly string[]>;
/** Something that goes earlier with the film: what it was, and where it starts now. */
type Moved = { readonly was: Clip; readonly start: number };

const end = ({ start, len }: { start: number; len: number }) => start + len;
const range = (item: Item): Stretch => ({ from: item.start, to: end(item) });
const overlap = (a: Item, b: Item) => a.start < end(b) && b.start < end(a);
const heldBy = (timeline: Timeline, state: 'locked' | 'hidden') => {
    const rows = new Set(timeline.tracks.filter(track => track[state]).map(({ id }) => id));
    return (item: Item) => rows.has(item.trackId ?? '');
};
const seen = (timeline: Timeline) => { const hidden = heldBy(timeline, 'hidden'); return timeline.video.filter(clip => !hidden(clip)); };
const only = (timeline: Timeline, kind: TrackKind, item: Item): Timeline => ({ ...timeline, video: [], audio: [], text: [], [kind]: [item] });

/** The item without its first and last frames. Null when nothing of it is left. */
function shortened<T extends Item>(timeline: Timeline, kind: TrackKind, item: T, head: number, tail: number): T | null {
    if (head + tail >= item.len) return null;
    const target = { track: kind, id: item.id }, alone = only(timeline, kind, item);
    const begun = head > 0 ? trimItem(alone, target, 'in', head, false, 0) : alone;
    const done = begun && tail > 0 ? trimItem(begun, target, 'out', -tail, false, 0) : begun;
    return (done ?? alone)[kind][0] as T;
}

/** Where the film would show nothing once these clips are gone. A clip over another one, or one that was not seen, leaves no hole. */
function holesLeft(timeline: Timeline, gone: ReadonlySet<string>, unseen: UnseenClips): Stretch[] {
    const locked = heldBy(timeline, 'locked'), row = (clip: Clip) => timeline.tracks.findIndex(({ id }) => id === clip.trackId);
    const shown = seen(timeline), left = shown.filter(({ id }) => !gone.has(id));
    const holes = shown.filter(({ id }) => gone.has(id)).flatMap(clip =>
        uncoveredStretches([range(clip)], [...left.filter(other => row(other) <= row(clip)).map(range), ...(unseen[clip.id] ?? [])]));
    // A later picture that cannot follow would leave the film out of step, so the hole stays.
    return uncoveredStretches(holes, []).filter(({ to }) => !timeline.video.some(clip => locked(clip) && clip.start >= to));
}

/** Captions of a voice-over. A clip that talks has captions of its own, so music under it is not their voice. */
function voicesOf(timeline: Timeline, waveforms: Waveforms): Voices {
    const talking = seen(timeline).filter(clip => trackAudible(timeline, clip) && showsOwnSound(timeline, clip, waveforms));
    const sounds = timeline.audio.filter(sound => trackAudible(timeline, sound) && (sound.volume ?? 1) > 0);
    return new Map(timeline.text.filter(text => text.caption && !talking.some(clip => overlap(clip, text)))
        .map(text => [text.id, sounds.filter(sound => sound.start <= text.start && end(sound) >= end(text)).map(({ id }) => id)] as const)
        .filter(([, ids]) => ids.length));
}

/** Whether two clips play the same moment of the same file, as a sound does once it is taken out of its clip. */
function inStep(a: Clip, b: Clip): boolean {
    const first = Math.max(a.start, b.start), last = Math.min(end(a), end(b)) - 1;
    return a.mediaId === b.mediaId && last >= first && [first, last].every(frame => Math.abs(sourceFrame(a, frame - a.start) - sourceFrame(b, frame - b.start)) <= 1);
}

/**
 * The clips of one row that stay, in order. One that began on the deleted clip comes earlier, whole, as far as the clip before it:
 * a picture always does, so that no hole opens before it, and a sound does when it plays on over later pictures or needs the room.
 * Each gives up the end of its time where a clip that moved now needs the row.
 */
function giveWay(timeline: Timeline, kind: 'video' | 'audio', { from, to }: Stretch, staying: readonly Clip[], moved: readonly Moved[]): Clip[] {
    return [...staying].sort((a, b) => a.start - b.start).reduce<Clip[]>((placed, item) => {
        const needed = Math.min(Infinity, ...moved.filter(({ was }) => was.trackId === item.trackId && !overlap(was, item)).map(next => next.start));
        const wanted = kind === 'video' || end(item) > to ? from : needed - item.len;
        const start = item.start <= from ? item.start : Math.min(item.start, Math.max(from, wanted, ...placed.map(end)));
        const left = shortened(timeline, kind, item, 0, Math.max(0, start + item.len - needed));
        return left ? [...placed, { ...left, start }] : placed;
    }, []);
}

function closeRows(timeline: Timeline, kind: 'video' | 'audio', { from, to }: Stretch): Pick<Timeline, 'video' | 'audio' | 'seq'> {
    const locked = heldBy(timeline, 'locked'), by = to - from, follow = timeline.video.filter(clip => clip.start >= to && !locked(clip));
    const limit = kind === 'video' ? SEQUENCE_LIMITS.maxVideoClips : SEQUENCE_LIMITS.maxAudioClips;
    let { seq } = timeline, room = limit - timeline[kind].length;
    const moved: Moved[] = [], pieces = new Map<string, Clip[]>();
    for (const item of timeline[kind]) {
        if (locked(item) || end(item) <= to) continue;
        if (item.start >= to) { moved.push({ was: item, start: item.start - by }); pieces.set(item.id, [{ ...item, start: item.start - by }]); continue; }
        if (room < 1 || !follow.some(picture => inStep(item, picture))) continue;
        const cut = cutSequenceRange({ ...only(timeline, kind, item), seq }, from, to) as Timeline & { error?: string };
        if (cut.error) continue;
        seq = cut.seq; room -= cut[kind].length - 1;
        moved.push({ was: item, start: from }); pieces.set(item.id, cut[kind]);
    }
    const staying = timeline[kind].filter(item => !pieces.has(item.id) && !locked(item)), rows = new Set(staying.map(({ trackId }) => trackId));
    const placed = new Map([...rows].flatMap(row => giveWay(timeline, kind, { from, to }, staying.filter(({ trackId }) => trackId === row), moved)).map(item => [item.id, [item]]));
    const next = timeline[kind].flatMap(item => locked(item) ? [item] : pieces.get(item.id) ?? placed.get(item.id) ?? []);
    return { ...timeline, [kind]: next, seq };
}

function closeText(timeline: Timeline, text: TextClip, { from, to }: Stretch): TextClip | null {
    const at = (frame: number) => frame <= from ? frame : Math.max(from, frame - (to - from));
    const start = at(text.start), head = text.start > from && text.start < to ? to - text.start : 0;
    const left = shortened(timeline, 'text', text, head, text.len - head - (at(end(text)) - start));
    return left && { ...left, start };
}

/** Takes one hole out of the film. What came after it moves up; words keep to their pictures; a sound that began before it plays on. */
function close(timeline: Timeline, hole: Stretch, voices: Voices): Timeline {
    const locked = heldBy(timeline, 'locked'), pictures = closeRows(timeline, 'video', hole);
    const sounds = closeRows({ ...timeline, seq: pictures.seq }, 'audio', hole);
    const unmoved = (id: string) => { const was = timeline.audio.find(sound => sound.id === id), is = sounds.audio.find(sound => sound.id === id); return !!was && !!is && was.start === is.start && was.len === is.len; };
    return { ...timeline, seq: sounds.seq, video: pictures.video, audio: sounds.audio,
        text: timeline.text.flatMap(text => locked(text) || voices.get(text.id)?.every(unmoved) ? [text] : closeText(timeline, text, hole) ?? []),
        markers: timeline.markers.map(marker => marker.frame <= hole.from ? marker : { ...marker, frame: Math.max(hole.from, marker.frame - (hole.to - hole.from)) }) };
}

/** Music that stopped with the last picture still does. A voice that captions follow is left to finish. */
function endWithFilm(was: Timeline, now: Timeline, voices: Voices): Timeline {
    const last = (timeline: Timeline) => Math.max(0, ...seen(timeline).map(end)), old = last(was), film = last(now), locked = heldBy(now, 'locked');
    const spoken = new Set(now.text.flatMap(({ id }) => voices.get(id) ?? [])), ended = new Set(was.audio.filter(sound => end(sound) === old).map(({ id }) => id));
    return { ...now, audio: now.audio.map(sound => !ended.has(sound.id) || spoken.has(sound.id) || locked(sound) || sound.start >= film || end(sound) <= film
        ? sound : shortened(now, 'audio', sound, 0, end(sound) - film) ?? sound) };
}

/**
 * Deletes clips and closes the film up where they were, as one change. Only a stretch that would show nothing closes, so
 * deleting a picture that lies over the film, or one behind another, moves nothing. Rows that this leaves empty go too.
 */
export function removeAndClose(timeline: Timeline, targets: readonly Selection[], { unseen, waveforms }: { unseen: UnseenClips; waveforms: Waveforms }): Timeline {
    const gone = new Set(targets.map(({ id }) => id)), rows = [...timeline.video, ...timeline.audio, ...timeline.text].map(({ trackId }) => trackId);
    // Words and pictures set behind a person have no place without that person.
    const behind = (['video', 'text'] as const).flatMap(track => (timeline[track] as readonly Item[]).filter(({ behindSubject, id }) => !!behindSubject && gone.has(behindSubject) && !gone.has(id)).map(({ id }) => ({ track, id })));
    const all = [...targets, ...behind];
    // Adding a freeze frame pushes only its own row along, so deleting one only brings that row back.
    const frozen = all.filter(target => clipAt(timeline, target)?.freezeFrame !== undefined), dropped = new Set(all.filter(target => !frozen.includes(target)).map(({ id }) => id));
    const holes = seen(timeline).some(({ id }) => !all.some(target => target.id === id)) ? holesLeft(timeline, dropped, unseen) : [];
    const kept = ({ id }: Item) => !dropped.has(id), voices = voicesOf(timeline, waveforms);
    const left: Timeline = { ...timeline, video: timeline.video.filter(kept), audio: timeline.audio.filter(kept), text: timeline.text.filter(kept) };
    const closed = [...holes].reverse().reduce((film, hole) => close(film, hole, voices), left);
    return pruneEmptiedExtraTracks(removeSelections(holes.length ? endWithFilm(timeline, closed, voices) : left, frozen, 'none'), rows);
}
