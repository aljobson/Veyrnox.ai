export type PaywallReason = 'first' | 'low' | 'depleted' | 'plan';
export type CreateKind = 'song' | 'video' | 'image' | 'edit' | 'studio';
type Price = { balance: number; price: number; plan: boolean; musicLocked?: boolean };

export function createDecision({ balance, price, plan, musicLocked }: Price) {
    if (musicLocked) return 'plan';
    if (!Number.isSafeInteger(price) || price < 0) return 'wait';
    if (!Number.isSafeInteger(balance)) return 'wait';
    if (!price && !plan && balance <= 0) return 'plan';
    if (balance >= price) return 'send';
    return !plan && balance <= 0 ? 'plan' : 'credits';
}

let paid = false;
export function setOfferAccess(value: boolean) { paid = value; }

// A daily allowance can reduce the quoted cost, never grant account access.
export function needsPlanForQuote(balance: number | null, price: number | null) {
    return price === 0 && balance === 0 && !paid;
}

type Route = 'plan' | 'planSheet' | 'credits' | 'depleted';
type Listener = (kind: CreateKind) => void;
const routes: Record<Route, Set<Listener>> = { plan: new Set(), planSheet: new Set(), credits: new Set(), depleted: new Set() };
export function listenForOffer(route: Route, listener: Listener) {
    routes[route].add(listener);
    return () => { routes[route].delete(listener); };
}
// A server shortfall is authoritative even if our last balance covered the quote.
export function requestShortfall(kind: CreateKind, balance: number) {
    const route = balance > 0 ? 'credits' : !paid ? 'plan' : 'depleted';
    routes[route].forEach(listener => listener(kind));
}
export function requestOffer(kind: CreateKind, price: Omit<Price, 'plan'>) {
    const decision = createDecision({ ...price, plan: paid });
    if (decision === 'send' || decision === 'wait') return;
    // A model-specific refusal still wins over a cached general entitlement.
    const route = price.musicLocked && paid ? 'planSheet'
        : decision === 'credits' && price.balance <= 0 ? 'depleted' : decision;
    routes[route].forEach(listener => listener(kind));
}
