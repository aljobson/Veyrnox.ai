import { ds } from '../../theme';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';
import type { MenuIcon } from '../../lib/menuIcons';
import { MIN_TARGET } from '../../lib/a11y';
import { rawText, t } from '../../lib/i18n';
import { playSelection } from '../../lib/haptics';

export function ComposerIconButton({ icon, label, onPress }: { icon: MenuIcon; label: string; onPress: () => void }) {
    const s = useThemedStyles(sheets);
    return <Pressable accessibilityRole="button" accessibilityLabel={rawText(label)} onPress={() => { void playSelection(); onPress(); }} style={s.icon}>
        <Icon name={icon} size={22} />
    </Pressable>;
}
export function OptionChipRow({ children }: { children: ReactNode }) {
    const s = useThemedStyles(sheets);
    // Wraps onto a second line instead of scrolling sideways, so no chip is ever hidden past the screen edge.
    return <View testID="create-option-chips" style={s.row}>{children}</View>;
}
export function OptionChip({ icon, setting, value, onPress, disabled, selected }: {
    icon: MenuIcon; setting: string; value?: string; onPress?: () => void; disabled?: boolean; selected?: boolean;
}) {
    const s = useThemedStyles(sheets);
    const content = <><Icon name={icon} size={22} tone={selected ? 'accent' : 'secondary'} /><Text variant="footnote" tone={selected ? 'accent' : 'secondary'} numberOfLines={1} style={s.label}>{value ?? setting}</Text></>;
    const label = rawText(value === undefined ? setting : `${setting}: ${value}`);
    if (!onPress) return <View accessibilityLabel={label} style={s.chip}>{content}</View>;
    return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={t('create.composer.opensOptions')}
        accessibilityState={{ disabled: !!disabled, selected: !!selected }} disabled={disabled} onPress={() => { void playSelection(); onPress(); }}
        style={[s.chip, selected && s.selected, disabled && s.disabled]}>{content}</Pressable>;
}
const sheets = themedStyles(p => ({
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm, alignItems: 'center' },
    chip: { minHeight: MIN_TARGET, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, paddingHorizontal: ds.space.md, borderRadius: ds.radius.sm, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    label: { flexShrink: 1 }, selected: { borderColor: p.accent }, disabled: { opacity: 0.5 },
    icon: { minWidth: MIN_TARGET, minHeight: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
}));
