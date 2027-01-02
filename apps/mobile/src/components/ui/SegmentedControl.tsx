import { rawText } from '../../lib/i18n/translate';
import { ControlLabelContext } from './ControlLabelContext';
import { getLocale } from '../../lib/i18n';
import { View, type ViewProps } from 'react-native';
import { ds } from '../../theme';
import { CREATE_LOOK } from '../create/createLook';
import { playSelection } from '../../lib/haptics';
import type { MenuIcon } from '../../lib/menuIcons';
import { Icon } from './Icon';
import { FittedLines } from './FittedLines';
import { Text } from './Text';
import { themedStyles, useThemedStyles } from './AppearanceContext';
import { MotionPressable } from './MotionPressable';
export function SegmentedControl<T extends string>({ options, value, onChange, disabled = false, look, fit = false, ...props }: ViewProps & { options: readonly { value: T; label: string; accessibilityLabel?: string; icon?: MenuIcon }[]; value: T; disabled?: boolean; look?: 'create' | 'wrap'; /** Each line of the label shrinks to fit instead of splitting a word. */ fit?: boolean; onChange: (next: T) => void }) {
    const s = useThemedStyles(sheets);
    const translated = getLocale() !== 'en';
    // The website's raised pill: as wide as its words, the icon beside each word, a thin line around the chosen side.
    const create = look === 'create';
    const wrap = look === 'wrap';
    return (
        <ControlLabelContext value>
            <View {...props} style={[s.row, wrap && s.wrapRow, create && s.createRow, disabled && s.disabled, props.style]} accessibilityRole="tablist" accessibilityState={{ ...props.accessibilityState, disabled }}>
                {options.map((option) => (
                    <MotionPressable
                        key={option.value}
                        accessibilityRole="tab"
                        accessibilityLabel={rawText(option.accessibilityLabel ?? option.label)}
                        accessibilityState={{ selected: value === option.value, disabled }}
                        disabled={disabled}
                        onPress={() => { if (!disabled && value !== option.value) { void playSelection(); onChange(option.value); } }}
                        style={[s.item, create ? s.createItem : wrap ? s.wrapItem : s.equalItem, value === option.value && (create ? s.createSelected : s.selected)]}
                    >
                        {value === option.value && !create ? <View pointerEvents="none" style={s.outline} /> : null}
                        {option.icon ? <Icon name={option.icon} size={20} tone={create && value === option.value ? 'primary' : 'secondary'} /> : null}
                        {fit ? <View style={s.fitLabel}>
                            <FittedLines label={option.label} variant="callout" style={value === option.value && { fontWeight: '700' }} tone={value === option.value ? 'primary' : 'secondary'} />
                        </View> : <View style={[s.label, create && s.createLabel]}>
                            {/* Reserve the bold label's size in both states, including wrapped text. */}
                            <Text variant="callout" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.labelMeasure, translated && { textAlign: 'center' }]}>{option.label}</Text>
                            <Text variant="callout" style={[s.labelText, (create || value === option.value) && { fontWeight: '700' }]} tone={value === option.value ? 'primary' : 'secondary'}>
                                {option.label}
                            </Text>
                        </View>}
                    </MotionPressable>
                ))}
            </View>
        </ControlLabelContext>
    );
}
const sheets = themedStyles((p) => ({
    row: { flexDirection: 'row', padding: ds.space.xs, borderRadius: ds.radius.md, backgroundColor: p.surface, gap: ds.space.xs },
    // Equal sides are for the normal look only: on the phone `flex` beats the automatic basis of the create look, and its words would get no room.
    equalItem: { flex: 1 },
    wrapRow: { flexWrap: 'wrap' },
    wrapItem: { flexBasis: 'auto', flexGrow: 1, flexShrink: 0, minWidth: 44, maxWidth: '100%', paddingHorizontal: ds.space.sm },
    item: { gap: ds.space.xs, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: ds.radius.sm },
    outline: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: ds.radius.sm, borderWidth: 2, borderColor: p.textPrimary },
    label: { maxWidth: '100%' },
    fitLabel: { alignSelf: 'stretch', paddingHorizontal: ds.space.xs, paddingVertical: ds.space.sm },
    labelMeasure: { opacity: 0, fontWeight: '700' },
    labelText: { position: 'absolute', top: 0, left: 0, right: 0, textAlign: 'center' },
    selected: { backgroundColor: p.bgElevated2 },
    createRow: { alignSelf: 'flex-start', maxWidth: '100%', borderRadius: CREATE_LOOK.tabRadius, backgroundColor: p.bg },
    // The line is always there and only shows on the chosen side, so a tap never moves the words.
    createItem: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto', flexDirection: 'row', gap: ds.space.sm, paddingHorizontal: ds.space.lg, borderRadius: CREATE_LOOK.tabItemRadius, borderWidth: 1, borderColor: 'transparent' },
    createSelected: { backgroundColor: p.surface, borderColor: p.borderSubtle },
    createLabel: { flexShrink: 1 },
    disabled: { opacity: 0.45 },
}));
