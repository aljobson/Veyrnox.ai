import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, AccessibilityInfo, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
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
import { useScreenFront } from '../lib/useScreenFront';
import { useReducedMotionResolved } from './ui/useReducedMotion';
import { OfferButton } from './paywall/OfferButton';
import { Icon, Text, themedStyles, useThemedStyles } from './ui';

// Flash Comic's measured dimensions (1080x604, ~1.79:1) define the single fixed
// frame used by all six first-run showcase clips. Clips fill it, except one with fit 'contain' (Chanel Dance),
// which is shown whole on the frame's backing.
export const FIRST_RUN_PREVIEW_ASPECT_RATIO = 1080 / 604;

// Owner locked the six showcase clips and refined the first-run flow on 19 December 2026:
// Question 1 starts with the first three goal clips (Modern Montage, Flash Comic, Nightlife DJ Set),
// cycling every 5s when nothing is selected; the remaining three (Edit the Sky, Music Video Duo,
// Chanel Dance) appear on their selected screens in the flow. Outside first run (hard paywall),
// Ellis remains the single paywall clip.
interface StageProps {
    presented?: boolean; firstRun?: boolean; models?: CatalogModel[]; initialClipId?: string; lockedClipId?: string; selectedChoice?: OneQuestionChoice | null;
    hideCredits?: boolean;
}
export function GoalPreviewStage(props: StageProps) {
    return props.firstRun ? <FocusedStage {...props} /> : <Stage {...props} />;
}
function FocusedStage(props: StageProps) {
    const front = useScreenFront(true);
    return <Stage {...props} presented={front && props.presented !== false} />;
}
function Stage({ firstRun = false, models, presented = true, initialClipId, lockedClipId, selectedChoice = null, hideCredits = false }: StageProps) {
    const s = useThemedStyles(sheets);
    const catalog = useExampleCatalog(firstRun);
    const templateCredits = useFirstRunShowcaseCredits(firstRun);
    const initialIndex = firstRun && initialClipId
        ? Math.max(0, FIRST_RUN_MENU_SHOWCASE_CLIPS.findIndex(c => c.id === initialClipId))
        : 0;
    const [clipIndex, setClipIndex] = useState(initialIndex);
    const lockedClip = firstRun ? (showcaseClipById(lockedClipId) ?? showcaseClipForGoalChoice(selectedChoice)) : null;
    const activeClip = firstRun ? lockedClip ?? FIRST_RUN_MENU_SHOWCASE_CLIPS[clipIndex] : ELLIS_SHOWCASE_CLIP;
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
    const visible = presented && active;
    const playing = visible && !failed && (manual ?? autoplay);
    const fail = () => {
        setFrameId('');
        setFailed(true);
        setFailures(n => n + 1);
        setShown(false);
    };
    const [focused, setFocused] = useState(false);
    const [soundOn, setSoundOn] = useState(false);
    const [soundFocused, setSoundFocused] = useState(false);
    const [frameId, setFrameId] = useState('');
    useLayoutEffect(() => { setFailed(false); setFailures(0); setFrameId(''); }, [activeClip.id]);
    // Sound never carries over to another clip or a return to the screen.
    useLayoutEffect(() => { setSoundOn(false); }, [activeClip.id, visible]);
    useEffect(() => { setManual(old => firstRun && old === false ? false : null); }, [firstRun, reduced, reader]);
    useEffect(() => { if (firstRun ? !visible : !active) { setManual(old => firstRun && old !== null ? false : null); setShown(false); } }, [visible, firstRun, active]);
    useEffect(() => {
        if (!firstRun || frameId !== activeClip.id || !playing || !autoplay || lockedClip || GOAL_SHOWCASE_CLIP_COUNT < 2) return;
        const timer = setTimeout(() => {
            setClipIndex(current => nextShowcaseClipIndex(current, GOAL_SHOWCASE_CLIP_COUNT));
            setShown(false);
            setFailed(false);
            setFailures(0);
        }, GOAL_PREVIEW_CYCLE_MS);
        return () => clearTimeout(timer);
    }, [firstRun, playing, autoplay, clipIndex, lockedClip, frameId, activeClip.id]);
    const { height, width, fontScale } = useWindowDimensions();
    const beside = !firstRun && fontScale < 1.6;
    const frame = beside ? { width: Math.min(width * .46, Math.min(128, Math.max(88, height - 692)) * 1928 / 1072) } : { width: '100%' as const };
    const videoUrl = resolveShowcaseUrl(activeClip.video);
    const posterSource = activeClip.poster ? { uri: resolveShowcaseUrl(activeClip.poster) } : require('../../assets/first-run/ellis-dance.jpg');
    if (firstRun) {
        const label = failed ? t('onboarding.intro.retry') : playing ? t('onboarding.intro.pause') : manual === false ? t('onboarding.intro.resume') : t('onboarding.intro.play');
        const description = activeClip.goalChoice === 'video' ? t('onboarding.intro.montage') : activeClip.goalChoice === 'image' ? t('onboarding.intro.comic')
            : activeClip.goalChoice === 'audio' ? t('onboarding.intro.dj') : activeClip.goalChoice === 'edit-video' ? t('onboarding.intro.sky')
            : activeClip.goalChoice === 'edit-music' ? t('onboarding.intro.duo') : t('onboarding.intro.dance');
        const ready = frameId === activeClip.id;
        const clipFit = activeClip.fit ?? 'cover';
        return <View testID="goal-preview-stage" style={{ width: '100%', alignSelf: 'center', maxWidth: height * .3 * FIRST_RUN_PREVIEW_ASPECT_RATIO, aspectRatio: FIRST_RUN_PREVIEW_ASPECT_RATIO }}>
            <View testID="goal-preview-frame" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: 'hidden', borderRadius: 16 }, s.backing]}>
                {!failed && (playing || ready) ? <Clip key={activeClip.id} paused={!playing} muted={!soundOn} source={videoUrl} fit={clipFit} onFrame={() => setFrameId(activeClip.id)} onFailure={fail} /> : null}
                {!ready || failed ? <Image source={posterSource} contentFit={clipFit} style={StyleSheet.absoluteFill} /> : null}
            </View>
            {total ? <Text variant="caption" style={overlay.badge}>{plural('library.cost', total)}</Text> : null}
            {failed ? <Text accessibilityRole="alert" style={overlay.error}>{t('onboarding.intro.unavailable')}</Text> : null}
            <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={description}
                onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
                style={[overlay.control, focused && { borderColor: 'white' }]}
                onPress={() => { setFailed(false); setManual(!playing); }}>
                <Icon name={failed ? 'seekForward' : playing ? 'pauseFill' : 'playFill'} size={20} tint="white" />
            </Pressable>
            {activeClip.hasSound && !failed ? <Pressable testID="goal-preview-sound" accessibilityRole="button"
                accessibilityLabel={soundOn ? t('onboarding.intro.soundOff') : t('onboarding.intro.soundOn')}
                onFocus={() => setSoundFocused(true)} onBlur={() => setSoundFocused(false)}
                style={[overlay.control, overlay.sound, soundFocused && { borderColor: 'white' }]}
                onPress={() => setSoundOn(on => !on)}>
                <Icon name={soundOn ? 'speaker' : 'speakerSlash'} size={20} tint="white" />
            </Pressable> : null}
        </View>;
    }
    const captionTitle = t('paywallOffer.example');
    const captionText = total ? `${captionTitle} · ${plural('library.cost', total)}` : captionTitle;
    const captionLabel = [captionTitle, total ? plural('library.cost', total) : '', activeClip.isEllis ? t('paywallOffer.scene') : ''].filter(Boolean).join('. ');
    const fit = 'contain';
    return <View testID="goal-preview-stage" style={{ gap: 10, flexDirection: beside ? 'row' : 'column', alignItems: 'center' }}>
        <View testID="goal-preview-frame" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ aspectRatio: 1928 / 1072, ...frame, borderRadius: 16, overflow: 'hidden' }}>
            {playing ? <Clip key={activeClip.id} source={videoUrl} fit={fit} onFrame={() => setShown(true)} onFailure={fail} /> : null}
            {!playing || !shown ? <Image source={posterSource} contentFit={fit} style={StyleSheet.absoluteFill} /> : null}
        </View>
        <View style={{ gap: 6, flexShrink: 1, width: beside ? undefined : '100%' }}>
            <Text testID="goal-preview-caption" maxFontSizeMultiplier={0} accessible accessibilityRole="image" accessibilityLabel={captionLabel} variant="caption" style={{ color: 'white' }}>{captionText}</Text>
            {failed ? <Text maxFontSizeMultiplier={0} accessibilityRole="alert" style={{ color: 'white' }}>{t('preview.posterUnavailable')}</Text> : null}
            {failures < 3 ? <OfferButton label={t(failed ? 'recovery.retry' : playing ? 'oddlings.puppet.pause' : 'oddlings.puppet.play')} onPress={() => {
                setShown(false);
                setFailed(false);
                setManual(!playing);
            }} /> : null}
        </View>
    </View>;
}

const sheets = themedStyles(p => ({ backing: { backgroundColor: p.surface } }));

const overlay = StyleSheet.create({
    badge: { position: 'absolute', top: 12, start: 12, color: 'white', backgroundColor: '#000D', padding: 6, borderRadius: 8 },
    error: { position: 'absolute', bottom: 12, start: 12, end: 60, color: 'white', backgroundColor: '#000D' },
    control: { position: 'absolute', bottom: 12, end: 12, width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: 'transparent', backgroundColor: '#000D', alignItems: 'center', justifyContent: 'center' },
    // Beside the play button: its 12 inset, 44 width and an 8 gap.
    sound: { end: 64 },
});

// Mounting owns the native source. Expo releases the player on unmount, including timeout and background.
function Clip({ source, fit, onFrame, onFailure, paused = false, muted = true }: { paused?: boolean; muted?: boolean; source: string; fit: 'cover' | 'contain'; onFrame: () => void; onFailure: () => void }) {
    const player = useVideoPlayer(source, p => {
        p.muted = true;
        p.loop = true;
    });
    useLayoutEffect(() => { player.muted = muted; }, [player, muted]);
    const cancelWait = useRef<() => void>(() => {});
    const waiting = useRef(true);
    const alive = useRef(true);
    const onFailureRef = useRef(onFailure);
    useLayoutEffect(() => { onFailureRef.current = onFailure; }, [onFailure]);
    useLayoutEffect(() => {
        if (paused) return;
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
        if (waiting.current) watch();
        if (player.status === 'error') stop();
        else player.play();
        cancelWait.current = clear;
        return () => {
            alive.current = false;
            clearTimeout(timer);
            sub.remove();
            player.pause();
        };
    }, [player, paused]);
    return <VideoView player={player} nativeControls={false} contentFit={fit} style={StyleSheet.absoluteFill}
        onFirstFrameRender={() => {
            if (!alive.current || !waiting.current) return;
            waiting.current = false;
            cancelWait.current();
            onFrame();
        }} />;
}
