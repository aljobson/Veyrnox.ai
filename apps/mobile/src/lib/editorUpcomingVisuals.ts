import { editorPreviewPlan, LEGACY_EDITOR_PREVIEW_CAPABILITIES, type EditorPreviewVisualPlan } from './editorPreviewPlan';
import { framesIn, type Media, type Timeline } from './nativeEditorModel';

export type PlayableVisual = EditorPreviewVisualPlan & { media: Media };
/** A standby clip waits, hidden, for its start. A held clip has ended and covers for one that has not drawn yet. */
export type PreviewLayer = { visual: PlayableVisual; standby: boolean; held?: boolean };

/** Long enough to open a clip over a slow connection, short enough to hold few video decoders. */
const PREPARE_AHEAD_SECONDS = 3;
/** A clip this short leaves too little time to open the one after it. */
const SHORT_CLIP_SECONDS = 1;
/** Long enough to cover a slow first picture, short enough that a clip that never draws is not hidden. */
const HOLD_SECONDS = 2;

/** Every open video holds its own decoder and buffers, and iOS closes an app that holds too many. */
export const MAX_OPEN_VIDEOS = 4;
/** A preview behind another one keeps only its main picture, so it is not black when it is shown again. */
export const MAX_OPEN_VIDEOS_BEHIND = 1;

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

/** Playback jumps back to the start when it ends, so the opening clips are prepared like any other join. */
export const nearsEnd = (timeline: Timeline, frame: number) => frame + PREPARE_AHEAD_SECONDS * timeline.fps >= framesIn(timeline);

export const visualsAt = (timeline: Timeline, frame: number | null): PlayableVisual[] => frame === null ? []
    : editorPreviewPlan(timeline, frame, LEGACY_EDITOR_PREVIEW_CAPABILITIES).visuals.filter(isPlayable);

/** The current layers plus the waiting clips. */
export function withUpcoming(current: readonly PreviewLayer[], next: readonly PlayableVisual[]): readonly PreviewLayer[] {
    const currentIds = new Set(current.map(({ visual }) => visual.clip.id));
    return [...current, ...next.filter(({ clip }) => !currentIds.has(clip.id)).map((visual): PreviewLayer => ({ visual, standby: true }))];
}

/** Track by track, earlier clips first: the order the plan draws in, whatever is waiting or held. Moving a native video view can blank it. */
export function inDrawingOrder(timeline: Timeline, layers: readonly PreviewLayer[]): readonly PreviewLayer[] {
    const track = ({ visual }: PreviewLayer) => timeline.tracks.findIndex(({ id }) => id === visual.clip.trackId);
    return [...layers].sort((a, b) => track(a) - track(b) || a.visual.clip.start - b.visual.clip.start);
}

/**
 * Keeps the videos that matter most when too many would be open: the bottom one on screen, which is the picture the
 * others lie on, then the top ones, then a held one, then the next to start.
 */
export function withinOpenVideoLimit(timeline: Timeline, layers: readonly PreviewLayer[], most = MAX_OPEN_VIDEOS): readonly PreviewLayer[] {
    const videos = layers.filter(({ visual }) => visual.media.kind === 'video');
    if (videos.length <= most) return layers;
    const [bottom, ...above] = inDrawingOrder(timeline, videos.filter(layer => !layer.standby && !layer.held));
    const onScreen = bottom ? [bottom, ...above.reverse()] : [];
    const kept = new Set([...onScreen, ...videos.filter(layer => layer.held), ...videos.filter(layer => layer.standby)].slice(0, most));
    return layers.filter(layer => layer.visual.media.kind !== 'video' || kept.has(layer));
}

/** Counts the cuts up to a frame, so it changes only when other clips are on screen. */
export const cutsPassed = (timeline: Timeline, frame: number) =>
    timeline.video.reduce((count, { start, len }) => count + (start <= frame ? 1 : 0) + (start + len <= frame ? 1 : 0), 0);

/** Keeps the clip that has just ended under its successor until the successor has drawn its first picture. */
export function withHeld(timeline: Timeline, frame: number, layers: readonly PreviewLayer[], drawn: ReadonlySet<string>): readonly PreviewLayer[] {
    // During a transition the ending clip is still on screen in its own right.
    const showing = new Set(layers.filter(layer => !layer.standby).map(({ visual }) => visual.clip.id));
    const shown = layers.flatMap(layer => {
        const { clip, media } = layer.visual;
        if (layer.standby || media.kind !== 'video' || drawn.has(clip.id) || clip.start === 0 || frame - clip.start > HOLD_SECONDS * timeline.fps) return [layer];
        const ended = visualsAt(timeline, clip.start - 1).filter(({ clip: previous }) => drawn.has(previous.id) && !showing.has(previous.id) &&
            previous.trackId === clip.trackId && previous.start + previous.len === clip.start);
        return [...ended.map((visual): PreviewLayer => ({ visual, standby: false, held: true })), layer];
    });
    // In a short project the held clip can also be the one waiting for the jump back. It has one player.
    const heldIds = new Set(shown.filter(layer => layer.held).map(({ visual }) => visual.clip.id));
    return shown.filter(layer => !(layer.standby && heldIds.has(layer.visual.clip.id)));
}
