import { View } from 'react-native';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
export function GeneratedChip() {
    const styles = useThemedStyles(sheets);
    return <View style={styles.chip} accessibilityLabel={t('libraryCreate.generated')}><Text variant="caption" style={styles.words}>{t('libraryCreate.generated')}</Text></View>;
}
// It sits on a picture, so it is the same dark pill in both themes.
const sheets = themedStyles(p => ({
    chip: { position: 'absolute', top: ds.space.xs, end: ds.space.xs, borderRadius: ds.radius.pill, paddingVertical: ds.space.xxs, paddingHorizontal: ds.space.sm, backgroundColor: p.mediaShade },
    words: { color: p.onMedia },
}));
