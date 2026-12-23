import { useRouter, useSegments } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HEADER_MAX_FONT_SCALE, MIN_TARGET } from '../lib/a11y';
import { APP_TABS, darkPage, openTab, sectionTab, tabBarShown, type AppTab } from '../lib/appTabs';
import { BottomBarHeight } from '../lib/bottomBar';
import { t } from '../lib/i18n';
import { useMenuOpen } from '../lib/menuOpen';
import { sharedNavEnabled } from '../lib/sharedNav';
import { paletteForScheme, vividHue } from '../theme';
import { Icon, Text, useAppearance } from './ui';

const BAR_HEIGHT = Math.max(MIN_TARGET, 49);

/** The open page with the bar below it. */
export function AppTabFrame({ children }: { children: ReactNode }) {
    const shown = tabBarShown(useSegments() as readonly string[]);
    const { bottom } = useSafeAreaInsets();
    return <>
        <BottomBarHeight.Provider value={shown ? BAR_HEIGHT + bottom : 0}><View style={styles.page}>{children}</View></BottomBarHeight.Provider>
        <AppTabBar />
    </>;
}

// The one bottom bar, below every signed-in page. A page lights its own section's tab, or else the tab it was
// opened from, and pressing a tab closes the pages above the tabs.
export function AppTabBar() {
    const router = useRouter();
    const segments = useSegments() as readonly string[];
    const appearance = useAppearance();
    const dark = darkPage(segments);
    const scheme = dark ? 'dark' : appearance.scheme;
    const settings = dark ? { ...appearance.settings, theme: 'dark' as const } : appearance.settings;
    const insets = useSafeAreaInsets();
    const menuOpen = useMenuOpen();
    const open = openTab(segments);
    const lit = sectionTab(segments);
    const [last, setLast] = useState<AppTab['name']>(open ?? 'index');
    if (open && open !== last) setLast(open);
    if (!tabBarShown(segments)) return null;

    const palette = paletteForScheme(scheme, settings);
    const sharedNav = sharedNavEnabled();
    const tabs = sharedNav ? APP_TABS.filter(tab => tab.name !== 'publish') : APP_TABS;
    return <View testID="app-tab-bar" accessibilityRole="tablist" accessibilityElementsHidden={menuOpen} importantForAccessibility={menuOpen ? 'no-hide-descendants' : 'auto'}
        style={[styles.bar, { backgroundColor: palette.background, borderTopColor: palette.border, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
        {tabs.map(tab => {
            const selected = tab.name === (lit ?? last);
            const tone = vividHue(tab.hue, scheme);
            const color = selected ? (scheme === 'dark' ? tone.glow : tone.fill) : palette.muted;
            const label = t(tab.name === 'index' && sharedNav ? 'menu.home' : tab.label);
            const icon = selected && tab.icon === 'house' ? 'houseFill' : selected && tab.icon === 'sparkle' ? 'sparkleFill' : tab.icon;
            return <Pressable key={tab.name} testID={`app-tab-${tab.name}`} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected }}
                style={styles.item} onPress={() => { if (open) router.navigate(tab.href); else router.dismissTo(tab.href); }}>
                <Icon name={icon} size={24} tint={color} />
                <Text variant="caption" style={{ color }} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} numberOfLines={1}>{label}</Text>
            </Pressable>;
        })}
    </View>;
}

const styles = StyleSheet.create({
    page: { flex: 1 },
    bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
    item: { flex: 1, minHeight: BAR_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 2 },
});
