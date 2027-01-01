import { useSyncExternalStore } from 'react';

/** One value that changes often. Only what reads it with useStored redraws, never the screen that owns it. */
export interface ValueStore<T> {
    get(): T;
    set(next: T): void;
    subscribe(listener: () => void): () => void;
}

export function createValueStore<T>(initial: T, same: (a: T, b: T) => boolean = Object.is): ValueStore<T> {
    let now = initial;
    const listeners = new Set<() => void>();
    return {
        get: () => now,
        set(next) {
            if (same(now, next)) return;
            now = next;
            listeners.forEach(listener => listener());
        },
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
}

export const useStored = <T>(store: ValueStore<T>): T => useSyncExternalStore(store.subscribe, store.get);
