// Only the panel yielding its native modal waits here. Never carry a prompt or a quote.
const listeners = new Set<() => void>();
export function afterOfferDismissal(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export function offerDismissed() {
    const waiting = [...listeners];
    listeners.clear();
    waiting.forEach(resume => resume());
}
export function hasWaitingPanel() {
    return listeners.size > 0;
}
