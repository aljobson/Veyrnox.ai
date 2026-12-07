import { View } from 'react-native';
import { Image } from 'expo-image';
import { Icon, themedStyles, useThemedStyles } from '../ui';

/** A song's picture: its cover art, or a flat neutral tile with one waveform mark. Nothing moves and no song gets its own colour. */
export function SongCover({ uri }: { uri?: string | null }) {
    const styles = useThemedStyles(sheets);
    return <View testID="song-cover" style={styles.cover} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
        {uri ? <Image source={{ uri }} cachePolicy="memory" contentFit="cover" style={styles.fill} /> : <Icon name="waveform" size={28} tint={styles.mark.color} />}
    </View>;
}

/** A video with no picture yet: a clapperboard, so audio and video differ at a glance. */
export function VideoCover() {
    const styles = useThemedStyles(sheets);
    return <View testID="video-cover" style={styles.cover} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Icon name="slate" size={36} /></View>;
}

const sheets = themedStyles(p => ({
    cover: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: p.surface },
    fill: { width: '100%', height: '100%' },
    mark: { color: p.textTertiary },
}));
