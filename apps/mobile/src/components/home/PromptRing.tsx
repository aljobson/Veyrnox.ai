import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { alpha, ds, vividHue, type Scheme, type VividHue } from '../../theme';
import { themedStyles, useThemedStyles } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';

// The home prompt box wears the brand hues (owner, 2026-12-24): a ring and a soft glow, brighter while the box is in use.
// The colours travel once on arrival and once on focus, under 5 s each, so there is nothing to pause. Reduced motion keeps them still.
const TURN_MS = 4500;
const RING = 2;
const HUES: readonly VividHue[] = ['teal', 'blue', 'purple', 'pink', 'orange'];

function hueColour(hue: VividHue, scheme: Scheme): string {
    const tone = vividHue(hue, scheme);
    return scheme === 'dark' ? tone.glow : tone.fill;
}

export function PromptRing({ active, children }: { readonly active: boolean; readonly children: ReactNode }) {
    const styles = useThemedStyles(sheets);
    const reduced = useReducedMotion();
    const [width, setWidth] = useState(0);
    const [turn] = useState(() => new Animated.Value(0));

    const measured = width > 0;
    const arrived = useRef(false);

    useEffect(() => {
        const leaving = !active && arrived.current;
        if (reduced || !measured || leaving) return;
        arrived.current = true;
        turn.setValue(0);
        Animated.timing(turn, { toValue: 1, duration: TURN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }, [active, reduced, measured, turn]);

    useEffect(() => () => turn.stopAnimation(), [reduced, turn]);

    return (
        <View style={[styles.glow, active && styles.glowActive]} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
            <View style={styles.ring}>
                <Animated.View
                    testID="prompt-ring-band"
                    pointerEvents="none"
                    style={[styles.band, { width: width * 2, transform: [{ translateX: turn.interpolate({ inputRange: [0, 1], outputRange: [0, -width] }) }] }]}
                />
                {children}
            </View>
        </View>
    );
}

const sheets = themedStyles((_, __, scheme) => {
    const cycle = HUES.map((hue) => hueColour(hue, scheme));
    const shadow = (strength: number) => [
        `-8px 0 26px ${alpha(cycle[0], strength)}`,
        `0 8px 30px ${alpha(cycle[2], strength)}`,
        `8px 0 26px ${alpha(cycle[3], strength)}`,
    ].join(', ');
    return {
        glow: { borderRadius: ds.radius.lg + RING, boxShadow: shadow(scheme === 'dark' ? 0.34 : 0.2) },
        glowActive: { boxShadow: shadow(scheme === 'dark' ? 0.55 : 0.34) },
        ring: { borderRadius: ds.radius.lg + RING, padding: RING, overflow: 'hidden' },
        // Two identical cycles side by side, so sliding by one width ends where it began.
        band: { position: 'absolute', top: 0, bottom: 0, left: 0, experimental_backgroundImage: `linear-gradient(90deg, ${[...cycle, ...cycle, cycle[0]].join(', ')})` },
    };
});
