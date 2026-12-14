import { StyleSheet, View } from 'react-native';
import { Button, Text } from '../ui';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { studioColors as colors } from '../../theme';

/** Title and X of an editor sheet. Put it above the ScrollView, so both stay on screen while the content moves. */
export function EditorSheetHeader({ title, closeLabel, closeDisabled = false, onClose }: { title: string; closeLabel: string; closeDisabled?: boolean; onClose(): void }) {
    const insets = useOptionalSafeAreaInsets();
    return <View style={[styles.header, { paddingLeft: insets.left + 24, paddingRight: insets.right + 12 }]}>
        <Text accessibilityRole="header" variant="title2" style={styles.title}>{title}</Text>
        <Button icon="close" iconOnly label={closeLabel} variant="tertiary" size="md" disabled={closeDisabled} onPress={onClose} style={styles.close} />
    </View>;
}
const styles = StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    title: { flex: 1, color: colors.text },
    close: { width: 44, height: 44, paddingHorizontal: 0 },
});
