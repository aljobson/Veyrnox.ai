import { aiConsent } from '../src/lib/aiConsentStore';
import { ApiError, type ApiClient } from '../src/lib/api';
import { bindCacheUser, resetCacheUser, wipeCache } from '../src/lib/appCache';
import { markOffline, resetNetworkState } from '../src/lib/network';
import { getMusicCreateSession } from '../src/lib/music/createSession';
import { crunEntitlements, crunQuote, entitlements, generation, input, quote, view } from './fixtures/musicCreate';
import type { MusicEntitlements } from '../src/lib/music/types';
import { broken, emptyPhone } from './fixtures/phoneStorage';

jest.mock('expo-secure-store', () => require('./fixtures/phoneStorage').secureStore);
jest.mock('expo-file-system', () => require('./fixtures/phoneStorage').fileSystem);
jest.mock('expo-crypto', () => ({ randomUUID: () => require('node:crypto').randomUUID() }));

const LOST = 'bought, but the reply is lost';
/** The server's rule: every price can be bought, and the same press again gets its first answer and no second charge. */
function shop(...answers: (typeof LOST | ApiError)[]) {
    const studio: { entitlements: MusicEntitlements; quote: typeof quote } = { entitlements, quote };
    const bought = new Set<string>(), sent: Record<string, string>[] = [];
    let prices = 0;
    const request = jest.fn(async (path: string, init?: { body?: string }) => {
        const body = init?.body ? JSON.parse(init.body) : null;
        if (path.endsWith('/entitlements')) return studio.entitlements;
        if (path.endsWith('/generation-quotes')) return { ...studio.quote, quote_id: `${++prices}4444444-2222-4333-8444-555555555555` };
        if (!path.endsWith('/generations')) return view;
        sent.push(body);
        const answer = answers.shift();
        if (answer instanceof ApiError) throw answer;
        const again = bought.has(body.idempotency_key);
        bought.add(body.idempotency_key);
        if (answer === LOST) throw new ApiError(0, 'network');
        return { ...generation, ...(again ? { idempotent: true } : {}) };
    });
    return { studio, api: { request } as unknown as ApiClient, request, sent, charges: () => bought.size, prices: () => prices };
}
const open = async ({ api }: ReturnType<typeof shop>) => { const flow = getMusicCreateSession(api); await flow.load(); return flow; };
/** What a person does to order a song: describe it, get the price, press. */
const order = async (flow: Awaited<ReturnType<typeof open>>) => { flow.edit(input); await flow.review(); await flow.confirm(); };
const restartApp = async () => { resetCacheUser(); await bindCacheUser('singer'); };
const signOutAndIn = async () => { await wipeCache(); await bindCacheUser('singer'); };
beforeEach(async () => { jest.useFakeTimers(); resetNetworkState(); emptyPhone(); resetCacheUser(); await bindCacheUser('singer'); });
afterEach(() => { resetCacheUser(); jest.useRealTimers(); resetNetworkState(); });

test.each([['an app restart', restartApp], ['signing out and in', signOutAndIn]] as const)('a song ordered again after a lost reply and %s is charged once', async (_name, between) => {
    const server = shop(LOST);
    await order(await open(server)); await between();
    const flow = await open(server); await order(flow);
    expect(server.charges()).toBe(1);
    expect(server.sent[1]).toEqual(server.sent[0]);
    expect(flow.tracker.snapshot().entries).toHaveLength(1);
});

test('a lost reply is neither an error nor a song, and the words stay on the form', async () => {
    const flow = await open(shop(LOST)); await order(flow);
    expect(flow.snapshot()).toMatchObject({ error: null, busy: false, input: { prompt: input.prompt } }); expect(flow.tracker.snapshot().entries).toEqual([]);
});

test.each(['quote_expired', 'quote_stale', 'revision_conflict', 'source_changed', 'not_found'])('a song sent again and refused with %s was never bought, so it is over', async code => {
    const server = shop(new ApiError(0, 'network'), new ApiError(409, code)), flow = await open(server); await order(flow); await flow.confirm();
    expect(flow.snapshot().error).toBe(code); expect(flow.attempts.snapshot()).toBeNull(); await restartApp(); expect((await open(server)).attempts.snapshot()).toBeNull();
});

test('while the connection is tried the order cannot be given up', async () => {
    const server = shop(LOST), flow = await open(server), probe = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as Response); await order(flow);
    aiConsent.setUser('singer'); aiConsent.setPrompter(async () => true); markOffline();
    const checking = flow.confirm(); flow.startOver(); expect(flow.attempts.snapshot()).toMatchObject({ phase: 'AMBIGUOUS' }); await checking;
    expect(probe).toHaveBeenCalledTimes(1); expect(flow.tracker.snapshot().entries).toHaveLength(1); expect(server.charges()).toBe(1);
    probe.mockRestore(); aiConsent.setUser(null); aiConsent.setPrompter(null);
});

test('the order comes back with its words; signing out removes the words, and it is still charged once', async () => {
    const server = shop(LOST); await order(await open(server)); await restartApp();
    expect((await open(server)).attempts.snapshot()).toMatchObject({ phase: 'AMBIGUOUS', order: { quoteId: server.sent[0].quote_id, credits: quote.total_credits }, input: { prompt: input.prompt } });
    await signOutAndIn();
    const flow = await open(server); expect(flow.attempts.snapshot()).toMatchObject({ phase: 'AMBIGUOUS', input: null });
    await flow.confirm(); expect(server.charges()).toBe(1); expect(flow.attempts.snapshot()).toBeNull();
    expect(flow.tracker.snapshot().entries).toHaveLength(1); expect(flow.snapshot().entitlements?.balance).toBe(generation.balance_after);
});

test('another account sees nothing of it', async () => {
    const server = shop(LOST); await order(await open(server)); await wipeCache(); await bindCacheUser('dancer');
    expect((await open(server)).attempts.snapshot()).toBeNull();
});

test('a Suno song is sent again with the contract it was priced under', async () => {
    const server = shop(LOST); Object.assign(server.studio, { entitlements: crunEntitlements, quote: { ...crunQuote, mode: 'simple' } });
    const first = await open(server); first.edit({ mode: 'simple', model_id: crunQuote.model_id, prompt: 'A song about rain', instrumental: true }); await first.review(); await first.confirm(); await restartApp();
    server.studio.entitlements = entitlements;
    const flow = await open(server); await flow.confirm();
    expect(server.sent[0].provider_contract).toBe(crunQuote.provider_contract); expect(server.sent[1]).toEqual(server.sent[0]); expect(server.charges()).toBe(1);
});

test('a press that cannot be kept is not sent; a phone that cannot read its orders sells nothing', async () => {
    const server = shop(), flow = await open(server);
    broken.write = true; await order(flow); expect(server.sent).toEqual([]); expect(flow.snapshot().error).toBe('order_not_kept');
    broken.write = false; broken.read = true; await restartApp();
    const next = await open(server); expect(next.snapshot().status).toBe('error'); await order(next); expect(server.sent).toEqual([]);
    broken.read = false; await next.load(); expect(next.snapshot().status).toBe('on');
});

test("today's limits do not hold back the answer to an order that was already sent", async () => {
    const server = shop(LOST); await order(await open(server)); await restartApp();
    server.studio.entitlements = { ...entitlements, concurrency_limit: 0 };
    const flow = await open(server); await flow.confirm(); expect(server.charges()).toBe(1); expect(flow.attempts.snapshot()).toBeNull();
});

test('only the words that were sent leave the form, and starting over makes the next press a new sale', async () => {
    const server = shop(LOST, LOST), flow = await open(server); await order(flow);
    flow.edit({ prompt: 'Something else' }); await flow.confirm(); expect(flow.attempts.snapshot()).toMatchObject({ order: { repeated: true } });
    broken.write = true; await flow.confirm(); expect(flow.snapshot().error).toBe('order_not_kept'); broken.write = false;
    flow.startOver(); expect(flow.attempts.snapshot()).toBeNull(); expect(flow.snapshot()).toMatchObject({ error: null, input: { prompt: 'Something else' } });
    await flow.review(); await flow.confirm(); expect(server.charges()).toBe(2); expect(flow.snapshot().input.prompt).toBe('');
});
