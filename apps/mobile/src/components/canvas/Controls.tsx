import { Image, Pressable, Text, StyleSheet } from 'react-native';
import { MENU_ICONS, type MenuIcon } from '../../lib/menuIcons';

export const mint = '#8FEACF';
export const ui = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    text: { fontSize: 14, color: '#F7F8FA', fontWeight: '600' },
    hint: { fontSize: 13, color: '#B6BBC5', lineHeight: 19 },
    title: { fontSize: 19, fontWeight: '700', color: '#F7F8FA' },
    input: { backgroundColor: '#202227', borderRadius: 12, color: 'white', padding: 14, minHeight: 48, fontSize: 16 },
    bar: { backgroundColor: '#111216', padding: 6, borderRadius: 24, flexDirection: 'row', alignItems: 'center', gap: 2 },
});
export function Key({
    label,
    icon,
    onPress,
    primary,
    selected,
    disabled,
    compact,
}: {
    label: string;
    icon?: MenuIcon;
    onPress: () => void;
    primary?: boolean;
    selected?: boolean;
    disabled?: boolean;
    compact?: boolean;
}) {
    const ink = primary ? '#111216' : selected ? mint : '#F7F8FA';
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !!disabled, selected: !!selected }}
            disabled={disabled}
            onPress={onPress}
            style={({ pressed }) => [
                ui.row,
                {
                    paddingHorizontal: compact ? 6 : 13,
                    minWidth: 44,
                    minHeight: 44,
                    borderRadius: 22,
                    justifyContent: 'center',
                    opacity: disabled ? 0.48 : pressed ? 0.68 : 1,
                    backgroundColor: primary ? 'white' : selected ? '#21443B' : '#202227',
                },
            ]}
        >
            {icon && <Image source={MENU_ICONS[icon]} style={{ width: 21, height: 21, tintColor: ink }} />}
            {!compact && <Text style={[ui.text, { color: ink }]}>{label}</Text>}
        </Pressable>
    );
}
