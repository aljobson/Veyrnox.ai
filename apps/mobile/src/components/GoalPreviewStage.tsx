import { type ComponentRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, AccessibilityInfo, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useExampleCatalog } from '../lib/useExampleCatalog';
import { type CatalogModel } from '../lib/media';
import { plural, t } from '../lib/i18n';
import {
    clipCreditsFor,
    ELLIS_SHOWCASE_CLIP,
    FIRST_RUN_MENU_SHOWCASE_CLIPS,
    GOAL_PREVIEW_CYCLE_MS,
    GOAL_SHOWCASE_CLIP_COUNT,
    nextShowcaseClipIndex,
    resolveShowcaseUrl,
    showcaseClipById,
    showcaseClipForGoalChoice,
    useFirstRunShowcaseCredits,
} from '../lib/firstRunShowcaseClips';
import type { OneQuestionChoice } from '../lib/firstProfile';
import { ds } from '../theme';
import { useReducedMotionResolved } from './ui/useReducedMotion';
import { OfferButton } from './paywall/OfferButton';
import { Text, themedStyles, useThemedStyles } from './ui';

export function chipScrollOffset(layout: { x: number; width: number }, viewportWidth: number): number {
    if (viewportWidth <= 0) return 0;
    return Math.max(0, layout.x - (viewportWidth - layout.width) / 2);
}

// Flash Comic's measured dimensions (1080x604, ~1.79:1) define the single fixed
// frame used by all six first-run showcase clips with cover cropping and no letterboxing.
export const FIRST_RUN_PREVIEW_ASPECT_RATIO = 1080 / 604;

// Owner locked the six showcase clips and refined the first-run flow on 19 December 2026:
// Question 1 starts with the first three goal clips (Modern Montage, Flash Comic, Nightlife DJ Set),
// cycling every 5s when nothing is selected; the remaining three (Edit the Sky, Music Video Duo,
// Chanel Dance) appear on their selected screens in the flow. Outside first run (hard paywall),
// Ellis remains the single paywall clip.
export function GoalPreviewStage({ firstRun = false, models, presented = true, initialClipId, lockedClipId, selectedChoice = null, hideCredits = false }: {
    presented?: boolean; firstRun?: boolean; models?: CatalogModel[]; initialClipId?: string; lockedClipId?: string; selectedChoice?: OneQuestionChoice | null;
    /** Owner-approved screens show the clip title without its credit cost. */
    hideCredits?: boolean;
}) {
    const styles = useThemedStyles(sheets);
    const catalog = useExampleCatalog(firstRun);
    const templateCredits = useFirstRunShowcaseCredits(firstRun);
    const initialIndex = firstRun && initialClipId
        ? Math.max(0, FIRST_RUN_MENU_SHOWCASE_CLIPS.findIndex(c => c.id === initialClipId))
        : 0;
    const [clipIndex, setClipIndex] = useState(initialIndex);
    const [manualPick, setManualPick] = useState<{ forChoice: OneQuestionChoice | null; index: number } | null>(null);
    const chipsScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
    const chipsViewportWidth = useRef(0);
    const chipLayouts = useRef<Record<string, { x: number; width: number }>>({});
    const lockedClip = firstRun ? (showcaseClipById(lockedClipId) ?? showcaseClipForGoalChoice(selectedChoice)) : null;
    const lockedInMenu = lockedClip ? FIRST_RUN_MENU_SHOWCASE_CLIPS.some(c => c.id === lockedClip.id) : false;
    const showMenuChips = firstRun && (!lockedClip || lockedInMenu);
    const matchedMenuIndex = lockedClip && lockedInMenu
        ? FIRST_RUN_MENU_SHOWCASE_CLIPS.findIndex(c => c.id === lockedClip.id)
        : -1;
    const effectiveMenuIndex = manualPick && manualPick.forChoice === selectedChoice
        ? manualPick.index
        : matchedMenuIndex >= 0 ? matchedMenuIndex : clipIndex;
    const activeClip = !firstRun
        ? ELLIS_SHOWCASE_CLIP
        : lockedClip && !lockedInMenu
            ? lockedClip
            : FIRST_RUN_MENU_SHOWCASE_CLIPS[effectiveMenuIndex] ?? FIRST_RUN_MENU_SHOWCASE_CLIPS[0];
    const total = hideCredits ? null : clipCreditsFor(activeClip, models ?? catalog, templateCredits);
    const reduced = useReducedMotionResolved();
    const [reader, setReader] = useState<boolean | null>(null);
    const [active, setActive] = useState(AppState.currentState === 'active');
    useEffect(() => {
        let live = true;
        const sub = AccessibilityInfo.addEventListener('screenReaderChanged', value => {
            live = false;
            setReader(value);
        });
        AccessibilityInfo.isScreenReaderEnabled().then(value => { if (live) setReader(value); })
            .catch(() => { if (live) setReader(true); });
        const state = AppState.addEventListener('change', next => setActive(next === 'active'));
        return () => { live = false; sub.remove(); state.remove(); };
    }, []);
    const autoplay = reduced === false && reader === false;
    const [manual, setManual] = useState<boolean | null>(null);
    const [failures, setFailures] = useState(0);
    const [failed, setFailed] = useState(false);
    const [shown, setShown] = useState(false);
    const playing = presented && active && !failed && (manual ?? autoplay);
    const fail = () => {
        setFailed(true);
        setFailures(n => n + 1);
        setShown(false);
    };
    const selectClip = (nextIndex: number) => {
        setClipIndex(nextIndex);
        setManualPick({ forChoice: selectedChoice, index: nextIndex });
        setShown(false);
        setFailed(false);
        setFailures(0);
    };
    useEffect(() => { setManual(null); }, [reduced, reader]);
    useEffect(() => { if (!active) { setManual(null); setShown(false); } }, [active]);
    useEffect(() => {
        if (!firstRun || !playing || !autoplay || lockedClip || GOAL_SHOWCASE_CLIP_COUNT < 2) return;
        const timer = setTimeout(() => {
            setClipIndex(current => nextShowcaseClipIndex(current, GOAL_SHOWCASE_CLIP_COUNT));
            setShown(false);
            setFailed(false);
            setFailures(0);
        }, GOAL_PREVIEW_CYCLE_MS);
        return () => clearTimeout(timer);
    }, [firstRun, playing, autoplay, clipIndex, lockedClip]);
    const scrollActiveChipIntoView = useCallback((clipId: string) => {
        const layout = chipLayouts.current[clipId];
        const viewport = chipsViewportWidth.current;
        if (!layout || viewport <= 0) return;
        chipsScrollRef.current?.scrollTo({ x: chipScrollOffset(layout, viewport), animated: reduced === false });
    }, [reduced]);
    useEffect(() => {
        if (!showMenuChips) return;
        scrollActiveChipIntoView(activeClip.id);
    }, [showMenuChips, activeClip.id, scrollActiveChipIntoView]);
    const { height, width, fontScale } = useWindowDimensions();
    const beside = !firstRun && fontScale < 1.6;
    const frame = beside ? { width: Math.min(width * .46, Math.min(128, Math.max(88, height - 692)) * 1928 / 1072) } : { width: '100%' as const };
    const videoUrl = resolveShowcaseUrl(activeClip.video);
    const posterSource = activeClip.poster ? { uri: resolveShowcaseUrl(activeClip.poster) } : require('../../assets/first-run/ellis-dance.jpg');
    const captionTitle = firstRun ? t(activeClip.titleKey) : t('paywallOffer.example');
    const captionText = total ? `${captionTitle} · ${plural('library.cost', total)}` : captionTitle;
    const captionLabel = [captionTitle, total ? plural('library.cost', total) : '', activeClip.isEllis ? t('paywallOffer.scene') : ''].filter(Boolean).join('. ');
    const fit = firstRun ? 'cover' : 'contain';
    return <View testID="goal-preview-stage" style={{ gap: 10, flexDirection: beside ? 'row' : 'column', alignItems: 'center' }}>
        <View testID="goal-preview-frame" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ aspectRatio: firstRun ? FIRST_RUN_PREVIEW_ASPECT_RATIO : 1928 / 1072, ...frame, borderRadius: 16, overflow: 'hidden' }}>
            {playing ? <Clip key={activeClip.id} source={videoUrl} fit={fit} onFrame={() => setShown(true)} onFailure={fail} /> : null}
            {!playing || !shown ? <Image source={posterSource} contentFit={fit} style={StyleSheet.absoluteFill} /> : null}
        </View>
        <View style={{ gap: 6, flexShrink: 1, width: beside ? undefined : '100%' }}>
            <Text testID="goal-preview-caption" maxFontSizeMultiplier={0} accessible accessibilityRole="image" accessibilityLabel={captionLabel} variant="caption" style={firstRun ? undefined : { color: 'white' }}>{captionText}</Text>
            {showMenuChips ? <ScrollView
                ref={chipsScrollRef}
                testID="goal-preview-chips"
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
                onLayout={event => {
                    chipsViewportWidth.current = event.nativeEvent.layout.width;
                    scrollActiveChipIntoView(activeClip.id);
                }}
            >
                {FIRST_RUN_MENU_SHOWCASE_CLIPS.map((clip, index) => {
                    const selected = clip.id === activeClip.id;
                    const label = t(clip.titleKey);
                    return <Pressable key={clip.id} testID={`goal-preview-clip-${clip.id}`} accessibilityRole="button"
                        accessibilityLabel={label} accessibilityState={{ selected }}
                        onLayout={event => {
                            const { x, width: chipWidth } = event.nativeEvent.layout;
                            chipLayouts.current[clip.id] = { x, width: chipWidth };
                            if (clip.id === activeClip.id) scrollActiveChipIntoView(clip.id);
                        }}
                        onPress={() => selectClip(index)}
                        style={[styles.chip, selected && styles.chipSelected]}>
                        <Text maxFontSizeMultiplier={0} variant="caption" style={selected ? styles.chipTextSelected : styles.chipText}>{label}</Text>
                    </Pressable>;
                })}
            </ScrollView> : null}
            {firstRun && activeClip.isEllis ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Image accessible accessibilityLabel={t('paywallOffer.photo')} source={require('../../assets/first-run/ellis.jpg')} style={{ width: 52, height: 52, borderRadius: 10 }} />
                <Text maxFontSizeMultiplier={0} style={{ flex: 1 }}>{t('paywallOffer.ellis')}</Text>
            </View> : null}
            {failed ? <Text maxFontSizeMultiplier={0} accessibilityRole="alert" style={firstRun ? undefined : { color: 'white' }}>{t('preview.posterUnavailable')}</Text> : null}
            {failures < 3 ? <OfferButton label={t(failed ? 'recovery.retry' : playing ? 'oddlings.puppet.pause' : 'oddlings.puppet.play')} onPress={() => {
                setShown(false);
                setFailed(false);
                setManual(!playing);
            }} /> : null}
        </View>
    </View>;
}

const sheets = themedStyles(p => ({
    chips: { flexDirection: 'row', gap: ds.space.xs, paddingVertical: 2, paddingRight: ds.space.xs },
    chip: {
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: ds.space.md,
        paddingVertical: ds.space.xs,
        borderRadius: ds.radius.pill,
        borderWidth: 1,
        borderColor: p.borderStrong,
        backgroundColor: p.bgElevated1,
    },
    chipSelected: {
        borderColor: p.accent,
        backgroundColor: p.accent,
    },
    chipText: { color: p.textPrimary },
    chipTextSelected: { color: p.onAccent, fontWeight: '600' },
}));

// Mounting owns the native source. Expo releases the player on unmount, including timeout and background.
function Clip({ source, fit, onFrame, onFailure }: { source: string; fit: 'cover' | 'contain'; onFrame: () => void; onFailure: () => void }) {
    const player = useVideoPlayer(source, p => {
        p.muted = true;
        p.loop = true;
    });
    const cancelWait = useRef<() => void>(() => {});
    const waiting = useRef(true);
    const alive = useRef(true);
    const onFailureRef = useRef(onFailure);
    useLayoutEffect(() => { onFailureRef.current = onFailure; }, [onFailure]);
    useLayoutEffect(() => {
        alive.current = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const stop = () => {
            if (!alive.current) return;
            alive.current = false;
            onFailureRef.current();
        };
        const watch = () => {
            timer ??= setTimeout(stop, 10_000);
        };
        const clear = () => { clearTimeout(timer); timer = undefined; };
        const sub = player.addListener('statusChange', ({ status }) => {
            if (status === 'error') stop();
            else if (status === 'loading') watch();
            else if (!waiting.current && status === 'readyToPlay') clear();
        });
        watch();
        if (player.status === 'error') stop();
        else player.play();
        cancelWait.current = clear;
        return () => {
            alive.current = false;
            clearTimeout(timer);
            sub.remove();
            player.pause();
        };
    }, [player]);
    return <VideoView player={player} nativeControls={false} contentFit={fit} style={StyleSheet.absoluteFill}
        onFirstFrameRender={() => {
            if (!alive.current || !waiting.current) return;
            waiting.current = false;
            cancelWait.current();
            onFrame();
        }} />;
}
