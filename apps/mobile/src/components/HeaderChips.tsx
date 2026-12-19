import { rawText } from '../lib/i18n/translate';
import { useBalance } from '../lib/useBalance';
import type { ReactNode } from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { HEADER_MAX_FONT_SCALE } from '../lib/a11y';
import { formatLocale, formatNumber, plural, t } from '../lib/i18n';
import { applyAppearance, ds, paletteForScheme, toggledTheme, type Palette } from '../theme';
import { Icon, Text, themedStyles, useThemedStyles, useAppearance } from './ui';
function usePalette(override?: Palette) {
    const { settings, scheme } = useAppearance();
    return override ?? paletteForScheme(scheme, settings);
}
// Below this width the header cannot fit a full balance beside the logo, search and account.
const COMPACT_BALANCE_BELOW = 360;
function balanceText(balance: number, compact: boolean): string {
    if (compact && balance >= 1000) {
        try {
            return new Intl.NumberFormat(formatLocale('en'), { notation: 'compact', maximumFractionDigits: 1 }).format(balance);
        } catch { /* An OS image without compact notation shows the full figure. */ }
    }
    return formatNumber(balance);
}
export function CreditsChip({ palette: override }: { palette?: Palette }) {
    const palette = usePalette(override);
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const balance = useBalance();
    const { width } = useWindowDimensions();
    const label = balance === null ? t('tabs.creditsUnknown') : plural('home.credits', balance);
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={rawText(label)} accessibilityHint={t('tabs.creditsHint')} hitSlop={4} style={({ pressed }) => [styles.chip, { borderColor: palette.border }, pressed && styles.pressed]} onPress={() => router.push('/credits')}>
            <Icon name="coins" size={20} tint={palette.text} />
            <Text variant="caption" style={[styles.chipText, { color: palette.money }]} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} numberOfLines={1}>
                {balance === null ? '—' : balanceText(balance, width < COMPACT_BALANCE_BELOW)}
            </Text>
        </Pressable>
    );
}
export function AvatarButton({ palette: override }: { palette?: Palette }) {
    const palette = usePalette(override);
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={t('tabs.account')} style={({ pressed }) => [styles.hit, pressed && styles.pressed]} onPress={() => router.push('/account')}>
            <Icon name="user" tint={palette.text} />
        </Pressable>
    );
}
export function SearchButton({ palette: override }: { palette?: Palette }) {
    const palette = usePalette(override);
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={t('srch.title')} style={({ pressed }) => [styles.hit, pressed && styles.pressed]} onPress={() => router.push('/search')}>
            <Icon name="search" tint={palette.text} />
        </Pressable>
    );
}
export function ThemeButton({ palette: override }: { palette?: Palette }) {
    const palette = usePalette(override);
    const styles = useThemedStyles(sheets);
    const pathname = usePathname();
    const { scheme } = useAppearance();
    const dark = scheme === 'dark';
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(dark ? 'ui.themeToLight' : 'ui.themeToDark')}
            accessibilityHint={t('ui.themeHint')}
            style={({ pressed }) => [styles.hit, pressed && styles.pressed]}
            onPress={() => void applyAppearance({ theme: toggledTheme(scheme) }, pathname)}
        >
            <Icon name={dark ? 'sun' : 'moon'} tint={palette.text} />
        </Pressable>
    );
}
// Create forms: the credits chip, after an optional icon-only action. Same text cap and 44 pt targets as HeaderRight.
export function HeaderCredits({ lead, palette }: { lead?: ReactNode; palette?: Palette }) {
    const styles = useThemedStyles(sheets);
    return <View style={styles.row}>{lead}<CreditsChip palette={palette} /></View>;
}
// Native-stack screen options for HeaderCredits: hides iOS 26's shared Liquid Glass outer capsule so the single Credits pill matches the rest of the app.
export function headerCreditsOptions(options?: { lead?: ReactNode; palette?: Palette; hidden?: boolean }) {
    if (options?.hidden) {
        return {
            headerRight: () => null,
            ...(Platform.OS === 'ios' ? { unstable_headerRightItems: () => [] } : {}),
        };
    }
    return {
        headerRight: () => <HeaderCredits lead={options?.lead} palette={options?.palette} />,
        ...(Platform.OS === 'ios' ? {
            unstable_headerRightItems: () => [{ type: 'custom' as const, element: <HeaderCredits lead={options?.lead} palette={options?.palette} />, hidesSharedBackground: true }],
        } : {}),
    };
}
export function HeaderRight({ palette, showCredits = true }: { palette?: Palette; showCredits?: boolean }) {
    const styles = useThemedStyles(sheets);
    return (
        <View style={styles.row}>
            <SearchButton palette={palette} />
            {showCredits ? <CreditsChip palette={palette} /> : null}
            <AvatarButton palette={palette} />
        </View>
    );
}
const sheets = themedStyles((p) => ({
    row: { flexDirection: 'row', alignItems: 'center', gap: ds.space.xs, marginEnd: ds.space.sm },
    chip: {
        // 36 pt drawn, 44 pt to the touch through hitSlop: level with the search and account glyphs.
        minHeight: 36,
        minWidth: 44,
        flexDirection: 'row',
        gap: ds.space.xs,
        paddingHorizontal: ds.space.sm,
        borderRadius: ds.radius.pill,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: p.borderSubtle,
        backgroundColor: 'transparent',
    },
    chipText: { color: p.warning, fontWeight: '600', fontVariant: ['tabular-nums'] },
    pressed: { opacity: 0.7 },
    hit: { width: 44, height: 44, borderRadius: ds.radius.pill, justifyContent: 'center', alignItems: 'center' },
}));
