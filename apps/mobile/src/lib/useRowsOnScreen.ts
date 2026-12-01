import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useFocusEffect } from 'expo-router';

/** Which rows a scroll of this height and offset shows, at least in part. */
export function rowsInView(rows: ReadonlyMap<string, { readonly y: number; readonly height: number }>, top: number, height: number): string[] {
    return [...rows].filter(([, row]) => row.y < top + height && row.y + row.height > top).map(([id]) => id);
}

// For a screen whose rows sit directly in a scroll view (not a list): the rows on screen now, and none while the
// screen is behind another one or the app is in the background.
export function useRowsOnScreen() {
    const rows = useRef(new Map<string, { y: number; height: number }>()).current;
    const view = useRef({ top: 0, height: 0 });
    const [ids, setIds] = useState<readonly string[]>([]);
    const [focused, setFocused] = useState(false);
    const [active, setActive] = useState(AppState.currentState !== 'background');
    useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
    useEffect(() => {
        const sub = AppState.addEventListener('change', value => setActive(value === 'active'));
        return () => sub.remove();
    }, []);
    const refresh = useCallback(() => {
        const next = rowsInView(rows, view.current.top, view.current.height);
        setIds(old => old.length === next.length && old.every((id, n) => id === next[n]) ? old : next);
    }, [rows]);
    const onLayout = useCallback((event: LayoutChangeEvent) => { view.current.height = event.nativeEvent.layout.height; refresh(); }, [refresh]);
    const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => { view.current.top = event.nativeEvent.contentOffset.y; refresh(); }, [refresh]);
    const onRow = (id: string) => (event: LayoutChangeEvent) => {
        const { y, height } = event.nativeEvent.layout;
        rows.set(id, { y, height });
        refresh();
    };
    return { scroll: { onLayout, onScroll, scrollEventThrottle: 100 }, onRow, isMoving: (id: string) => focused && active && ids.includes(id) };
}
