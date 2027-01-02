import { rawText } from '../../lib/i18n/translate';
import { createContext, useContext } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { HEADER_MAX_FONT_SCALE, touchTarget } from '../../lib/a11y';
import { formatNumber, t } from '../../lib/i18n';
import { studioColors as colors } from '../../theme';
import { styles } from './fullEditorStyles';
import { Icon } from '../ui/Icon';
import type { MenuIcon } from '../../lib/menuIcons';

export function Command({ icon, label, onPress, disabled = false, danger = false, selected = false }: { icon: MenuIcon; label: string; onPress(): void; disabled?: boolean; danger?: boolean; selected?: boolean }) {
    return <Pressable accessibilityRole="button" accessibilityLabel={rawText(label)} accessibilityState={{ disabled, selected }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.command, selected && styles.commandSelected, pressed && styles.pressed, disabled && styles.disabled]}><Icon name={icon} size={20} tint={danger ? colors.danger : selected ? colors.accent : colors.body} /><Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={[styles.commandLabel, selected && styles.toolLabelActive, danger && styles.danger]}>{label}</Text></Pressable>;
}
export function Action({ label, accessibilityLabel = label, onPress, disabled = false, danger = false, compact = false }: { label: string; accessibilityLabel?: string; onPress(): void; disabled?: boolean; danger?: boolean; compact?: boolean }) { return <Pressable accessibilityRole="button" accessibilityLabel={rawText(accessibilityLabel)} accessibilityState={{ disabled }} disabled={disabled} style={({ pressed }) => [styles.action, touchTarget, compact && styles.compactControl, disabled && styles.disabled, pressed && styles.pressed]} onPress={onPress}><Text maxFontSizeMultiplier={compact ? HEADER_MAX_FONT_SCALE : undefined} style={[styles.actionText, danger && styles.danger]}>{label}</Text></Pressable>; }
export function Choice({ label, accessibilityLabel = label, selected, onPress, compact = false, radio = false }: { label: string; accessibilityLabel?: string; selected: boolean; onPress(): void; compact?: boolean; radio?: boolean }) { return <Pressable accessibilityRole={radio ? 'radio' : 'button'} accessibilityLabel={rawText(accessibilityLabel)} accessibilityState={radio ? { checked: selected } : { selected }} style={({ pressed }) => [styles.choice, touchTarget, compact && styles.compactControl, selected && styles.choiceSelected, pressed && styles.pressed]} onPress={onPress}><Text maxFontSizeMultiplier={compact ? HEADER_MAX_FONT_SCALE : undefined} style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text></Pressable>; }
export function Stepper({ label, value, min, max, step, suffix = '', onChange }: { label: string; value: number; min: number; max: number; step: number; suffix?: string; onChange(value: number): void }) {
    const digits = step < 1 ? 1 : 0;
    const set = (next: number) => onChange(Math.max(min, Math.min(max, Number(next.toFixed(digits)))));
    return <View style={styles.stepper}><View style={styles.stepperCopy}><Text style={styles.fieldLabel}>{label}</Text><Text style={styles.stepperValue}>{formatNumber(value, digits)}{suffix}</Text></View><View style={styles.stepperActions}><Pressable accessibilityRole="button" accessibilityLabel={rawText(t('editor.decrease', { value1: label }))} accessibilityState={{ disabled: value <= min }} disabled={value <= min} onPress={() => set(value - step)} style={({ pressed }) => [styles.stepperButton, value <= min && styles.disabled, pressed && styles.pressed]}><Text style={styles.stepperButtonText}>−</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={rawText(t('editor.increase', { value1: label }))} accessibilityState={{ disabled: value >= max }} disabled={value >= max} onPress={() => set(value + step)} style={({ pressed }) => [styles.stepperButton, value >= max && styles.disabled, pressed && styles.pressed]}><Text style={styles.stepperButtonText}>+</Text></Pressable></View></View>;
}
/** `wraps` is a short text that may still hold more than one line, such as a title. */
export function LabeledInput({ label, value, multiline = false, wraps = false, onChangeText }: { label: string; value: string; multiline?: boolean; wraps?: boolean; onChangeText(value: string): void }) { return <View style={styles.field}><Text style={styles.fieldLabel}>{label}</Text><TextInput accessibilityLabel={rawText(label)} value={value} multiline={multiline || wraps} maxLength={multiline ? 6000 : 120} style={[styles.input, multiline && styles.inputMultiline]} placeholderTextColor={colors.muted} onChangeText={onChangeText} /></View>; }

export function PanelHeading({ title, detail }: { title: string; detail: string }) { return <View style={styles.panelHeading}><Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text><Text style={styles.panelDetail}>{detail}</Text></View>; }
/** True inside a panel whose own header already shows its name, so the name is not shown twice. */
export const PanelNamed = createContext(false);
/** Heading of a whole tool panel. */
export function ToolHeading({ title, detail }: { title: string; detail: string }) {
    if (!useContext(PanelNamed)) return <PanelHeading title={title} detail={detail} />;
    return detail ? <Text style={styles.panelDetail}>{detail}</Text> : null;
}
export function EmptyPanel({ title, body }: { title: string; body: string }) { return <View style={styles.emptyPanel}><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.emptyBody}>{body}</Text></View>; }
export function WorkflowPanel({ title, body, action, onPress }: { title: string; body: string; action: string; onPress(): void }) {
    return <><ToolHeading title={title} detail={t('editor.nativeworkflow')} /><View style={styles.workflowCard}><Text style={styles.body}>{body}</Text><Pressable accessibilityRole="button" accessibilityLabel={rawText(action)} style={({ pressed }) => [styles.primary, touchTarget, pressed && styles.pressed]} onPress={onPress}><Text style={styles.primaryText}>{action}</Text></Pressable></View></>;
}
