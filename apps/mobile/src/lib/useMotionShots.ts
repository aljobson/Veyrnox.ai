import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { aiConsent } from './aiConsentStore';
import { ApiError } from './api';
import type { ResultGroup } from '../components/create/CreateResult';
import { getCacheUser, subscribeCacheUser } from './appCache';
import { noteLocalSubmission } from './celebrate';
import { freeLeftFor } from './createOptions';
import { refreshBalance } from './createResult';
import { fetchFreeAllowance } from './freeAllowance';
import { consentFirst, createGenerationSubmit, generationMessage, quotedUnit, withConfirmedUnit, type ChargeSnapshot } from './generationSubmit';
import { shortfall } from './lowBalance';
import { motionShotsRequest, type MotionOffer, type MotionShot, type MotionTemplate } from './motionTemplates';
import { useBalance } from './useBalance';
import { useFreeLeftState } from './useFreeLeft';

// What the first press fixed. The words, model and price stay put until the person starts again, because a changed
// request gets new keys, and a shot whose reply was lost could then be charged twice.
interface Run {
    readonly subject: string;
    readonly shots: readonly MotionShot[];
    readonly offer: MotionOffer;
    // The shots of the current submission. They change only once every one of them has been accepted.
    readonly numbers: readonly number[];
    readonly sent: boolean;
    readonly unit: number;
    readonly quote?: ChargeSnapshot;
    // Names one press and its retries, so its shots are announced together.
    readonly moment?: string;
}
interface State {
    readonly run: Run | null;
    readonly jobs: Readonly<Record<number, string>>;
    readonly groups: Readonly<Record<number, ResultGroup>>;
    readonly failed: ReadonlySet<number>;
    readonly busy: boolean;
    readonly error: string | null;
    // The server said there are too few credits, whatever the balance on screen says.
    readonly short: boolean;
}
const IDLE: State = { run: null, jobs: {}, groups: {}, failed: new Set(), busy: false, error: null, short: false };
const SHORT_CODES = new Set(['insufficient_credits', 'insufficient_balance']);

function createSession() {
    let state = IDLE;
    const listeners = new Set<() => void>();
    return {
        submit: createGenerationSubmit(), balanceSeq: { current: 0 }, asking: { current: false }, active: false,
        get: () => state,
        set: (change: (current: State) => Partial<State>) => { state = { ...state, ...change(state) }; listeners.forEach((fn) => fn()); },
        subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    };
}
type Session = ReturnType<typeof createSession>;

// A run belongs to the account and the template, not to the open page. Leaving the page and coming back finds the same
// run and the same keys, so shots already sent are never offered, or charged, again. A new account starts with none.
const sessions = new Map<string, Session>();
let watching = false;
function sessionFor(key: string): Session {
    if (!watching) { watching = true; subscribeCacheUser(() => sessions.clear()); }
    const known = sessions.get(key);
    if (known) return known;
    const made = createSession();
    sessions.set(key, made);
    return made;
}

const numbersOf = (shots: readonly MotionShot[]) => shots.map((shot) => shot.number);

// "Make all shots": one submission with a key per shot (createGenerationSubmit). A retry sends only the shots that were
// not accepted; a shot that failed while being made was refunded by the server and is made again alone, with a new key.
export function useMotionShots(item: MotionTemplate | null, subject: string, shots: readonly MotionShot[], offer: MotionOffer | null) {
    const { api } = useAuth();
    const key = `${getCacheUser() ?? ''}:${item?.id ?? ''}`;
    const [, setAccount] = useState(0), [refreshKey, setRefreshKey] = useState(0);
    const session = sessionFor(key);
    // Subscribed after the store's own listener, so the runs of the old account are gone by the time this draws.
    useEffect(() => subscribeCacheUser(() => setAccount((n) => n + 1)), []);
    const { run, jobs, groups, failed, busy, error, short } = useSyncExternalStore(session.subscribe, session.get);
    const { left: freeMap, loading: freeLoading } = useFreeLeftState(refreshKey);
    const balance = useBalance();

    const numbers = !run ? numbersOf(shots) : run.sent ? numbersOf(run.shots).filter((number) => failed.has(number)) : run.numbers;
    const next: Run | null = run ? (run.sent ? { ...run, numbers, sent: false, quote: undefined, moment: undefined } : run)
        : offer ? { subject, shots, offer, numbers, sent: false, unit: offer.credits } : null;
    const request = item && next && numbers.length ? motionShotsRequest(item, next.shots.filter((shot) => numbers.includes(shot.number)), next.offer) : null;
    const quote = request && next ? next.quote ?? session.submit.snapshot(request, numbers.length, next.unit, freeLoading ? 0 : freeLeftFor(freeMap, request.modelId)) : null;
    const missing = quote ? shortfall(balance, quote.payable) : 0;
    const unknown = !!request && session.submit.hasUnknownOutcome(request, numbers.length);
    const isCurrent = (owner: string | undefined) => sessions.get(key) === session && owner === getCacheUser();

    async function make() {
        if (!request || !next || !quote || session.active || freeLoading || missing > 0) return;
        session.active = true;
        const owner = getCacheUser();
        const moment = next.moment ?? `motion:${item?.id}:${Date.now()}`;
        const sending: Run = { ...next, moment };
        const current = () => isCurrent(owner);
        try {
            // The agreement comes before the lock and the spinner: saying no leaves the page as it was.
            const agreed = await consentFirst(aiConsent, session.asking, (message) => { if (current()) session.set(() => ({ error: message })); });
            if (!agreed || !current()) return;
            session.set(() => ({ run: sending, busy: true, error: null, short: false }));
            await session.submit.run(api, withConfirmedUnit(request, next.unit), numbers.length, undefined, (jobId, index) => {
                if (!current()) return;
                const number = numbers[index], group: ResultGroup = { id: moment, size: numbers.length, index };
                noteLocalSubmission(jobId, { momentId: moment, size: group.size, index, modelId: request.modelId, prompt: next.shots.find((shot) => shot.number === number)?.prompt });
                session.set((now) => ({ jobs: { ...now.jobs, [number]: jobId }, groups: { ...now.groups, [number]: group }, failed: new Set([...now.failed].filter((other) => other !== number)) }));
            }, quote);
            if (current()) session.set(() => ({ run: { ...sending, sent: true, quote: undefined } }));
        } catch (err) {
            if (!current()) return;
            const unit = quotedUnit(err);
            // An allowance that cannot be read counts as none: the full price is shown.
            const free = unit === null ? {} : await fetchFreeAllowance(api).catch(() => ({}));
            if (!current()) return;
            session.set(() => ({
                run: unit === null ? { ...sending, quote: undefined }
                    : { ...sending, unit, quote: session.submit.snapshot(request, numbers.length, unit, freeLeftFor(free, request.modelId)) },
                error: generationMessage(err), short: err instanceof ApiError && SHORT_CODES.has(err.code),
            }));
        } finally {
            session.active = false;
            if (current()) {
                session.set(() => ({ busy: false })); setRefreshKey((n) => n + 1);
                void refreshBalance(api, owner, current, session.balanceSeq);
            }
        }
    }

    const settled = (number: number, state: 'succeeded' | 'failed') => {
        const owner = getCacheUser();
        if (state === 'failed') session.set((now) => ({ failed: new Set([...now.failed, number]) }));
        void refreshBalance(api, owner, () => isCurrent(owner), session.balanceSeq);
    };
    const reset = () => { session.submit.reset(); session.set(() => IDLE); };

    return {
        api, busy, error, jobs, groups, settled, make, reset, balance,
        started: !!run, offer: run?.offer ?? offer, shots: run?.shots ?? shots, subject: run?.subject ?? subject,
        price: quote?.total ?? 0, confirming: !!run?.quote,
        // Nothing is left to send once every shot is accepted and none has failed.
        pending: !!request, ready: !!request && !busy && !freeLoading && missing === 0,
        needsCredits: !!request && !busy && (missing > 0 || short),
        canReset: !!run && !busy && !unknown,
    };
}
