import { Pressable, StyleSheet, Text, View } from 'react-native';
import { HEADER_MAX_FONT_SCALE, touchTarget } from '../../lib/a11y';
import { t } from '../../lib/i18n';
import { studioColors as colors, ds, fonts } from '../../theme';
import { Icon } from '../ui/Icon';
import { Text as StatusText } from '../ui/Text';

function CloseCircle() {
    return <View style={styles.circle}><Icon name="close" size={16} tint={colors.body} /></View>;
}

/** Name and close button of an open tool panel, in one row that stays put while the panel scrolls. */
export function EditorPanelHeader({ title, onClose }: { title: string; onClose(): void }) {
    return <View style={styles.header}>
        <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.title}>{title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('editorSimple.closePanel')} onPress={onClose} style={({ pressed }) => [touchTarget, styles.close, pressed && styles.pressed]}><CloseCircle /></Pressable>
    </View>;
}

/** Says what went wrong, or as a note what the Editor did, until the person closes it or picks another tool. */
export function EditorProblemBar({ message, note = false, onClose }: { message: string; note?: boolean; onClose(): void }) {
    return <View style={styles.problem}>
        <StatusText variant="inherit" accessibilityRole={note ? undefined : 'alert'} accessibilityLiveRegion="assertive"
            style={[styles.problemText, note && styles.noteText]}>{message}</StatusText>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={onClose} style={({ pressed }) => [touchTarget, styles.close, pressed && styles.pressed]}><CloseCircle /></Pressable>
    </View>;
}

const styles = StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.md, paddingStart: ds.space.lg, paddingEnd: ds.space.xs, paddingTop: ds.space.xs, backgroundColor: colors.surface },
    title: { flex: 1, color: colors.text, fontFamily: fonts.display, fontSize: 20 },
    close: { alignItems: 'center', justifyContent: 'center' },
    circle: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: ds.radius.pill, backgroundColor: colors.raised },
    pressed: { opacity: 0.62 },
    problem: { flexDirection: 'row', alignItems: 'center', gap: ds.space.xs, marginHorizontal: ds.space.md, marginBottom: ds.space.xs, paddingStart: ds.space.md, borderRadius: ds.radius.md, backgroundColor: colors.surface },
    problemText: { flex: 1, color: colors.danger, fontSize: 13, lineHeight: 18, paddingVertical: ds.space.sm },
    noteText: { color: colors.text },
});
