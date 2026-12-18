import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { config } from '../lib/config';
import { fetchAllCatalog, type CatalogModel } from '../lib/media';
import { plural, t } from '../lib/i18n';
import { useReducedMotionResolved } from './ui/useReducedMotion';
import { OfferButton } from './paywall/OfferButton';
import { Text } from './ui';

// Owner approved Ellis on 17 December 2026. The other showcase clips remain available outside first run.
export function GoalPreviewStage({ firstRun = false, models }: { firstRun?: boolean; models?: CatalogModel[] }) {
    const [catalog, setCatalog] = useState<CatalogModel[]>([]);
    useEffect(() => {
        if (!firstRun) return;
        let live = true;
        void fetchAllCatalog({ freshOnly: true }).then(items => { if (live) setCatalog(items); }).catch(() => undefined);
        return () => { live = false; };
    }, [firstRun]);
    const parts = ['nano-banana-pro-edit', 'kling-3.0-i2v'].map(id => (models ?? catalog).find(m => !m.gated && m.id === id)?.credits ?? 0);
    const total = parts.every(n => Number.isSafeInteger(n) && n > 0) ? parts[0] + parts[1] : null;
    const reduced = useReducedMotionResolved();
    const [manual, setManual] = useState<boolean | null>(null);
    const [attempt, retry] = useState(0);
    const [failed, setFailed] = useState(false);
    const [shown, setShown] = useState(false);
    const playing = manual ?? reduced === false;
    const player = useVideoPlayer(config.apiBase + '/examples/ellis-dance-trio.mp4', p => {
        p.muted = true;
        p.loop = true;
    });
    useEffect(() => { setManual(null); }, [reduced]);
    useEffect(() => {
        const sub = player.addListener('statusChange', ({ status }) => setFailed(status === 'error'));
        setFailed(player.status === 'error');
        return () => sub.remove();
    }, [player]);
    useEffect(() => {
        if (playing && !failed) player.play();
        else player.pause();
    }, [playing, player, failed, attempt]);
    const { height, width, fontScale } = useWindowDimensions();
    const beside = !firstRun && fontScale < 1.6;
    const frame = beside ? { width: Math.min(width * .46, Math.min(128, Math.max(88, height - 692)) * 1928 / 1072) } : { width: '100%' as const };
    return <View testID="goal-preview-stage" style={{ gap: 10, flexDirection: beside ? 'row' : 'column', alignItems: 'center' }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ aspectRatio: 1928 / 1072, ...frame, borderRadius: 16, overflow: 'hidden' }}>
            {!failed && (playing || shown) ? <VideoView player={player} nativeControls={false} contentFit="contain" style={StyleSheet.absoluteFill} onFirstFrameRender={() => setShown(true)} /> : null}
            {failed || !shown ? <Image source={require('../../assets/first-run/ellis-dance.jpg')} contentFit="contain" style={StyleSheet.absoluteFill} /> : null}
        </View>
        <View style={{ gap: 6, flexShrink: 1 }}>
        <Text variant="caption" style={firstRun ? undefined : { color: 'white' }}>{t('paywallOffer.example')}{total ? ' · ' + plural('library.cost', total) : ''}</Text>
        {firstRun ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Image source={require('../../assets/first-run/ellis.jpg')} style={{ width: 52, height: 52, borderRadius: 10 }} />
            <Text style={{ flex: 1 }}>{t('paywallOffer.ellis')}</Text>
        </View> : null}
        <OfferButton label={t(failed ? 'recovery.retry' : playing ? 'oddlings.puppet.pause' : 'oddlings.puppet.play')} onPress={() => {
            if (!failed) { setManual(!playing); return; }
            setShown(false);
            void player.replaceAsync(config.apiBase + '/examples/ellis-dance-trio.mp4').then(() => {
                setFailed(false); setManual(true); retry(n => n + 1);
            }).catch(() => setFailed(true));
        }} />
        </View>
    </View>;
}
