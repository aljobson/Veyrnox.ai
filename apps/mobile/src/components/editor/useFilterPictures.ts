import { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
import { lookPictures, type NativePicture } from '../../lib/editorLiveLook';

const BATCH = 6, SOURCE_SIZE = 640;
const NONE: ReadonlyMap<string, NativePicture> = new Map();

/** The clip's picture with each look on it, by look. They arrive a few at a time, the first cards first. */
export function useFilterPictures(source: VideoThumbnail | { uri: string } | undefined, looks: readonly string[]): ReadonlyMap<string, NativePicture> {
    const uri = source && 'uri' in source ? source.uri : undefined, thumbnail = uri ? undefined : source as VideoThumbnail | undefined;
    const wanted = looks.join('\n');
    const [drawn, setDrawn] = useState<{ from: unknown; pictures: ReadonlyMap<string, NativePicture> }>({ from: null, pictures: NONE });
    const from = uri ?? thumbnail;
    useEffect(() => {
        if (!from) return;
        let open = true;
        const list = wanted ? wanted.split('\n') : [];
        // Without its pictures a card shows a plain colour, so there is nothing to tell the person.
        void (async () => {
            const picture = thumbnail ?? await Image.loadAsync({ uri: uri! }, { maxWidth: SOURCE_SIZE, maxHeight: SOURCE_SIZE });
            for (let at = 0; open && at < list.length; at += BATCH) {
                const batch = list.slice(at, at + BATCH), images = await lookPictures(picture, batch);
                if (!open || images.length !== batch.length) return;
                setDrawn(before => ({ from, pictures: new Map([...(before.from === from ? before.pictures : NONE), ...batch.map((look, index) => [look, images[index]] as const)]) }));
            }
        })().catch(() => {});
        return () => { open = false; };
    }, [from, thumbnail, uri, wanted]);
    return drawn.from === from ? drawn.pictures : NONE;
}
