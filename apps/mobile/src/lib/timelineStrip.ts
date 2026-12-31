import { sourceFrame } from '../../../../app/veyrnox/_lib/editorSpeed.mjs';
import type { Clip, Media, Timeline } from './nativeEditorModel';

/** One square picture on a clip: where it sits, and the moment of the source file it shows. */
export type StripTile = { index: number; left: number; width: number; seconds: number };
export const STRIP_TILE = 44;

/** The part of the timeline worth drawing, in points: the screenful the scroller is on, and one either side. */
export type StripWindow = { from: number; to: number };
export const stripWindow = (page: number, viewport: number): StripWindow => {
    const size = viewport > 0 ? viewport : 400;
    return { from: (page - 1) * size, to: (page + 2) * size };
};

/** The tiles of a clip that fall inside the window. A long clip has thousands; only these are drawn. */
export function stripTiles(clip: Clip, media: Pick<Media, 'frames'> | undefined, ppf: number, width: number, fps: number, window: StripWindow): readonly StripTile[] {
    const start = clip.start * ppf;
    const first = Math.max(0, Math.floor((window.from - start) / STRIP_TILE));
    const last = Math.min(Math.ceil(width / STRIP_TILE), Math.ceil((window.to - start) / STRIP_TILE));
    const source = { ...clip, in: clip.in ?? 0 };
    const end = Math.max(0, (media?.frames ?? 1) - 1);
    return Array.from({ length: Math.max(0, last - first) }, (_, offset) => {
        const index = first + offset, left = index * STRIP_TILE;
        const frame = sourceFrame(source, Math.min(clip.len - 1, left / ppf));
        return { index, left, width: Math.min(STRIP_TILE, width - left), seconds: Math.min(end, Math.max(0, frame)) / fps };
    });
}

/** The clip seen at a frame, and the moment of its file on screen then. Between clips, the nearest one stands in. */
export function pictureAt(timeline: Timeline, frame: number): { media: Media; seconds: number } | null {
    const hidden = new Set(timeline.tracks.filter(track => track.hidden).map(track => track.id));
    const away = (clip: Clip) => Math.max(0, clip.start - frame, frame - (clip.start + clip.len - 1));
    // The lowest track is the video itself. Pictures and titles laid over it sit on the tracks above.
    const level = (clip: Clip) => timeline.tracks.findIndex(track => track.id === clip.trackId);
    const clip = timeline.video.filter(item => !!item.mediaId && !!timeline.media[item.mediaId] && timeline.media[item.mediaId].kind !== 'graphic' && !(item.trackId && hidden.has(item.trackId)))
        .sort((a, b) => away(a) - away(b) || level(a) - level(b))[0];
    if (!clip?.mediaId) return null;
    return pictureOf(timeline, clip, frame);
}

/** The moment of this clip's own file that is seen at a frame. Before or after the clip it is its first or last picture. */
export function pictureOf(timeline: Pick<Timeline, 'media' | 'fps'>, clip: Clip, frame: number): { media: Media; seconds: number } | null {
    const media = clip.mediaId ? timeline.media[clip.mediaId] : undefined;
    if (!media) return null;
    const inside = Math.max(0, Math.min(clip.len - 1, frame - clip.start)), source = sourceFrame({ ...clip, in: clip.in ?? 0 }, inside);
    return { media, seconds: Math.min(Math.max(0, (media.frames ?? 1) - 1), Math.max(0, source)) / timeline.fps };
}

/** One bar of a clip's sound: where it sits on the clip, and how loud that moment is (0 to 1). */
export type WaveformBar = { left: number; peak: number };
const BAR_PITCH = 4;

/** The bars that fall inside the window. They run the clip's whole width, so a loud bar stands over the loud moment at any zoom. */
export function waveformBars(peaks: readonly number[], start: number, width: number, window: StripWindow): readonly WaveformBar[] {
    const count = Math.max(1, Math.floor(width / BAR_PITCH));
    const first = Math.max(0, Math.floor((window.from - start) / BAR_PITCH));
    const last = Math.min(count, Math.ceil((window.to - start) / BAR_PITCH));
    return Array.from({ length: Math.max(0, last - first) }, (_, offset) => {
        const index = first + offset, from = Math.floor(index * peaks.length / count);
        const to = Math.max(from + 1, Math.floor((index + 1) * peaks.length / count));
        return { left: index * BAR_PITCH, peak: Math.max(0, ...peaks.slice(from, to)) };
    });
}

/** A clip's length as the timeline prints it: tenths under a minute, then minutes and seconds. */
export function shortLength(frames: number, fps: number): { seconds: number } | { clock: string } {
    const seconds = frames / fps;
    if (seconds < 59.95) return { seconds: Math.round(seconds * 10) / 10 };
    const whole = Math.round(seconds);
    return { clock: `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}` };
}
