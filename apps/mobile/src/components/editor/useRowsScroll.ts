import { useMemo, useRef, type ComponentRef } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

/** The up and down scrolling of the timeline's rows, for the timeline drawn inside it. */
export type RowsScroll = { y(): number; height(): number; to(y: number, animated: boolean): void };

export function useRowsScroll() {
    const view = useRef<ComponentRef<typeof ScrollView>>(null), at = useRef({ y: 0, height: 0 }), drag = useRef({ held: false, scrolling: false });
    return useMemo(() => {
        const rowsScroll: RowsScroll = {
            y: () => at.current.y, height: () => at.current.height,
            // Scrolling at once is known at once: the next tick of a drag counts on from here.
            to: (y, animated) => {
                if (!animated) { at.current = { ...at.current, y }; drag.current = { ...drag.current, scrolling: drag.current.held }; }
                view.current?.scrollTo({ y, animated });
            },
        };
        return {
            rowsScroll,
            // Straight to the native view, so a quick drag on a clip is not taken for a scroll while the screen redraws.
            hold: (held: boolean) => { drag.current = { held, scrolling: false }; view.current?.setNativeProps?.({ scrollEnabled: !held }); },
            props: {
                ref: view, scrollEventThrottle: 16,
                // The phone reports a scroll a moment late. While a held clip scrolls the rows, that would put them back a step.
                onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => { if (!drag.current.scrolling) at.current = { ...at.current, y: event.nativeEvent.contentOffset.y }; },
                onLayout: (event: LayoutChangeEvent) => { at.current = { ...at.current, height: event.nativeEvent.layout.height }; },
            },
        };
    }, []);
}
