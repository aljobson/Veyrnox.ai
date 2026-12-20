import { ds } from '../../theme';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';
import type { MenuIcon } from '../../lib/menuIcons';
import { rawText, t } from '../../lib/i18n';
import { playSelection } from '../../lib/haptics';
import { CREATE_LOOK } from './createLook';
const MIN_TARGET = 48;

export function ComposerIconButton({ icon, label, disabled = false, onPress }: { icon: MenuIcon; label: string; disabled?: boolean; onPress: () => void }) {
    const s = useThemedStyles(sheets);
    return <Pressable accessibilityRole="button" accessibilityLabel={rawText(label)} accessibilityState={{ disabled }} disabled={disabled}
        onPress={() => { void playSelection(); onPress(); }} style={[s.icon, disabled && s.disabled]}>
        <Icon name={icon} size={CREATE_LOOK.icon} />
    </Pressable>;
}
export function OptionChipRow({ children }: { children: ReactNode }) {
    const s = useThemedStyles(sheets);
    // Wraps onto a second line instead of scrolling sideways, so no chip is ever hidden past the screen edge.
    return <View testID="create-option-chips" style={s.row}>{children}</View>;
}
/** `spoken` is the full value for a screen reader when the chip itself shows a short one ("180s"). `arrow={false}` is for Music Video, whose website chips have no arrow. A chip that opens nothing never has one. */
export function OptionChip({ icon, setting, value, spoken = value, onPress, disabled, disabledHint, selected, arrow = true }: {
    icon: MenuIcon; setting: string; value?: string; spoken?: string; onPress?: () => void; disabled?: boolean; disabledHint?: string; selected?: boolean; arrow?: boolean;
}) {
    const s = useThemedStyles(sheets);
    const content = <><Icon name={icon} size={CREATE_LOOK.icon} tone={selected ? 'accent' : 'secondary'} /><Text variant="caption" tone={selected ? 'accent' : 'primary'} numberOfLines={1} style={s.label}>{value ?? setting}</Text>
        {onPress && !disabled && arrow ? <Icon name="caretDown" size={16} tone={selected ? 'accent' : 'secondary'} /> : null}</>;
    const label = rawText(spoken === undefined ? setting : `${setting}: ${spoken}`);
    if (!onPress) return <View accessible accessibilityLabel={label} style={s.chip}>{content}</View>;
    return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={disabled ? disabledHint : t('create.composer.opensOptions')}
        accessibilityState={{ disabled: !!disabled, selected: !!selected }} disabled={disabled} onPress={() => { void playSelection(); onPress(); }}
        style={[s.chip, selected && s.selected, disabled && s.disabled]}>{content}</Pressable>;
}
/** A chip that changes one thing at once and opens nothing. It shows what is on now; `setting` is what on means. */
export function ToggleChip({ icon, setting, value, on, onChange, disabled }: {
    icon: MenuIcon; setting: string; value: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean;
}) {
    const s = useThemedStyles(sheets);
    return <Pressable accessibilityRole="switch" accessibilityLabel={rawText(setting)} accessibilityState={{ checked: on, disabled: !!disabled }}
        disabled={disabled} onPress={() => { void playSelection(); onChange(!on); }} style={[s.chip, disabled && s.disabled]}>
        <Icon name={icon} size={CREATE_LOOK.icon} tone="secondary" /><Text variant="caption" numberOfLines={1} style={s.label}>{value}</Text>
    </Pressable>;
}
const sheets = themedStyles(p => ({
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm, alignItems: 'center' },
    chip: { minHeight: MIN_TARGET, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, paddingHorizontal: ds.space.md, borderRadius: CREATE_LOOK.pill, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    label: { flexShrink: 1 }, selected: { borderColor: p.accent }, disabled: { opacity: CREATE_LOOK.disabledOpacity },
    icon: { minWidth: MIN_TARGET, minHeight: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
}));
