import { t } from '../../lib/i18n';
import { useEffect, useState } from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { posterFor } from '../../lib/videoPoster';
import { useVideoPlayer, VideoView, type VideoThumbnail } from 'expo-video';
import { useAuth } from '../../auth/AuthProvider';
import { mediaApi } from '../../lib/media';
import type { Tile } from '../../lib/canvasV2';
import { isAtEnd, isOldLink, useLastingLink, useProgress } from '../InlineMedia';
import { Key, ui } from './Controls';
import { resource } from '../../lib/canvasExample';

type Source = { url?: string; askedAt?: number; renew?: () => Promise<string> };
/** `url` is undefined while the file loads and empty when it cannot be had. */
export function useSource(media: Tile['media'], attempt: number): Source {
    const { api } = useAuth();
    const [asset, set] = useState<{ id: string; url: string; mime: string; attempt: number; askedAt: number }>();
    const id = media?.jobId;
    useEffect(() => {
        let live = true;
        const askedAt = Date.now();
        if (id)
            void mediaApi(api)
                .getAsset(id)
                .then(
                    (a) => {
                        if (live) set({ id, url: a.url, mime: a.mime_type, attempt, askedAt });
                    },
                    () => {
                        if (live) set({ id, url: '', mime: '', attempt, askedAt });
                    },
                );
        return () => {
            live = false;
        };
    }, [api, id, attempt]);
    if (!id) {
        const url = resource(media?.staticSrc);
        return { url, renew: async () => url };
    }
    if (asset?.id !== id || asset.attempt !== attempt) return {};
    return { url: asset.url, askedAt: asset.askedAt, renew: async () => (await mediaApi(api).getAsset(id)).url };
}
type Clip = Source & { url: string; fail: () => void };
/** A player that plays while `active`, also past the life of the file's link. */
function useClip({ url, askedAt, renew, fail }: Clip, active: boolean) {
    const p = useVideoPlayer(url, (player) => {
        player.timeUpdateEventInterval = 0.5;
    });
    const { failed, play, pause, seek, follow } = useLastingLink(p, renew, { askedAt, evenPaused: true });
    const { position, duration } = useProgress(p, follow);
    useEffect(() => {
        if (active) p.play();
        else p.pause();
    }, [active, p]);
    useEffect(() => {
        if (failed) fail();
    }, [failed, fail]);
    return { p, play, pause, seek, position, duration };
}
const time = (n: number) => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
function Sound(clip: Clip) {
    const { p, play, pause, seek, position, duration } = useClip(clip, true);
    const [playing, setPlaying] = useState(false);
    useEffect(() => {
        const sub = p.addListener('playingChange', ({ isPlaying }) => setPlaying(isPlaying));
        return () => sub.remove();
    }, [p]);
    return (
        <View style={{ alignItems: 'center', gap: 12 }}>
            <Key
                icon={playing ? 'pauseCircle' : 'play'}
                label={playing ? t('cinema.pause') : t('cinemaBrowse.play')}
                onPress={() => {
                    if (playing) pause();
                    else {
                        if (isAtEnd(p.currentTime, duration)) seek(0);
                        play();
                    }
                }}
            />
            <Text style={ui.text}>
                {time(position)} / {time(duration)}
            </Text>
        </View>
    );
}
function Frame({ id, url }: { id: string; url: string }) {
    const [frame, setFrame] = useState<VideoThumbnail | null>();
    useEffect(() => {
        let live = true;
        posterFor(id, url).then(
            (f) => {
                if (live) setFrame(f);
            },
            () => {
                if (live) setFrame(null);
            },
        );
        return () => {
            live = false;
        };
    }, [id, url]);
    return frame ? (
        <Image source={frame} cachePolicy="memory" contentFit="contain" style={StyleSheet.absoluteFill} />
    ) : (
        <Text style={ui.hint}>{frame === null ? t('canvas.play') : t('canvas.frame')}</Text>
    );
}
function Movie({ active, ...clip }: Clip & { active: boolean }) {
    const { p } = useClip(clip, active);
    return (
        <VideoView
            player={p}
            nativeControls={active}
            contentFit="contain"
            surfaceType="textureView"
            style={StyleSheet.absoluteFill}
        />
    );
}
export function Preview({ node, active = false }: { node: Tile; active?: boolean }) {
    const [attempt, retry] = useState(0),
        [broken, setBroken] = useState(false),
        [started, setStarted] = useState(active);
    const m = node.media,
        source = useSource(m, attempt),
        url = source.url;
    // iOS forgets to play when the first file of a player fails, so a clip that starts on an old link waits for a new one.
    if (active !== started) {
        setStarted(active);
        if (active && m?.kind !== 'image' && isOldLink(source.askedAt)) retry((a) => a + 1);
    }
    if (!m)
        return (
            <Text numberOfLines={4} style={[ui.hint, { padding: 14 }]}>
                {node.body || t('explore.promptPlaceholder')}
            </Text>
        );
    if (broken || url === '')
        return (
            <Key
                label={t('canvas.unavailable')}
                onPress={() => {
                    setBroken(false);
                    retry((a) => a + 1);
                }}
            />
        );
    if (!url) return <Text style={ui.hint}>{t('canvas.loading')}</Text>;
    const poster = resource(m.poster),
        clip = { ...source, url, fail: () => setBroken(true) };
    if (m.kind === 'audio') return active ? <Sound {...clip} /> : <Text style={ui.text}>{t('canvas.audio')}</Text>;
    if (m.kind === 'video' && !active && !poster && m.jobId) return <Frame key={m.jobId} id={m.jobId} url={url} />;
    if (m.kind === 'video' && (active || !poster)) return <Movie active={active} {...clip} />;
    return (
        <Image
            source={poster || url}
            contentFit="contain"
            style={StyleSheet.absoluteFill}
            onError={() => setBroken(true)}
        />
    );
}
