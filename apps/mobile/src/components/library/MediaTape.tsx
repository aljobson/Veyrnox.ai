import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { VIVID_HUES, vividHue } from '../../theme';
import { Icon, Text, themedStyles, useAppearance, useThemedStyles } from '../ui';

function coverHash(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

const BAR_HEIGHTS = [0.28, 0.56, 0.84, 0.44, 0.72, 0.36, 0.62] as const;

/** A song's picture: its cover art when uploaded, or rich deterministic album artwork (never a bare grey icon box). */
export function SongCover({ uri, seed, title }: { uri?: string | null; seed?: string | null; title?: string | null }) {
    const styles = useThemedStyles(sheets);
    const { scheme } = useAppearance();
    const [failedUri, setFailedUri] = useState<string | null>(null);
    useEffect(() => {
        setFailedUri(null);
    }, [uri]);
    const showImage = Boolean(uri) && failedUri !== uri;
    const key = (seed || title || 'veyrnox-audio').trim();
    const hash = coverHash(key);
    const hue = VIVID_HUES[hash % VIVID_HUES.length];
    const tone = vividHue(hue, scheme);
    const initial = (title?.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? '').toUpperCase();
    return <View testID="song-cover" style={[styles.cover, !showImage && { backgroundColor: tone.fill }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
        {showImage ? <Image source={{ uri: uri! }} cachePolicy="memory" contentFit="cover" style={styles.fill} onError={() => setFailedUri(uri ?? null)} /> : <>
            <View testID="song-cover-artwork" style={styles.artLayer}>
                <View style={[styles.glowLarge, { backgroundColor: tone.glow }]} />
                <View style={[styles.glowSmall, { backgroundColor: tone.iconSurface }]} />
                <View style={[styles.vinylRing, { borderColor: tone.iconSurface }]}>
                    <View style={styles.bars}>
                        {BAR_HEIGHTS.map((base, idx) => {
                            const shift = ((hash >> (idx * 3)) & 3) * 0.08;
                            const pct = Math.min(0.92, Math.max(0.22, base + shift - 0.12));
                            return <View key={idx} style={[styles.bar, { height: `${Math.round(pct * 100)}%`, backgroundColor: tone.foreground }]} />;
                        })}
                    </View>
                </View>
                {initial ? <View style={[styles.monogram, { backgroundColor: tone.iconSurface }]}><Text variant="caption" style={[styles.monogramText, { color: tone.foreground }]}>{initial}</Text></View> : null}
            </View>
        </>}
    </View>;
}

/** A video with no picture yet: a clapperboard, so audio and video differ at a glance. */
export function VideoCover() {
    const styles = useThemedStyles(sheets);
    return <View testID="video-cover" style={styles.cover} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Icon name="slate" size={36} /></View>;
}

const sheets = themedStyles(p => ({
    cover: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: p.surface, overflow: 'hidden' },
    fill: { width: '100%', height: '100%' },
    artLayer: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
    glowLarge: { position: 'absolute', width: '92%', height: '92%', borderRadius: 999, top: '-28%', end: '-24%', opacity: 0.45 },
    glowSmall: { position: 'absolute', width: '68%', height: '68%', borderRadius: 999, bottom: '-24%', start: '-20%', opacity: 0.5 },
    vinylRing: { width: '62%', height: '62%', maxWidth: 84, maxHeight: 84, borderRadius: 999, borderWidth: 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: '14%', paddingVertical: '22%' },
    bars: { width: '100%', height: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 2 },
    bar: { flex: 1, borderRadius: 999, opacity: 0.92 },
    monogram: { position: 'absolute', top: 6, start: 6, minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    monogramText: { fontWeight: '700', fontSize: 10 },
}));
