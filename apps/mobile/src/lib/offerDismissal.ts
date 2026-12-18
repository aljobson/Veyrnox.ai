// Only the panel yielding its native modal waits here. Never carry a prompt or a quote.
const listeners = new Map<() => void, (() => void) | undefined>();
export function afterOfferDismissal(listener: () => void, onNavigate?: () => void) {
    listeners.set(listener, onNavigate);
    return () => { listeners.delete(listener); };
}
export function offerDismissed() {
    const waiting = [...listeners.keys()];
    listeners.clear();
    waiting.forEach(resume => resume());
}
// Leaving for another screen retires the handoff without reopening the native form.
export function offerNavigated() {
    const waiting = [...listeners.values()];
    listeners.clear();
    waiting.forEach(close => close?.());
}
export function hasWaitingPanel() {
    return listeners.size > 0;
}
