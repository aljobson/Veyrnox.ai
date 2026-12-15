import { EditorTransformLayer } from './EditorTransformLayer';
import { rawText } from '../../lib/i18n/translate';
import { useEditorFrame, type FrameStore } from './editorFrameStore';
import { t } from '../../lib/i18n';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '../../lib/api';
import { editorClipGain, editorPlaybackRate, editorSourceTimeSeconds, resolveEditorMediaSource, type EditorMediaSource } from '../../lib/editorPreview';
import type { Clip, Media } from '../../lib/nativeEditorModel';
import { VeyLoader } from '../VeyLoader';

interface Props {
    readonly api: Pick<ApiClient, 'request'>;
    readonly clip: Clip;
    readonly media: Media;
    readonly frameStore: FrameStore;
    readonly fps: number;
    readonly playing: boolean;
    readonly standby?: boolean;
    readonly localUri?: string;
    readonly onPreviewReady?: (ready: boolean) => void;
    readonly onPreviewError?: () => void;
}

export function EditorMediaPreview({ api, clip, media, frameStore, fps, playing, standby, localUri, onPreviewError, onPreviewReady }: Props) {
    const localKind = media.kind === 'video' || media.kind === 'image' ? media.kind : null;
    const [state, setState] = useState<{ key: string; source: EditorMediaSource | null; error: boolean }>({ key: '', source: null, error: false });
    const sourceProjectId = media.assetSource?.projectId;
    const sourceAssetId = media.assetSource?.assetId;
    const key = `${media.id}:${media.kind || ''}:${sourceProjectId || ''}:${sourceAssetId || ''}:${localUri || ''}`;
    const [dimensions, setDimensions] = useState({ key: '', width: 0, height: 0 });
    const onDimensions = useCallback((size?: { width: number; height: number }) => {
        if (!size) return;
        // The native thumbnail is released before React may replay the updater.
        const { width, height } = size;
        if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
        setDimensions(current => current.key === key && current.width === width && current.height === height
            ? current : { key, width, height });
    }, [key]);
    // Video catalog/track sizes may be unrotated. Only a decoded thumbnail establishes display dimensions.
    const fittedMedia = dimensions.key === key ? { ...media, width: dimensions.width, height: dimensions.height }
        : media.kind === 'video' ? { ...media, width: 0, height: 0 } : media;
    const [videoFailure, setVideoFailure] = useState('');
    const onFailure = useCallback((failed: boolean) => setVideoFailure(failed ? key : ''), [key]);
    const remoteMedia = useMemo<Media>(() => ({ id: media.id, kind: media.kind, assetSource: sourceProjectId && sourceAssetId ? { projectId: sourceProjectId, assetId: sourceAssetId } : undefined
        }), [media.id, media.kind, sourceAssetId, sourceProjectId]);
    const localSource: EditorMediaSource | null = localUri && localKind ? { uri: localUri, kind: localKind } : null;
    const source = localSource ?? (state.key === key ? state.source : null);
    const failed = !localSource && state.key === key && state.error;

    useEffect(() => {
        let active = true;
        if (localUri && localKind) return () => { active = false; };
        void resolveEditorMediaSource(api, remoteMedia)
            .then((source) => { if (active) setState({ key, source, error: !source }); })
            .catch(() => { if (active) setState({ key, source: null, error: true }); });
        return () => { active = false; };
    }, [api, key, localKind, localUri, remoteMedia]);

    useEffect(() => {
        if (failed && !standby) onPreviewError?.();
    }, [failed, standby, key, onPreviewError]);

    if (!source && !failed) {
        return <View style={styles.center}><VeyLoader label={t('editor.loadingmediapreview')} /></View>;
    }
    if (!source) {
        return <View accessibilityLabel={t('editor.mediapreviewunavailable')} style={styles.center}><Text style={styles.problem}>{t('editor.previewunavailable')}</Text><Text
        style={styles.detail}>{t('editor.theclipremainsonyourtimelineTry')}</Text></View>;
    }
    if (source.kind === 'image') {
        return <EditorTransformLayer clip={clip} media={fittedMedia} frameStore={frameStore}>
            <Image accessibilityLabel={rawText(t('editor.preview2', { value1: media.name || t('editor.imageFallback') }))}
                alt={media.name || t('editor.imagePreviewAlt')} source={{ uri:
        source.uri }} onLoad={event => onDimensions(event.source)} contentFit={dimensions.key === key ? 'contain' : clip.fit ?? 'contain'}
                style={StyleSheet.absoluteFill} /></EditorTransformLayer>;
    }
    return <><EditorTransformLayer clip={clip} media={fittedMedia} frameStore={frameStore}>
        <EditorVideo standby={standby} onPreviewError={onPreviewError} onPreviewReady={onPreviewReady} key={key} source={source} clip={clip} frameStore={frameStore} fps={fps} playing={playing} label={media.name || t('editor.video')}
            contentFit={dimensions.key === key ? 'contain' : clip.fit ?? 'contain'} onDimensions={onDimensions} onFailure={onFailure} />
    </EditorTransformLayer>
        {videoFailure === key ? <View accessibilityLabel={t('editor.mediapreviewunavailable')} style={styles.center}>
            <Text style={styles.problem}>{t('editor.previewunavailable')}</Text></View> : null}</>;
}

function EditorVideo({ standby, source, clip, frameStore, fps, playing, label, contentFit, onDimensions, onFailure, onPreviewReady, onPreviewError }: {
    standby?: boolean;
    onPreviewError?: () => void;
    onPreviewReady?: (ready: boolean) => void;
    source: EditorMediaSource; clip: Clip; frameStore: FrameStore; fps: number; playing: boolean; label: string;
    contentFit: 'contain' | 'cover'; onDimensions(size?: { width: number; height: number }): void; onFailure(failed: boolean): void;
}) {
    const frame = useEditorFrame(frameStore);
    const player = useVideoPlayer(source.uri, (next) => {
        if (onPreviewReady) {
            next.muted = true;
            next.volume = 0;
        }
        next.loop = false;
        next.keepScreenOnWhilePlaying = true;
        next.timeUpdateEventInterval = 0.1;
    });

    useLayoutEffect(() => {
        let active = true, requested = false;
        const decodeDimensions = async () => {
            if (requested) return;
            requested = true;
            try {
                const thumbnails = await player.generateThumbnailsAsync(0, { maxWidth: 384, maxHeight: 384 });
                try { if (active) onDimensions(thumbnails[0]); }
                finally { thumbnails.forEach(thumbnail => thumbnail.release()); }
            } catch { /* Keep native fit when a display size cannot be decoded. */ }
        };
        const loaded = player.addListener('sourceLoad', () => { void decodeDimensions(); });
        const ready = player.addListener('statusChange', ({ status }) => { if (status === 'readyToPlay') void decodeDimensions(); });
        if (player.status === 'readyToPlay') void decodeDimensions();
        return () => { active = false; loaded.remove(); ready.remove(); };
    }, [player, onDimensions]);
    const previousClip = useRef(clip.id);
    const displayed = useRef(false);
    const refresh = useRef(() => {});
    const latest = useRef({ playing, standby, onPreviewReady, onPreviewError });
    const comparison = !!onPreviewReady;
    useLayoutEffect(() => {
        if (latest.current.standby && !standby) onPreviewReady?.(false);
        latest.current = { playing, standby, onPreviewReady, onPreviewError };
    });
    useLayoutEffect(() => {
        let active = true, failed = false, reported = false;
        let status: string = player.status;
        const join = comparison && (previousClip.current !== clip.id || standby || clip.start > 0 && standby === false);
        previousClip.current = clip.id;
        const target = editorSourceTimeSeconds(clip, clip.start, fps);
        const rate = editorPlaybackRate(clip, clip.start);
        let pausedAt: number | undefined;
        let progressFrom = target;
        let landed = false, started = false, complete = false;
        let deadline = 0, timer: ReturnType<typeof setInterval> | undefined;
        const silence = () => {
            try { player.muted = true; } catch { /* retired player */ }
            try { player.volume = 0; } catch { /* retired player */ }
        };
        const stop = () => {
            silence();
            try { player.pause(); } catch { /* the failed surface is removed */ }
        };
        const gain = editorClipGain(clip, clip.start);
        const outputEnabled = () => !player.muted && player.volume > 0;
        const startPlayback = () => {
            // On iOS even assigning the current positive rate starts AVPlayer.
            // Only promote a visible player, with playback requested and its seek proven.
            player.volume = gain;
            player.muted = false;
            if (!outputEnabled()) throw Error('Comparison audio unavailable');
            player.playbackRate = rate;
            player.play();
        };
        const reject = () => {
            if (!active || reported) return;
            const callbacks = latest.current;
            reported = !callbacks.standby;
            failed = true;
            pausedAt = undefined;
            clearInterval(timer);
            stop();
            if (!reported) return;
            callbacks.onPreviewReady?.(false);
            onFailure(true);
            callbacks.onPreviewError?.();
        };
        const tick = () => {
            if (!active) return;
            if (!comparison) { onFailure(status === 'error'); return; }
            if (latest.current.standby === false &&
                (frameStore.get() < clip.start || frameStore.get() >= clip.start + clip.len)) return;
            if (failed || status === 'error') { reject(); return; }
            const { playing: run, standby: hidden, onPreviewReady: ready } = latest.current;
            try {
                if (hidden) return;
                if (join && !complete && !run) {
                    if (deadline || started) player.pause();
                    if (started) pausedAt = player.currentTime;
                    clearInterval(timer);
                    timer = undefined;
                    deadline = 0;
                    started = false;
                    landed = false;
                    return;
                }
                if (clip.len <= 3) { reject(); return; }
                const loaded = displayed.current && status === 'readyToPlay';
                if (!complete) {
                    if (!timer) timer = setInterval(tick, 16);
                    if (!deadline) deadline = Date.now() + 3000;
                    if (Date.now() >= deadline) { reject(); return; }
                    if (!loaded) return;
                    const sample = player.currentTime;
                    if (!Number.isFinite(sample)) { reject(); return; }
                    if (pausedAt !== undefined) {
                        if (!Number.isFinite(pausedAt) || Math.abs(sample - pausedAt) > .004 ||
                            sample < target - .004 || sample >= target + clip.len * rate / fps) { reject(); return; }
                        progressFrom = sample;
                        pausedAt = undefined;
                        started = true;
                        startPlayback();
                        return;
                    }
                    if (!started) {
                        // Observe the paused target, never a moving clock passing the cut.
                        const exact = Math.abs(sample - target) <= .004;
                        const settled = exact && landed;
                        landed = exact;
                        if (!exact || (join && !settled)) return;
                        if (join && run) {
                            started = true;
                            startPlayback();
                            return;
                        }
                    } else {
                        if (!run) return;
                        if (!outputEnabled()) { reject(); return; }
                        if (sample <= progressFrom + .004) return;
                        if (sample >= target + clip.len * rate / fps) { reject(); return; }
                        if (standby !== undefined) {
                            const offset = Math.floor((sample - target) * fps / rate);
                            if (offset && frameStore.get() === clip.start) frameStore.set(clip.start + offset);
                        }
                    }
                    complete = true;
                    clearInterval(timer);
                }
                if (loaded && run) {
                    if (!started) startPlayback();
                    if (!outputEnabled()) { reject(); return; }
                    started = true;
                } else {
                    player.pause();
                    started = false;
                }
                ready?.(loaded);
            } catch { reject(); }
        };
        refresh.current = tick;
        if (comparison) {
            if (!standby) latest.current.onPreviewReady?.(false);
            try {
                player.muted = true;
                player.volume = 0;
                player.pause();
                player.preservesPitch = clip.preservePitch === true;
                if (join || Math.abs(player.currentTime-target) > .004) player.currentTime = target;
            } catch { reject(); }
        }
        const subscription = player.addListener('statusChange', event => { status = event.status; tick(); });
        tick();
        return () => {
            active = false;
            clearInterval(timer);
            subscription.remove();
            if (comparison) stop();
        };
    }, [player, clip.id, fps, frameStore, comparison, onFailure]);
    useLayoutEffect(() => { if (comparison) refresh.current(); }, [playing, standby, comparison]);
    useEffect(() => {
        if (comparison) return;
        const wanted = editorSourceTimeSeconds(clip, frame, fps);
        syncPlayer(player, clip, wanted, playing, fps, editorPlaybackRate(clip, frame), editorClipGain(clip, frame));
    }, [clip, fps, frame, player, playing, comparison]);

    return <VideoView onFirstFrameRender={comparison ? () => { displayed.current = true; refresh.current(); } : undefined} accessibilityLabel={rawText(t('editor.preview2', { value1: label }))} player={player} contentFit={contentFit} nativeControls={false}
        surfaceType="textureView" style={StyleSheet.absoluteFill} />;
}

function syncPlayer(player: VideoPlayer, clip: Clip, wanted: number, playing: boolean, fps: number, rate: number, gain: number) {
    const still = clip.freezeFrame !== undefined;
    if (Math.abs(player.currentTime - wanted) > (playing ? 0.2 : 0.5 * rate / fps) || clip.reverse || still) player.currentTime = wanted;
    // Freeze is represented by pausing; native playback parameters require a positive rate.
    player.playbackRate = still ? 1 : Math.max(.1, rate);
    player.preservesPitch = clip.preservePitch === true;
    player.volume = gain;
    if (playing && !clip.reverse && !still) player.play(); else player.pause();
}

const styles = StyleSheet.create({
    // A loading or failed upper layer must never obscure valid footage below it.
    center: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 7, padding: 20, backgroundColor: 'transparent' },
    problem: { color: '#f2f2f3', fontSize: 13, fontWeight: '800' },
    detail: { maxWidth: 250, color: '#a5a5ad', fontSize: 12, lineHeight: 16, textAlign: 'center' },
});
