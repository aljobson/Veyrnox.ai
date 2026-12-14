import { createContext, useEffect, useMemo, useRef, type ComponentRef } from 'react';
import type { LayoutChangeEvent, ScrollView } from 'react-native';
import { useReducedMotion } from '../../ui/useReducedMotion';
// The price stands below the form, and the tray is often too low to show both. The form says where its price area is and
// when it matters; the panel that scrolls brings it into view.
export type PriceInView = { place(y: number | null): void; show(): void; stop(): void };
export const PriceInViewContext = createContext<PriceInView | null>(null);

export function usePriceInView() {
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null), reduced = useReducedMotion();
    const place = useRef({ composer: 0, area: null as number | null, following: false, reduced });
    useEffect(() => { place.current.reduced = reduced; }, [reduced]);
    return useMemo(() => {
        // Past the end the native scroll view stops at its last position, so a short price area ends at the bottom edge.
        const move = () => {
            const { composer, area, following, reduced: still } = place.current;
            if (following && area !== null) scroll.current?.scrollTo({ y: composer + area, animated: !still });
        };
        const price: PriceInView = {
            place: y => { place.current.area = y; move(); },
            show: () => { place.current.following = true; move(); },
            stop: () => { place.current.following = false; },
        };
        return { price, scroll, resized: move,
            composerMoved: (event: LayoutChangeEvent) => { place.current.composer = event.nativeEvent.layout.y; move(); } };
    }, []);
}
