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

type Listener = (kind: CreateKind, offer: 'plan' | 'planSheet' | 'credits' | 'depleted') => void;
const listeners = new Set<Listener>();
export function listenForOffer(listener: Listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export function requestOffer(kind: CreateKind, price: Omit<Price, 'plan'>) {
    const decision = createDecision({ ...price, plan: paid });
    if (decision !== 'send' && decision !== 'wait') listeners.forEach(listener => listener(kind, decision === 'credits' && price.balance <= 0 ? 'depleted' : decision));
}
