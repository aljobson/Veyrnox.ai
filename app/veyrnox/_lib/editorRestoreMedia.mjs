import { mediaToRelink } from './editorProject.mjs';

/**
 * Fetches again every file a recovered timeline can still reach (this device's
 * originals, saved renders, generations, project assets) and returns the ones
 * that need choosing by hand. Returns null once the timeline or account changed.
 */
export async function restoreTimelineMedia(timeline, blobs, { loadLibrary, loadAsset, isCurrent = () => true }) {
    const need = mediaToRelink(timeline, new Set(blobs.keys()));
    const missing = [...need.local];
    let restored = 0;
    for (const item of [...need.library, ...need.assets]) {
        try {
            const { blob } = await (item.assetId ? loadAsset(item) : loadLibrary(item));
            if (!isCurrent()) return null;
            // Relinked by hand while this was loading: that choice wins.
            if (blobs.has(item.id)) continue;
            blobs.set(item.id, blob);
            restored++;
        } catch {
            if (!isCurrent()) return null;
            if (!blobs.has(item.id)) missing.push(item);
        }
    }
    return { restored, missing };
}
