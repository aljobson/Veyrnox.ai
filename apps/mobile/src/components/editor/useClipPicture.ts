import { useEffect, useState } from 'react';
import type { VideoThumbnail } from 'expo-video';
import type { Media } from '../../lib/nativeEditorModel';
import { nearestFrame, readPicture, stripFrames } from '../../lib/videoStrip';
import type { AssetLinks } from '../JobThumb';
import { useClipFile } from './useClipFile';

/** Where the editor finds the files of the project's clips, and where its playhead is. */
export type ClipPictures = { uris: Readonly<Record<string, string | undefined>>; links: AssetLinks; cacheKey: string; playhead(): number };

/** One moment of a clip as a picture. The small one the timeline already read shows first, then a sharp one replaces it. */
export function useClipPicture(moment: { media: Media; seconds: number } | null, pictures: ClipPictures | undefined): VideoThumbnail | { uri: string } | undefined {
    const media = moment?.media, seconds = moment?.seconds ?? 0, video = media?.kind === 'video';
    const file = useClipFile(media?.id, media ? pictures?.uris[media.id] : undefined, pictures?.links);
    const [sharp, setSharp] = useState<{ file: string; seconds: number; image: VideoThumbnail }>();
    useEffect(() => {
        if (!video || !file) return;
        const reading = new AbortController();
        // Without a picture the cards keep their plain background, so there is nothing to tell the person.
        void readPicture(file, seconds, reading.signal).then(image => { if (image && !reading.signal.aborted) setSharp({ file, seconds, image }); }, () => {});
        return () => reading.abort();
    }, [file, seconds, video]);
    if (!media || !file) return undefined;
    if (!video) return media.kind === 'image' ? { uri: file } : undefined;
    return sharp?.file === file && sharp.seconds === seconds ? sharp.image : nearestFrame(stripFrames(`${pictures?.cacheKey}:${media.id}`), seconds)?.image;
}
