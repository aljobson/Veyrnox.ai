import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import type { Media } from '../../lib/nativeEditorModel';
import type { StripTile } from '../../lib/timelineStrip';
import { nearestFrame, stripFrames, watchStrip } from '../../lib/videoStrip';
import type { AssetLinks } from '../JobThumb';
import { useClipFile } from './useClipFile';

const ignore = () => {};

/**
 * The clip's own pictures laid edge to edge, like a strip of film, with `over` printed on them. Until there is a picture,
 * and when the file cannot be read, the clip shows `plain`. The pictures are decorative: the clip block carries the label.
 */
export function EditorClipStrip({ media, uri, cacheKey, tiles, links, plain, over }: { media: Media; uri?: string; cacheKey: string; tiles: readonly StripTile[]; links: AssetLinks; plain: ReactNode; over: ReactNode }) {
    const source = useClipFile(media.id, uri, links);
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
