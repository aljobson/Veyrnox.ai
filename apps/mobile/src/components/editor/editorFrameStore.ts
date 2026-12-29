import { useMemo, useSyncExternalStore } from 'react';

// Created once per editor session. A tick only notifies playback consumers.
export function createFrameStore(initial = 0, keepBoth = false) {
    let frame = initial;
    const listeners = new Set<() => void>();
    // One lifetime for each opening choice. Revocation cannot wait for React cleanup.
    const players = new Set<{ outgoing?(): boolean; stop(): boolean | void; pause(): void; valid(): boolean }>();
    const comparison = {
        // A stationary sample supersedes any time accrued during a media stall.
        anchor: null as null | { id: string; frame: number; fractionMs: number },
        finishedJoin: null as null | ((id: string) => boolean),
        pauseVerified: null as null | ((id: string) => void),
        keepBoth, live: true, held: false, players,
        retire() {
            comparison.live = false;
            for (const player of players) player.stop();
        },
        handoff() {
            // Stop the owner before notifying React. The prepared successor stays muted.
            let stopped = true;
            for (const player of players) {
                if (player.outgoing && !player.outgoing()) continue;
                if (player.stop() === false) stopped = false;
            }
            return stopped;
        },
        pause() {
            comparison.held = true;
            for (const player of players) player.pause();
        },
        valid() {
            return comparison.live && [...players].every(player => player.valid());
        },
    };
    return {
        comparison,
        get: () => frame,
        set: (next: number) => {
            if (next === frame) return;
            frame = next;
            listeners.forEach(listener => listener());
        },
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
    };
}
export type FrameStore = ReturnType<typeof createFrameStore>;
export const useEditorFrame = (store: FrameStore) => useSyncExternalStore(store.subscribe, store.get, store.get);

/**
 * The store as a preview should see it. A covered preview hears nothing within a clip, moves on when `shot` changes so
 * the right clips stay loaded, and catches up when it is shown.
 */
export function useVisibleFrames(store: FrameStore, visible: boolean, shot: (frame: number) => number): FrameStore {
    const covered = () => visible ? null : shot(store.get());
    const current = useSyncExternalStore(store.subscribe, covered, covered);
    return useMemo(() => {
        if (current === null) return store;
        const last = store.get();
        return { ...store, get: () => last, subscribe: () => () => {} };
    }, [store, current]);
}
