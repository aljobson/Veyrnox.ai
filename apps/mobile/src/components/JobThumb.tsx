import { t } from '../lib/i18n';
import { Text } from './ui/Text';
import { LibraryVideoPreview } from './library/LibraryVideoPreview';
import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import type { ApiClient } from '../lib/api';
import { createAssetLinks, type AssetLink } from '../lib/libraryMedia';
import { mediaApi } from '../lib/media';
import { posterFor } from '../lib/videoPoster';
import { colors } from '../theme';
import { Icon } from './ui/Icon';
import { SongCover } from './library/MediaTape';

export type AssetLinks = ReturnType<typeof createAssetLinks>;

// One short-lived link cache for a list of pickable creations. Signed links stay in memory only.
export function useAssetLinks(api: ApiClient): AssetLinks {
    const links = useMemo(() => createAssetLinks({ getAsset: mediaApi(api).getAsset }), [api]);
    useEffect(() => () => links.clear(), [links]);
    return links;
}

interface Props {
    readonly playVideo?: boolean;
    readonly links: AssetLinks;
    readonly jobId: string;
    readonly size?: number;
    readonly posterTimeSeconds?: number;
}

const is = (mime: string | undefined, prefix: string): boolean => typeof mime === 'string' && mime.startsWith(prefix);

// The picture of one of the person's creations: the image itself, a frame from a video, or the waveform tile for audio.
// Resolved only when the row is on screen, so a long list does not fetch every file.
export function JobThumb({ playVideo, links, jobId, size = 56, posterTimeSeconds }: Props) {
    const [link, setLink] = useState<AssetLink | undefined>(() => links.peek(jobId));
    const [poster, setPoster] = useState<VideoThumbnail | null>(null);
    // A video whose frame could not be made keeps the play glyph; it must not spin for ever.
    const [posterTried, setPosterTried] = useState(false);

    useEffect(() => {
        let live = true;
        void links.request(jobId).then((result) => {
            if (!live) return;
            setLink(result);
            if (result.kind === 'file' && is(result.mime, 'video/')) {
                void posterFor(jobId, result.url, undefined, posterTimeSeconds).then(
                    (frame) => { if (live) { setPoster(frame); setPosterTried(true); } },
                    () => { if (live) setPosterTried(true); },
                );
            }
        });
        return () => { live = false; };
    }, [links, jobId, posterTimeSeconds]);

    const file = link?.kind === 'file' ? link : null;
    const box = { width: size, height: size };
    return (
        <View style={[styles.frame, box]} accessible={false} importantForAccessibility="no-hide-descendants">
            {is(file?.mime, 'image/') ? <Image source={{ uri: file?.url }} cachePolicy="memory" contentFit="cover" style={styles.fill} />
                : is(file?.mime, 'video/') && poster ? <Image source={poster} cachePolicy="memory" contentFit="cover" style={styles.fill} />
                : !link || (is(file?.mime, 'video/') && !poster && !posterTried) ? <ActivityIndicator testID="job-thumb-loading" color={colors.muted} />
                : is(file?.mime, 'audio/') ? <SongCover />
                : <Icon name={is(file?.mime, 'video/') ? 'playTriangle' : 'image'} size={20} tint={colors.muted} />}
            {playVideo && file && is(file.mime, 'video/') ? <LibraryVideoPreview key={file.url} url={file.url} /> : null}
            {is(file?.mime, 'video/') ? <View style={styles.play}><Icon name="playTriangle" size={16} tint="#fff" /></View> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    frame: { borderRadius: 8, overflow: 'hidden', backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' },
    fill: { width: '100%', height: '100%' },
    play: { position: 'absolute', bottom: 3, end: 3, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
});

// Attachment success and media decoding are independent. Scope both async
// results to the current source so a previous image cannot mark a new one ready.
export function useReferencePreview(links: AssetLinks | null, jobId: string | undefined, local: string | null, video: boolean) {
    const [lookup, setLookup] = useState<{ links: AssetLinks; jobId: string; file: AssetLink }>();
    const [decoded, setDecoded] = useState<{ uri: string; file?: AssetLink; ok: boolean }>();
    useEffect(() => {
        if (!links || !jobId) return;
        let live = true;
        const finish = (file: AssetLink) => { if (live) setLookup({ links, jobId, file }); };
        void links.request(jobId).then(finish, () => finish({ kind: 'none' }));
        return () => { live = false; };
    }, [links, jobId]);
    const file = lookup && lookup.links === links && lookup.jobId === jobId ? lookup.file : undefined;
    const uri = jobId ? file?.kind === 'file' && is(file.mime, video ? 'video/' : 'image/') ? file.url : null : local;
    const pending = jobId && links && !file;
    const state = uri && decoded?.uri === uri && decoded.file === file ? decoded.ok : undefined;
    const unavailable = !pending && (!uri || state === false);
    const description = unavailable ? t('crunTemplates.previewUnavailable')
        : state ? t('attachFromDevice.previewReady') : t('common.loading');
    const media = unavailable ? <Text variant="caption">{description}</Text>
        : !uri ? <ActivityIndicator />
        : video ? <LibraryVideoPreview key={uri} url={uri} onAvailability={ok => setDecoded({ uri, file, ok })} />
        : <Image key={uri} source={{ uri }} testID="source-tile-thumb" style={styles.fill} contentFit="cover" cachePolicy="memory"
            onLoad={() => setDecoded({ uri, file, ok: true })} onError={() => setDecoded({ uri, file, ok: false })} />;
    return { media, description, ready: state === true, unavailable };
}
