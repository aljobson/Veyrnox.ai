import { Pressable, View } from 'react-native';
import { ds } from '../../theme';
import type { MenuIcon } from '../../lib/menuIcons';
import { Icon } from './Icon';
import { Text } from './Text';
import { themedStyles, useThemedStyles } from './AppearanceContext';
import { usePressStyle } from './usePressStyle';

export type ToolGridItem = { key: string; label: string; short?: string; icon: MenuIcon; onPress: () => void; disabled?: boolean; testID?: string };

// Editor-style tool tiles, four to a row: a plain icon over a short name. VoiceOver reads the full label.
export function ToolGrid({ items }: { items: readonly ToolGridItem[] }) {
    const s = useThemedStyles(sheets);
    const pressStyle = usePressStyle('row');
    return <View style={s.grid}>{items.map(item => <View key={item.key} style={s.cell}>
        <Pressable accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ disabled: !!item.disabled }}
            disabled={item.disabled} testID={item.testID} onPress={item.onPress}
            style={({ pressed }) => [s.tool, item.disabled && s.disabled, pressed && pressStyle]}>
            <Icon name={item.icon} size={22} tone="primary" />
            <Text variant="caption" tone="secondary" numberOfLines={2} style={s.label}>{item.short ?? item.label}</Text>
        </Pressable>
    </View>)}</View>;
}
const sheets = themedStyles((p) => ({
    // Four equal columns; the cells' padding makes the gaps so a short last row keeps the same tile size.
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -ds.space.xs },
    cell: { width: '25%', padding: ds.space.xs },
    tool: { flex: 1, minHeight: 68, alignItems: 'center', justifyContent: 'center', gap: ds.space.xs, paddingVertical: ds.space.sm, paddingHorizontal: ds.space.xs, borderRadius: ds.radius.md, backgroundColor: p.surface },
    label: { textAlign: 'center' },
    disabled: { opacity: 0.45 },
}));
