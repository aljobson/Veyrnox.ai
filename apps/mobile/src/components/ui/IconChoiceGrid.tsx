import { Pressable, View } from 'react-native';
import { ds } from '../../theme';
import type { MenuIcon } from '../../lib/menuIcons';
import { Icon } from './Icon';
import { Text } from './Text';
import { themedStyles, useThemedStyles } from './AppearanceContext';
import { usePressStyle } from './usePressStyle';

export type IconChoice<T extends string | number> = { value: T; label: string; icon?: MenuIcon; disabled?: boolean };

// A single-choice grid of icon tiles, matching the song tool grid: icon over a short name, the chosen tile outlined.
export function IconChoiceGrid<T extends string | number>({ options, value, onChange, disabled = false, accessibilityLabel }: {
    options: readonly IconChoice<T>[]; value: T | undefined; onChange: (next: T) => void; disabled?: boolean; accessibilityLabel: string;
}) {
    const s = useThemedStyles(sheets);
    const pressStyle = usePressStyle('row');
    return <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={[s.grid, disabled && s.disabled]}>
        {options.map((option) => {
            const selected = value === option.value;
            const off = disabled || option.disabled === true;
            return <View key={String(option.value)} style={s.cell}>
                <Pressable accessibilityRole="radio" accessibilityLabel={option.label}
                    accessibilityState={{ selected, checked: selected, disabled: off }} disabled={off}
                    onPress={() => { if (!off) onChange(option.value); }}
                    style={({ pressed }) => [s.tile, selected && s.selected, off && !disabled && s.disabled, pressed && pressStyle]}>
                    {selected ? <View pointerEvents="none" style={s.outline} /> : null}
                    {option.icon ? <Icon name={option.icon} size={22} tone={selected ? 'primary' : 'secondary'} /> : null}
                    <Text variant={option.icon ? 'caption' : 'callout'} tone={selected ? 'primary' : 'secondary'} numberOfLines={2}
                        style={[s.label, selected && s.bold]}>{option.label}</Text>
                </Pressable>
            </View>;
        })}
    </View>;
}
const sheets = themedStyles((p) => ({
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -ds.space.xs },
    cell: { width: '25%', padding: ds.space.xs },
    tile: { flex: 1, minHeight: 68, alignItems: 'center', justifyContent: 'center', gap: ds.space.xs, paddingVertical: ds.space.sm, paddingHorizontal: ds.space.xs, borderRadius: ds.radius.md, backgroundColor: p.surface },
    selected: { backgroundColor: p.bgElevated2 },
    outline: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: ds.radius.md, borderWidth: 2, borderColor: p.textPrimary },
    label: { textAlign: 'center' },
    bold: { fontWeight: '700' },
    disabled: { opacity: 0.45 },
}));
