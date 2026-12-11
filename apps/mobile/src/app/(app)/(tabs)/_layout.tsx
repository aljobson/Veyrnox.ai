import { Image } from 'expo-image';
import { Tabs } from 'expo-router';
import { StyleSheet, Text, type ColorValue } from 'react-native';
import { HeaderRight } from '../../../components/HeaderChips';
import { Logo } from '../../../components/Logo';
import { MenuButton } from '../../../components/MenuDrawer';
import { HEADER_MAX_FONT_SCALE, MIN_TARGET } from '../../../lib/a11y';
import { t } from '../../../lib/i18n';
import { MENU_ICONS, type MenuIcon } from '../../../lib/menuIcons';
import { colors } from '../../../theme';

// The tab bar has a fixed height, so its labels stop growing at the same limit as the header; everything else follows the system text size.
function tabLabel(key: string) {
    return function TabLabel({ color }: { color: ColorValue }) {
        return (
            <Text style={{ color, fontSize: 12, fontWeight: '600' }} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} numberOfLines={1}>
                {t(key)}
            </Text>
        );
    };
}

// One icon per tab, tinted by the tab bar (accent when selected, muted otherwise); the label stays for screen readers.
function tabIcon(name: MenuIcon) {
    return function TabIcon({ color }: { color: ColorValue }) {
        return <Image source={MENU_ICONS[name]} style={{ width: 22, height: 22 }} tintColor={typeof color === 'string' ? color : colors.muted} contentFit="contain" alt="" accessibilityElementsHidden />;
    };
}

// Five bottom tabs. Editor is a top-level destination; Cinema remains available from the main menu without
// crowding the bar with a sixth item. The (tabs) folder is a group, so each tab keeps its short public URL.
export default function TabsLayout() {
    return (
        <Tabs
            backBehavior="initialRoute"
            screenOptions={({ route }) => {
                const palette = colors;
                return {
                    headerStyle: { backgroundColor: palette.background },
                    headerTintColor: palette.text,
                    headerShadowVisible: false,
                    // The compact mark gives the credits and account controls room on smaller phones. The full
                    // wordmark remains in the drawer, where it can breathe without crowding navigation.
                    headerTitleAlign: 'left',
                    headerTitle: () => <Logo size={23} wordmark={false} palette={palette} />,
                    headerLeft: () => <MenuButton palette={palette} />,
                    headerRight: () => <HeaderRight palette={palette} />,
                    sceneStyle: { backgroundColor: palette.background },
                    tabBarStyle: { backgroundColor: palette.background, borderTopColor: palette.border, borderTopWidth: StyleSheet.hairlineWidth },
                    tabBarActiveTintColor: palette.accent,
                    tabBarInactiveTintColor: palette.muted,
                    tabBarItemStyle: { minHeight: MIN_TARGET, justifyContent: 'center' },
                    tabBarHideOnKeyboard: true,
                };
            }}
        >
            <Tabs.Screen name="index" options={{ tabBarIcon: tabIcon('house'), title: t('tabs.explore'), tabBarLabel: tabLabel('tabs.explore'), tabBarAccessibilityLabel: t('tabs.explore') }} />
            <Tabs.Screen name="create" options={{ tabBarIcon: tabIcon('sparkle'), title: t('tabs.create'), tabBarLabel: tabLabel('tabs.create'), tabBarAccessibilityLabel: t('tabs.create') }} />
            <Tabs.Screen name="editor" options={{ tabBarIcon: tabIcon('slate'), title: t('tabs.editor'), tabBarLabel: tabLabel('tabs.editor'), tabBarAccessibilityLabel: t('tabs.editor') }} />
            <Tabs.Screen name="library" options={{ tabBarIcon: tabIcon('image'), title: t('tabs.library'), tabBarLabel: tabLabel('tabs.library'), tabBarAccessibilityLabel: t('tabs.library') }} />
            <Tabs.Screen name="publish" options={{ tabBarIcon: tabIcon('send'), title: t('tabs.publish'), tabBarLabel: tabLabel('tabs.publish'), tabBarAccessibilityLabel: t('tabs.publish') }} />
        </Tabs>
    );
}

export const unstable_settings = { anchor: 'index' };
