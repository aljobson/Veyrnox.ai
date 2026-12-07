import { Pressable, StyleSheet, View, type AccessibilityRole, type StyleProp, type ViewStyle } from 'react-native';
import type { MenuIcon } from '../../lib/menuIcons';
import { rawText } from '../../lib/i18n/translate';
import { ds, featureHue, type CardInk } from '../../theme';
import { Icon } from './Icon';
import { Text } from './Text';
import { themedStyles, useAppearance, useThemedStyles } from './AppearanceContext';
import { usePressStyle } from './usePressStyle';

export type VividCardLayout = 'tile' | 'wide' | 'row' | 'compact' | 'mini';

// A navigation card: a neutral surface with a hairline edge and a monochrome icon. `hue` is a feature's one colour
// (iris, sky or rose) and only ever inks the icon, never the card.

export function VividCard({
    hue,
    icon,
    title,
    detail,
    eyebrow,
    layout = 'tile',
    selected,
    showChevron = false,
    onPress,
    accessibilityLabel,
    accessibilityHint,
    accessibilityRole,
    style,
}: {
    readonly hue?: CardInk;
    readonly icon: MenuIcon;
    readonly title: string;
    readonly detail?: string;
    readonly eyebrow?: string;
    readonly layout?: VividCardLayout;
    readonly selected?: boolean;
    readonly showChevron?: boolean;
    readonly onPress?: () => void;
    readonly accessibilityLabel?: string;
    readonly accessibilityHint?: string;
    readonly accessibilityRole?: AccessibilityRole;
    readonly style?: StyleProp<ViewStyle>;
}) {
    const { scheme } = useAppearance();
    const themed = useThemedStyles(sheets);
    const ink = hue ? featureHue(hue, scheme).ink : undefined;
    const isSelected = selected ?? false;
    const pressStyle = usePressStyle(layout === 'row' ? 'row' : 'card');
    const label = rawText(accessibilityLabel ?? [eyebrow, title, detail].filter(Boolean).join('. '));
    const row = layout === 'row' || layout === 'compact';
    const compact = layout === 'compact';
    // Icon over a centred label, for three short destinations side by side.
    const mini = layout === 'mini';
    const role = accessibilityRole ?? 'button';
    const content = (
        <>
            <View style={[styles.icon, themed.iconSurface, row ? styles.iconRow : styles.iconTile, compact && styles.iconCompact, mini && styles.iconMini]}>
                <Icon name={icon} size={compact || mini ? 24 : row ? 28 : 40} tint={ink ?? themed.title.color} />
            </View>
            <View style={[styles.copy, row && styles.copyRow, mini && styles.copyMini]}>
                {eyebrow ? <Text variant="caption" tone="secondary" style={styles.eyebrow}>{eyebrow}</Text> : null}
                <Text variant={mini ? 'footnote' : row ? 'bodyStrong' : 'title3'} tone="primary" numberOfLines={mini ? 2 : undefined} style={mini && styles.titleMini}>{title}</Text>
                {detail ? <Text variant="footnote" tone="secondary" numberOfLines={row ? 2 : 4}>{detail}</Text> : null}
            </View>
            {showChevron ? <Icon name="caretRight" size={20} /> : null}
            {isSelected ? <View style={[styles.selected, themed.selectedBadge]}><Icon name="check" size={16} tint={themed.selectedBadge.borderColor} /></View> : null}
        </>
    );
    const container = [styles.card, themed.card, styles[layout], isSelected && themed.selected, style];
    if (onPress) return (
        <Pressable
            accessibilityRole={role}
            accessibilityLabel={label}
            accessibilityHint={rawText(accessibilityHint)}
            accessibilityState={{ ...(selected === undefined ? {} : { selected: isSelected }), ...(role === 'radio' ? { checked: isSelected } : {}) }}
            onPress={onPress}
            style={({ pressed }) => [container, pressed && pressStyle]}
        >
            {content}
        </Pressable>
    );
    return <View accessible accessibilityRole={accessibilityRole} accessibilityLabel={label} style={container}>{content}</View>;
}

const styles = StyleSheet.create({
    card: {
        borderWidth: StyleSheet.hairlineWidth,
        borderRadius: ds.radius.lg,
        overflow: 'hidden',
    },
    tile: {
        minHeight: 150,
        padding: ds.space.lg,
        justifyContent: 'flex-end',
    },
    wide: {
        minHeight: 126,
        padding: ds.space.lg,
        justifyContent: 'flex-end',
    },
    row: {
        minHeight: 86,
        paddingHorizontal: ds.space.lg,
        paddingVertical: ds.space.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ds.space.md,
    },
    compact: {
        minHeight: 64,
        paddingHorizontal: ds.space.md,
        paddingVertical: ds.space.sm,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ds.space.md,
    },
    mini: {
        flex: 1,
        minHeight: 92,
        paddingHorizontal: ds.space.xs,
        paddingVertical: ds.space.md,
        alignItems: 'center',
        justifyContent: 'center',
        gap: ds.space.sm,
    },
    icon: { alignItems: 'center', justifyContent: 'center' },
    iconTile: {
        position: 'absolute',
        right: ds.space.lg,
        top: ds.space.lg,
        width: 58,
        height: 58,
        borderRadius: ds.radius.lg,
    },
    iconRow: { width: 50, height: 50, borderRadius: ds.radius.md },
    iconCompact: { width: 40, height: 40, borderRadius: ds.radius.sm },
    iconMini: { position: 'relative', right: 0, top: 0, width: 40, height: 40, borderRadius: ds.radius.sm },
    copyMini: { paddingTop: 0, alignSelf: 'stretch' },
    titleMini: { textAlign: 'center', fontWeight: '600' },
    copy: { gap: ds.space.xs, paddingTop: ds.space.xxxl },
    copyRow: { flex: 1, paddingTop: 0 },
    eyebrow: { fontWeight: '600' },
    selected: {
        position: 'absolute',
        top: ds.space.sm,
        left: ds.space.sm,
        width: 24,
        height: 24,
        borderRadius: ds.radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
const sheets = themedStyles((p) => ({
    card: { backgroundColor: p.bgElevated1, borderColor: p.borderSubtle },
    selected: { borderWidth: 2, borderColor: p.accent },
    iconSurface: { backgroundColor: p.surface },
    title: { color: p.textPrimary },
    selectedBadge: { backgroundColor: p.accent, borderColor: p.onAccent },
}));
