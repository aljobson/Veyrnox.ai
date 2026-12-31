import { EditorMotionHandle, type MotionHandleProps } from './EditorMotionHandle';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text as NativeText, View } from 'react-native';
import type { ApiClient, ClientTask } from '../../lib/api';
import { touchTarget } from '../../lib/a11y';
import { editorPreviewPlan, LEGACY_EDITOR_PREVIEW_CAPABILITIES, type EditorPreviewPlan } from '../../lib/editorPreviewPlan';
import { cutsPassed, inDrawingOrder, isPlayable, nearsEnd, upcomingStarts, visualsAt, withHeld, withUpcoming, type PreviewLayer } from '../../lib/editorUpcomingVisuals';
import { canShowLiveLook } from '../../lib/editorLiveLook';
import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import type { Timeline } from '../../lib/nativeEditorModel';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { Text } from '../ui/Text';
import { EditorAudioPreview } from './EditorAudioPreview';
import { EditorMediaPreview } from './EditorMediaPreview';
import { EditorNativePreviewSurface, type EditorNativePreviewDisplay } from './EditorNativePreviewSurface';
import { EditorStaticPreviewSurface, type EditorStaticPreviewDisplay } from './EditorStaticPreviewSurface';
import { EditorTimeline } from './EditorTimeline';
import { EditorTransport } from './EditorTransport';
import { useEditorFrame, useVisibleFrames, type FrameStore } from './editorFrameStore';
import { PreparedText } from './CaptionWords';
import { EditorTextOverlay } from './EditorTextOverlay';
import { styles } from './fullEditorStyles';
import { useStillSources } from './useStillSources';

type Playback = { frameStore: FrameStore };
/** How white a Flash transition gets at its brightest, as the exporter draws it. */
const FLASH_STRENGTH = .75;

export function isEditorPreviewApproximate(timeline: Timeline, frame: number) {
    return !editorPreviewPlan(timeline, frame, LEGACY_EDITOR_PREVIEW_CAPABILITIES).capabilities.exact;
}

export function editorPreviewAccessibilityLabel(plan: EditorPreviewPlan) {
    const details = [
        ...plan.visuals.map(layer => layer.media?.name?.trim()).filter((value): value is string => !!value),
        ...plan.texts.map(layer => layer.presentation.text.trim()).filter(Boolean),
    ];
    return details.length ? rawText(t('editor.preview2', { value1: details.join(', ') })) : rawText(t('editor.preview'));
}

export function PlaybackTransport({ frameStore, ...props }: Playback & Omit<ComponentProps<typeof EditorTransport>, 'frame'>) {
    const frame = useEditorFrame(frameStore);
    return <EditorTransport {...props} frame={frame} />;
}
export function PlaybackTimeline({ frameStore, ...props }: Playback & Omit<ComponentProps<typeof EditorTimeline>, 'frame'>) {
    const frame = useEditorFrame(frameStore);
    return <EditorTimeline {...props} frame={frame} />;
}
export function PlaybackPreview({ frameStore: sessionFrames, timeline, api, playing, localMediaUris, motionHandle, fontReady, staticPreview = false, compositionFrame = true, showApproximateBadge = true, preloadSound = false,
    nativeIdentity, surfaceActive = true, onTextPending, onTextTimeout, prepareCuts, onPreviewError, onPreviewReady }: Playback & {
    motionHandle?: MotionHandleProps; timeline: Timeline; api: Pick<ApiClient, 'request'>; playing: boolean; localMediaUris: Record<string, string>; fontReady?(family: string): boolean;
    prepareCuts?: boolean; onPreviewReady?: (ready: boolean, clipId?: string) => void; onPreviewError?: () => void; staticPreview?: boolean; compositionFrame?: boolean; showApproximateBadge?: boolean; preloadSound?: boolean; nativeIdentity?: { readonly account: string; readonly project: string; readonly beginTask?: () => ClientTask };
    surfaceActive?: boolean; onTextPending?(pending: boolean): void; onTextTimeout?(): void;
}) {
    // The preview behind full screen would otherwise seek and redraw on every tick, unseen. The comparison owns its own clock.
    const frameStore = useVisibleFrames(sessionFrames, surfaceActive || !!onPreviewReady || !!prepareCuts, at => cutsPassed(timeline, at));
    const frame = useEditorFrame(frameStore);
    const plan = editorPreviewPlan(timeline, frame, LEGACY_EDITOR_PREVIEW_CAPABILITIES);
    const [staticDisplay, setStaticDisplay] = useState<EditorStaticPreviewDisplay | null>(null);
    const [nativeDisplay, setNativeDisplay] = useState<EditorNativePreviewDisplay | null>(null);
    const onStaticDisplayed = useCallback((display: EditorStaticPreviewDisplay | null) => setStaticDisplay(display), []);
    const onNativeDisplayed = useCallback((display: EditorNativePreviewDisplay | null) => setNativeDisplay(display), []);
    const active = plan.visuals.filter(isPlayable), flash = Math.max(0, ...active.map(({ transition }) => transition?.flash ?? 0));
    // A single paused successor has an independent clock and one target.
    const following = prepareCuts && active.length===1 ? timeline.video.find(next =>
        next.start === active[0].clip.start + active[0].clip.len && next.mediaId && timeline.media[next.mediaId]?.kind==='video') : undefined;
    const effectiveStatic = staticPreview && !playing ? staticDisplay : null;
    // Native compositor snapshots are useful while scrubbing, but they must
    // never sit above the live expo-video surface during playback. Rendering a
    // full composited frame for every timeline tick can lag behind the player
    // and makes a correctly playing clip look frozen.
    const effectiveNative = !playing && nativeDisplay?.frame === frame ? nativeDisplay : null;
    const exactDisplay = effectiveNative ?? effectiveStatic;
    const [canvas,setCanvas] = useState({width:0,height:0});
    const stillSources = useStillSources({ enabled: staticPreview && !!nativeIdentity?.beginTask && surfaceActive && !playing, api, account: nativeIdentity?.account ?? '',
        project: nativeIdentity?.project ?? '', beginTask: nativeIdentity?.beginTask, timeline, frame, localMediaUris });
    const [textPending, setTextPending] = useState(false);
    const [textUnavailable, setTextUnavailable] = useState(false);
    const [retryKey, setRetryKey] = useState(0);
    const [failedSounds, setFailedSounds] = useState<readonly string[]>([]);
    const onSoundFailure = useCallback((clipId: string, failed: boolean) => setFailedSounds(current =>
        current.includes(clipId) === failed ? current : failed ? [...current, clipId] : current.filter(id => id !== clipId)), []);
    const [hasPlayed, setHasPlayed] = useState(playing);
    if (playing && !hasPlayed) setHasPlayed(true);
    // Still previews never play, so they load no sound. The opening comparison owns its own strict clock.
    const soundReady = (preloadSound || hasPlayed) && surfaceActive && !onPreviewReady;
    // A video opened at the join shows black while it loads. The comparison prepares its own successor.
    const preparing = hasPlayed && surfaceActive && !onPreviewReady && !prepareCuts;
    const [nextStart, laterStart] = preparing ? upcomingStarts(timeline, frame) : [null, null];
    const firstStart = preparing && playing && nearsEnd(timeline, frame) ? 0 : null;
    const upcoming = useMemo(() => [nextStart, laterStart, firstStart].map(start => visualsAt(timeline, start)), [timeline, nextStart, laterStart, firstStart]);
    const [drawn, setDrawn] = useState<ReadonlySet<string>>(() => new Set());
    const onDrawn = useCallback((clipId: string, ready: boolean) => setDrawn(current => current.has(clipId) === ready ? current
        : new Set(ready ? [...current, clipId] : [...current].filter(id => id !== clipId))), []);
    const waiting = upcoming.reduce(withUpcoming, active.map((visual): PreviewLayer => ({ visual, standby: false })));
    const layers = inDrawingOrder(timeline, playing && !onPreviewReady ? withHeld(timeline, frame, waiting, drawn) : waiting);
    const prevPlayingRef = useRef(playing);
    const surfaceRef = useRef({ active: surfaceActive, pending: false, reportedPending: false, onTextPending, onTextTimeout });
    surfaceRef.current.active = surfaceActive;
    surfaceRef.current.onTextPending = onTextPending;
    surfaceRef.current.onTextTimeout = onTextTimeout;
    const syncReportedPending = useCallback((next: boolean) => {
        const current = surfaceRef.current;
        const desired = current.active && next;
        if (desired !== current.reportedPending) {
            current.reportedPending = desired;
            current.onTextPending?.(desired);
        }
    }, []);
    const handleTextPending = useCallback((pending: boolean) => {
        surfaceRef.current.pending = pending;
        setTextPending(pending);
        syncReportedPending(pending);
    }, [syncReportedPending]);
    const handleTextTimeout = useCallback(() => {
        if (!surfaceRef.current.active) return;
        surfaceRef.current.onTextTimeout?.();
    }, []);
    useLayoutEffect(() => {
        syncReportedPending(surfaceRef.current.pending);
    }, [surfaceActive, syncReportedPending]);
    useLayoutEffect(() => {
        const started = playing && !prevPlayingRef.current;
        prevPlayingRef.current = playing;
        if (started && surfaceActive && textUnavailable && !effectiveNative) {
            surfaceRef.current.onTextTimeout?.();
        }
    }, [playing, surfaceActive, textUnavailable, effectiveNative]);
    useLayoutEffect(() => () => {
        surfaceRef.current.active = false;
        if (surfaceRef.current.reportedPending) {
            surfaceRef.current.reportedPending = false;
            surfaceRef.current.onTextPending?.(false);
        }
    }, []);
    const showUnavailable = textUnavailable && !effectiveNative;
    const showWaiting = !showUnavailable && textPending && !effectiveNative && playing;
    const showSoundFailure = soundReady && failedSounds.length > 0;
    useAnnouncement(surfaceActive && showUnavailable ? t('editor.previewunavailable') : showSoundFailure ? t('editorAudioTools.prepareFailed') : null);
    // The phone colours a video while it plays, but not a picture. A blur is only as strong as in the export when the video fills the frame.
    const liveLooks = canShowLiveLook() && !onPreviewReady;
    const blurred = new Set<string | undefined>(plan.visuals.filter(visual => visual.filter.blur > 0).map(visual => visual.clip.id));
    const approximate = exactDisplay ? !exactDisplay.exact : plan.capabilities.unsupported.some(({ capability, mediaId, itemId }) =>
        !(liveLooks && !blurred.has(itemId) && (capability === 'basic-filter' || capability === 'advanced-colour') && timeline.media[mediaId ?? '']?.kind === 'video'));
    return <View style={StyleSheet.absoluteFill} onLayout={({nativeEvent:{layout:{width,height}}})=>setCanvas({width,height})}>
        {exactDisplay ? <View pointerEvents="none" accessible accessibilityRole="image" accessibilityLabel={editorPreviewAccessibilityLabel(plan)} style={StyleSheet.absoluteFill} /> : null}
        <View pointerEvents="none" accessible={false} accessibilityElementsHidden={Boolean(exactDisplay)}
            importantForAccessibility={exactDisplay ? 'no-hide-descendants' : 'auto'}
            style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <View pointerEvents="none" style={{ position: 'absolute', inset: 0, backgroundColor: timeline.background ?? '#000000' }} />
            {prepareCuts ? [...active.map(({clip})=>clip), ...(following?[following]:[])].map(clip=>{
                if (!clip.mediaId || !timeline.media[clip.mediaId]) return null;
                const standby=clip===following;
                return <View key={clip.id} style={[StyleSheet.absoluteFill,{opacity:standby?0:1}]}
                    accessibilityElementsHidden={standby} importantForAccessibility={standby?'no-hide-descendants':'auto'}>
                    <EditorMediaPreview standby={standby}
                        onPreviewReady={onPreviewReady && (value => value ? onPreviewReady(true, clip.id) : onPreviewReady(false))}
                        onPreviewError={onPreviewError}
                        api={api} clip={clip} media={timeline.media[clip.mediaId]} frameStore={frameStore}
                        fps={timeline.fps} playing={!standby && playing && surfaceActive && !textPending && !textUnavailable} localUri={localMediaUris[clip.mediaId]}/>
                </View>;
            }) : layers.map(({ visual: { clip, media, transition }, standby, held }) =>
                <View key={onPreviewReady && active.length === 1 ? 'comparison:' + media.id : clip.id} collapsable={false} style={[StyleSheet.absoluteFill, standby && previewStyles.waitingClip]}
                    accessibilityElementsHidden={standby} importantForAccessibility={standby ? 'no-hide-descendants' : undefined}>
                    <EditorMediaPreview standby={standby || undefined} held={held} transition={standby || held ? null : transition} onDrawn={onPreviewReady ? undefined : onDrawn} onPreviewReady={onPreviewReady} onPreviewError={onPreviewError} api={api} clip={clip} media={media} frameStore={frameStore}
                        fps={timeline.fps} playing={!standby && !held && playing && surfaceActive && !textPending && !textUnavailable} localUri={localMediaUris[media.id]} />
                </View>)}
            {flash > 0 ? <View testID="editor-live-flash" style={[StyleSheet.absoluteFill, { backgroundColor: '#FFFFFF', opacity: flash * FLASH_STRENGTH }]} /> : null}
            {soundReady ? <EditorAudioPreview api={api} timeline={timeline} frame={frame} localMediaUris={localMediaUris} onFailure={onSoundFailure}
                playing={playing && !textPending && !textUnavailable} /> : null}
            {staticPreview ? <EditorStaticPreviewSurface enabled={!playing} timeline={timeline} frame={frame} api={api} localMediaUris={localMediaUris}
                onDisplayed={onStaticDisplayed} /> : null}
            {staticPreview && nativeIdentity ? <EditorNativePreviewSurface enabled={!playing} account={nativeIdentity.account} project={nativeIdentity.project}
                timeline={timeline} frame={frame} localMediaUris={stillSources} onDisplayed={onNativeDisplayed} /> : null}
            {compositionFrame ? <View style={styles.safeFrame} /> : null}
            {!active.length && !plan.texts.length ? <><NativeText style={styles.previewMark}>{t('editor.v')}</NativeText><NativeText style={styles.previewLabel}>{timeline.video.length ? t('editor.movetheplayheadontoavisualclip') : t('editor.previewEmpty')}</NativeText></> : null}
            <PreparedText timeline={timeline} frame={frame} canvas={canvas} fontReady={fontReady}
                requireCanvas={!effectiveNative && plan.texts.length > 0} retryKey={retryKey}
                onPendingChange={handleTextPending} onUnavailableChange={setTextUnavailable} onTimeout={handleTextTimeout}>{!effectiveNative && plan.texts.map(({ item }) =>
                <EditorTextOverlay key={item.id} canvas={canvas} item={item} frame={frame} fontReady={fontReady} />)}</PreparedText>
        </View>
        {motionHandle ? <EditorMotionHandle timeline={timeline} {...motionHandle} /> : null}
        {showUnavailable ? <View key="unavailable" style={previewStyles.unavailableBar}>
            <Text variant="footnote" tone="onMedia" style={previewStyles.statusText}
                accessibilityLiveRegion={Platform.OS === 'android' ? 'polite' : undefined}>{t('editor.previewunavailable')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('editor.retryNow'))}
                onPress={() => { setTextUnavailable(false); setRetryKey(count => count + 1); }}
                style={[previewStyles.retryButton, touchTarget]}>
                <Text variant="footnote" tone="onMedia" style={previewStyles.retryLabel}>{t('editor.retryNow')}</Text>
            </Pressable>
        </View> : showWaiting ? <View key="waiting" pointerEvents="none" style={previewStyles.waitingBadge}>
            <Text variant="footnote" tone="onMedia" style={previewStyles.statusText}>{t('editor.loadingmediapreview')}</Text>
        </View> : showSoundFailure ? <View key="sound" pointerEvents="none" style={previewStyles.waitingBadge}>
            <Text variant="footnote" tone="onMedia" style={previewStyles.statusText}>{t('editorAudioTools.prepareFailed')}</Text>
        </View> : showApproximateBadge && approximate ? <View key="approximate" pointerEvents="none" style={styles.previewApproximateBadge}>
            <Text variant="footnote" tone="onMedia" accessibilityLiveRegion="polite" numberOfLines={1} ellipsizeMode="tail">{t('editor.previewApproximate')}</Text>
        </View> : null}
    </View>;
}

const previewStyles = StyleSheet.create({
    waitingClip: { opacity: 0 },
    unavailableBar: {
        position: 'absolute', bottom: 8, start: 8, end: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        gap: 8, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10,
        backgroundColor: 'rgba(12,12,14,0.92)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.24)',
    },
    waitingBadge: {
        position: 'absolute', bottom: 8, start: 8, maxWidth: '75%', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999,
        backgroundColor: 'rgba(12,12,14,0.88)',
    },
    statusText: { color: '#FFFFFF', flexShrink: 1 },
    retryButton: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
    retryLabel: { color: '#FFFFFF', fontWeight: '700' },
});
