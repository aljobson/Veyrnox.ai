import { useCallback, useRef } from 'react';
import type { ApiClient } from '../../lib/api';
import { measureClip } from '../../lib/editorClipSize';
import type { PictureSize } from '../../lib/editorSoftClips';
import type { Media } from '../../lib/nativeEditorModel';

/** Measures each clip once while the export screen is there. A size that could not be read is asked for again the next time. */
export function useClipSizes(api: Pick<ApiClient, 'request'>, localMediaUris: Readonly<Record<string, string>>) {
    const asked = useRef(new Map<string, Promise<PictureSize | null>>());
    return useCallback((media: Media): Promise<PictureSize | null> => {
        const earlier = asked.current.get(media.id);
        if (earlier) return earlier;
        const size = measureClip(api as ApiClient, media, localMediaUris[media.id]).catch(() => null)
            .then(value => { if (!value) asked.current.delete(media.id); return value; });
        asked.current.set(media.id, size);
        return size;
    }, [api, localMediaUris]);
}
