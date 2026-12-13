import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut } from 'react-native-reanimated';

import type { MenuIcon } from '../../lib/menuIcons';
import { ds } from '../../theme';
import { Button } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';
import { themedStyles, useThemedStyles } from './AppearanceContext';
import { useReducedMotion } from './useReducedMotion';

export type StatusNoticeTone = 'info' | 'success' | 'warning' | 'error' | 'loading';

const ICONS: Record<StatusNoticeTone, MenuIcon> = {
    info: 'lightbulb',
    success: 'checkSquare',
    warning: 'warning',
    error: 'warning',
    loading: 'hourglass',
};

export function StatusNotice({
    message,
    title,
    tone = 'info',
    actionLabel,
    onAction,
    announce = true,
    style,
}: {
    message: string;
    title?: string;
    tone?: StatusNoticeTone;
    actionLabel?: string;
    onAction?: () => void;
    announce?: boolean;
    style?: StyleProp<ViewStyle>;
}) {
    const s = useThemedStyles(sheets);
    const reduced = useReducedMotion();
    const liveRole = announce && (tone === 'error' || tone === 'warning') ? 'alert' : undefined;

    return (
        <Animated.View
            accessible={!(actionLabel && onAction)}
            accessibilityRole={liveRole}
            accessibilityLiveRegion={announce ? 'polite' : 'none'}
            accessibilityState={tone === 'loading' ? { busy: true } : undefined}
            entering={reduced ? FadeIn.duration(ds.motion.press) : FadeInDown.duration(ds.motion.state)}
            exiting={FadeOut.duration(ds.motion.press)}
            style={[s.base, s[`${tone}Surface`], style]}
        >
            <Icon name={ICONS[tone]} size={20} tint={s[`${tone}Ink`].color} />
            <Animated.View style={s.copy}>
                {title ? <Text variant="bodyStrong" style={s[`${tone}Ink`]}>{title}</Text> : null}
                <Text variant="callout" style={s[`${tone}Ink`]}>{message}</Text>
            </Animated.View>
            {actionLabel && onAction ? (
                <Button size="sm" variant="secondary" label={actionLabel} haptic="impact" onPress={onAction} />
            ) : null}
        </Animated.View>
    );
}

const sheets = themedStyles((p) => ({
    base: {
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ds.space.sm,
        paddingHorizontal: ds.space.md,
        paddingVertical: ds.space.sm,
        borderRadius: ds.radius.md,
        borderWidth: 1,
    },
    copy: { flex: 1, gap: ds.space.xs },
    infoSurface: { backgroundColor: p.noticeSubtle, borderColor: p.notice },
    successSurface: { backgroundColor: p.successSubtle, borderColor: p.success },
    warningSurface: { backgroundColor: p.warningSubtle, borderColor: p.warning },
    errorSurface: { backgroundColor: p.dangerSubtle, borderColor: p.danger },
    loadingSurface: { backgroundColor: p.accentSubtle, borderColor: p.accent },
    infoInk: { color: p.notice },
    successInk: { color: p.success },
    warningInk: { color: p.warning },
    errorInk: { color: p.danger },
    loadingInk: { color: p.accent },
}));
