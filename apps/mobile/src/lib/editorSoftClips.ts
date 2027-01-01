import type { ApiClient } from './api';
import { fetchClipDimensions } from './clipEdit';
import type { Clip, Media, Timeline } from './nativeEditorModel';

export type PictureSize = { readonly width: number; readonly height: number };

/** How much a clip may be enlarged before people see it. A 1440p clip fills a 4K picture at 1.5, a 1080p one at 2. */
const MOST_ENLARGED = 1.5;

const sizeIn = (media: Media): PictureSize | null => {
    const width = Number(media.width), height = Number(media.height);
    return width > 0 && height > 0 ? { width, height } : null;
};

const isSoft = (clip: Clip, source: PictureSize, output: PictureSize) => {
    const width = source.width * (clip.crop?.width ?? 1), height = source.height * (clip.crop?.height ?? 1);
    const fitted = (clip.fit === 'cover' ? Math.max : Math.min)(output.width / width, output.height / height);
    return fitted * (clip.transform?.scale ?? 1) > MOST_ENLARGED;
};

/** The videos and photos that people see, each with its file. Drawn shapes have no size of their own. */
function shownClips(timeline: Timeline): { clip: Clip; media: Media }[] {
    const hidden = new Set(timeline.tracks.filter(track => track.hidden).map(track => track.id));
    return timeline.video.flatMap(clip => {
        const media = clip.mediaId ? timeline.media[clip.mediaId] : undefined;
        return media && ['video', 'image'].includes(media.kind ?? '') && !hidden.has(clip.trackId ?? '') ? [{ clip, media }] : [];
    });
}

/** The real size of a Library video, whose project entry has none. */
export const libraryClipSize = (api: Pick<ApiClient, 'request'>, media: Media): Promise<PictureSize | null> =>
    media.kind === 'video' && media.id.startsWith('j-') ? fetchClipDimensions(api, media.id.slice(2)) : Promise.resolve(null);

/**
 * True when a clip has to be enlarged so much that it looks soft in this export. Sizes that the project already
 * holds are looked at first, and measuring stops at the first soft clip. A size that cannot be read says nothing.
 */
export async function hasSoftClips(timeline: Timeline, output: PictureSize, measure: (media: Media) => Promise<PictureSize | null>,
    stopped: () => boolean = () => false): Promise<boolean> {
    const clips = shownClips(timeline);
    const soft = (id: string, size: PictureSize) => clips.some(item => item.media.id === id && isSoft(item.clip, size, output));
    const files = [...new Map(clips.map(item => [item.media.id, item.media])).values()];
    const isKnown = (media: Media) => sizeIn(media) !== null;
    if (files.filter(isKnown).some(media => soft(media.id, sizeIn(media)!))) return true;
    for (const media of files.filter(item => !isKnown(item))) {
        if (stopped()) return false;
        const size = await measure(media).catch(() => null);
        if (size && soft(media.id, size)) return true;
    }
    return false;
}
