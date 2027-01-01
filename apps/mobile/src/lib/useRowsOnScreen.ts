import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useFocusEffect } from 'expo-router';

const SCROLL_EVENT_MS = 100;

interface Row { readonly y: number; readonly height: number; readonly parent?: string }

/** Where a scroll view's rows are, kept outside React so a scroll redraws only the rows that came on or went off screen. */
export interface RowsOnScreen {
    readonly scroll: {
        readonly scrollEventThrottle: number;
        onLayout(event: LayoutChangeEvent): void;
        onScroll(event: NativeSyntheticEvent<NativeScrollEvent>): void;
    };
    /** Layout handler for a row. `parent` is the measured row that holds it, when it does not sit directly in the scroll. */
    onRow(id: string, parent?: string): (event: LayoutChangeEvent) => void;
    /** Part of the row is on screen, and the screen is the one in front. */
    isMoving(id: string): boolean;
    /** The row is within this many screens of what is showing. */
    isNear(id: string, screens: number): boolean;
    setFocused(value: boolean): void;
    setActive(value: boolean): void;
    subscribe(listener: () => void): () => void;
}

export function createRowsOnScreen(): RowsOnScreen {
    const rows = new Map<string, Row>();
    const listeners = new Set<() => void>();
    let top = 0, height = 0, focused = false, active = false;
    const changed = () => listeners.forEach(listener => listener());
    const within = (id: string, margin: number) => {
        const row = rows.get(id);
        if (!row) return false;
        const parent = row.parent === undefined ? { y: 0 } : rows.get(row.parent);
        if (!parent) return false;
        const y = parent.y + row.y;
        return y < top + height + margin && y + row.height > top - margin;
    };
    return {
        scroll: {
            scrollEventThrottle: SCROLL_EVENT_MS,
            onLayout: event => { height = event.nativeEvent.layout.height; changed(); },
            onScroll: event => { top = event.nativeEvent.contentOffset.y; changed(); },
        },
        onRow: (id, parent) => event => {
            const { y, height: rowHeight } = event.nativeEvent.layout;
            rows.set(id, { y, height: rowHeight, parent });
            changed();
        },
        isMoving: id => focused && active && within(id, 0),
        isNear: (id, screens) => within(id, height * screens),
        setFocused: value => { focused = value; changed(); },
        setActive: value => { active = value; changed(); },
        subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
}

// For a screen whose rows sit in a scroll view (not a list). Nothing moves while the screen is behind another one or the
// app is in the background.
export function useRowsOnScreen(): RowsOnScreen {
    const [rows] = useState(createRowsOnScreen);
    useFocusEffect(useCallback(() => { rows.setFocused(true); return () => rows.setFocused(false); }, [rows]));
    useEffect(() => {
        rows.setActive(AppState.currentState !== 'background');
        const sub = AppState.addEventListener('change', value => rows.setActive(value === 'active'));
        return () => sub.remove();
    }, [rows]);
    return rows;
}

export const useRowMoving = (rows: RowsOnScreen, id: string): boolean => useSyncExternalStore(rows.subscribe, () => rows.isMoving(id));
export const useRowNear = (rows: RowsOnScreen, id: string, screens: number): boolean => useSyncExternalStore(rows.subscribe, () => rows.isNear(id, screens));
