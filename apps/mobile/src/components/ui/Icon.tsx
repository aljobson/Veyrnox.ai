import { useMemo } from 'react';
import { Image, I18nManager, StyleSheet, type ColorValue } from 'react-native';
import { MENU_ICONS, type MenuIcon } from '../../lib/menuIcons';
import { tokensForScheme } from '../../theme';
import { useAppearance } from './AppearanceContext';
// Same tones as Text, so an icon beside a label takes the label's colour from the theme.
const TONES = { primary: 'textPrimary', secondary: 'textSecondary', tertiary: 'textTertiary', accent: 'accent', danger: 'danger', onAccent: 'onAccent', warning: 'warning' } as const;
export type IconTone = keyof typeof TONES;
export function Icon({ name, size = 24, tint, tone = 'secondary' }: { name: MenuIcon; size?: 16 | 20 | 22 | 24 | 28 | 36 | 40; tint?: ColorValue; tone?: IconTone }) {
    const { settings, scheme, increasedContrast } = useAppearance();
    const color = tint ?? tokensForScheme(scheme, settings, increasedContrast)[TONES[tone]];
    const ink = useMemo(() => ({ tintColor: color }), [color]);
    return <Image testID={`icon:${name}`} source={MENU_ICONS[name]} accessibilityElementsHidden importantForAccessibility="no" style={[sizes[size], name === 'googleG' ? undefined : ink, I18nManager.isRTL && ['caretRight', 'arrowLeft', 'arrowRight'].includes(name) ? { transform: [{ scaleX: -1 }] } : undefined]} />;
}
const sizes = StyleSheet.create({ 16: { width: 16, height: 16 }, 20: { width: 20, height: 20 }, 22: { width: 22, height: 22 }, 24: { width: 24, height: 24 }, 28: { width: 28, height: 28 }, 36: { width: 36, height: 36 }, 40: { width: 40, height: 40 } });
