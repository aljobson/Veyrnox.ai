import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { ds, fonts } from '../theme';
import { t } from '../lib/i18n';
import { EASE_IN_OUT, EASE_OUT } from '../lib/motionCurves';
import { WAVE_INK, WAVE_MARK_ACCENT, WAVE_SPLASH_COLOR } from '../lib/authWaves';
import { useReducedMotionResolved } from './ui/useReducedMotion';

export const INTRO_MARK_MS = 360;
export const INTRO_NAME_MS = 420;
export const INTRO_HOLD_MS = 450;
export const INTRO_WIPE_MS = 750;
// If the screen underneath stays not ready for this long, the cover leaves anyway: it must not block signing in.
export const INTRO_GIVE_UP_MS = 6000;
const MARK_SIZE = 56;
const NAME_SIZE = 34;
const NAME_WIDTH = 232;

let played = false;
// The intro plays once per launch, the first time the sign-in screen opens on its own.
export function claimAuthIntro(): boolean {
    if (played) return false;
    played = true;
    return true;
}
export function resetAuthIntroForTests(): void {
    played = false;
}

interface AuthIntroProps {
    /** True once the screen underneath is ready to be shown. The intro holds on its plain colour until then. */
    ready: boolean;
    /** The cover starts to leave: what is underneath can start its own entrance. */
    onReveal(): void;
    onDone(): void;
}

// The opening of the sign-in screen: a plain cover in the waves' colour, the mark arrives, the name slides out beside
// it, then the cover lifts away with a curved edge. Only transforms and opacity animate. Reduce Motion shows the logo
// still and fades the cover; a screen reader skips it, because the sign-in screen is the real content.
export function AuthIntro({ ready, onReveal, onDone }: AuthIntroProps) {
    const { width, height } = useWindowDimensions();
    const reduced = useReducedMotionResolved();
    const mark = useRef(new Animated.Value(0)).current;
    const name = useRef(new Animated.Value(0)).current;
    const leave = useRef(new Animated.Value(0)).current;
    const reveal = useRef(onReveal);
    reveal.current = onReveal;
    const done = useRef(onDone);
    done.current = onDone;

    const ended = useRef(false);
    useEffect(() => {
        if (ended.current) return;
        if (!ready || reduced === null) {
            // The give-up clock runs only while the intro is waiting, so it can never cut an exit that is playing.
            const giveUp = setTimeout(() => {
                if (ended.current) return;
                ended.current = true;
                reveal.current();
                done.current();
            }, INTRO_GIVE_UP_MS);
            return () => clearTimeout(giveUp);
        }
        let live = true;
        const finish = () => {
            if (!live || ended.current) return;
            ended.current = true;
            done.current();
        };
        const exit = Animated.timing(leave, { toValue: 1, duration: reduced ? ds.motion.state : INTRO_WIPE_MS, easing: reduced ? EASE_OUT : EASE_IN_OUT, useNativeDriver: true });
        const arrive = reduced
            ? Animated.delay(INTRO_MARK_MS + INTRO_NAME_MS + INTRO_HOLD_MS)
            : Animated.sequence([
                Animated.timing(mark, { toValue: 1, duration: INTRO_MARK_MS, easing: EASE_OUT, useNativeDriver: true }),
                Animated.timing(name, { toValue: 1, duration: INTRO_NAME_MS, easing: EASE_OUT, useNativeDriver: true }),
                Animated.delay(INTRO_HOLD_MS),
            ]);
        if (reduced) { mark.setValue(1); name.setValue(1); }
        const leaveNow = () => { reveal.current(); exit.start(finish); };
        arrive.start(({ finished }) => { if (finished && live) leaveNow(); });
        const skip = (on: boolean) => { if (on && live) { arrive.stop(); exit.stop(); reveal.current(); finish(); } };
        AccessibilityInfo.isScreenReaderEnabled().then(skip, () => {});
        const reader = AccessibilityInfo.addEventListener('screenReaderChanged', skip);
        return () => { live = false; arrive.stop(); exit.stop(); reader.remove(); };
    }, [ready, reduced, mark, name, leave]);

    // Taller than the screen, with a deeply rounded bottom, so lifting it shows the page through a curved edge.
    const coverHeight = height + width / 2;
    const lift = reduced === false ? leave.interpolate({ inputRange: [0, 1], outputRange: [0, -coverHeight] }) : 0;
    const fade = reduced === false ? 1 : leave.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
    const logoFade = Animated.multiply(mark, leave.interpolate({ inputRange: [0, 0.25], outputRange: [1, 0], extrapolate: 'clamp' }));
    return (
        <View style={[styles.frame, { width, height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Animated.View style={[styles.cover, { left: -width / 2, width: width * 2, height: coverHeight, borderBottomLeftRadius: width, borderBottomRightRadius: width, opacity: fade, transform: [{ translateY: lift }] }]} />
            <Animated.View pointerEvents="none" style={[styles.logo, { width, height, opacity: logoFade }]}>
                <Animated.View style={{ transform: [{ scale: mark.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
                    <Image source={require('../../assets/logo-mark.png')} style={styles.mark} tintColor={WAVE_INK} contentFit="contain" />
                </Animated.View>
                <View style={styles.nameSlot}>
                    <Animated.View style={{ opacity: name, transform: [{ translateX: name.interpolate({ inputRange: [0, 1], outputRange: [-NAME_WIDTH, 0] }) }] }}>
                        {/* Part of the brand mark, like Logo: a fixed-size picture of the name, so it does not follow the system text size. */}
                        <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1}>
                            {t('logo.vEYRNOX')}<Text style={styles.ai}>{t('logo.ai')}</Text>
                        </Text>
                    </Animated.View>
                </View>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    cover: { position: 'absolute', top: 0, backgroundColor: WAVE_SPLASH_COLOR },
    // Sized from the window, so the logo centres on the screen whatever height the parent has.
    frame: { position: 'absolute', top: 0, left: 0 },
    logo: { position: 'absolute', top: 0, left: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
    mark: { width: MARK_SIZE, height: MARK_SIZE * 0.94 },
    nameSlot: { width: NAME_WIDTH, overflow: 'hidden' },
    name: { fontFamily: fonts.displayBlack, fontSize: NAME_SIZE, letterSpacing: -0.2, color: WAVE_INK },
    ai: { color: WAVE_MARK_ACCENT },
});
