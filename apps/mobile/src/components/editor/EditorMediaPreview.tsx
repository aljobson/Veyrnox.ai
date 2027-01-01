import { EditorTransformLayer } from './EditorTransformLayer';
import { rawText } from '../../lib/i18n/translate';
import { useEditorFrame, type FrameStore } from './editorFrameStore';
import { t } from '../../lib/i18n';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoThumbnail } from 'expo-video';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '../../lib/api';
import { editorClipGain, editorPlaybackRate, editorSourceTimeSeconds, forgetEditorMediaAddress, resolveEditorMediaSource, type EditorMediaSource } from '../../lib/editorPreview';
import { newPlayerSync, syncPlayer } from '../../lib/editorPlayerSync';
import { liveLook, showLiveLook } from '../../lib/editorLiveLook';
import type { Clip, Media } from '../../lib/nativeEditorModel';
import type { EditorPreviewTransition } from '../../lib/editorPreviewPlan';
import { VeyLoader } from '../VeyLoader';

interface Props {
    readonly api: Pick<ApiClient, 'request'>;
    readonly clip: Clip;
    readonly media: Media;
    readonly frameStore: FrameStore;
    readonly fps: number;
    readonly playing: boolean;
    /** How loud the clip is at this frame on its timeline. On its own, a clip has only its volume and fades. */
    readonly gain?: number;
    readonly standby?: boolean;
    /** The clip has ended: keep its last picture, still and silent. */
    readonly held?: boolean;
    readonly transition?: EditorPreviewTransition | null;
    readonly onDrawn?: (clipId: string, drawn: boolean) => void;
    readonly localUri?: string;
    readonly onPreviewReady?: (ready: boolean) => void;
    readonly onPreviewError?: () => void;
}

export function EditorMediaPreview({ api, clip, media, frameStore, fps, playing, gain, standby, held, transition, onDrawn, localUri, onPreviewError, onPreviewReady }: Props) {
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

    const remoteUri = localSource ? undefined : source?.uri;
    useEffect(() => {
        if (videoFailure === key && remoteUri) forgetEditorMediaAddress(remoteUri);
    }, [videoFailure, key, remoteUri]);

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
        return <EditorTransformLayer clip={clip} media={fittedMedia} frameStore={frameStore} transition={transition}>
            <Image accessibilityLabel={rawText(t('editor.preview2', { value1: media.name || t('editor.imageFallback') }))}
                alt={media.name || t('editor.imagePreviewAlt')} source={{ uri:
        source.uri }} onLoad={event => onDimensions(event.source)} onError={() => forgetEditorMediaAddress(source.uri)} contentFit={dimensions.key === key ? 'contain' : clip.fit ?? 'contain'}
                style={StyleSheet.absoluteFill} /></EditorTransformLayer>;
    }
    if (onPreviewReady && frameStore.comparison.keepBoth && clip.len <= 3) {
        return <EditorTransformLayer clip={clip} media={fittedMedia} frameStore={frameStore} transition={transition}>
            <ComparisonStill key={JSON.stringify([key,clip.id,clip.in,clip.start,clip.len,fps,clip.rate,clip.freezeFrame,clip.reverse,clip.speedCurve])}
                uri={source.uri} clip={clip} fps={fps} store={frameStore} standby={standby}
                fit={dimensions.key === key ? 'contain' : clip.fit ?? 'contain'}
                dimensions={onDimensions} ready={onPreviewReady} fail={onPreviewError} />
        </EditorTransformLayer>;
    }
    return <><EditorTransformLayer clip={clip} media={fittedMedia} frameStore={frameStore} transition={transition}>
        <EditorVideo standby={standby} held={held} onDrawn={onDrawn} onPreviewError={onPreviewError} onPreviewReady={onPreviewReady} key={key} source={source} clip={clip} frameStore={frameStore} fps={fps} playing={playing} gain={gain} label={media.name || t('editor.video')}
            contentFit={dimensions.key === key ? 'contain' : clip.fit ?? 'contain'} onDimensions={onDimensions} onFailure={onFailure} />
    </EditorTransformLayer>
        {videoFailure === key ? <View accessibilityLabel={t('editor.mediapreviewunavailable')} style={styles.center}>
            <Text style={styles.problem}>{t('editor.previewunavailable')}</Text></View> : null}</>;
}

// Never show the moving surface for a tiny shot. A first-frame event alone has no timestamp.
function ComparisonStill({uri,clip,fps,store,standby,fit,dimensions,ready,fail}: {
    uri: string; clip: Clip; fps: number; store: FrameStore; standby?: boolean;
    fit: 'contain' | 'cover'; dimensions(size: {width:number;height:number}): void;
    ready(value:boolean): void; fail?: () => void;
}) {
    const player = useVideoPlayer(uri, next => { next.muted = true; next.volume = 0; });
    const [image,setImage] = useState<VideoThumbnail | null>(null);
    const [decoded,setDecoded] = useState(false);
    const [invalid,setInvalid] = useState(false);
    const latest = useRef({ready,fail});
    useLayoutEffect(() => { latest.current = {ready,fail}; });
    const target = editorSourceTimeSeconds(clip,clip.start,fps);
    const sourceStart = clip.in ?? 0;
    const rate = editorPlaybackRate(clip,clip.start);
    // Adding two rounded seconds can admit the exact first frame of the next shot.
    const frameEnd = (sourceStart + rate) / fps;
    const known = Number.isSafeInteger(sourceStart) && sourceStart >= 0 && !clip.reverse &&
        clip.freezeFrame === undefined && !clip.speedCurve?.length && Number.isFinite(frameEnd) &&
        rate === (clip.rate ?? 1) && frameEnd > target;
    useLayoutEffect(() => {
        let live = true, requested = false;
        let held: VideoThumbnail | undefined;
        const decode = async () => {
            if (!live || requested || !store.comparison.live) return;
            requested = true;
            try {
                player.muted = true;
                player.volume = 0;
                player.pause();
                // Android estimates the nearest time and can return the request itself.
                if (!known || Platform.OS !== 'ios') { setInvalid(true); return; }
                const frames = await player.generateThumbnailsAsync(target, {maxWidth:768,maxHeight:768});
                try {
                    if (!live || !store.comparison.live) return;
                    const first = frames[0];
                    if (!first || !Number.isFinite(first.actualTime) ||
                        !(first.actualTime >= target && first.actualTime < frameEnd) ||
                        !Number.isFinite(first.width) || !Number.isFinite(first.height) ||
                        first.width <= 0 || first.height <= 0) { setInvalid(true); return; }
                    dimensions(first);
                    held = first;
                    setImage(first);
                } finally { frames.forEach(frame => { if (frame !== held) frame.release(); }); }
            } catch { if (live && store.comparison.live) setInvalid(true); }
        };
        const status = (value: string) => {
            if (!live || !store.comparison.live) return;
            if (value === 'readyToPlay') void decode();
            if (value === 'error') setInvalid(true);
        };
        const listener = player.addListener('statusChange', event => status(event.status));
        status(player.status);
        return () => { live = false; listener.remove(); held?.release(); };
    }, [player, store, target, frameEnd, known, dimensions]);
    useLayoutEffect(() => {
        if (standby || !store.comparison.live) return;
        latest.current.ready(decoded && !invalid);
        if (invalid) latest.current.fail?.();
    }, [standby, store, decoded, invalid]);
    return <View style={[StyleSheet.absoluteFill,{backgroundColor:'#000'}]}>
        {image && !invalid && <Image source={image} style={StyleSheet.absoluteFill} contentFit={fit}
            transition={0} onLoad={() => setDecoded(true)} onError={() => setInvalid(true)} />}
    </View>;
}

function EditorVideo({ standby, held, onDrawn, source, clip, frameStore, fps, playing, gain, label, contentFit, onDimensions, onFailure, onPreviewReady, onPreviewError }: {
    standby?: boolean; held?: boolean; onDrawn?: (clipId: string, drawn: boolean) => void;
    onPreviewError?: () => void;
    onPreviewReady?: (ready: boolean) => void;
    source: EditorMediaSource; clip: Clip; frameStore: FrameStore; fps: number; playing: boolean; gain?: number; label: string;
    contentFit: 'contain' | 'cover'; onDimensions(size?: { width: number; height: number }): void; onFailure(failed: boolean): void;
}) {
    const frame = useEditorFrame(frameStore);
    const at = standby ? clip.start : frame;
    const player = useVideoPlayer(source.uri, (next) => {
        if (onPreviewReady) {
            next.muted = true;
            next.volume = 0;
        }
        next.loop = false;
        next.keepScreenOnWhilePlaying = true;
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
    // The opening comparison keeps a strict clock of its own, so nothing is added to its players.
    const still = clip.parameterKeyframes?.length ? at - clip.start : 0;
    const look = useMemo(() => onPreviewReady ? null : liveLook(clip, still), [clip, still, onPreviewReady]);
    const shownLook = useRef<string | null>(null);
    useEffect(() => {
        // A clip without a look costs the player nothing.
        if (look || shownLook.current) showLiveLook(player, look);
        shownLook.current = look;
    }, [player, look]);
    // A look belongs to the loaded file, so a file that arrives later needs it again.
    useEffect(() => {
        const loaded = player.addListener('sourceLoad', () => { if (shownLook.current) showLiveLook(player, shownLook.current); });
        return () => loaded.remove();
    }, [player]);
    const [covered, setCovered] = useState(false);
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
        const session = frameStore.comparison;
        const end = target + clip.len * rate / fps;
        const owns = () => active && session.live && !latest.current.standby &&
            frameStore.get() >= clip.start && frameStore.get() < clip.start + clip.len;
        const permitted = () => owns() && !failed && !session.held && latest.current.playing;
        let verify: ReturnType<typeof setTimeout> | undefined;
        let boundary: ReturnType<typeof setInterval> | undefined;
        let checking = false;
        let ended = false;
        let pausedAt: number | undefined;
        let pausedLimit: number | undefined;
        let startedAt = 0;
        let progressFrom = target;
        let landed = false, started = false, complete = false;
        let deadline = 0, timer: ReturnType<typeof setInterval> | undefined;
        const inBudget = (sample: number, elapsed: number) =>
            Number.isFinite(elapsed) && elapsed >= 0 &&
            Number.isFinite(sample) && sample >= target - .004 && sample < end &&
            sample >= progressFrom - .004 &&
            sample <= progressFrom + (elapsed + .004) * rate;
        const silence = () => {
            try { player.muted = true; } catch { /* retired player */ }
            try { player.volume = 0; } catch { /* retired player */ }
        };
        const stop = () => {
            clearTimeout(verify);
            clearInterval(boundary);
            clearInterval(timer);
            silence();
            try {
                player.pause();
                return !player.playing && player.muted && player.volume === 0;
            } catch { return false; }
        };
        const gain = editorClipGain(clip, clip.start);
        const outputEnabled = () => !player.muted && player.volume > 0;
        const startPlayback = (expected = target, limit?: number, anchor?: number) => {
            // On iOS even assigning the current positive rate starts AVPlayer.
            // Only promote a visible player, with playback requested and its seek proven.
            if (!permitted()) return;
            const position = player.currentTime;
            if (!Number.isFinite(position) || position < target - .004 || position >= end ||
                Math.abs(position - expected) > .004 ||
                (anchor !== undefined && Math.abs(position - anchor) > .004) ||
                (limit !== undefined && position > limit)) throw Error('Unverified comparison position');
            player.volume = gain;
            if (!permitted()) return;
            player.muted = false;
            if (!outputEnabled()) throw Error('Comparison audio unavailable');
            if (!permitted()) return;
            progressFrom = position;
            startedAt = performance.now();
            player.playbackRate = rate;
            if (!permitted()) return;
            player.play();
            // Stop at the source boundary even if the editor frame clock falls behind.
            if (standby !== undefined) {
                clearInterval(boundary);
                boundary = setInterval(() => {
                    if (!permitted() || !complete || ended) return;
                    try {
                        const sample = player.currentTime;
                        if (!Number.isFinite(sample)) { reject(); return; }
                        if (sample >= end) {
                            ended = true;
                            if (!stop()) { reject(); return; }
                            setCovered(true);
                        }
                    } catch { reject(); }
                }, 16);
            }
        };
        const reject = () => {
            if (!active || reported || !session.live) return;
            const callbacks = latest.current;
            reported = !callbacks.standby;
            failed = true;
            pausedAt = undefined;
            pausedLimit = undefined;
            if (session.anchor?.id === clip.id) session.anchor = null;
            clearInterval(timer);
            stop();
            if (!reported) return;
            callbacks.onPreviewReady?.(false);
            onFailure(true);
            callbacks.onPreviewError?.();
        };
        const valid = () => {
            if (!owns()) return true;
            if (failed || checking) return false;
            if (ended) return false;
            if (pausedAt === undefined && !started && !complete) return true;
            try {
                const now = player.currentTime;
                if (Number.isFinite(now) && now >= target - .004 && now < end &&
                    (started || pausedAt !== undefined || Math.abs(now - target) <= .004) &&
                    (pausedAt === undefined || (!player.playing && Math.abs(now - pausedAt) <= .004 &&
                        (pausedLimit === undefined || now <= pausedLimit)))) return true;
            } catch { /* reject a lost player */ }
            reject();
            return false;
        };
        const pause = () => {
            if (!owns() || failed || checking) return;
            if (ended) {
                reject();
                return;
            }
            if (!started) {
                silence();
                if (session.held && owns() && !failed && valid()) session.pauseVerified?.(clip.id);
                return;
            }
            checking = true;
            clearInterval(boundary);
            clearInterval(timer);
            timer = undefined;
            deadline = 0;
            if (session.anchor?.id === clip.id) session.anchor = null;
            latest.current.onPreviewReady?.(false);
            try {
                const elapsed = (performance.now() - startedAt) / 1000;
                pausedAt = player.currentTime;
                silence();
                if (!inBudget(pausedAt, elapsed)) { reject(); return; }
                player.pause();
                const stopElapsed = (performance.now() - startedAt) / 1000;
                const stopped = player.currentTime;
                if (!inBudget(stopped, stopElapsed) || Math.abs(stopped - pausedAt) > .004) { reject(); return; }
                pausedLimit = progressFrom + (stopElapsed + .004) * rate;
                started = false;
                verify = setTimeout(() => {
                    checking = false;
                    if (!owns() || !valid() || pausedAt === undefined) return;
                    const local = Math.max(0, (pausedAt - target) * fps / rate);
                    const whole = Math.floor(local);
                    if (!Number.isFinite(local) || whole >= clip.len) { reject(); return; }
                    if (complete) session.anchor = { id: clip.id, frame: clip.start + whole, fractionMs: (local - whole) * 1000 / fps };
                    if (session.held && owns() && !failed) session.pauseVerified?.(clip.id);
                    tick();
                }, 40);
            } catch { reject(); }
        };
        const control = {
            stop: () => {
                // Ignore synchronous native status callbacks during handoff.
                ended = true;
                return stop();
            },
            pause, valid, outgoing: owns,
        };
        const tick = () => {
            if (!active || (comparison && (!session.live || ended))) return;
            if (!comparison) { onFailure(status === 'error'); return; }
            if (latest.current.standby === false &&
                (frameStore.get() < clip.start || frameStore.get() >= clip.start + clip.len)) return;
            if (failed || status === 'error') { reject(); return; }
            const { standby: hidden, onPreviewReady: ready } = latest.current;
            const run = latest.current.playing && !session.held;
            try {
                if (hidden || checking) return;
                if ((!run || status !== 'readyToPlay') && started) { pause(); return; }
                if (pausedAt !== undefined) {
                    if (!valid()) return;
                    if (complete && session.held && !run && owns() && !failed) session.pauseVerified?.(clip.id);
                    if (complete && run && displayed.current && status === 'readyToPlay') {
                        const resumeAt = pausedAt;
                        const limit = pausedLimit;
                        startPlayback(resumeAt, limit);
                        pausedAt = undefined;
                        pausedLimit = undefined;
                        started = true;
                    }
                }
                if (join && !complete && !run) {
                    if (deadline) player.pause();
                    clearInterval(timer);
                    timer = undefined;
                    deadline = 0;
                    started = false;
                    landed = false;
                    if (session.held && owns() && !failed) session.pauseVerified?.(clip.id);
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
                            sample < target - .004 || sample >= end ||
                            (pausedLimit !== undefined && sample > pausedLimit)) { reject(); return; }
                        const limit = pausedLimit;
                        startPlayback(pausedAt, limit, sample);
                        pausedAt = undefined;
                        pausedLimit = undefined;
                        started = true;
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
                        const elapsed = (performance.now() - startedAt) / 1000;
                        if (!Number.isFinite(elapsed) || elapsed < 0 ||
                            sample > progressFrom + (elapsed + .004) * rate) { reject(); return; }
                        if (sample <= progressFrom + .004) return;
                        if (sample >= end) {
                            const duration = (end - progressFrom) / rate;
                            // A clock jump alone cannot establish a fully elapsed shot.
                            if (clip.len < 4 || clip.len > 6 || !permitted() ||
                                elapsed + 1e-9 < duration ||
                                !session.finishedJoin) { reject(); return; }
                            ended = true;
                            if (!stop()) { reject(); return; }
                            setCovered(true);
                            if (!session.finishedJoin(clip.id)) reject();
                            return;
                        }
                        const local = Math.max(0, (sample - target) * fps / rate);
                        const whole = Math.floor(local);
                        if (!Number.isFinite(local) || whole >= clip.len) { reject(); return; }
                        if (permitted() && frameStore.get() === clip.start) {
                            session.anchor = { id: clip.id, frame: clip.start + whole, fractionMs: (local - whole) * 1000 / fps };
                            if (standby !== undefined && whole) frameStore.set(clip.start + whole);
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
                    if (pausedAt === undefined) player.pause();
                    started = false;
                }
                if (active && session.live) ready?.(loaded);
            } catch { reject(); }
        };
        refresh.current = tick;
        if (comparison) {
            session.players.add(control);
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
            session.players.delete(control);
            if (session.anchor?.id === clip.id) session.anchor = null;
            clearInterval(timer);
            subscription.remove();
            if (comparison) stop();
        };
    }, [player, clip.id, fps, frameStore, comparison, onFailure]);
    useLayoutEffect(() => { if (comparison) refresh.current(); }, [playing, standby, comparison]);
    const sync = useRef(newPlayerSync());
    // A replaced player has to draw again.
    useEffect(() => () => onDrawn?.(clip.id, false), [clip.id, onDrawn, player]);
    useEffect(() => {
        if (comparison) return;
        if (held) { player.volume = 0; player.pause(); return; }
        const wanted = editorSourceTimeSeconds(clip, at, fps);
        // Assigning a rate starts AVPlayer, so a waiting clip is only parked on its first frame.
        if (standby) { player.volume = 0; player.pause(); player.currentTime = wanted; return; }
        syncPlayer(player, clip, { wanted, playing, fps, rate: editorPlaybackRate(clip, at), gain: gain ?? editorClipGain(clip, at) }, sync);
    }, [clip, fps, at, player, playing, gain, standby, held, comparison]);

    if (comparison && covered) return <View style={[StyleSheet.absoluteFill,{backgroundColor:'#000'}]} />;
    // iOS scans a paused video for text by laying its own still, at its own size, over ours: the picture looked doubled.
    return <VideoView allowsVideoFrameAnalysis={false} onFirstFrameRender={comparison ? () => { displayed.current = true; refresh.current(); } : () => onDrawn?.(clip.id, true)} accessibilityLabel={rawText(t('editor.preview2', { value1: label }))} player={player} contentFit={contentFit} nativeControls={false}
        surfaceType="textureView" style={StyleSheet.absoluteFill} />;
}

const styles = StyleSheet.create({
    // A loading or failed upper layer must never obscure valid footage below it.
    center: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 7, padding: 20, backgroundColor: 'transparent' },
    problem: { color: '#f2f2f3', fontSize: 13, fontWeight: '800' },
    detail: { maxWidth: 250, color: '#a5a5ad', fontSize: 12, lineHeight: 16, textAlign: 'center' },
});
