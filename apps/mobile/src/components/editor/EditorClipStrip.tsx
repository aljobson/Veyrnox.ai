import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import type { Media } from '../../lib/nativeEditorModel';
import type { StripTile } from '../../lib/timelineStrip';
import { nearestFrame, stripFrames, watchStrip } from '../../lib/videoStrip';
import type { AssetLinks } from '../JobThumb';

const ignore = () => {};

/** Where the clip's file can be read: the copy on this phone, else a short-lived link to the person's own creation. */
function useSource(media: Media, uri: string | undefined, links: AssetLinks): string | undefined {
    const [link, setLink] = useState<{ jobId: string; url: string }>();
    const jobId = !uri && media.id.startsWith('j-') ? media.id.slice(2) : undefined;
    useEffect(() => {
        if (!jobId) return;
        let live = true;
        void links.request(jobId).then(result => { if (live && result.kind === 'file') setLink({ jobId, url: result.url }); }, ignore);
        return () => { live = false; };
    }, [jobId, links]);
    // Replace puts new media on the same clip, and the old media's link must never be read as the new one's.
    return uri ?? (link && link.jobId === jobId ? link.url : undefined);
}

/**
 * The clip's own pictures laid edge to edge, like a strip of film, with `over` printed on them. Until there is a picture,
 * and when the file cannot be read, the clip shows `plain`. The pictures are decorative: the clip block carries the label.
 */
export function EditorClipStrip({ media, uri, cacheKey, tiles, links, plain, over }: { media: Media; uri?: string; cacheKey: string; tiles: readonly StripTile[]; links: AssetLinks; plain: ReactNode; over: ReactNode }) {
    const source = useSource(media, uri, links);
    const video = media.kind === 'video';
    const key = `${cacheKey}:${media.id}`;
    const watch = useCallback((listener: () => void) => video && source ? watchStrip(key, source, listener) : ignore, [key, source, video]);
    const frames = useSyncExternalStore(watch, () => stripFrames(key));
    if (video ? !frames.length : !source) return plain;
    return <><View testID={`strip-${media.id}`} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.strip}>
        {tiles.map(tile => {
            const picture = video ? nearestFrame(frames, tile.seconds)?.image : source ? { uri: source } : undefined;
            return picture ? <Image key={tile.index} testID="strip-tile" source={picture} cachePolicy="memory" contentFit="cover" style={[styles.tile, { left: tile.left, width: tile.width }]} /> : null;
        })}
    </View>{over}</>;
}

const styles = StyleSheet.create({
    strip: { ...StyleSheet.absoluteFill, overflow: 'hidden', borderRadius: 5 },
    tile: { position: 'absolute', top: 0, bottom: 0 },
});
