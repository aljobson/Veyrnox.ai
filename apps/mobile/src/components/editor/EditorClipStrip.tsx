import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import type { Media } from '../../lib/nativeEditorModel';
import type { StripTile } from '../../lib/timelineStrip';
import { nearestFrame, stripFrames, watchStrip } from '../../lib/videoStrip';
import type { AssetLinks } from '../JobThumb';

const ignore = () => {};

/** Where the clip's file can be read: the copy on this phone, else a short-lived link to the person's own creation. */
function useSource(media: Media, uri: string | undefined, links: AssetLinks): string | undefined {
    const [link, setLink] = useState<string>();
    const jobId = !uri && media.id.startsWith('j-') ? media.id.slice(2) : undefined;
    useEffect(() => {
        setLink(undefined);
        if (!jobId) return;
        let live = true;
        void links.request(jobId).then(result => { if (live && result.kind === 'file') setLink(result.url); }, ignore);
        return () => { live = false; };
    }, [jobId, links]);
    return uri ?? link;
}

/** The clip's own pictures laid edge to edge, like a strip of film. Decorative: the clip block carries the label. */
export function EditorClipStrip({ media, uri, cacheKey, tiles, links }: { media: Media; uri?: string; cacheKey: string; tiles: readonly StripTile[]; links: AssetLinks }) {
    const source = useSource(media, uri, links);
    const video = media.kind === 'video';
    const key = `${cacheKey}:${media.id}`;
    const watch = useCallback((listener: () => void) => video && source ? watchStrip(key, source, listener) : ignore, [key, source, video]);
    const frames = useSyncExternalStore(watch, () => stripFrames(key));
    return <View testID={`strip-${media.id}`} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.strip}>
        {tiles.map(tile => {
            const picture = video ? nearestFrame(frames, tile.seconds)?.image : source ? { uri: source } : undefined;
            return picture ? <Image key={tile.index} testID="strip-tile" source={picture} cachePolicy="memory" contentFit="cover" style={[styles.tile, { left: tile.left, width: tile.width }]} /> : null;
        })}
    </View>;
}

const styles = StyleSheet.create({
    strip: { ...StyleSheet.absoluteFill, overflow: 'hidden', borderRadius: 5 },
    tile: { position: 'absolute', top: 0, bottom: 0 },
});
