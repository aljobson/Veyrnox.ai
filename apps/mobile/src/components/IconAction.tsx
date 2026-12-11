import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { MENU_ICONS, type MenuIcon } from '../lib/menuIcons';
import { actionSurface, colors, disabledOpacity, type Palette } from '../theme';

type Tone = 'default' | 'primary' | 'money' | 'danger';
type SharedProps = Omit<PressableProps, 'children' | 'style'> & {
    readonly icon: MenuIcon;
    readonly label: string;
    readonly tone?: Tone;
    readonly palette?: Palette;
    readonly style?: StyleProp<ViewStyle>;
};

type IconSurfaceProps = SharedProps & {
    readonly badge?: string | number | null;
};

type IconActionProps = SharedProps & {
    readonly detail?: string;
    readonly trailing?: ReactNode;
};

const toneColors = (tone: Tone, palette: Palette) => {
    if (tone === 'primary') return { backgroundColor: palette.accent, borderColor: palette.accent, iconColor: palette.accentInk };
    if (tone === 'money') return { backgroundColor: palette.surface, borderColor: palette.money, iconColor: palette.money };
    if (tone === 'danger') return { backgroundColor: palette.surface, borderColor: palette.danger, iconColor: palette.danger };
    return { backgroundColor: palette.surface, borderColor: palette.borderStrong, iconColor: palette.body };
};

export function IconSurface({ icon, label, badge, tone = 'default', palette = colors, disabled, style, ...props }: IconSurfaceProps) {
    const treatment = toneColors(tone, palette);
    return (
        <Pressable
            {...props}
            accessibilityRole={props.accessibilityRole ?? 'button'}
            accessibilityLabel={props.accessibilityLabel ?? label}
            accessibilityState={{ ...props.accessibilityState, disabled: Boolean(disabled) }}
            disabled={disabled}
            hitSlop={props.hitSlop ?? 4}
            pressRetentionOffset={props.pressRetentionOffset ?? 12}
            style={({ pressed }) => [styles.target, disabled && styles.disabled, pressed && !disabled && styles.pressed, style]}
        >
            <View style={[styles.surface, { backgroundColor: treatment.backgroundColor, borderColor: treatment.borderColor }]}>
                <Image source={MENU_ICONS[icon]} style={styles.icon} tintColor={treatment.iconColor} contentFit="contain" alt="" accessibilityElementsHidden />
                {badge !== undefined && badge !== null ? (
                    <View style={[styles.badge, { backgroundColor: palette.accent }]} accessibilityElementsHidden>
                        <Text style={[styles.badgeText, { color: palette.accentInk }]} maxFontSizeMultiplier={1}>{badge}</Text>
                    </View>
                ) : null}
            </View>
        </Pressable>
    );
}

export function IconAction({ icon, label, detail, trailing, tone = 'default', palette = colors, disabled, style, ...props }: IconActionProps) {
    const treatment = toneColors(tone, palette);
    return (
        <Pressable
            {...props}
            accessibilityRole={props.accessibilityRole ?? 'button'}
            accessibilityLabel={props.accessibilityLabel ?? label}
            accessibilityHint={props.accessibilityHint ?? detail}
            accessibilityState={{ ...props.accessibilityState, disabled: Boolean(disabled) }}
            disabled={disabled}
            pressRetentionOffset={props.pressRetentionOffset ?? 12}
            style={({ pressed }) => [styles.action, disabled && styles.disabled, pressed && !disabled && styles.pressed, style]}
        >
            <View style={[styles.surface, { backgroundColor: treatment.backgroundColor, borderColor: treatment.borderColor }]} accessibilityElementsHidden>
                <Image source={MENU_ICONS[icon]} style={styles.icon} tintColor={treatment.iconColor} contentFit="contain" alt="" />
            </View>
            <View style={styles.copy}>
                <Text style={[styles.label, { color: palette.text }]}>{label}</Text>
                {detail ? <Text style={[styles.detail, { color: palette.body }]}>{detail}</Text> : null}
            </View>
            {trailing}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    target: { width: actionSurface.target, height: actionSurface.target, alignItems: 'center', justifyContent: 'center' },
    action: { minHeight: actionSurface.target, flexDirection: 'row', alignItems: 'center', gap: 12 },
    surface: { width: actionSurface.visual, height: actionSurface.visual, borderRadius: actionSurface.radius, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
    icon: { width: actionSurface.icon, height: actionSurface.icon },
    copy: { flex: 1, minWidth: 0, gap: 2 },
    label: { fontSize: 16, fontWeight: '800' },
    detail: { fontSize: 13, lineHeight: 19 },
    pressed: { opacity: 0.82, transform: [{ scale: actionSurface.pressScale }] },
    disabled: { opacity: disabledOpacity },
    badge: { position: 'absolute', right: -5, bottom: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
    badgeText: { fontSize: 10, fontWeight: '900', lineHeight: 12 },
});
