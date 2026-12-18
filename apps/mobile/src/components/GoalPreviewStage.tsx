import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, AccessibilityInfo, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { config } from '../lib/config';
import { useExampleCatalog } from '../lib/useExampleCatalog';
import { type CatalogModel } from '../lib/media';
import { plural, t } from '../lib/i18n';
import { useReducedMotionResolved } from './ui/useReducedMotion';
import { OfferButton } from './paywall/OfferButton';
import { Text } from './ui';

// Owner approved Ellis on 17 December 2026. The other showcase clips remain available outside first run.
export function GoalPreviewStage({ firstRun = false, models, presented = true }: { presented?: boolean; firstRun?: boolean; models?: CatalogModel[] }) {
    const catalog = useExampleCatalog(firstRun);
    const parts = ['nano-banana-pro-edit', 'kling-3.0-i2v'].map(id => (models ?? catalog).find(m => !m.gated && m.id === id)?.credits ?? 0);
    const total = parts.every(n => Number.isSafeInteger(n) && n > 0) ? parts[0] + parts[1] : null;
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
    const fail = useCallback(() => {
        setFailed(true);
        setFailures(n => n + 1);
        setShown(false);
    }, []);
    useEffect(() => { setManual(null); }, [reduced, reader]);
    useEffect(() => { if (!active) { setManual(null); setShown(false); } }, [active]);
    const { height, width, fontScale } = useWindowDimensions();
    const beside = !firstRun && fontScale < 1.6;
    const frame = beside ? { width: Math.min(width * .46, Math.min(128, Math.max(88, height - 692)) * 1928 / 1072) } : { width: '100%' as const };
    return <View testID="goal-preview-stage" style={{ gap: 10, flexDirection: beside ? 'row' : 'column', alignItems: 'center' }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ aspectRatio: 1928 / 1072, ...frame, borderRadius: 16, overflow: 'hidden' }}>
            {playing ? <Clip onFrame={() => setShown(true)} onFailure={fail} /> : null}
            {!playing || !shown ? <Image source={require('../../assets/first-run/ellis-dance.jpg')} contentFit="contain" style={StyleSheet.absoluteFill} /> : null}
        </View>
        <View style={{ gap: 6, flexShrink: 1 }}>
        <Text maxFontSizeMultiplier={0} accessible accessibilityRole="image" accessibilityLabel={[t('paywallOffer.example'), total ? plural('library.cost', total) : '', t('paywallOffer.scene')].filter(Boolean).join('. ')} variant="caption"  style={firstRun ? undefined : { color: 'white' }}>{t('paywallOffer.example')}{total ? ' · ' + plural('library.cost', total) : ''}</Text>
        {firstRun ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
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

// Mounting owns the native source. Expo releases the player on unmount, including timeout and background.
function Clip({ onFrame, onFailure }: { onFrame: () => void; onFailure: () => void }) {
    const player = useVideoPlayer(config.apiBase + '/examples/ellis-dance-trio.mp4', p => {
        p.muted = true;
        p.loop = true;
    });
    const cancelWait = useRef<() => void>(() => {});
    const waiting = useRef(true);
    const alive = useRef(true);
    useLayoutEffect(() => {
        alive.current = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const stop = () => {
            if (!alive.current) return;
            alive.current = false;
            onFailure();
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
    }, [player, onFailure]);
    return <VideoView player={player} nativeControls={false} contentFit="contain" style={StyleSheet.absoluteFill}
        onFirstFrameRender={() => {
            if (!alive.current || !waiting.current) return;
            waiting.current = false;
            cancelWait.current();
            onFrame();
        }} />;
}
