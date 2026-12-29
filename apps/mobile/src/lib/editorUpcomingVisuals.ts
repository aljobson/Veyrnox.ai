import { editorPreviewPlan, LEGACY_EDITOR_PREVIEW_CAPABILITIES, type EditorPreviewVisualPlan } from './editorPreviewPlan';
import type { Media, Timeline } from './nativeEditorModel';

export type PlayableVisual = EditorPreviewVisualPlan & { media: Media };
/** A standby clip waits, hidden, for its start. A held clip has ended and covers for one that has not drawn yet. */
export type PreviewLayer = { visual: PlayableVisual; standby: boolean; held?: boolean };

/** Long enough to open a clip over a slow connection, short enough to hold few video decoders. */
const PREPARE_AHEAD_SECONDS = 3;
/** A clip this short leaves too little time to open the one after it. */
const SHORT_CLIP_SECONDS = 1;
/** Long enough to cover a slow first picture, short enough that a clip that never draws is not hidden. */
const HOLD_SECONDS = 2;

export const isPlayable = (visual: EditorPreviewVisualPlan): visual is PlayableVisual => Boolean(visual.media);

/** The next frame at which a visible clip starts, or null when none starts within the given time. */
function nextClipStart(timeline: Timeline, frame: number, withinSeconds: number): number | null {
    const hidden = new Set(timeline.tracks.filter(track => track.hidden).map(track => track.id));
    const limit = frame + withinSeconds * timeline.fps;
    const starts = timeline.video.filter(clip => clip.start > frame && clip.start <= limit &&
        !!clip.mediaId && !!timeline.media[clip.mediaId] && !(clip.trackId && hidden.has(clip.trackId))).map(clip => clip.start);
    return starts.length ? Math.min(...starts) : null;
}

/** The next start to prepare, and the one after it when the clip between them is short. */
export function upcomingStarts(timeline: Timeline, frame: number): readonly [number | null, number | null] {
    const next = nextClipStart(timeline, frame, PREPARE_AHEAD_SECONDS);
    return [next, next === null ? null : nextClipStart(timeline, next, SHORT_CLIP_SECONDS)];
}

export const visualsAt = (timeline: Timeline, frame: number | null): PlayableVisual[] => frame === null ? []
    : editorPreviewPlan(timeline, frame, LEGACY_EDITOR_PREVIEW_CAPABILITIES).visuals.filter(isPlayable);

/** The current layers plus the waiting clips, each already in its final layer so no video view moves at the join. */
export function withUpcoming(current: readonly PreviewLayer[], next: readonly PlayableVisual[]): readonly PreviewLayer[] {
    const currentIds = new Set(current.map(({ visual }) => visual.clip.id));
    return next.reduce((layers, visual, index) => {
        if (currentIds.has(visual.clip.id)) return layers;
        const above = new Set(next.slice(index + 1).map(({ clip }) => clip.id));
        const at = layers.findIndex(layer => !layer.standby && above.has(layer.visual.clip.id));
        const waiting = { visual, standby: true };
        return at < 0 ? [...layers, waiting] : [...layers.slice(0, at), waiting, ...layers.slice(at)];
    }, current);
}

/** Keeps the clip that has just ended under its successor until the successor has drawn its first picture. */
export function withHeld(timeline: Timeline, frame: number, layers: readonly PreviewLayer[], drawn: ReadonlySet<string>): readonly PreviewLayer[] {
    return layers.flatMap(layer => {
        const { clip, media } = layer.visual;
        if (layer.standby || media.kind !== 'video' || drawn.has(clip.id) || clip.start === 0 || frame - clip.start > HOLD_SECONDS * timeline.fps) return [layer];
        const ended = visualsAt(timeline, clip.start - 1).filter(({ clip: previous }) => drawn.has(previous.id) &&
            previous.trackId === clip.trackId && previous.start + previous.len === clip.start);
        return [...ended.map((visual): PreviewLayer => ({ visual, standby: false, held: true })), layer];
    });
}
