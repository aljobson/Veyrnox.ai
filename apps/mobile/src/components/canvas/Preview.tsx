import { t } from '../../lib/i18n';
import { useEffect, useState } from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { posterFor } from '../../lib/videoPoster';
import { useVideoPlayer, VideoView, type VideoThumbnail } from 'expo-video';
import { useAuth } from '../../auth/AuthProvider';
import { mediaApi } from '../../lib/media';
import type { Tile } from '../../lib/canvasV2';
import { Key, ui } from './Controls';
import { resource } from '../../lib/canvasExample';

export function useSource(media: Tile['media'], attempt: number) {
    const { api } = useAuth();
    const [asset, set] = useState<{ id: string; url: string; mime: string; attempt: number }>();
    const id = media?.jobId;
    useEffect(() => {
        let live = true;
        if (id)
            void mediaApi(api)
                .getAsset(id)
                .then(
                    (a) => {
                        if (live) set({ id, url: a.url, mime: a.mime_type, attempt });
                    },
                    () => {
                        if (live) set({ id, url: '', mime: '', attempt });
                    },
                );
        return () => {
            live = false;
        };
    }, [api, id, attempt]);
    if (id) return asset?.id === id && asset.attempt === attempt ? asset.url : undefined;
    return resource(media?.staticSrc);
}
const time = (n: number) => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
function Sound({ url }: { url: string }) {
    const p = useAudioPlayer(url),
        s = useAudioPlayerStatus(p);
    useEffect(() => {
        p.play();
    }, [p]);
    return (
        <View style={{ alignItems: 'center', gap: 12 }}>
            <Key
                icon={s.playing ? 'pauseCircle' : 'play'}
                label={s.playing ? t('cinema.pause') : t('cinemaBrowse.play')}
                onPress={() => {
                    if (s.playing) p.pause();
                    else {
                        if (s.didJustFinish) void p.seekTo(0);
                        p.play();
                    }
                }}
            />
            <Text style={ui.text}>
                {time(s.currentTime)} / {time(s.duration)}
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
function Movie({ url, fail, active }: { url: string; fail: () => void; active: boolean }) {
    const p = useVideoPlayer(url);
    useEffect(() => {
        if (active) p.play();
        else p.pause();
    }, [p, active]);
    useEffect(() => {
        const sub = p.addListener('statusChange', ({ status }) => {
            if (status === 'error') fail();
        });
        return () => sub.remove();
    }, [p, fail]);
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
        [broken, setBroken] = useState(false);
    const m = node.media,
        url = useSource(m, attempt);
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
    const poster = resource(m.poster);
    if (m.kind === 'audio') return active ? <Sound url={url} /> : <Text style={ui.text}>{t('canvas.audio')}</Text>;
    if (m.kind === 'video' && !active && !poster && m.jobId) return <Frame key={m.jobId} id={m.jobId} url={url} />;
    if (m.kind === 'video' && (active || !poster))
        return <Movie active={active} url={url} fail={() => setBroken(true)} />;
    return (
        <Image
            source={poster || url}
            contentFit="contain"
            style={StyleSheet.absoluteFill}
            onError={() => setBroken(true)}
        />
    );
}
