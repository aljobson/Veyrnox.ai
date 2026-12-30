import { ToolGrid, ToolDrawing, useToolColors } from './ToolGrid';
import { rawText } from '../lib/i18n/translate';
import { Button, ListRow, Text, Icon, themedStyles, useThemedStyles } from './ui';
import { type ComponentRef, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from './ui/useReducedMotion';
import { clampPull, shouldCloseDrawer } from '../lib/drawerSwipe';
import { setMenuOpen } from '../lib/menuOpen';
import { AccessibilityInfo, Animated, I18nManager, Modal, PanResponder, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import { fetchProfile, type Profile } from '../lib/auth/accountCalls';
import { HEADER_MAX_FONT_SCALE, MIN_TARGET } from '../lib/a11y';
import { t } from '../lib/i18n';
import { fetchReferrals, topPercent } from '../lib/referrals';
import { HOME_ICON, MENU_FOOTER, MENU_SECTIONS, activeItemKey } from '../lib/menu';
import { SHARED_MENU_SECTIONS, sharedNavEnabled } from '../lib/sharedNav';
import { ThemeButton } from './HeaderChips';
import { type MenuIcon } from '../lib/menuIcons';
import { type Palette } from '../theme';
import { Logo } from './Logo';

const DRAWER_MAX = 320;

// The hamburger in the tab header. It opens a left drawer shaped like the web app's sidebar: your account on top, then
// the grouped menu with an icon on every row and the current screen lit. Plain React Native (Modal and Animated) and
// image assets, so it needs no native module and no rebuild.
export function MenuButton({ palette }: { palette?: Palette }) {
    const styles = useThemedStyles(sheets);
    const launcher = useRef<ComponentRef<typeof Pressable>>(null);
    const [open, setOpen] = useState(false);
    const pathname = usePathname();
    useEffect(() => setOpen(false), [pathname]);
    useEffect(() => { setMenuOpen(open); return () => setMenuOpen(false); }, [open]);
    return (
        <>
            <Button ref={launcher} label={t('menu.open')} variant="tertiary" accessibilityRole="button" accessibilityLabel={t('menu.open')} style={styles.hit} onPress={() => setOpen(true)}>
                <View style={styles.bars}>
                    <View style={[styles.bar, { backgroundColor: palette?.text ?? styles.ink.color }]} />
                    <View style={[styles.bar, { backgroundColor: palette?.text ?? styles.ink.color }]} />
                    <View style={[styles.bar, { backgroundColor: palette?.text ?? styles.ink.color }]} />
                </View>
            </Button>
            <MenuDrawer open={open} onClose={() => setOpen(false)} onDismiss={() => {
                if (launcher.current) AccessibilityInfo.sendAccessibilityEvent(launcher.current, 'focus');
            }} />
        </>
    );
}

export function MenuDrawer({ open, onClose, onDismiss }: { open: boolean; onClose: () => void; onDismiss: () => void }) {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const palette = useToolColors();
    const pathname = usePathname();
    const insets = useSafeAreaInsets();
    const { api, getAccessToken } = useAuth();
    const { width } = useWindowDimensions();
    const drawerWidth = Math.min(DRAWER_MAX, Math.round(width * 0.84));
    const slide = useRef(new Animated.Value(0)).current;
    const [closed, setClosed] = useState<Record<string, boolean>>({});
    const [mounted, setMounted] = useState(open);
    const still = useReducedMotion();
    // The finger's drag, in points, added to the slide: a swipe toward the edge pulls the drawer closed.
    const drag = useRef(new Animated.Value(0)).current;
    const closeSign = I18nManager.isRTL ? 1 : -1;
    const [profile, setProfile] = useState<Profile | null>(null);
    const [referPercent, setReferPercent] = useState<number | null>(null);
    const active = activeItemKey(pathname);

    useEffect(() => {
        if (open) {
            setMounted(true);
            drag.setValue(0);
            Animated.timing(slide, { toValue: 1, duration: still ? 0 : 220, useNativeDriver: true }).start();
        } else if (mounted) {
            Animated.timing(slide, { toValue: 0, duration: still ? 0 : 180, useNativeDriver: true }).start(() => setMounted(false));
        }
    }, [open, mounted, slide, still, drag]);

    // The parent passes a new onClose on each render. Read the latest one at release, so the responder stays stable mid-drag.
    const latestClose = useRef(onClose);
    useLayoutEffect(() => { latestClose.current = onClose; });
    const panResponder = useMemo(() => PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => closeSign * gesture.dx > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_, gesture) => drag.setValue(closeSign * clampPull(closeSign * gesture.dx)),
        onPanResponderRelease: (_, gesture) => {
            const pull = clampPull(closeSign * gesture.dx);
            if (shouldCloseDrawer(pull, closeSign * gesture.vx, drawerWidth)) {
                Animated.timing(drag, { toValue: closeSign * drawerWidth, duration: still ? 0 : 150, useNativeDriver: true }).start(() => latestClose.current());
            } else {
                Animated.timing(drag, { toValue: 0, duration: still ? 0 : 160, useNativeDriver: true }).start();
            }
        },
        onPanResponderTerminate: () => Animated.timing(drag, { toValue: 0, duration: still ? 0 : 160, useNativeDriver: true }).start(),
    }), [drag, closeSign, drawerWidth, still]);

    // Your name on the account pill; it is read when the drawer opens and falls back to "Account" until it arrives.
    useEffect(() => {
        if (!open || profile) return;
        let live = true;
        fetchProfile(getAccessToken, 'menu-drawer').then((p) => live && setProfile(p), () => undefined);
        return () => {
            live = false;
        };
    }, [open, profile, getAccessToken]);

    // The live referral terms (ADR-0411). The card stays hidden while the programme is off or the terms are unread.
    useEffect(() => {
        if (!open || referPercent) return;
        let live = true;
        fetchReferrals(api).then((info) => live && setReferPercent(topPercent(info)), () => undefined);
        return () => {
            live = false;
        };
    }, [open, referPercent, api]);

    const go = (href: string) => {
        onClose();
        router.push(href as never);
    };

    const who = profile?.email ?? t('menu.account');

    return (
        <Modal onDismiss={onDismiss} visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
            <View style={styles.root} onAccessibilityEscape={onClose}>
                <Animated.View style={[styles.scrim, { opacity: slide }]}>
                    <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={t('menu.close')} onPress={onClose} />
                </Animated.View>
                <Animated.View
                    accessibilityViewIsModal
                    {...panResponder.panHandlers}
                    style={[
                        styles.drawer, { backgroundColor: palette.bg },
                        { width: drawerWidth, paddingTop: insets.top + 8, paddingBottom: insets.bottom, paddingStart: I18nManager.isRTL ? insets.right : insets.left, transform: [{ translateX: Animated.add(slide.interpolate({ inputRange: [0, 1], outputRange: [I18nManager.isRTL ? drawerWidth : -drawerWidth, 0] }), drag) }] },
                    ]}
                >
                    <View style={styles.top}>
                        <Logo size={24} />
                        <View style={styles.topActions}>
                        <ThemeButton />
                        <Button label={t('menu.close')} variant="tertiary" accessibilityRole="button" accessibilityLabel={t('menu.close')} style={styles.hit} onPress={onClose}>
                            <Icon name="close" tint={styles.mutedInk.color} size={20} />
                        </Button>
                        </View>
                    </View>
                    <ListRow accessibilityRole="button" accessibilityLabel={rawText(who)} accessibilityHint={t('menu.account')} style={styles.pill} title={<Text variant="bodyStrong" numberOfLines={1}>{who}</Text>} icon="user" onPress={() => go('/account')} />
                    <ScrollView contentContainerStyle={styles.list}>
                        <Row label={t('menu.home')} icon={HOME_ICON} active={active === 'home'} onPress={() => go('/')} />
                        {(sharedNavEnabled() ? SHARED_MENU_SECTIONS : MENU_SECTIONS).map((section) => {
                            const collapsed = closed[section.id] === true;
                            const name = section.label ? t(section.label) : null;
                            const shown = section.items;
                            return (
                                <View key={section.id}>
                                    {name ? <Button label={name} variant="tertiary"
                                        accessibilityRole="button"
                                        accessibilityLabel={rawText(t(collapsed ? 'menu.sectionClosed' : 'menu.sectionOpen', { name }))}
                                        accessibilityState={{ expanded: !collapsed }}
                                        style={styles.heading}
                                        onPress={() => setClosed((prev) => ({ ...prev, [section.id]: !prev[section.id] }))}
                                    >
                                        <Icon name={collapsed ? 'caretRight' : 'caretDown'} tint={styles.mutedInk.color} size={16} />
                                        <Text variant="caption" style={styles.headingText} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}>{name}</Text>
                                    </Button> : null}
                                    {collapsed ? null : section.id === 'tools' ? (
                                        <View style={styles.grid}>
                                            <ToolGrid compact items={shown.map(item => ({
                                                key: item.key, label: t(item.label), selected: active === item.key,
                                                hint: item.hint ? t(item.hint) : undefined, onPress: () => go(item.href),
                                            }))} />
                                        </View>
                                    ) : (
                                        <View>
                                            {shown.map((item) => (
                                                <Row key={item.key} label={t(item.label)} hint={item.hint ? t(item.hint) : undefined} icon={item.icon} active={active === item.key} drawing={MENU_SECTIONS[0].items.some(tool => tool.key === item.key) ? item.key : undefined} onPress={() => go(item.href)} />
                                            ))}
                                        </View>
                                    )}
                                </View>
                            );
                        })}
                        <View style={styles.footer}>
                            {MENU_FOOTER.map((item) => (
                                <Row key={item.key} label={t(item.label)} icon={item.icon} active={active === item.key} onPress={() => go(item.href)} />
                            ))}
                        </View>
                    </ScrollView>
                    {referPercent ? <ReferCard percent={referPercent} onPress={() => go('/referrals')} /> : null}
                </Animated.View>
            </View>
        </Modal>
    );
}

function ReferCard({ percent, onPress }: { percent: number; onPress: () => void }) {
    const styles = useThemedStyles(sheets);
    const label = t('menu.refer');
    const hint = t('menu.referHint', { percent });
    return (
        <Button label={label} variant="tertiary" accessibilityRole="link" accessibilityLabel={rawText(`${label}. ${hint}`)} style={styles.refer} onPress={onPress}>
            <Icon name="gift" tint={styles.accentInk.color} />
            <View style={styles.rowBody}>
                <Text variant="bodyStrong" style={styles.referTitle}>{label}</Text>
                <Text variant="caption" style={styles.rowHint}>{hint}</Text>
            </View>
        </Button>
    );
}

function Row({ label, hint, icon, active, drawing, onPress }: { label: string; hint?: string; icon: MenuIcon; active: boolean; drawing?: string; onPress: () => void }) {
    const styles = useThemedStyles(sheets);
    return (
        <Button label={label} variant="tertiary"
            accessibilityRole={drawing ? "button" : "link"}
            accessibilityLabel={rawText(label)}
            accessibilityState={{ selected: active }}
            style={[styles.row, active && styles.rowActive]}
            onPress={onPress}
        >
            {drawing ? <ToolDrawing name={drawing} /> : <Icon name={icon} tint={active ? styles.accentInk.color : styles.mutedInk.color} />}
            <View style={styles.rowBody}>
                <Text variant="bodyStrong" style={[styles.rowText, active && styles.rowTextActive]} numberOfLines={drawing ? undefined : 1}>{label}</Text>
                {hint ? <Text variant="caption" style={styles.rowHint} numberOfLines={2}>{hint}</Text> : null}
            </View>
        </Button>
    );
}

const sheets = themedStyles((p) => ({
    mutedInk: { color: p.textSecondary },
    accentInk: { color: p.accent },
    ink: { color: p.textPrimary },
    root: { flex: 1, flexDirection: 'row' },
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: p.scrim },
    drawer: { backgroundColor: p.bg, borderEndWidth: StyleSheet.hairlineWidth, borderEndColor: p.borderSubtle },
    top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingStart: 16, paddingEnd: 4, minHeight: 52 },
    topActions: { flexDirection: 'row', alignItems: 'center' },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginTop: 8, marginBottom: 4, minHeight: 56, paddingVertical: 8, paddingStart: 10, paddingEnd: 14, borderRadius: 999, backgroundColor: p.surface, borderColor: p.borderSubtle, borderWidth: 1 },
    list: { paddingHorizontal: 8, paddingTop: 8, paddingBottom: 24 },
    hit: { minWidth: MIN_TARGET, minHeight: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
    bars: { gap: 4 },
    bar: { width: 20, height: 2, borderRadius: 1 },
    heading: { justifyContent: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: MIN_TARGET, paddingHorizontal: 12, marginTop: 8 },
    headingText: { color: p.textSecondary },
    grid: { marginHorizontal: 8, paddingVertical: 8 },
    footer: { marginTop: 16, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.borderSubtle },
    row: { justifyContent: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: MIN_TARGET, paddingHorizontal: 12, borderRadius: 14 },
    rowActive: { backgroundColor: p.accentSubtle },
    rowBody: { flexShrink: 1 },
    rowText: { flexShrink: 1, color: p.textSecondary },
    rowHint: { color: p.textSecondary },
    rowTextActive: { color: p.accent },
    refer: { justifyContent: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, marginHorizontal: 12, marginVertical: 8, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 14, borderWidth: 1, borderColor: p.accent, backgroundColor: p.accentSubtle },
    referTitle: { color: p.textPrimary },
}));
