import { useCallback, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import type { ClipShape } from '../../lib/editorUnseen';
import type { Media } from '../../lib/nativeEditorModel';
import { solidShape } from '../../lib/pictureShape';
import type { StripTile } from '../../lib/timelineStrip';
import { nearestFrame, stripFrames, watchStrip } from '../../lib/videoStrip';
import type { AssetLinks } from '../JobThumb';
import { useClipFile } from './useClipFile';

const ignore = () => {};

/**
 * The clip's own pictures laid edge to edge, like a strip of film, with `over` printed on them. Until there is a picture,
 * and when the file cannot be read, the clip shows `plain`. The pictures are decorative: the clip block carries the label.
 * `onShape` hears the shape of a video or of an image with no see-through parts, which the project does not say.
 */
export function EditorClipStrip({ media, uri, cacheKey, tiles, links, plain, over, onShape }: { media: Media; uri?: string; cacheKey: string; tiles: readonly StripTile[]; links: AssetLinks; plain: ReactNode; over: ReactNode; onShape?(mediaId: string, shape: ClipShape): void }) {
    const source = useClipFile(media.id, uri, links);
    const video = media.kind === 'video';
    const key = `${cacheKey}:${media.id}`;
    const watch = useCallback((listener: () => void) => video && source ? watchStrip(key, source, listener) : ignore, [key, source, video]);
    const frames = useSyncExternalStore(watch, () => stripFrames(key));
    const first = video ? frames[0]?.image : undefined, photo = media.kind === 'image' ? source : undefined;
    useEffect(() => { if (first) onShape?.(media.id, { width: first.width, height: first.height }); }, [first, media.id, onShape]);
    useEffect(() => {
        if (!photo || !onShape) return;
        let open = true;
        // An image whose shape is not known is taken to cover nothing, so there is nothing to tell the person.
        solidShape(photo).then(shape => { if (open && shape) onShape(media.id, shape); }).catch(() => {});
        return () => { open = false; };
    }, [media.id, onShape, photo]);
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
