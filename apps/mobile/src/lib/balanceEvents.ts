// Mounted chips refresh immediately after a credit mutation, without navigation.
type Listener = (userId: string, balance: number) => void;
const listeners = new Set<Listener>();
export function subscribeBalance(listener: Listener): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export function publishBalance(userId: string, balance: number): void {
    if (!Number.isFinite(balance)) return;
    listeners.forEach(listener => listener(userId, balance));
}

// A spend is accepted before any balance read comes back (Video Agent, Music Video). Marking it synchronously lets the
// paywall gate skip the screen change that shows the result, whether or not a balance event follows, or follows late.
const spendListeners = new Set<() => void>();
export function subscribeSpend(listener: () => void): () => void {
    spendListeners.add(listener);
    return () => { spendListeners.delete(listener); };
}
export function markSpend(): void {
    spendListeners.forEach(listener => listener());
}
