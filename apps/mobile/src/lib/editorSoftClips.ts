import { evaluatedTransform } from '../../../../app/veyrnox/_lib/editorAnimation.mjs';
import type { Clip, Media, Timeline } from './nativeEditorModel';

export type PictureSize = { readonly width: number; readonly height: number };

/** How much a clip may be enlarged before people see it. A 1440p clip fills a 4K picture at 1.5, a 1080p one at 2. */
const MOST_ENLARGED = 1.5;

const sizeIn = (media: Media): PictureSize | null => {
    const width = Number(media.width), height = Number(media.height);
    return width > 0 && height > 0 ? { width, height } : null;
};

/** The most a clip is zoomed in, with its keyframes read as the export reads them. */
const largestScale = (clip: Clip) => Math.max(...[0, ...(clip.keyframes ?? []).map(keyframe => keyframe.frame)]
    .map(frame => Number(evaluatedTransform(clip, frame, false).scale)));

const isSoft = (clip: Clip, source: PictureSize, output: PictureSize) => {
    const width = source.width * (clip.crop?.width ?? 1), height = source.height * (clip.crop?.height ?? 1);
    const fitted = (clip.fit === 'cover' ? Math.max : Math.min)(output.width / width, output.height / height);
    return fitted * largestScale(clip) > MOST_ENLARGED;
};

/** The videos and photos that people see, each with its file. Drawn shapes have no size of their own. */
function shownClips(timeline: Timeline): { clip: Clip; media: Media }[] {
    const hidden = new Set(timeline.tracks.filter(track => track.hidden).map(track => track.id));
    return timeline.video.flatMap(clip => {
        const media = clip.mediaId ? timeline.media[clip.mediaId] : undefined;
        return media && ['video', 'image'].includes(media.kind ?? '') && !hidden.has(clip.trackId ?? '') ? [{ clip, media }] : [];
    });
}

type Measure = (media: Media) => Promise<PictureSize | null>;

/**
 * True when one clip on show matches. Sizes that the project already holds are looked at first, and measuring
 * stops at the first match. A size that cannot be read says nothing.
 */
async function someClip(timeline: Timeline, matches: (clip: Clip, source: PictureSize) => boolean, measure: Measure, stopped: () => boolean): Promise<boolean> {
    const clips = shownClips(timeline);
    const match = (id: string, size: PictureSize) => clips.some(item => item.media.id === id && matches(item.clip, size));
    const files = [...new Map(clips.map(item => [item.media.id, item.media])).values()];
    const isKnown = (media: Media) => sizeIn(media) !== null;
    if (files.filter(isKnown).some(media => match(media.id, sizeIn(media)!))) return true;
    for (const media of files.filter(item => !isKnown(item))) {
        if (stopped()) return false;
        const size = await measure(media).catch(() => null);
        if (size && match(media.id, size)) return true;
    }
    return false;
}

/** True when a clip has to be enlarged so much that it looks soft in this export. */
export const hasSoftClips = (timeline: Timeline, output: PictureSize, measure: Measure, stopped: () => boolean = () => false) =>
    someClip(timeline, (clip, source) => isSoft(clip, source, output), measure, stopped);

/** True when a clip has enough detail for this export, so that a smaller one would lose some of it. */
export const hasSharpClip = (timeline: Timeline, output: PictureSize, measure: Measure, stopped: () => boolean = () => false) =>
    someClip(timeline, (clip, source) => !isSoft(clip, source, output), measure, stopped);
