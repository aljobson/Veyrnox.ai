import { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Canvas, Path, Rect } from '@shopify/react-native-skia';
import { ds } from '../theme';
import { EASE_IN_OUT, EASE_OUT } from '../lib/motionCurves';
import { WAVE_BAND_MIN, WAVE_LAYERS, WAVE_TOP_COLOR, waveCanvasWidth, wavePath, waveTravel } from '../lib/authWaves';
import { useReducedMotionResolved } from './ui/useReducedMotion';

export type AuthWaveShape = 'signIn' | 'signUp';
export const WAVE_ENTER_MS = 900;
export const WAVE_MORPH_MS = 700;
// Each layer starts its drop a little after the one behind it, and all have landed when the entrance ends.
const ENTER_STAGGER = 0.12;
const ENTER_SPAN = 1 - ENTER_STAGGER * (WAVE_LAYERS.length - 1);
// The band reaches this far above the screen, so pulling the page down past its top shows more wave, not the page colour.
const OVERSCROLL = 400;

interface AuthWavesProps {
    shape: AuthWaveShape;
    /** The band's height below the status bar. The screen measures its heading and asks for enough to cover it. */
    height?: number;
    /** The page's scroll offset, so the band leaves with the heading it sits behind. */
    scrollY?: Animated.Value;
    /** False while a splash still covers the screen: the waves wait and drop in as it leaves. */
    start?: boolean;
}

// Decoration behind the heading of the sign-in and email screens. The back layer is in place from the first frame, because
// white words sit on it; the layers in front drop in over it once, then all slide to a second shape when the screen
// changes between signing in and signing up. Only transforms and opacity animate, on the native driver.
// Reduce Motion fades the front layers in where they rest and changes shape without travel.
export function AuthWaves({ shape, height: asked = WAVE_BAND_MIN, scrollY, start = true }: AuthWavesProps) {
    const { width } = useWindowDimensions();
    const { top } = useSafeAreaInsets();
    const reduced = useReducedMotionResolved();
    const target = shape === 'signUp' ? 1 : 0;
    const enter = useRef(new Animated.Value(0)).current;
    const morph = useRef(new Animated.Value(target)).current;
    const shown = useRef(target);
    const reducedNow = useRef(reduced);
    useEffect(() => { reducedNow.current = reduced; }, [reduced]);
    const height = top + asked;
    const drawn = height + OVERSCROLL;
    const canvasWidth = waveCanvasWidth(width);
    const layers = useMemo(() => WAVE_LAYERS.map(layer => ({
        name: layer.name,
        color: layer.color,
        path: wavePath(layer, width, asked),
        travel: waveTravel(layer, width),
    })), [width, asked]);

    useEffect(() => {
        if (reduced === null || !start) return;
        const landing = Animated.timing(enter, { toValue: 1, duration: reduced ? ds.motion.state : WAVE_ENTER_MS, easing: EASE_OUT, useNativeDriver: true });
        landing.start();
        return () => landing.stop();
    }, [reduced, start, enter]);

    useEffect(() => {
        if (shown.current === target) return;
        shown.current = target;
        // Read at the moment of the change: a preference that flips mid-travel must not strand the waves half-way.
        if (reducedNow.current !== false) {
            morph.setValue(target);
            return;
        }
        const travel = Animated.timing(morph, { toValue: target, duration: WAVE_MORPH_MS, easing: EASE_IN_OUT, useNativeDriver: true });
        travel.start();
        return () => travel.stop();
    }, [target, morph]);

    // The band moves with the page in both directions: up as it scrolls away, down with a pull past the top.
    const leave = scrollY ? scrollY.interpolate({ inputRange: [-OVERSCROLL, height], outputRange: [OVERSCROLL, -height], extrapolate: 'clamp' }) : 0;
    return (
            <Animated.View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[styles.band, { top: -OVERSCROLL, height: drawn, transform: [{ translateY: leave }] }]}
            >
                {layers.map((layer, i) => {
                    const isBack = i === 0;
                    const from = i * ENTER_STAGGER;
                    const drop = !isBack && reduced === false
                        ? enter.interpolate({ inputRange: [from, from + ENTER_SPAN], outputRange: [-drawn, 0], extrapolate: 'clamp' })
                        : 0;
                    const opacity = isBack || reduced === false ? 1 : enter;
                    const slide = morph.interpolate({ inputRange: [0, 1], outputRange: [0, layer.travel.x] });
                    const rise = morph.interpolate({ inputRange: [0, 1], outputRange: [0, layer.travel.y] });
                    return (
                        <Animated.View key={layer.name} testID={`auth-wave-${layer.name}`} style={[styles.layer, { opacity, transform: [{ translateX: slide }, { translateY: Animated.add(rise, drop) }] }]}>
                            <Canvas style={{ width: canvasWidth, height: drawn }}>
                                {/* The wave hangs below the status bar; this fills the strip above it in the same colour. */}
                                <Rect x={0} y={0} width={canvasWidth} height={top + OVERSCROLL + 1} color={layer.color} />
                                <Path path={layer.path} color={layer.color} transform={[{ translateY: top + OVERSCROLL }]} />
                            </Canvas>
                        </Animated.View>
                    );
                })}
            </Animated.View>
    );
}

// The clock is white over the waves. Only while the screen is in front: it stays mounted under whatever opens on top of
// it, and a white clock left behind would sit on that screen's pale background.
export function AuthWaveStatusBar() {
    return useIsFocused() ? <StatusBar style="light" /> : null;
}

// Drawn over the page, after the scroll view: the clock is white on these screens, so it always needs this colour behind it.
export function AuthWaveStrip() {
    const { top } = useSafeAreaInsets();
    return <View pointerEvents="none" style={[styles.strip, { height: top }]} />;
}

const styles = StyleSheet.create({
    band: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
    layer: { position: 'absolute', top: 0, left: 0 },
    strip: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: WAVE_TOP_COLOR },
});
