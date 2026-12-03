import { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
import { StyleSheet, View } from 'react-native';
import type { ApiClient } from '../../lib/api';
import { fetchFileLink, type FileKind } from '../../lib/libraryFiles';
import { posterFor } from '../../lib/videoPoster';
import { usePreviewsPaused } from '../../lib/previewMotion';
import { useReducedMotion } from '../ui/useReducedMotion';
import { LibraryVideoPreview } from './LibraryVideoPreview';
import { VideoCover } from './MediaTape';

// A master's or an editor render's own picture: its first frame, then the video playing silently while `moving`.
// The signed link is asked for when the row is first on screen, and again when the row returns after it has run out.
const LINK_MS = 10 * 60_000;
export function VideoFileThumb({ api, kind, id, moving }: { api: ApiClient; kind: FileKind; id: string; moving: boolean }) {
    const still = useReducedMotion();
    const paused = usePreviewsPaused();
    const [link, setLink] = useState<{ url: string; at: number } | null>(null);
    const [poster, setPoster] = useState<VideoThumbnail | null>(null);
    useEffect(() => {
        if (!moving || (link && Date.now() - link.at < LINK_MS)) return;
        let live = true;
        void fetchFileLink(api, kind, id).then(async found => {
            if (!live || !found) return;
            setLink({ url: found.url, at: Date.now() });
            const frame = await posterFor(`${kind}:${id}`, found.url);
            if (frame) setPoster(frame);
        }).catch(() => { /* The row keeps its icon; Share and Save report their own errors. */ });
        return () => { live = false; };
    }, [api, kind, id, moving, link]);
    return <View style={styles.fill}>
        {poster ? <Image source={poster} cachePolicy="memory" contentFit="cover" style={styles.fill} /> : <VideoCover />}
        {link && moving && !still && !paused ? <LibraryVideoPreview url={link.url} /> : null}
    </View>;
}
const styles = StyleSheet.create({ fill: { width: '100%', height: '100%' } });
