export type PaywallReason = 'first' | 'low' | 'depleted' | 'plan';
export type CreateKind = 'song' | 'video' | 'image' | 'edit' | 'studio';
type Price = { balance: number; price: number; hard: boolean; plan: boolean; musicLocked?: boolean };

export function createDecision({ balance, price, hard, plan, musicLocked }: Price) {
    if (musicLocked) return hard ? 'plan' : 'planSheet';
    if (!Number.isSafeInteger(price) || price < 0) return 'wait';
    if (!price) return 'send';
    if (!Number.isSafeInteger(balance)) return 'wait';
    if (balance >= price) return 'send';
    return hard && !plan && balance <= 0 ? 'plan' : 'credits';
}

let paid = false;
export function setOfferAccess(value: boolean) { paid = value; }

type Route = 'plan' | 'planSheet' | 'credits' | 'depleted';
type Listener = (kind: CreateKind) => void;
const routes: Record<Route, Set<Listener>> = { plan: new Set(), planSheet: new Set(), credits: new Set(), depleted: new Set() };
export function listenForOffer(route: Route, listener: Listener) {
    routes[route].add(listener);
    return () => { routes[route].delete(listener); };
}
// A server shortfall is authoritative even if our last balance covered the quote.
export function requestShortfall(kind: CreateKind, balance: number, hard: boolean) {
    const route = balance > 0 ? 'credits' : hard && !paid ? 'plan' : 'depleted';
    routes[route].forEach(listener => listener(kind));
}
export function requestOffer(kind: CreateKind, price: Omit<Price, 'plan'>) {
    const decision = createDecision({ ...price, plan: paid });
    if (decision === 'send' || decision === 'wait') return;
    const route = decision === 'credits' && price.balance <= 0 ? 'depleted' : decision;
    routes[route].forEach(listener => listener(kind));
}
