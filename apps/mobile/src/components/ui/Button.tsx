import { rawText } from '../../lib/i18n/translate';
import { ControlLabelContext } from './ControlLabelContext';
import { getLocale } from '../../lib/i18n';
import { DisabledTextContext } from './DisabledTextContext';
import type { ComponentRef, ReactNode } from 'react';
import { forwardRef, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, type PressableProps, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { cubicBezier, type AnimatedStyle } from 'react-native-reanimated';
import { ds } from '../../theme';
import type { MenuIcon } from '../../lib/menuIcons';
import { playImpact, playSelection } from '../../lib/haptics';
import { Text } from './Text';
import { Icon } from './Icon';
import { themedStyles, useThemedStyles } from './AppearanceContext';
import { useReducedMotion } from './useReducedMotion';

const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
export type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
    label: string;
    children?: ReactNode;
    iconOnly?: boolean;
    containerStyle?: StyleProp<ViewStyle>;
    variant?: 'primary' | 'secondary' | 'tertiary' | 'destructive';
    tone?: 'primary' | 'secondary' | 'accent' | 'danger';
    size?: 'lg' | 'md' | 'sm';
    icon?: MenuIcon;
    loading?: boolean;
    style?: StyleProp<ViewStyle>;
    textStyle?: StyleProp<TextStyle>;
    /** Replaces the standard dimming while the button is off. */
    disabledStyle?: StyleProp<ViewStyle>;
    /** Primary actions tap by default; set this when a different semantic is needed. */
    haptic?: 'impact' | 'selection' | 'none';
};
export const Button = forwardRef<ComponentRef<typeof Pressable>, ButtonProps>(function Button({ label, variant = 'primary', size = 'lg', tone = 'primary', icon, loading, disabled, style, textStyle, onPress, children, iconOnly, containerStyle, disabledStyle, haptic, ...props }, ref) {
    const s = useThemedStyles(sheets);
    const translated = getLocale() !== 'en';
    const blocked = disabled || loading;
    const reduced = useReducedMotion();
    const [pressed, setPressed] = useState(false);
    const feedback = haptic ?? (variant === 'primary' ? 'impact' : 'none');
    useEffect(() => {
        if (blocked) setPressed(false);
    }, [blocked]);
    const motionStyle: AnimatedStyle<ViewStyle> = {
        ...(pressed && !blocked ? { opacity: 0.82 } : {}),
        ...(pressed && !blocked && !reduced ? { transform: [{ scale: ds.motion.pressScale }] } : {}),
        transitionProperty: reduced ? ['opacity'] : ['opacity', 'transform'],
        transitionDuration: ds.motion.press,
        transitionTimingFunction: EASE_OUT,
    };
    const ink = blocked && variant === 'primary' ? s.disabledInk : variant === 'primary' ? s.primaryInk : variant === 'destructive' ? s.destructiveInk : s[`${tone}Tone`];
    return (
        <Animated.View style={[s.hit, containerStyle, motionStyle]}>
            <Pressable
                ref={ref}
                {...props}
                accessibilityRole={props.accessibilityRole ?? 'button'}
                accessibilityLabel={rawText(props.accessibilityLabel ?? label)}
                accessibilityState={{ ...props.accessibilityState, disabled: !!blocked, busy: props.accessibilityState?.busy ?? !!loading }}
                disabled={blocked}
                hitSlop={props.hitSlop ?? (size === 'sm' ? 6 : undefined)}
                onPressIn={(event) => {
                    setPressed(true);
                    props.onPressIn?.(event);
                }}
                onPressOut={(event) => {
                    setPressed(false);
                    props.onPressOut?.(event);
                }}
                onPress={(event) => {
                    if (blocked) return;
                    if (feedback === 'impact') void playImpact();
                    if (feedback === 'selection') void playSelection();
                    onPress?.(event);
                }}
                style={({ pressed: nativePressed }) => [s.base, s[size], s[variant], nativePressed && !blocked && s[`${variant}Pressed`], style, blocked && (variant === 'primary' ? s.disabledPrimary : s.disabled), blocked && disabledStyle]}
            >
                <ControlLabelContext value>
                    <DisabledTextContext value={!!blocked && variant === 'primary'}>
                        {loading ? (
                            <ActivityIndicator color={ink.color} />
                        ) : children ?? (
                            <>
                                {icon ? <Icon name={icon} size={20} tint={ink.color} /> : null}
                                {!iconOnly ? <Text variant="bodyStrong" style={[ink, translated && { textAlign: 'center' }, textStyle, blocked && variant === 'primary' && s.disabledInk]}>
                                    {label}
                                </Text> : null}
                            </>
                        )}
                    </DisabledTextContext>
                </ControlLabelContext>
            </Pressable>
        </Animated.View>
    );
});
const sheets = themedStyles((p) => ({
    hit: { minHeight: 44, justifyContent: 'center' },
    base: { minWidth: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: ds.space.sm, borderRadius: ds.radius.md, paddingHorizontal: ds.space.lg },
    lg: { minHeight: 52 },
    md: { minHeight: 44 },
    sm: { minHeight: 44 },
    disabled: { opacity: 0.4 },
    disabledPrimary: { backgroundColor: p.surface },
    disabledInk: { color: p.textTertiary },
    primary: { backgroundColor: p.accent },
    secondary: { backgroundColor: p.surface },
    tertiary: {},
    destructive: { backgroundColor: p.danger },
    primaryPressed: { backgroundColor: p.accentPressed },
    secondaryPressed: { backgroundColor: p.surfacePressed },
    tertiaryPressed: { backgroundColor: p.surface },
    destructivePressed: { opacity: 0.8 },
    primaryInk: { color: p.onAccent },
    destructiveInk: { color: p.bg },
    primaryTone: { color: p.textPrimary },
    secondaryTone: { color: p.textSecondary },
    accentTone: { color: p.accent },
    dangerTone: { color: p.danger },
}));
