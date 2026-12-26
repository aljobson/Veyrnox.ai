import { Pressable, useWindowDimensions, View } from 'react-native';
import { rawText } from '../../lib/i18n';
import { ds } from '../../theme';
import { SongCover } from '../library/MediaTape';
import { Text, themedStyles, useThemedStyles } from '../ui';

const TILE = 128;

// A mood as a picture: one of its covers with the name on it.
export function MoodTile({ label, uri, seed, selected, onPress }: {
    readonly label: string; readonly uri?: string; readonly seed: string; readonly selected: boolean; onPress(): void;
}) {
    const s = useThemedStyles(sheets);
    const { fontScale } = useWindowDimensions();
    const size = Math.round(TILE * Math.min(1.5, Math.max(1, fontScale)));
    return <Pressable accessibilityRole="tab" accessibilityLabel={rawText(label)} accessibilityState={{ selected }} onPress={onPress}
        style={[s.tile, { width: size, height: size }, selected && s.selected]}>
        <SongCover uri={uri} seed={seed} />
        <View style={s.name}><Text variant="bodyStrong" numberOfLines={2} style={s.words}>{label}</Text></View>
    </Pressable>;
}

const sheets = themedStyles(p => ({
    tile: { borderRadius: ds.radius.md, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent' },
    selected: { borderColor: p.accent },
    name: { position: 'absolute', start: 0, end: 0, bottom: 0, padding: ds.space.sm, backgroundColor: p.mediaShade },
    words: { color: p.onMedia },
}));
