import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { MIN_TARGET } from '../../lib/a11y';
import { playSelection } from '../../lib/haptics';
import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { ds } from '../../theme';
import { themedStyles, useThemedStyles } from './AppearanceContext';
import { Icon } from './Icon';
import { modalAnimationType } from './modalMotion';
import { MotionPressable } from './MotionPressable';
import { Text } from './Text';
import { useReducedMotionResolved } from './useReducedMotion';

export type DropdownOption = { value: string; label: string; flag?: string | null };
export type Frame = { x: number; y: number; width: number; height: number };
const GAP = 4, EDGE = 8, BORDERS = 2, ROWS_ABOVE_CHOSEN = 2, ENOUGH_ROWS = 4.5;
const ORIENTATIONS = ['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right'] as const;

/** Puts the list under its row, or above it when only a few choices would fit below. A list that has to scroll ends on half a row, which shows there is more. */
export function menuPlacement(row: Frame, rows: number, window: { height: number; top: number; bottom: number }): { top: number; height: number } {
    const under = row.y + row.height + GAP;
    const below = window.height - window.bottom - EDGE - under, above = row.y - GAP - window.top - EDGE;
    const full = rows * MIN_TARGET + BORDERS;
    const down = below >= Math.min(full, ENOUGH_ROWS * MIN_TARGET) || below >= above;
    const room = Math.max(MIN_TARGET, down ? below : above);
    const height = room >= full ? full : Math.max(1, Math.floor(room / MIN_TARGET - 0.5) + 0.5) * MIN_TARGET;
    return { top: down ? under : row.y - GAP - height, height };
}

/** One row that shows the current choice and opens the full list over the screen. For lists too long to show as chips. */
export function Dropdown({ label, value, options, onChange, disabled = false, testID }: {
    label: string; value: string; options: readonly DropdownOption[]; onChange(value: string): void; disabled?: boolean; testID?: string;
}) {
    const s = useThemedStyles(sheets);
    const row = useRef<ComponentRef<typeof View>>(null);
    const [frame, setFrame] = useState<Frame | null>(null);
    // Closed for good when it is disabled, so it does not reopen by itself afterwards.
    if (disabled && frame) setFrame(null);
    const open = frame !== null && !disabled;
    const current = options.find(option => option.value === value);
    const close = () => setFrame(null);
    const pick = (next: string) => {
        close();
        if (next === value) return;
        void playSelection();
        onChange(next);
    };
    return <View style={s.field}>
        <Text variant="caption" tone="secondary">{label}</Text>
        <View ref={row} collapsable={false}>
            <MotionPressable testID={testID} disabled={disabled} accessibilityRole="button" accessibilityLabel={rawText(current ? `${label} · ${current.label}` : label)}
                accessibilityState={{ expanded: open, disabled }} style={[s.button, disabled && s.disabled]}
                onPress={() => row.current?.measureInWindow((x, y, width, height) => setFrame({ x, y, width, height }))}>
                <OptionText option={current} />
                <View style={open ? s.caretOpen : undefined}><Icon name="caretDown" size={16} /></View>
            </MotionPressable>
        </View>
        {open ? <Menu frame={frame} label={label} value={value} options={options} onPick={pick} onClose={close} /> : null}
    </View>;
}

function Menu({ frame, label, value, options, onPick, onClose }: {
    frame: Frame; label: string; value: string; options: readonly DropdownOption[]; onPick(value: string): void; onClose(): void;
}) {
    const s = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets(), { width, height } = useWindowDimensions();
    // The row moves when the phone is turned, so the list closes rather than floating in the wrong place.
    const openedWidth = useRef(width);
    useEffect(() => { if (width !== openedWidth.current) onClose(); }, [width, onClose]);
    const reducedMotion = useReducedMotionResolved();
    const chosen = options.findIndex(option => option.value === value);
    const place = menuPlacement(frame, options.length, { height, top: insets.top, bottom: insets.bottom });
    return <Modal visible transparent statusBarTranslucent animationType={modalAnimationType(reducedMotion, 'fade')} supportedOrientations={[...ORIENTATIONS]} onRequestClose={onClose}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('bestCut.close')} onPress={onClose} style={s.backdrop} />
        <View accessibilityViewIsModal onAccessibilityEscape={onClose} style={[s.menu, { top: place.top, left: frame.x, width: frame.width, height: place.height }]}>
            <ScrollView keyboardShouldPersistTaps="handled" accessibilityRole="radiogroup" accessibilityLabel={rawText(label)}
                contentOffset={{ x: 0, y: Math.max(0, chosen - ROWS_ABOVE_CHOSEN) * MIN_TARGET }}>
                {options.map(option => <MotionPressable key={option.value} accessibilityRole="radio" accessibilityLabel={rawText(option.label)}
                    accessibilityState={{ checked: option.value === value }} onPress={() => onPick(option.value)} style={s.row}>
                    <OptionText option={option} chosen={option.value === value} />
                    {option.value === value ? <Icon name="check" size={20} tone="accent" /> : null}
                </MotionPressable>)}
            </ScrollView>
        </View>
    </Modal>;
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
    backdrop: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: p.scrim },
    menu: { position: 'absolute', overflow: 'hidden', borderRadius: 10, borderWidth: 1, borderColor: p.borderStrong, backgroundColor: p.bgElevated2 },
    row: { minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.sm, paddingHorizontal: ds.space.md },
    option: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    optionLabel: { flexShrink: 1 },
}));
