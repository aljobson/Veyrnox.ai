import { SOUND_ROW, TRACK_ROW } from './editorLayoutBudget';
import type { Clip, Timeline } from './nativeEditorModel';

export const TRIM_HANDLE_MIN = 44;

/** Width of one trim handle: a finger-sized 44 pt, but on short clips never more than a third of the body, so the middle stays draggable. */
export function trimHandleWidth(bodyWidth: number): number {
    return Math.round(Math.min(TRIM_HANDLE_MIN, bodyWidth / 3) * 100) / 100;
}

/** Items are drawn in array order, so a later item sits on top. The label of an item whose start is covered by a later item would print under it. */
export function hiddenLabelIds(items: readonly { id: string; start: number; len: number }[]): ReadonlySet<string> {
    const hidden = new Set<string>();
    items.forEach((item, index) => {
        if (items.slice(index + 1).some(other => other.start <= item.start && other.start + other.len > item.start)) hidden.add(item.id);
    });
    return hidden;
}

export { SOUND_ROW, TRACK_ROW };
type Waveforms = Readonly<Record<string, readonly number[]>>;

/** Whether a picture has sound of its own to show. An empty waveform means its file was read and has none; no waveform means it is not known yet. */
export function showsOwnSound(timeline: Pick<Timeline, 'media'>, clip: Clip, waveforms: Waveforms): boolean {
    const media = timeline.media[clip.mediaId ?? ''];
    return media?.kind === 'video' && !!media.hasAudio && clip.freezeFrame === undefined && (clip.volume ?? 1) > 0 && waveforms[clip.id]?.length !== 0;
}

export type TimelineRow = { top: number; height: number; sound: boolean };
/** Where each track is drawn, counted from under the ruler. A video track with sound is taller by its sound line. */
export function timelineRows(timeline: Timeline, waveforms: Waveforms): readonly TimelineRow[] {
    const loud = new Set(timeline.video.filter(clip => showsOwnSound(timeline, clip, waveforms)).map(clip => clip.trackId));
    return timeline.tracks.reduce<readonly TimelineRow[]>((rows, track) => {
        const last = rows[rows.length - 1], sound = track.kind === 'video' && loud.has(track.id);
        return [...rows, { top: last ? last.top + last.height : 0, height: TRACK_ROW + (sound ? SOUND_ROW : 0), sound }];
    }, []);
}
export const rowsHeight = (rows: readonly TimelineRow[]) => rows.reduce((sum, { height }) => sum + height, 0);
/** The row under a finger. Above the first counts as the first; below the last is one past it. */
export function rowAt(rows: readonly TimelineRow[], y: number): number {
    const at = rows.findIndex(({ top, height }) => y < top + height);
    return at < 0 ? rows.length : at;
}
/**
 * Where a held clip will land, on the rows as they are drawn now: they only make room, or close up, once it is let go.
 * A row made for the clip takes the place it will have.
 */
export function landingTop(shown: Pick<Timeline, 'tracks'>, rows: readonly TimelineRow[], landing: Pick<Timeline, 'tracks'>, trackId: string): number {
    const at = shown.tracks.findIndex(track => track.id === trackId);
    return rows[at < 0 ? landing.tracks.findIndex(track => track.id === trackId) : at]?.top ?? rowsHeight(rows);
}
