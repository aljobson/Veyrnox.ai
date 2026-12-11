import { rawText } from '../../lib/i18n/translate';
import { I18nManager } from 'react-native';
import { KeyboardFocusContext } from '../KeyboardFocusContext';
import { useContext } from 'react';
import { FontStatus } from './FontStatus';
import { forwardRef, useState, type ReactNode, type ComponentRef } from 'react';
import { TextInput, View, type TextInputProps, type ViewProps } from 'react-native';
import { BODY_MAX_FONT_SCALE } from '../../lib/a11y';
import { ds } from '../../theme';
import { Text } from './Text';
import { themedStyles, useThemedStyles } from './AppearanceContext';
export type TextFieldProps = TextInputProps & { label?: string; error?: string | boolean; trailing?: ReactNode; footer?: ReactNode; containerStyle?: ViewProps['style']; shellStyle?: ViewProps['style'] };
export const TextField = forwardRef<ComponentRef<typeof TextInput>, TextFieldProps>(function TextField({ label, error, trailing, footer, style, containerStyle, shellStyle, onFocus, onBlur, ...props }, ref) {
    const revealFocused = useContext(KeyboardFocusContext);
    const [focused, setFocused] = useState(false);
    const loadedFonts = useContext(FontStatus);
    const s = useThemedStyles(sheets);
    const family = s.input.fontFamily;
    return (
        <View style={[s.group, containerStyle]}>
            {label ? (
                <Text variant="footnote" tone="secondary">{label}</Text>
            ) : null}
            <View style={[s.shell, !!footer && s.stacked, focused && s.focus, !!error && s.error, shellStyle]}>
                <TextInput
                    {...props}
                    ref={ref}
                    accessibilityLabel={rawText([props.accessibilityLabel ?? label ?? props.placeholder, typeof error === 'string' ? error : undefined].filter(Boolean).join(', '))}
                    allowFontScaling
                    maxFontSizeMultiplier={BODY_MAX_FONT_SCALE}
                    placeholderTextColor={s.placeholder.color}
                    // Fabric single/multiline inputs share RCTAttributedTextUtils: natural alignment + RTL resolves right.
                    style={[I18nManager.isRTL ? { writingDirection: 'rtl' } : undefined, s.input, !!footer && s.stackedInput, style, family && !loadedFonts.has(family) ? fallback : undefined]}
                    onFocus={(e) => {
                        setFocused(true);
                        revealFocused?.();
                        onFocus?.(e);
                    }}
                    onBlur={(e) => {
                        setFocused(false);
                        onBlur?.(e);
                    }}
                    // A multiline field grows as the person types: keep its new last line above the keyboard.
                    onContentSizeChange={(e) => {
                        if (focused && props.multiline) revealFocused?.();
                        props.onContentSizeChange?.(e);
                    }}
                />
                {trailing}
                {footer ? <View style={s.footer}>{footer}</View> : null}
            </View>
            {typeof error === 'string' && error ? (
                <Text variant="footnote" tone="danger" accessibilityRole="alert">
                    {error}
                </Text>
            ) : null}
        </View>
    );
});
const fallback = { fontFamily: undefined };
const sheets = themedStyles((p, ramp) => ({
    group: { gap: ds.space.sm },
    shell: {
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: ds.space.md,
        backgroundColor: p.surface,
        borderColor: p.borderStrong,
        borderWidth: 1,
        borderRadius: ds.radius.md,
    },
    stacked: { flexDirection: 'column', alignItems: 'stretch' },
    stackedInput: { flex: 0 },
    footer: { borderTopWidth: 1, borderTopColor: p.borderSubtle },
    input: { ...ramp.body, color: p.textPrimary, flex: 1, paddingVertical: ds.space.md },
    placeholder: { color: p.textTertiary },
    focus: { borderWidth: 1.5, borderColor: p.accent },
    error: { borderColor: p.danger },
}));
