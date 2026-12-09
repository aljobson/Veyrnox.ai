import { useEffect, useState, type RefObject } from 'react';
import { Dimensions } from 'react-native';

/** Anything a View ref can be: only the one method the check needs. */
export interface Measurable { measureInWindow?(callback: (x: number, y: number, width: number, height: number) => void): void }

// Which preview tiles are scrolled into view. A scroll view calls `emitScrollTick` as it moves; a tile that asks `useOnScreen`
// re-measures itself against the window then. Cheap (one measure per tile per tick) and it works for nested and horizontal scrollers.
const listeners = new Set<() => void>();
export const emitScrollTick = (): void => { listeners.forEach((listener) => listener()); };

/** A throttled scroll handler: at most one tick per `ms`. */
export function scrollTicker(ms = 150): () => void {
    let last = 0;
    return () => { const now = Date.now(); if (now - last >= ms) { last = now; emitScrollTick(); } };
}

/** True while the view is inside the window. `enabled` false skips all measuring. A host that cannot measure counts as on screen. */
export function useOnScreen(ref: RefObject<Measurable | null>, enabled = true): boolean {
    const [onScreen, setOnScreen] = useState(false);
    useEffect(() => {
        if (!enabled) { setOnScreen(false); return; }
        const check = () => {
            const view = ref.current;
            if (!view || typeof view.measureInWindow !== 'function') { setOnScreen(true); return; }
            view.measureInWindow((x, y, width, height) => {
                const { width: windowWidth, height: windowHeight } = Dimensions.get('window');
                setOnScreen(width > 0 && height > 0 && y + height > 0 && y < windowHeight && x + width > 0 && x < windowWidth);
            });
        };
        check();
        const later = setTimeout(check, 400);
        listeners.add(check);
        return () => { clearTimeout(later); listeners.delete(check); };
    }, [ref, enabled]);
    return onScreen;
}
