import { slicedWords } from '../../../../app/veyrnox/_lib/editorWords.mjs';
import { slicedAnimation } from '../../../../app/veyrnox/_lib/editorAnimation.mjs';
import { sliceMaskKeyframes as webSliceMaskKeyframes } from '../../../../app/veyrnox/_lib/editorMask.mjs';
import { sourceFrame, shiftedSpeedKeys } from '../../../../app/veyrnox/_lib/editorSpeed.mjs';
import { isMovingClip, speedRate, speedSourceBounds } from './editorSpeedEdit';
import { SEQUENCE_MAX, clipAt, updateClip, type Clip, type Media, type Selection, type TextClip, type Timeline } from './nativeEditorModel';
// The web caller supplies the retained length; today's helper preserves keys beyond that boundary.
const sliceMaskKeyframes = webSliceMaskKeyframes as (clip: Clip | TextClip, from: number, len: number) => ReturnType<typeof webSliceMaskKeyframes>;

export const PPF_MIN = 0.25;
export const PPF_MAX = 8;
export const PPF_DEFAULT = 2;
export { SEQUENCE_MAX };
export const SNAP_FRAMES = 6;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

export function formatTimecode(frames: number, fps: number): string {
    const value = Math.max(0, Math.floor(frames));
    const seconds = Math.floor(value / fps);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, value % fps].map(n => String(n).padStart(2, '0')).join(':');
}
export function parseTimecode(text: string, fps: number): number | null {
    if (!Number.isFinite(fps) || fps <= 0) return null;
    if (/^\d+(\.\d+)?$/.test(text)) {
        const seconds = Number(text);
        return seconds < 60 ? Math.round(seconds * fps) : null;
    }
    if (!/^\d+(?::\d+){1,3}$/.test(text)) return null;
    const parts = text.split(':').map(Number);
    let hours = 0, minutes = 0, seconds = 0, frames = 0;
    if (parts.length === 2) [minutes, seconds] = parts;
    else if (parts.length === 3) [minutes, seconds, frames] = parts;
    else [hours, minutes, seconds, frames] = parts;
    if (minutes >= 60 || seconds >= 60 || frames >= fps) return null;
    const result = ((hours * 60 + minutes) * 60 + seconds) * fps + frames;
    return Number.isSafeInteger(result) ? result : null;
}
export const frameAtX = (x: number, ppf: number, total: number) => clamp(Math.round(x / ppf), 0, Math.max(0, total - 1));
export const fitPpf = (viewportWidth: number, total: number) => clamp(viewportWidth / (total + 150), PPF_MIN, PPF_MAX);

export function snapTo(timeline: Timeline, excludeIds: readonly string[], at: number, len: number, playhead: number) {
    const anchors = [0, playhead, ...[...timeline.video, ...timeline.audio, ...timeline.text]
        .filter(item => !excludeIds.includes(item.id)).flatMap(item => [item.start, item.start + item.len])];
    const shifts = anchors.flatMap(anchor => [anchor - at, anchor - (at + len)])
        .filter(shift => Math.abs(shift) <= SNAP_FRAMES).sort((a, b) => Math.abs(a) - Math.abs(b));
    return { at: at + (shifts[0] ?? 0), snapped: shifts.length > 0 };
}
const locked = (timeline: Timeline, item: Clip | TextClip) => timeline.tracks.some(track => track.id === item.trackId && track.locked);
export function movingSelections(selections: readonly Selection[], dragged: Selection): readonly Selection[] {
    return selections.some(s => s.track === dragged.track && s.id === dragged.id) ? selections : [dragged];
}
type Item = Clip | TextClip;
/** How far the moving items go: snapped to what `item` is near, and kept inside the project. Null when they cannot move at all. */
export function landingShift(timeline: Timeline, moving: readonly Item[], item: Item, deltaFrames: number, snap: boolean, playhead: number): number | null {
    const low = Math.max(...moving.map(({ start }) => -start)), high = Math.min(...moving.map(({ start, len }) => SEQUENCE_MAX - start - len));
    if (low > high) return null;
    const requested = Math.round(deltaFrames);
    return clamp(snap ? snapTo(timeline, moving.map(({ id }) => id), item.start + requested, item.len, playhead).at - item.start : requested, low, high);
}
/** The shift nearest to `wanted` that puts no moving item on top of one that stays. Null when no such place is left in their rows. */
function freeShift(timeline: Timeline, moving: readonly { track: Selection['track']; item: Item }[], wanted: number): number | null {
    const going = new Set(moving.map(({ item }) => item.id));
    const blocked = moving.flatMap(({ track, item }) => (timeline[track] as readonly Item[]).filter(other => other.trackId === item.trackId && !going.has(other.id))
        .map(other => ({ after: other.start - item.start - item.len, before: other.start + other.len - item.start })));
    const fits = (shift: number) => blocked.every(({ after, before }) => shift <= after || shift >= before)
        && moving.every(({ item }) => item.start + shift >= 0 && item.start + item.len + shift <= SEQUENCE_MAX);
    return [wanted, ...blocked.flatMap(({ after, before }) => [after, before])].filter(fits).sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0] ?? null;
}
/** Moves the dragged clip, or everything selected with it, to the nearest place in time where nothing lands on another clip. */
export function moveItems(timeline: Timeline, selections: readonly Selection[], dragged: Selection, deltaFrames: number, targetTrackId: string | undefined, snap: boolean, playhead: number):
    Timeline | null {
    const moving = movingSelections(selections, dragged).map(selection => ({ selection, item: clipAt(timeline, selection) }));
    const item = clipAt(timeline, dragged);
    if (!item || moving.some(({ item }) => !item || locked(timeline, item))) return null;
    const target = moving.length === 1 ? timeline.tracks.find(track => track.id === targetTrackId && track.kind === dragged.track && !track.locked) : undefined;
    const items = moving.map(({ selection, item }) => ({ track: selection.track, item: { ...item!, ...(target ? { trackId: target.id } : {}) } }));
    const wanted = landingShift(timeline, items.map(({ item }) => item), item, deltaFrames, snap, playhead);
    const shift = wanted === null ? null : freeShift(timeline, items, wanted);
    if (shift === null) return null;
    return items.reduce((next, { track, item: { id, start, trackId } }) => updateClip(next, { track, id }, { start: start + shift, ...(target ? { trackId } : {}) }), timeline);
}

export function canTrim(_item: Clip | TextClip): boolean { return true; }
export const canChangeSpeed = isMovingClip;
export function changeItemSpeed(timeline: Timeline, selection: Selection, rate: number): Timeline | null {
    const result = speedRate(timeline, selection, rate);
    return 'timeline' in result ? result.timeline : null;
}
// Longest length (frames) a video or audio clip may have so it never reads past the end of its source file; null when
// the file's length is unknown or the media is unbounded (images, graphics, freezes).
// Always returns at least 1 frame, even when the source in-point is invalid. That floor is not a source-validity guarantee.
export function maxClipLength(media: Media | undefined, clip: Pick<Clip, 'in' | 'rate' | 'reverse' | 'speedCurve' | 'freezeFrame'>): number | null {
    if (clip.freezeFrame !== undefined || !media?.frames || media.kind === 'image' || media.kind === 'graphic') return null;
    if (clip.speedCurve?.length) {
        const candidate = { ...clip, id: '', start: 0, len: 1 };
        return Math.max(1, 1 + speedSourceBounds(candidate, media, 'out', 0, SEQUENCE_MAX - 1).high);
    }
    const rate = Math.max(0.1, clip.rate ?? 1), sourceIn = Math.max(0, clip.in ?? 0);
    return Math.max(1, clip.reverse ? Math.floor(sourceIn / rate) + 1 : Math.floor((media.frames - sourceIn) / rate));
}
const fitLength = (media: Media | undefined, clip: Clip): number =>
    clip.freezeFrame !== undefined || clip.speedCurve?.length ? clip.len : Math.min(clip.len, maxClipLength(media, clip) ?? clip.len);
// Cut every video and audio clip that runs past the end of its file back to the file's length (repairs older edits).
export function fitToMedia(timeline: Timeline): Timeline {
    const fit = (list: Clip[]) => list.map(clip => {
        const len = fitLength(timeline.media[clip.mediaId ?? ''], clip), sourceIn = Math.max(0, clip.in ?? 0);
        return len === clip.len && sourceIn === (clip.in ?? 0) ? clip : { ...clip, in: sourceIn, len, fadeIn: Math.min(clip.fadeIn ?? 0, len), fadeOut: Math.min(clip.fadeOut ?? 0, len) };
    });
    return { ...timeline, video: fit(timeline.video), audio: fit(timeline.audio) };
}
type Ripple = 'none' | 'lane' | 'all';
/** The unlocked clips that move when this clip's end moves. */
function clipsAfter(timeline: Timeline, selection: Selection, item: Clip | TextClip, ripple: Ripple) {
    const kinds: readonly ('video' | 'audio' | 'text')[] = ripple === 'all' ? ['video', 'audio', 'text'] : ripple === 'lane' ? [selection.track] : [];
    return kinds.flatMap(track => timeline[track].filter(other => other.id !== item.id && (ripple === 'all' || other.trackId === item.trackId) && other.start >= item.start + item.len
        && !locked(timeline, other)).map(other => ({ track, other })));
}
export function trimItem(timeline: Timeline, selection: Selection, edge: 'in' | 'out', deltaFrames: number, snap: boolean, playhead: number, ripple: Ripple = 'none'): Timeline |
    null {
    const item = clipAt(timeline, selection);
    if (!item || locked(timeline, item) || !canTrim(item)) return null;
    const clip = item as Clip;
    if (clip.freezeFrame !== undefined) ripple = 'lane';
    const nonlinear = clip.freezeFrame !== undefined || !!clip.speedCurve?.length;
    const rate = Math.max(0.1, clip.rate ?? 1), sourceIn = clip.in ?? 0;
    const media = timeline.media[clip.mediaId ?? ''];
    const bounded = selection.track !== 'text' && media?.kind !== 'image' && media?.kind !== 'graphic';
    const fromStart = edge === 'in';
    let low = fromStart ? -item.start : 1 - item.len;
    let high = fromStart ? item.len - 1 : SEQUENCE_MAX - item.start - item.len;
    if (fromStart && clip.speedCurve?.length) {
        // Retained curve keys shift by -delta; speedProblem requires every key within +/-18000.
        low = Math.max(low, ...clip.speedCurve.map(key => Math.ceil(key.frame - 18_000)));
        high = Math.min(high, ...clip.speedCurve.map(key => Math.floor(key.frame + 18_000)));
    }
    // Even still media must retain a nonnegative source offset for the shared save validator.
    if (!nonlinear && fromStart && selection.track !== 'text') {
        if (clip.reverse) high = Math.min(high, Math.floor(sourceIn / rate));
        else low = Math.max(low, Math.ceil(-sourceIn / rate));
    }
    if (bounded && nonlinear) {
        if (!media?.frames) return null;
        if (clip.freezeFrame !== undefined) { if (clip.freezeFrame < 0 || clip.freezeFrame >= media.frames) return null; }
        else ({ low, high } = speedSourceBounds(clip, media, edge, low, high));
    }
    if (bounded && !nonlinear) {
        if (!media?.frames) return null;
        if (fromStart) low = Math.max(low, clip.reverse ? Math.floor((sourceIn - media.frames) / rate) + 1 : Math.ceil(-sourceIn / rate));
        else high = Math.min(high, (clip.reverse ? Math.floor(sourceIn / rate) + 1 : Math.floor((media.frames - sourceIn) / rate)) - item.len);
    }
    // Ripple (off by default): trimming an end closes or opens the gap for the clips after it, on the same track or on every track.
    const followers = fromStart ? [] : clipsAfter(timeline, selection, item, ripple);
    if (followers.length) high = Math.min(high, SEQUENCE_MAX - Math.max(...followers.map(({ other }) => other.start + other.len)));
    if (low > high) return null;
    const oldEdge = fromStart ? item.start : item.start + item.len;
    const requested = oldEdge + Math.round(deltaFrames);
    const at = snap ? snapTo(timeline, [item.id], requested, 0, playhead).at : requested;
    const delta = clamp(at - oldEdge, low, high);
    const len = item.len + (fromStart ? -delta : delta);
    const rippled = followers.reduce((next, { track, other }) => updateClip(next, { track, id: other.id }, { start: other.start + delta }), timeline);
    // A clip that was already longer than its file (older edits) is healed by any trim, not grown further.
    const fitted = bounded ? fitLength(media, { ...clip, len, ...(fromStart ? { in: sourceFrame(clip, delta) } : {}) }) : len;
    return updateClip(rippled, selection, {
        len: fitted,
        ...(clip.speedCurve ? { speedCurve: shiftedSpeedKeys(clip, fromStart ? delta : 0) } : {}),
        ...slicedWords(item, fromStart ? delta : 0), ...slicedAnimation(item, fromStart ? delta : 0),
        ...(item.maskKeyframes ? { maskKeyframes: sliceMaskKeyframes(item, fromStart ? delta : 0, fitted) } : {}),
        ...(fromStart ? { start: item.start + delta, ...(selection.track !== 'text' ? { in: sourceFrame(clip, delta) } : {}) } : {}),
        ...(selection.track !== 'text' ? { fadeIn: Math.min(clip.fadeIn ?? 0, fitted), fadeOut: Math.min(clip.fadeOut ?? 0, fitted) } : {}),
    });
}
/**
 * Trims both ends while the clip keeps its place: the clips after it close up or make room, as `ripple` says.
 * `in` and `out` are how far each end moves from where it is now; the result holds how far each could go.
 */
export function trimInPlace(timeline: Timeline, selection: Selection, edges: { in: number; out: number }, ripple: Ripple): { timeline: Timeline; in: number; out: number } | null {
    const item = clipAt(timeline, selection);
    if (!item) return null;
    const tailed = trimItem(timeline, selection, 'out', Math.max(edges.out, edges.in + 1 - item.len), false, 0, ripple);
    const tail = tailed && clipAt(tailed, selection);
    if (!tailed || !tail) return null;
    // trimItem moves the start with the in edge, which a clip at 0 has no room for. Give it room, then put the clip back.
    const roomy = updateClip(tailed, selection, { start: tail.start + Math.max(0, -edges.in) });
    const trimmed = trimItem(roomy, selection, 'in', edges.in, false, 0);
    const clip = trimmed && clipAt(trimmed, selection);
    if (!trimmed || !clip) return null;
    const change = clip.len - tail.len, followers = clipsAfter(tailed, selection, tail, ripple);
    if (change > 0 && Math.max(item.start + clip.len, ...followers.map(({ other }) => other.start + other.len + change)) > SEQUENCE_MAX) return null;
    const placed = followers.reduce((next, { track, other }) => updateClip(next, { track, id: other.id }, { start: other.start + change }), updateClip(trimmed, selection, { start: item.start }));
    return { timeline: placed, in: -change, out: tail.len - item.len };
}
/** The first video track carries the film. The other tracks lie over it, so their clips keep their own times. */
export const mainTrackId = (timeline: Timeline) => timeline.tracks.find(track => track.kind === 'video')?.id;
/**
 * A trim handle being pulled: what to draw while the finger is down, and what to save when it lifts.
 * With `closeUp`, pulling the start of a clip on the main track leaves no hole: the clips after it follow, and a
 * clip already at the start of the film can still be pulled back out.
 */
export function pullTrimHandle(timeline: Timeline, selection: Selection, edge: 'in' | 'out', deltaFrames: number, snap: boolean, playhead: number, ripple: Ripple, closeUp: boolean):
    { preview: Timeline; saved: Timeline } | null {
    const item = clipAt(timeline, selection);
    if (!item) return null;
    // A handle already at its limit pulls nothing, and nothing must not become a step to undo.
    const changed = (next: Timeline) => { const clip = clipAt(next, selection) as Clip; return clip.start !== item.start || clip.len !== item.len || clip.in !== (item as Clip).in; };
    const pulled = trimItem(timeline, selection, edge, deltaFrames, snap, playhead, ripple);
    if (edge === 'out' || !closeUp || item.trackId !== mainTrackId(timeline)) return pulled && changed(pulled) ? { preview: pulled, saved: pulled } : null;
    const moved = (pulled ? clipAt(pulled, selection)?.start ?? item.start : item.start) - item.start;
    const inward = moved > 0;
    const placed = trimInPlace(timeline, selection, { in: inward ? moved : Math.min(0, Math.round(deltaFrames)), out: 0 }, ripple);
    if (!placed || !changed(placed.timeline)) return null;
    // Inward, the edge stays under the finger until it lifts. Outward, the footage slides out from the edge.
    return { preview: inward && pulled ? pulled : placed.timeline, saved: placed.timeline };
}
