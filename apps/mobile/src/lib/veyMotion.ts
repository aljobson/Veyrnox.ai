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
    /** Where the card's button goes when the result is not a job page, such as a song or a music video. */
    target?: { pathname: '/music/[id]' | '/music/videos/[id]'; params: { id: string } };
    /** The jobs inside this result (a song's takes, a video's join), so none of them is celebrated a second time. */
    members?: readonly string[];
};
export type CelebrationEvent = { onShown: () => void; onDone: () => void } & (
    { kind: CelebrationKind; ready?: ReadyResult } | { kind: 'winsMilestone'; milestone: import('./yourWins').MilestoneKey }
    | { kind: 'moment'; id: string; title: string }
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
let moments = 0;
/** A win that is not a creation: a purchase, a check-in, a published post. `title` is already in the person's language. */
export function celebrateMoment(title: string): boolean {
    return emitCelebration({ kind: 'moment', id: `moment-${++moments}`, title, onShown: () => {}, onDone: () => {} });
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
