import { Image } from 'react-native';
import type { ApiClient } from './api';
import { fetchClipDimensions } from './clipEdit';
import { exportSourceLink } from './editorServerExport';
import type { PictureSize } from './editorSoftClips';
import { probeVideoSize } from './editorVideoSize';
import { mediaApi } from './media';
import type { Media } from './nativeEditorModel';

const PROBE_MS = 8000, FULL_SIDE = 8192;

const imageSize = (uri: string) => new Promise<PictureSize | null>(resolve =>
    Image.getSize(uri, (width, height) => resolve({ width, height }), () => resolve(null)));

async function imageLink(api: ApiClient, media: Media): Promise<string | null> {
    if (!media.id.startsWith('j-')) return null;
    const { url } = await mediaApi(api).getAsset(media.id.slice(2));
    return url?.startsWith('https://') ? url : null;
}

/** The real size of a clip whose project entry has none: one from Files or from the Library. Null when nothing can tell. */
export async function measureClip(api: ApiClient, media: Media, localUri?: string): Promise<PictureSize | null> {
    if (media.kind === 'image') {
        const uri = localUri ?? await imageLink(api, media);
        return uri ? imageSize(uri) : null;
    }
    if (media.kind !== 'video') return null;
    if (!localUri && media.id.startsWith('j-')) return fetchClipDimensions(api, media.id.slice(2));
    const uri = localUri ?? await exportSourceLink(api, media);
    return uri ? probeVideoSize(uri, PROBE_MS, FULL_SIDE) : null;
}
