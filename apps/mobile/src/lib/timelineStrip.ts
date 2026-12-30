import { sourceFrame } from '../../../../app/veyrnox/_lib/editorSpeed.mjs';
import type { Clip, Media } from './nativeEditorModel';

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

/** A clip's length as the timeline prints it: tenths under a minute, then minutes and seconds. */
export function shortLength(frames: number, fps: number): { seconds: number } | { clock: string } {
    const seconds = frames / fps;
    if (seconds < 59.95) return { seconds: Math.round(seconds * 10) / 10 };
    const whole = Math.round(seconds);
    return { clock: `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}` };
}
