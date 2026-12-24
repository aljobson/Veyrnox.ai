import type { ApiClient } from './api';
import type { BestCutClip } from './bestCutFlow';
import { fetchClipDimensions } from './clipEdit';
import { probeVideoSize } from './editorVideoSize';
import { mediaAspect } from './mediaAspect';
import type { CanvasAspect } from './nativeEditorModel';

type Size = { width: number; height: number };

const knownSize = ({ media }: BestCutClip): Size | null =>
    Number(media.width) > 0 && Number(media.height) > 0 ? { width: Number(media.width), height: Number(media.height) } : null;

const measuredSize = (api: ApiClient, clip: BestCutClip): Promise<Size | null> =>
    clip.file ? probeVideoSize(clip.file.file)
        : clip.source?.type === 'job' ? fetchClipDimensions(api, clip.source.jobId) : Promise.resolve(null);

/** The frame shape of the first clip whose size can be read, or null when none can. */
export async function footageAspect(api: ApiClient, clips: readonly BestCutClip[]): Promise<CanvasAspect | null> {
    for (const clip of clips) {
        const size = knownSize(clip) ?? await measuredSize(api, clip);
        const aspect = size ? mediaAspect(size) : null;
        if (aspect) return aspect;
    }
    return null;
}
