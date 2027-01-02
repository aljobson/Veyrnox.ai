import { ApiError, type ApiClient } from '../api';
import { getCacheUser } from '../appCache';
import { guardedBeforeSend } from '../guardedBeforeSend';
import { defaultProbe, ensureOnline } from '../network';
import { forgetOrder, keepOrder, readOrder, readOrderInput, type KeptOrder } from './orderStore';
import { endsOrder } from './shared';
import type { MusicProviderContract } from './types';

type Price = Readonly<{ quote_id: string; total_credits: number; provider_contract?: MusicProviderContract }>;
/** A price nobody has pressed, or a press whose answer never came. Only the second outlives the screen, the app and a sign-out. */
export type OrderAttempt<Q extends Price, I> =
    | Readonly<{ phase: 'UNSUBMITTED'; quote: Q; order?: undefined; input: I }>
    | Readonly<{ phase: 'AMBIGUOUS'; quote?: undefined; order: KeptOrder; input: I | null }>;

// Refusals after which the price on screen cannot be pressed again.
const PRICE_IS_OVER = new Set([
    'quote_expired', 'quote_stale', 'daily_allowance_stale', 'contract_stale', 'quote_already_used', 'insufficient_balance', 'prompt_not_allowed',
    'invalid_request', 'invalid_inputs', 'quote_id_invalid', 'idempotency_key_invalid',
    'idempotency_conflict', 'revision_conflict', 'invalid_json', 'body_too_large', 'not_found', 'no_balance_row',
]);

/**
 * Runs before a paid press: without a connection nothing is sent. If that has to be tried first, the phone's own guards come even
 * before it. The API client runs them again with the press itself. `again`: the press was sent before.
 */
export const beforeOrder = (path: string, again: boolean) => ensureOnline(async () => { await guardedBeforeSend(path, 'POST', again); return defaultProbe(); });
/** The client for a press that was sent before. */
export const resending = (api: ApiClient): ApiClient => ({ ...api, request: (path, init, call) => api.request(path, init, { ...call, again: true }) });

/**
 * The one paid order of a song tool or of Create, by the website's rule (ADR-0374 amendments 2 to 4). Its key comes from its
 * price, so sending it again never charges twice. The phone keeps it from just before it is sent until the server turns it
 * down or an open screen has shown it accepted.
 */
export function createOrderAttempts<Q extends Price, I extends object, R>({ name, slot, priceIsOver, send }: {
    name: string; slot: string; priceIsOver?: ReadonlySet<string>; send(order: KeptOrder, key: string): Promise<R>;
}) {
    let pending: OrderAttempt<Q, I> | null = null, flight: Promise<R | null> | null = null, epoch = 0;
    const listeners = new Set<() => void>();
    const show = (next: typeof pending) => { pending = next && Object.freeze(next); listeners.forEach(fn => fn()); };

    async function submit(attempt: OrderAttempt<Q, I>): Promise<R | null> {
        const owner = getCacheUser(), ticket = epoch, again = attempt.phase === 'AMBIGUOUS';
        if (!owner) throw new ApiError(0, 'order_not_kept');
        const showIfOpen = (next: typeof pending) => { if (ticket === epoch) show(next); };
        // An order this phone no longer keeps was bought, refused or given up on another screen. `waiting` is what it keeps now.
        const settledElsewhere = async (waiting: KeptOrder | null) => {
            if (!waiting) { showIfOpen(null); throw new ApiError(0, 'order_gone'); }
            showIfOpen({ phase: 'AMBIGUOUS', order: waiting, input: await readOrderInput<I>(owner, slot, waiting.quoteId) });
            return null;
        };
        const order: KeptOrder = again ? { ...attempt.order, repeated: true } : {
            quoteId: attempt.quote.quote_id, credits: attempt.quote.total_credits, at: Date.now(),
            ...(attempt.quote.provider_contract ? { contract: attempt.quote.provider_contract } : {}),
        };
        const waiting = readOrder(owner, slot);
        if (waiting ? waiting.quoteId !== order.quoteId : again) return settledElsewhere(waiting);
        keepOrder(owner, slot, order, attempt.input);
        try {
            const result = await send(order, `${name}.${order.quoteId}`);
            // Closed meanwhile: nobody has seen this answer, so the next visit offers the press again.
            if (ticket !== epoch) return null;
            forgetOrder(owner, slot, order.quoteId); show(null);
            return result;
        } catch (error) {
            let now: KeptOrder | null = order;
            try { now = readOrder(owner, slot); } catch { /* it was kept a moment ago */ }
            if (now?.quoteId !== order.quoteId) return settledElsewhere(now);
            // Declined on this phone, so it was not sent again. Its words are where they were, or a sign-out removed them.
            if (again && error instanceof ApiError && error.code === 'consent_declined') { keepOrder(owner, slot, attempt.order, null); throw error; }
            if (error instanceof ApiError && endsOrder(Boolean(now.repeated), error)) {
                forgetOrder(owner, slot, order.quoteId);
                showIfOpen(again || PRICE_IS_OVER.has(error.code) || priceIsOver?.has(error.code) ? null : attempt);
                throw error;
            }
            showIfOpen({ phase: 'AMBIGUOUS', order: now, input: attempt.input });
            return null;
        }
    }

    return {
        snapshot: () => pending,
        subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
        prepare(quote: Q, input: I) {
            if (flight || pending?.phase === 'AMBIGUOUS') throw new Error('pending_result');
            show({ phase: 'UNSUBMITTED', quote: Object.freeze({ ...quote }), input: Object.freeze({ ...input }) });
        },
        /** Drops a price nobody has pressed. A press stays. */
        invalidate() { if (pending?.phase === 'UNSUBMITTED' && !flight) show(null); },
        /** Shows the order this account still waits for. Throws when the phone cannot tell, and then nothing may be sold. */
        async restore() {
            const owner = getCacheUser(), ticket = epoch;
            if (!owner || flight) return;
            const order = readOrder(owner, slot), input = order && await readOrderInput<I>(owner, slot, order.quoteId);
            if (ticket === epoch && !flight) show(order && { phase: 'AMBIGUOUS', order, input });
        },
        /** The accepted order, or null while there is no clear answer: the press then waits in the snapshot. */
        confirm(): Promise<R | null> {
            if (flight) return flight;
            if (!pending) return Promise.reject(new Error('quote_missing'));
            const ticket = epoch;
            flight = submit(pending).finally(() => { if (ticket === epoch) flight = null; });
            return flight;
        },
        startOver() {
            const owner = getCacheUser();
            if (!owner || flight || pending?.phase !== 'AMBIGUOUS') return;
            forgetOrder(owner, slot, pending.order.quoteId); show(null);
        },
        /** The screen closed. What waits for an answer stays kept. */
        reset() { epoch++; flight = null; show(null); },
    };
}
