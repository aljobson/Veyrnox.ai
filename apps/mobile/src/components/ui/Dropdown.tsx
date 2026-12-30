import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { MIN_TARGET } from '../../lib/a11y';
import { playSelection } from '../../lib/haptics';
import { rawText } from '../../lib/i18n/translate';
import { ds } from '../../theme';
import { themedStyles, useThemedStyles } from './AppearanceContext';
import { Icon } from './Icon';
import { MotionPressable } from './MotionPressable';
import { Text } from './Text';

export type DropdownOption = { value: string; label: string; flag?: string | null };
// The half row at the bottom shows there is more to scroll to.
const VISIBLE_ROWS = 5.5, ROWS_ABOVE_CHOSEN = 2;

/** One row that shows the current choice and opens the full list under it. For lists too long to show as chips. */
export function Dropdown({ label, value, options, onChange, disabled = false, testID }: {
    label: string; value: string; options: readonly DropdownOption[]; onChange(value: string): void; disabled?: boolean; testID?: string;
}) {
    const s = useThemedStyles(sheets);
    const [opened, setOpened] = useState(false);
    // Closed for good when it is disabled, so it does not reopen by itself afterwards.
    if (disabled && opened) setOpened(false);
    const open = opened && !disabled;
    const chosen = options.findIndex(option => option.value === value);
    const current = options[chosen];
    const pick = (next: string) => {
        setOpened(false);
        if (next === value) return;
        void playSelection();
        onChange(next);
    };
    return <View style={s.field}>
        <Text variant="caption" tone="secondary">{label}</Text>
        <MotionPressable testID={testID} disabled={disabled} accessibilityRole="button" accessibilityLabel={rawText(current ? `${label} · ${current.label}` : label)}
            accessibilityState={{ expanded: open, disabled }} onPress={() => setOpened(!open)} style={[s.button, disabled && s.disabled]}>
            <OptionText option={current} />
            <View style={open ? s.caretOpen : undefined}><Icon name="caretDown" size={16} /></View>
        </MotionPressable>
        {open ? <ScrollView style={s.menu} nestedScrollEnabled keyboardShouldPersistTaps="handled" accessibilityRole="radiogroup" accessibilityLabel={rawText(label)}
            contentOffset={{ x: 0, y: Math.max(0, chosen - ROWS_ABOVE_CHOSEN) * MIN_TARGET }}>
            {options.map(option => <MotionPressable key={option.value} accessibilityRole="radio" accessibilityLabel={rawText(option.label)}
                accessibilityState={{ checked: option.value === value }} onPress={() => pick(option.value)} style={s.row}>
                <OptionText option={option} chosen={option.value === value} />
                {option.value === value ? <Icon name="check" size={20} tone="accent" /> : null}
            </MotionPressable>)}
        </ScrollView> : null}
    </View>;
}

function OptionText({ option, chosen = false }: { option?: DropdownOption; chosen?: boolean }) {
    const s = useThemedStyles(sheets);
    return <View style={s.option}>
        {option?.flag ? <Text variant="callout" accessible={false} accessibilityElementsHidden importantForAccessibility="no">{option.flag}</Text> : null}
        <Text variant="callout" tone={chosen ? 'accent' : 'primary'} style={s.optionLabel}>{option?.label ?? ''}</Text>
    </View>;
}

const sheets = themedStyles(p => ({
    field: { gap: ds.space.xs },
    button: { minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.sm, paddingHorizontal: ds.space.md, borderRadius: 10, borderWidth: 1, borderColor: p.borderStrong, backgroundColor: p.bgElevated1 },
    disabled: { opacity: 0.4 },
    caretOpen: { transform: [{ rotate: '180deg' }] },
    menu: { flexGrow: 0, maxHeight: MIN_TARGET * VISIBLE_ROWS, borderRadius: 10, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated2 },
    row: { minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.sm, paddingHorizontal: ds.space.md },
    option: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    optionLabel: { flexShrink: 1 },
}));
