import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
import type { NativePicture } from '../../lib/editorLiveLook';
import { t } from '../../lib/i18n';
import { studioColors as colors } from '../../theme';
import { Icon } from '../ui/Icon';
import { CONTROL_FILL } from './fullEditorStyles';

export const FILTER_CARD_WIDTH = 104;
const HEIGHT = 78, TOUCH = 44;

/** One filter on the person's own picture, with a heart to keep it among the favourites. */
export function EditorFilterCard({ name, picture, colour, selected, favourite, onPress, onFavourite }: {
    name: string; picture?: NativePicture | VideoThumbnail | { uri: string }; colour?: string; selected: boolean; favourite?: boolean; onPress(): void; onFavourite?(): void;
}) {
    return <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.filterLabel', { name })} accessibilityState={{ selected }} onPress={onPress}
            style={({ pressed }) => [styles.press, pressed && styles.pressed]}>
            <View style={[styles.picture, { backgroundColor: colour ?? CONTROL_FILL }, selected && styles.selected]}>
                {picture ? <Image testID="filter-picture" source={picture} cachePolicy="memory" contentFit="cover" style={StyleSheet.absoluteFill} /> : null}
            </View>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[styles.name, selected && styles.nameSelected]}>{name}</Text>
        </Pressable>
        {onFavourite ? <Pressable accessibilityRole="button" accessibilityLabel={t('library.favouriteLabel', { name })} accessibilityState={{ selected: !!favourite }} onPress={onFavourite} style={styles.heart}>
            <View style={[styles.badge, favourite && styles.badgeOn]}><Icon name="heart" size={16} tint={favourite ? colors.accentInk : '#ffffff'} /></View>
        </Pressable> : null}
    </View>;
}

const styles = StyleSheet.create({
    card: { width: FILTER_CARD_WIDTH }, press: { gap: 6 }, pressed: { opacity: .7 },
    picture: { height: HEIGHT, overflow: 'hidden', borderRadius: 12, borderWidth: 2, borderColor: 'transparent' }, selected: { borderColor: colors.accent },
    name: { color: colors.body, fontSize: 13, fontWeight: '600', textAlign: 'center' }, nameSelected: { color: colors.accent },
    heart: { position: 'absolute', top: 0, start: 0, width: TOUCH, height: TOUCH, padding: 6 },
    badge: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: 'rgba(0,0,0,.55)' },
    badgeOn: { backgroundColor: colors.accent },
});
