import { useSyncExternalStore } from 'react';
import { getCacheUser, subscribeCacheUser } from '../../appCache';

// Whether a music video can be made now, as last read for this account. useVideosAvailable.ts reads it.
const FRESH_MS = 5 * 60_000;
export type VideosState = 'on' | 'off' | 'unknown';
let state: VideosState = 'unknown', readAt = 0, flight: Promise<void> | null = null, epoch = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
subscribeCacheUser(() => { state = 'unknown'; readAt = 0; flight = null; epoch++; emit(); });
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => state;

export const knownVideosState = (): VideosState => state;
export const useKnownVideosState = (): VideosState => useSyncExternalStore(subscribe, snapshot, snapshot);
/** Reads it once, unless it was read a short time ago. */
export function readVideosState(read: () => Promise<VideosState>): void {
    if (!getCacheUser() || flight || Date.now() - readAt < FRESH_MS) return;
    const ticket = epoch;
    flight = read().then(found => {
        if (ticket !== epoch) return;
        flight = null;
        // A failed read says nothing new about the last known answer.
        if (found === 'unknown') return;
        state = found; readAt = Date.now(); emit();
    });
}
/** A route that just answered "off" is believed at once. */
export function noteVideosOff(): void { epoch++; flight = null; state = 'off'; readAt = Date.now(); emit(); }
export function resetVideosState(): void { state = 'unknown'; readAt = 0; flight = null; epoch++; }
