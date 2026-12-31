import { withTopTrack } from './editorInsertMedia';
import { landingShift, moveItems, movingSelections } from './editorTimeline';
import { clipAt, pruneEmptiedExtraTracks, updateClip, type Clip, type EditorTrack, type Selection, type TextClip, type Timeline } from './nativeEditorModel';

const insertAt = <T,>(items: readonly T[], at: number, item: T): T[] => [...items.slice(0, at), item, ...items.slice(at)];

/**
 * Drops a dragged clip on the row under the finger (`row` counts from the top; one past the last is below them all).
 * A free place in a row of its own kind takes it. On any other row, or on top of another clip, it gets a row of its own.
 */
export function dropItems(timeline: Timeline, selections: readonly Selection[], dragged: Selection, deltaFrames: number, row: number, snap: boolean, playhead: number): Timeline | null {
    const inItsRow = () => moveItems(timeline, selections, dragged, deltaFrames, undefined, snap, playhead);
    const item = clipAt(timeline, dragged), source = timeline.tracks.find(track => track.id === item?.trackId);
    if (!item || !source || source.locked || movingSelections(selections, dragged).length > 1) return inItsRow();
    const at = Math.max(0, Math.min(timeline.tracks.length, row)), target: EditorTrack | undefined = timeline.tracks[at];
    const sameKind = target?.kind === dragged.track;
    if (target?.id === source.id || sameKind && target.locked) return inItsRow();
    const shift = landingShift(timeline, [item], item, deltaFrames, snap, playhead);
    if (shift === null) return null;
    const start = item.start + shift;
    const lanes = timeline[dragged.track] as readonly (Clip | TextClip)[];
    if (sameKind && !lanes.some(other => other.trackId === target.id && other.start < start + item.len && start < other.start + other.len)) {
        return pruneEmptiedExtraTracks(updateClip(timeline, dragged, { start, trackId: target.id }), [source.id]);
    }
    const grown = withTopTrack(timeline, dragged.track);
    if (!grown) return inItsRow();
    const { muted, hidden, solo } = source;
    const created: EditorTrack = { ...grown.tracks[grown.tracks.length - 1], muted, hidden, ...(solo === undefined ? {} : { solo }) };
    const moved = pruneEmptiedExtraTracks(updateClip(grown, dragged, { start, trackId: created.id }), [source.id]);
    const others = moved.tracks.filter(track => track.id !== created.id);
    // A later row is a higher layer, so a picture dropped on another one goes above it. Elsewhere the new row takes the finger's place.
    const tracks = insertAt(others, sameKind ? others.findIndex(track => track.id === target.id) + 1 : Math.min(at, others.length), created);
    const sameOrder = tracks.length === timeline.tracks.length && tracks.every((track, k) => (track.id === created.id ? source.id : track.id) === timeline.tracks[k].id);
    return sameOrder ? inItsRow() : { ...moved, tracks };
}
