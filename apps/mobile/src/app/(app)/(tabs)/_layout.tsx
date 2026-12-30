import { Tabs } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useMenuOpen } from '../../../lib/menuOpen';
import { HeaderRight } from '../../../components/HeaderChips';
import { Logo } from '../../../components/Logo';
import { MenuButton } from '../../../components/MenuDrawer';
import { sharedNavEnabled } from '../../../lib/sharedNav';
import { t } from '../../../lib/i18n';
import { APP_TABS } from '../../../lib/appTabs';
import { paletteForScheme } from '../../../theme';
import { useAppearance } from '../../../components/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabHeaderShowsWordmark } from '../../../lib/headerLayout';

// AppTabBar draws the bar below every page, so the navigator's own is off. Cinema stays in the main menu rather than
// crowding the bar with a sixth item. The (tabs) folder is a group, so each tab keeps its short public URL.
export default function TabsLayout() {
    const { settings, scheme } = useAppearance();
    const palette = paletteForScheme(scheme, settings);
    const insets = useSafeAreaInsets();
    const { width, fontScale } = useWindowDimensions();
    // While the side menu is open the screens behind it are hidden from screen readers (QA-A1).
    const menuOpen = useMenuOpen();
    // Publish stays declared even when the bar hides its button: expo-router sends an undeclared tab's screen to Home.
    const home = sharedNavEnabled() ? 'menu.home' : 'tabs.explore';
    return (
        <View style={styles.fill} importantForAccessibility={menuOpen ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={menuOpen}>
        <Tabs
            tabBar={() => null}
            screenOptions={({ route }) => ({
                headerStyle: { backgroundColor: palette.background },
                headerTintColor: palette.text,
                // The action group is much wider than the menu button. Leading alignment keeps the complete
                // VEYRNOX.ai wordmark clear of credits, theme and account on compact phones.
                headerTitleAlign: 'left',
                headerTitle: () => <Logo size={20} wordmark={tabHeaderShowsWordmark(width - insets.left - insets.right, fontScale)} palette={palette} />,
                headerLeft: () => <MenuButton palette={palette} />,
                headerRight: () => <HeaderRight palette={palette} showCredits={route.name !== 'index'} />,
                // sceneStyle pads the whole tab page, header included, so the header must not add the side insets again.
                headerLeftContainerStyle: { marginStart: 0 },
                headerRightContainerStyle: { marginEnd: 0 },
                sceneStyle: { backgroundColor: palette.background, paddingLeft: insets.left, paddingRight: insets.right },
            })}
        >
            {APP_TABS.map(tab => <Tabs.Screen key={tab.name} name={tab.name} options={{ title: t(tab.name === 'index' ? home : tab.label) }} />)}
        </Tabs>
        </View>
    );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

export const unstable_settings = { anchor: 'index' };
