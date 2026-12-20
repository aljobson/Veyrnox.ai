import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { ds, fonts } from '../theme';
import { t } from '../lib/i18n';
import { EASE_IN_OUT, EASE_OUT } from '../lib/motionCurves';
import { WAVE_INK, WAVE_LAYERS, WAVE_MARK_ACCENT, WAVE_SPLASH_COLOR } from '../lib/authWaves';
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
const LOGO_GAP = 10;
// The burst behind the logo: rings of the wave colours spread out from the mark, and small sparkles twinkle around the name.
export const INTRO_BURST_MS = INTRO_MARK_MS + INTRO_NAME_MS + INTRO_HOLD_MS;
const MARK_OVERSHOOT = Easing.out(Easing.back(2.2));
const RING_SIZE = 140;
const RING_GROWTH = 7;
const RING_SPAN = 0.62;
const RINGS = [
    { color: WAVE_LAYERS[1].color, from: 0 },
    { color: WAVE_LAYERS[2].color, from: 0.14 },
    { color: WAVE_MARK_ACCENT, from: 0.28 },
] as const;
const SPARKLE_SPAN = 0.34;
// Where each sparkle sits from the centre of the screen, in points, and when in the burst it twinkles.
const SPARKLES = [
    { x: -168, y: -54, size: 9, from: 0.3, color: WAVE_MARK_ACCENT },
    { x: -92, y: 50, size: 6, from: 0.42, color: WAVE_INK },
    { x: -18, y: -64, size: 7, from: 0.5, color: WAVE_INK },
    { x: 64, y: 54, size: 9, from: 0.4, color: WAVE_MARK_ACCENT },
    { x: 132, y: -50, size: 6, from: 0.58, color: WAVE_INK },
    { x: 170, y: 26, size: 8, from: 0.64, color: WAVE_MARK_ACCENT },
] as const;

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
// it while rings of colour and a few sparkles burst around it, then the cover lifts away with a curved edge. Only
// transforms and opacity animate. Reduce Motion shows the logo still, with no burst, and fades the cover; a screen reader skips it, because the sign-in screen is the real content.
export function AuthIntro({ ready, onReveal, onDone }: AuthIntroProps) {
    const { width, height } = useWindowDimensions();
    const reduced = useReducedMotionResolved();
    const mark = useRef(new Animated.Value(0)).current;
    const name = useRef(new Animated.Value(0)).current;
    const leave = useRef(new Animated.Value(0)).current;
    const burst = useRef(new Animated.Value(0)).current;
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
                Animated.timing(mark, { toValue: 1, duration: INTRO_MARK_MS, easing: MARK_OVERSHOOT, useNativeDriver: true }),
                Animated.timing(name, { toValue: 1, duration: INTRO_NAME_MS, easing: EASE_OUT, useNativeDriver: true }),
                Animated.delay(INTRO_HOLD_MS),
            ]);
        if (reduced) { mark.setValue(1); name.setValue(1); }
        const magic = Animated.timing(burst, { toValue: 1, duration: INTRO_BURST_MS, easing: Easing.linear, useNativeDriver: true });
        if (!reduced) magic.start();
        const leaveNow = () => { reveal.current(); exit.start(finish); };
        arrive.start(({ finished }) => { if (finished && live) leaveNow(); });
        const skip = (on: boolean) => { if (on && live) { arrive.stop(); magic.stop(); exit.stop(); reveal.current(); finish(); } };
        AccessibilityInfo.isScreenReaderEnabled().then(skip, () => {});
        const reader = AccessibilityInfo.addEventListener('screenReaderChanged', skip);
        return () => { live = false; arrive.stop(); magic.stop(); exit.stop(); reader.remove(); };
    }, [ready, reduced, mark, name, leave, burst]);

    // Taller than the screen, with a deeply rounded bottom, so lifting it shows the page through a curved edge.
    const coverHeight = height + width / 2;
    const lift = reduced === false ? leave.interpolate({ inputRange: [0, 1], outputRange: [0, -coverHeight] }) : 0;
    const fade = reduced === false ? 1 : leave.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
    const leaving = leave.interpolate({ inputRange: [0, 0.25], outputRange: [1, 0], extrapolate: 'clamp' });
    const logoFade = Animated.multiply(mark, leaving);
    // The rings spread from the middle of the mark, which sits left of centre by half the name beside it.
    const markX = width / 2 - (NAME_WIDTH + LOGO_GAP) / 2;
    return (
        <View style={[styles.frame, { width, height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Animated.View style={[styles.cover, { left: -width / 2, width: width * 2, height: coverHeight, borderBottomLeftRadius: width, borderBottomRightRadius: width, opacity: fade, transform: [{ translateY: lift }] }]} />
            <Animated.View pointerEvents="none" testID="auth-intro-burst" style={[styles.burst, { width, height, opacity: leaving }]}>
                {RINGS.map(ring => {
                    const spread = [ring.from, ring.from + RING_SPAN];
                    return (
                        <Animated.View key={ring.color} style={[styles.ring, {
                            left: markX - RING_SIZE / 2,
                            top: height / 2 - RING_SIZE / 2,
                            backgroundColor: ring.color,
                            opacity: burst.interpolate({ inputRange: [ring.from, ring.from + 0.01, ring.from + RING_SPAN], outputRange: [0, 0.6, 0], extrapolate: 'clamp' }),
                            transform: [{ scale: burst.interpolate({ inputRange: spread, outputRange: [0.2, RING_GROWTH], extrapolate: 'clamp' }) }],
                        }]} />
                    );
                })}
                {SPARKLES.map(sparkle => {
                    const twinkle = [sparkle.from, sparkle.from + SPARKLE_SPAN / 2, sparkle.from + SPARKLE_SPAN];
                    return (
                        <Animated.View key={sparkle.from} style={{
                            position: 'absolute',
                            left: width / 2 + sparkle.x - sparkle.size / 2,
                            top: height / 2 + sparkle.y - sparkle.size / 2,
                            width: sparkle.size,
                            height: sparkle.size,
                            borderRadius: 1.5,
                            backgroundColor: sparkle.color,
                            opacity: burst.interpolate({ inputRange: twinkle, outputRange: [0, 1, 0], extrapolate: 'clamp' }),
                            transform: [
                                { scale: burst.interpolate({ inputRange: twinkle, outputRange: [0.3, 1.5, 0.6], extrapolate: 'clamp' }) },
                                { rotate: burst.interpolate({ inputRange: [twinkle[0], twinkle[2]], outputRange: ['45deg', '135deg'], extrapolate: 'clamp' }) },
                            ],
                        }} />
                    );
                })}
            </Animated.View>
            <Animated.View pointerEvents="none" style={[styles.logo, { width, height, opacity: logoFade }]}>
                <Animated.View style={{ transform: [
                    { scale: mark.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) },
                    { rotate: mark.interpolate({ inputRange: [0, 1], outputRange: ['-24deg', '0deg'] }) },
                ] }}>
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
    burst: { position: 'absolute', top: 0, left: 0 },
    ring: { position: 'absolute', width: RING_SIZE, height: RING_SIZE, borderRadius: RING_SIZE / 2 },
    logo: { position: 'absolute', top: 0, left: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: LOGO_GAP },
    mark: { width: MARK_SIZE, height: MARK_SIZE * 0.94 },
    nameSlot: { width: NAME_WIDTH, overflow: 'hidden' },
    name: { fontFamily: fonts.displayBlack, fontSize: NAME_SIZE, letterSpacing: -0.2, color: WAVE_INK },
    ai: { color: WAVE_MARK_ACCENT },
});
