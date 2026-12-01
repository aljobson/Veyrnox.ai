import { useEffect, useSyncExternalStore } from 'react';
import { Animated, Easing } from 'react-native';

// Library previews move while they are on screen. One switch stops them all: motion that does not stop by itself
// needs a pause control. Nothing is stored; the next start of the app shows previews again.
let paused = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function setPreviewsPaused(value: boolean) { paused = value; listeners.forEach(listener => listener()); }
export const usePreviewsPaused = () => useSyncExternalStore(subscribe, () => paused);

const REEL_MS = 1800;
// One clock for every tape on screen, so a long list runs one animation instead of one per reel.
const clock = new Animated.Value(0);
let users = 0;
let loop: Animated.CompositeAnimation | null = null;
export function usePreviewClock(moving: boolean) {
    useEffect(() => {
        if (!moving) return;
        if (users++ === 0) {
            clock.setValue(0);
            loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: REEL_MS, easing: Easing.linear, useNativeDriver: true }));
            loop.start();
        }
        return () => { if (--users === 0) { loop?.stop(); loop = null; } };
    }, [moving]);
    return clock;
}
