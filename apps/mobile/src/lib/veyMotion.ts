// Vey's moods, and the one-time celebration events the CelebrationHost shows. Motion only: nothing here buys, grants
// or changes anything.
export type VeyMood = 'idle' | 'hop' | 'cheer' | 'clap' | 'worried' | 'working' | 'wave';

export type CelebrationKind = 'firstCreation' | 'firstVideo' | 'afterOnboarding' | 'success';
export type ReadyResult = {
    jobId: string;
    momentId?: string;
    mime: string;
    url?: string;
    credits?: number | null;
    modelId?: string;
    prompt?: string;
    count?: number;
    index?: number;
};
export type CelebrationEvent = { onShown: () => void; onDone: () => void } & (
    { kind: CelebrationKind; ready?: ReadyResult } | { kind: 'winsMilestone'; milestone: import('./yourWins').MilestoneKey }
);
let outstanding = 0;
const idleListeners = new Set<() => void>();
export const celebrationBusy = () => outstanding > 0;
export function onCelebrationIdle(listener: () => void): () => void {
    idleListeners.add(listener);
    return () => { idleListeners.delete(listener); };
}
const celebrations = new Set<(event: CelebrationEvent) => void>();
export function emitCelebration(event: CelebrationEvent): boolean {
    if (!celebrations.size) return false;
    outstanding++;
    let finished = false;
    const tracked = { ...event, onDone: () => {
        if (finished) return;
        finished = true;
        outstanding--;
        event.onDone();
        if (!outstanding) idleListeners.forEach(listener => listener());
    } };
    celebrations.forEach((listener) => listener(tracked));
    return true;
}
export function onCelebrate(listener: (event: CelebrationEvent) => void): () => void {
    celebrations.add(listener);
    return () => {
        celebrations.delete(listener);
    };
}

export type ReadyFailure = { momentId: string; count: number; index?: number; jobId: string; receiptKnown: boolean };
const readyFailures = new Set<(failure: ReadyFailure) => void>();
export function emitReadyFailure(failure: ReadyFailure): void { readyFailures.forEach(listener => listener(failure)); }
export function onReadyFailure(listener: (failure: ReadyFailure) => void): () => void {
    readyFailures.add(listener);
    return () => { readyFailures.delete(listener); };
}

const winsCancellations = new Set<() => void>();
export function onCancelWinsCelebrations(listener: () => void): () => void {
    winsCancellations.add(listener);
    return () => { winsCancellations.delete(listener); };
}
export function cancelWinsCelebrations(): void {
    winsCancellations.forEach(listener => listener());
}

// Isolate event-bus state between tests after unmounting every host.
export function resetCelebrationsForTests(): void {
    outstanding = 0;
    celebrations.clear();
    idleListeners.clear();
    winsCancellations.clear();
    readyFailures.clear();
}
