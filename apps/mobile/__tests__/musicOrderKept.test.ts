import { aiConsent } from '../src/lib/aiConsentStore';
import { ApiError, createApiClient, type ApiClient } from '../src/lib/api';
import { bindCacheUser, resetCacheUser, wipeCache } from '../src/lib/appCache';
import { guardedBeforeSend } from '../src/lib/guardedBeforeSend';
import { setHardPaywallLocked } from '../src/lib/hardPaywall';
import { resetNetworkState } from '../src/lib/network';
import { createSongActionFlow } from '../src/lib/music/actionFlow';
import type { ActionSpec } from '../src/lib/music/actionTypes';
import { stemsAction } from '../src/lib/music/stemsAction';
import { targetStemsAction } from '../src/lib/music/targetStemsAction';
import { trackAddAction } from '../src/lib/music/trackAddAction';
import { generationAction } from '../src/lib/music/generationAction';
import { sectionAction } from '../src/lib/music/sectionAction';
import { remixAction } from '../src/lib/music/remixAction';
import { actionSong, actionQuote, stemStart, NEXT_VERSION_ID, SONG_ID } from './fixtures/musicActions';
import { coverQuote, extendQuote, generationSong, generationStart } from './fixtures/musicGenerationActions';
import { addParameters, addSectionQuote, replaceParameters, replaceQuote, sectionSong } from './fixtures/musicSectionActions';
import { targetQuote, targetSong, targetStart } from './fixtures/musicTargetStems';
import { trackQuote, trackSong, trackStart, vocals } from './fixtures/musicTrackAdd';
import { forgetOrders, keepOrder, readOrder, readOrderInput } from '../src/lib/music/orderStore';
import { createOrderAttempts } from '../src/lib/music/orderAttempts';
import { accessible, broken, emptyPhone, files, keychain, secureStore } from './fixtures/phoneStorage';

jest.mock('expo-secure-store', () => require('./fixtures/phoneStorage').secureStore);
jest.mock('expo-file-system', () => require('./fixtures/phoneStorage').fileSystem);
jest.mock('expo-crypto', () => ({ randomUUID: () => require('node:crypto').randomUUID() }));

const mixQuote = (kind: string) => ({ ...coverQuote, kind, model_id: `stable-audio-3-${kind}` });
const mixSong = { ...actionSong, actions: ['mashup', 'sample'] };
type Tool = { name: string; spec(id: string): ActionSpec<any, any, any>; song: object; quote: { total_credits: number }; start: object; parameters?: Record<string, unknown> };
const TOOLS: Tool[] = [
    { name: 'stems', spec: stemsAction, song: actionSong, quote: actionQuote, start: stemStart },
    { name: 'isolate', spec: targetStemsAction, song: targetSong, quote: targetQuote, start: targetStart, parameters: { instrument: 'guitar' } },
    { name: 'add a part', spec: trackAddAction, song: trackSong, quote: trackQuote, start: trackStart, parameters: vocals },
    { name: 'extend', spec: id => generationAction('extend', id), song: generationSong, quote: extendQuote, start: generationStart, parameters: { prompt: 'ambient' } },
    { name: 'cover', spec: id => generationAction('cover', id), song: generationSong, quote: coverQuote, start: generationStart, parameters: { prompt: 'ambient', source_influence: 50 } },
    { name: 'add a section', spec: id => sectionAction('add_section', id), song: sectionSong, quote: addSectionQuote, start: generationStart, parameters: addParameters },
    { name: 'replace a section', spec: id => sectionAction('replace_section', id), song: sectionSong, quote: replaceQuote, start: generationStart, parameters: replaceParameters },
    { name: 'mashup', spec: id => remixAction('mashup', id), song: mixSong, quote: mixQuote('mashup'), start: generationStart,
        parameters: { prompt: 'ambient', source_influence: 50, second_song_id: NEXT_VERSION_ID, second_version_id: NEXT_VERSION_ID } },
    { name: 'sample', spec: id => remixAction('sample', id), song: mixSong, quote: mixQuote('sample'), start: generationStart,
        parameters: { prompt: 'ambient', start_seconds: 0, end_seconds: 10, extend_seconds: 30 } },
];
const LOST = 'bought, but the reply is lost';
type Answer = typeof LOST | ApiError | undefined;
/** The server's rule: every price can be bought, and the same press again gets its first answer and no second charge. */
function shop(tool: Tool, ...answers: (Answer | Promise<Answer>)[]) {
    const bought = new Set<string>(), sent: { quote_id: string; idempotency_key: string }[] = [];
    let prices = 0;
    const request = jest.fn(async (_path: string, init?: { body?: string }) => {
        const body = init?.body ? JSON.parse(init.body) : null;
        if (!body) return tool.song;
        if (!body.idempotency_key) return { ...tool.quote, quote_id: `${++prices}4444444-2222-4333-8444-555555555555` };
        sent.push(body);
        const answer = await answers.shift();
        if (answer instanceof ApiError) throw answer;
        const again = bought.has(body.idempotency_key);
        bought.add(body.idempotency_key);
        if (answer === LOST) throw new ApiError(0, 'network');
        const { idempotent: _, ...start } = tool.start as { idempotent?: boolean };
        return { ...start, ...(again ? { idempotent: true } : {}) };
    });
    return { api: { request } as unknown as ApiClient, request, sent, charges: () => bought.size, prices: () => prices };
}
type Shop = ReturnType<typeof shop>;
const open = async ({ api }: Shop, tool: Tool) => {
    const flow = createSongActionFlow(api, tool.spec(SONG_ID), SONG_ID, { poll: { initialAppState: 'active', subscribeAppState: () => () => {} } });
    await flow.load();
    return flow;
};
/** What a person does to order: tick the rights, describe it, get the price, press. */
const order = async (flow: Awaited<ReturnType<typeof open>>, tool: Tool) => {
    flow.edit({ rights_confirmed: true, parameters: tool.parameters }); await flow.review(); await flow.confirm();
};
const restartApp = async () => { resetCacheUser(); await bindCacheUser('singer'); };
const signOutAndIn = async () => { await wipeCache(); await bindCacheUser('singer'); };
const waiting = (flow: Awaited<ReturnType<typeof open>>) => flow.attempts.snapshot()?.order;
/** A screen whose press is still on its way, and the answer it will get. */
const pressing = async (tool: Tool, ...later: Answer[]) => {
    let reply = (_: Answer) => {};
    const server = shop(tool, new Promise<Answer>(resolve => { reply = resolve; }), ...later), flow = await open(server, tool);
    const sending = order(flow, tool); await jest.advanceTimersByTimeAsync(0);
    return { server, flow, answer: async (value: Answer) => { reply(value); await sending; } };
};
/** The same shop behind the app's real client, with the paywall and the AI consent in front of it. */
const guarded = (server: Shop): Shop => {
    global.fetch = jest.fn(async (url, init) => {
        const body = init?.method === 'HEAD' ? null : await server.request(String(url).replace('https://mock.test', ''), init as { body?: string });
        return { ok: true, status: 200, headers: new Headers(), json: async () => body } as Response;
    });
    return { ...server, api: createApiClient({ baseUrl: 'https://mock.test', getAccessToken: async () => 'token', onSessionLost: jest.fn(), beforeSend: guardedBeforeSend }) };
};
const originalFetch = global.fetch;
beforeEach(async () => {
    jest.useFakeTimers(); resetNetworkState(); emptyPhone(); resetCacheUser(); await bindCacheUser('singer');
    aiConsent.setUser('singer'); aiConsent.setPrompter(async () => true); setHardPaywallLocked(false);
});
afterEach(() => {
    resetCacheUser(); jest.useRealTimers(); resetNetworkState(); global.fetch = originalFetch;
    aiConsent.setUser(null); aiConsent.setPrompter(null); setHardPaywallLocked(false);
});

const BETWEEN = { 'Back': async () => {}, 'an app restart': restartApp, 'signing out and in': signOutAndIn };
describe.each(Object.keys(BETWEEN) as (keyof typeof BETWEEN)[])('ordering again after a lost reply and %s', between => {
    test.each(TOOLS)('$name is charged once', async tool => {
        const server = shop(tool, LOST);
        const first = await open(server, tool); await order(first, tool); first.dispose();
        await BETWEEN[between]();
        const second = await open(server, tool); await order(second, tool);
        expect(server.charges()).toBe(1);
        expect(server.sent[1]).toEqual(server.sent[0]);
        expect(second.snapshot().result).toMatchObject({ idempotent: true });
        expect([...files.keys()].filter(name => name.includes('music-order'))).toEqual([]);
        second.dispose();
    });
});

test.each(TOOLS)('$name: a locked paywall does not keep back the answer to an order that may be paid for', async tool => {
    const server = guarded(shop(tool, LOST)), flow = await open(server, tool); await order(flow, tool);
    setHardPaywallLocked(true); await flow.confirm();
    expect(flow.snapshot()).toMatchObject({ error: null, result: { idempotent: true } }); expect(server.charges()).toBe(1); flow.dispose();
});

const cover = TOOLS[4];
const at = Date.parse('2027-01-02T12:00:00Z');

test('the order comes back with its price, time and words; signing out removes the words and keeps the order', async () => {
    jest.setSystemTime(at);
    const server = shop(cover, LOST), first = await open(server, cover); await order(first, cover); first.dispose();
    jest.setSystemTime(at + 60_000);
    await restartApp();
    const second = await open(server, cover), kept = { quoteId: server.sent[0].quote_id, credits: cover.quote.total_credits, at };
    expect(second.attempts.snapshot()).toMatchObject({ phase: 'AMBIGUOUS', order: kept, input: { parameters: cover.parameters } });
    // A locked phone can read it, and it never moves to another phone.
    expect(accessible.get('veyrnox.musicOrder.v1.singer')).toBe(secureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY);
    second.dispose(); await signOutAndIn();
    expect([...files.values()].join()).not.toContain('ambient'); expect([...keychain.values()].join()).not.toContain('ambient');
    const third = await open(server, cover);
    expect(third.attempts.snapshot()).toEqual({ phase: 'AMBIGUOUS', order: kept, input: null }); third.dispose();
});

test('another account on this phone sees and sends nothing of it', async () => {
    const server = shop(cover, LOST), first = await open(server, cover); await order(first, cover);
    await wipeCache(); await bindCacheUser('dancer');
    const other = await open(server, cover); expect(other.attempts.snapshot()).toBeNull();
    await order(other, cover); expect(server.charges()).toBe(2); other.dispose();
    await wipeCache(); await bindCacheUser('singer');
    const back = await open(server, cover); expect(waiting(back)?.quoteId).toBe(server.sent[0].quote_id); back.dispose();
});

test('an order of one tool or song never stands in the way of another', async () => {
    const server = shop(cover, LOST), first = await open(server, cover); await order(first, cover);
    const extend = await open(shop(TOOLS[3]), TOOLS[3]); expect(extend.attempts.snapshot()).toBeNull(); extend.dispose();
    const song = createSongActionFlow(server.api, cover.spec(NEXT_VERSION_ID), NEXT_VERSION_ID);
    await song.load(); expect(song.attempts.snapshot()).toBeNull(); song.dispose(); first.dispose();
});

test('a press that cannot be kept is not sent, and the same price can be pressed once it can', async () => {
    const server = shop(cover), flow = await open(server, cover);
    broken.write = true; await order(flow, cover);
    expect(server.sent).toEqual([]); expect(flow.snapshot().error).toBe('order_not_kept');
    broken.write = false; await flow.confirm();
    expect(server.prices()).toBe(1); expect(server.charges()).toBe(1); expect(flow.snapshot().result).not.toBeNull(); flow.dispose();
});

test('a phone that cannot read its orders sells nothing until it can', async () => {
    const server = shop(cover, LOST), first = await open(server, cover); await order(first, cover); await restartApp();
    broken.read = true;
    const flow = await open(server, cover); expect(flow.snapshot().status).toBe('error');
    await order(flow, cover); expect(server.prices()).toBe(1); expect(server.sent).toHaveLength(1);
    broken.read = false; await flow.load(); expect(waiting(flow)?.quoteId).toBe(server.sent[0].quote_id); flow.dispose();
});

test('nobody signed in: nothing is sent', async () => {
    const send = jest.fn(), attempts = createOrderAttempts({ name: 'cover', slot: 'cover:song', send });
    attempts.prepare({ quote_id: 'price-1234', total_credits: 5 }, {}); resetCacheUser();
    await expect(attempts.confirm()).rejects.toMatchObject({ code: 'order_not_kept' }); expect(send).not.toHaveBeenCalled();
});

test('a damaged record counts as no order', async () => {
    keychain.set('veyrnox.musicOrder.v1.singer', '{');
    const server = shop(cover), flow = await open(server, cover); await order(flow, cover);
    expect(server.charges()).toBe(1); flow.dispose();
});

const REFUSED = [[400, 'invalid_request'], [402, 'insufficient_balance'], [404, 'not_found'], [409, 'quote_expired'], [409, 'concurrency_limit'], [413, 'body_too_large'],
    [422, 'prompt_not_allowed'], [429, 'rate_limited'], [503, 'model_unavailable'], [503, 'plan_unavailable'], [503, 'format_unavailable'], [503, 'music_unavailable'],
    [503, 'provider_admission_paused']] as const;
const PRICE_STAYS: readonly string[] = ['concurrency_limit', 'rate_limited', 'music_unavailable', 'provider_admission_paused'];
const UNCLEAR = [[0, 'network'], [200, 'bad_response'], [401, 'account_changed'], [403, 'gateway_error'], [404, 'unknown'], [500, 'internal_error'], [502, 'gateway_error'], [503, 'pair_acceptance_unknown']] as const;
const ENDS_A_REPEAT = [[404, 'not_found'], [409, 'quote_expired'], [409, 'quote_stale'], [409, 'revision_conflict'], [409, 'source_changed']] as const;

test.each(REFUSED)('a first press refused with %s %s is over: nothing waits and the next press is a new one', async (status, code) => {
    const server = shop(cover, new ApiError(status, code)), first = await open(server, cover); await order(first, cover);
    expect(first.snapshot().error).toBe(code); expect(first.attempts.snapshot()?.phase).toBe(PRICE_STAYS.includes(code) ? 'UNSUBMITTED' : undefined); first.dispose();
    const second = await open(server, cover); expect(second.attempts.snapshot()).toBeNull(); second.dispose();
});

test.each(UNCLEAR)('a first press answered with %s %s waits and is offered again', async (status, code) => {
    const server = shop(cover, new ApiError(status, code)), first = await open(server, cover); await order(first, cover);
    expect(first.snapshot().error).toBeNull(); expect(waiting(first)).toEqual(expect.not.objectContaining({ repeated: true })); first.dispose();
    const second = await open(server, cover); await second.confirm();
    expect(server.sent[1]).toEqual(server.sent[0]); expect(server.charges()).toBe(1); second.dispose();
});

test.each(ENDS_A_REPEAT)('a press sent again and refused with %s %s was never bought, so it is over', async (status, code) => {
    const server = shop(cover, new ApiError(0, 'network'), new ApiError(status, code)), flow = await open(server, cover); await order(flow, cover); await flow.confirm();
    expect(flow.snapshot().error).toBe(code); expect(flow.attempts.snapshot()).toBeNull(); flow.dispose();
    const next = await open(server, cover); expect(next.attempts.snapshot()).toBeNull(); next.dispose();
});

test.each([...REFUSED.filter(([, code]) => !ENDS_A_REPEAT.some(([, end]) => end === code)), ...UNCLEAR])(
    'a press sent again and answered with %s %s says nothing about the first one, so it keeps waiting', async (status, code) => {
        const server = shop(cover, LOST, new ApiError(status, code)), flow = await open(server, cover); await order(flow, cover); await flow.confirm();
        expect(flow.snapshot()).toMatchObject({ error: null, result: null }); expect(waiting(flow)).toMatchObject({ repeated: true });
        await flow.confirm(); expect(server.charges()).toBe(1); expect(flow.snapshot().result).toMatchObject({ idempotent: true }); flow.dispose();
    });

test('an answer that comes after the screen closed: a refusal ends the order, an acceptance is offered once more', async () => {
    for (const [answer, charges, prices] of [[new ApiError(402, 'insufficient_balance'), 1, 2], [undefined, 1, 1]] as const) {
        emptyPhone();
        const { server, flow: first, answer: reply } = await pressing(cover); first.dispose(); await reply(answer);
        const second = await open(server, cover); await order(second, cover);
        expect([server.charges(), server.prices()]).toEqual([charges, prices]); expect(second.snapshot().result).not.toBeNull(); second.dispose();
    }
});

test('an order waiting from another screen is shown instead of selling a second one', async () => {
    const server = shop(cover, LOST), first = await open(server, cover), second = await open(server, cover);
    await order(first, cover); await order(second, cover);
    expect(server.sent).toHaveLength(1); expect(waiting(second)).toMatchObject({ quoteId: server.sent[0].quote_id });
    expect(second.attempts.snapshot()?.input).toMatchObject({ parameters: cover.parameters }); first.dispose(); second.dispose();
});

test('a lost answer to an order that another screen has settled meanwhile leaves nothing waiting', async () => {
    const { server, flow, answer } = await pressing(cover), other = await open(server, cover); await other.confirm(); await answer(LOST);
    expect(flow.snapshot().error).toBe('order_gone'); expect(flow.attempts.snapshot()).toBeNull(); expect(server.charges()).toBe(1); flow.dispose(); other.dispose();
});

test('a refusal of the first press ends nothing once another screen has sent it again', async () => {
    const { server, flow, answer } = await pressing(cover, LOST), other = await open(server, cover); await other.confirm();
    await answer(new ApiError(402, 'insufficient_balance')); expect(flow.snapshot().error).toBeNull(); expect(waiting(flow)).toMatchObject({ repeated: true });
    await flow.confirm(); expect(server.charges()).toBe(1); expect(flow.snapshot().result).toMatchObject({ idempotent: true }); flow.dispose(); other.dispose();
});

test.each([['accepted', undefined], ['lost', LOST]] as const)('a press %s late leaves the next order of another screen waiting', async (_name, late) => {
    const { server, flow, answer } = await pressing(cover, LOST, LOST), other = await open(server, cover);
    await other.confirm(); other.startOver(); await order(other, cover); const next = waiting(other); expect(next?.quoteId).toBe(server.sent[2].quote_id);
    await answer(late); flow.dispose(); other.dispose();
    const third = await open(server, cover); expect(waiting(third)).toEqual(next); third.dispose();
});

test('a phone that cannot remove the order shows the song all the same, and offering it again costs nothing', async () => {
    const { server, flow, answer } = await pressing(cover);
    broken.write = true; await answer(undefined); expect(flow.snapshot()).toMatchObject({ error: null, result: generationStart }); flow.dispose(); broken.write = false;
    const next = await open(server, cover); await next.confirm(); expect(next.snapshot().result).toMatchObject({ idempotent: true }); expect(server.charges()).toBe(1); next.dispose();
});

test('a press on its way is one request and cannot be given up', async () => {
    let reply = (_: object) => {};
    const send = jest.fn(() => new Promise<object>(resolve => { reply = resolve; })).mockRejectedValueOnce(new ApiError(0, 'network'));
    const attempts = createOrderAttempts({ name: 'cover', slot: 'cover:song', send });
    attempts.prepare({ quote_id: 'price-1234', total_credits: 5 }, {}); await attempts.confirm();
    const presses = [attempts.confirm(), attempts.confirm()]; attempts.startOver(); expect(readOrder('singer', 'cover:song')).toMatchObject({ quoteId: 'price-1234' });
    reply({ state: 'queued' }); expect(await Promise.all(presses)).toEqual([{ state: 'queued' }, { state: 'queued' }]); expect(send).toHaveBeenCalledTimes(2);
});

test('words are only shown with the order they were written for', async () => {
    keepOrder('singer', 'cover:song', { quoteId: 'price-1234', credits: 5, at }, { prompt: 'ambient' });
    expect(await readOrderInput('singer', 'cover:song', 'price-1234')).toEqual({ prompt: 'ambient' }); expect(await readOrderInput('singer', 'cover:song', 'price-5678')).toBeNull();
});

test('an order answered on another screen is not sent again', async () => {
    const server = shop(cover, LOST), first = await open(server, cover); await order(first, cover);
    const second = await open(server, cover); await first.confirm(); await second.confirm();
    expect(server.sent).toHaveLength(2); expect(second.snapshot().error).toBe('order_gone'); expect(second.attempts.snapshot()).toBeNull();
    first.dispose(); second.dispose();
});

test.each(['consent_declined', 'subscription_required'])('%s stops a first press on the phone: nothing is kept and the price stays', async code => {
    const server = shop(cover, new ApiError(402, code)), flow = await open(server, cover);
    await order(flow, cover); expect(flow.snapshot().error).toBe(code); expect(flow.attempts.snapshot()).toMatchObject({ phase: 'UNSUBMITTED' });
    expect(keychain.get('veyrnox.musicOrder.v1.singer')).toBe('{}'); flow.dispose();
});

test('declining AI consent leaves a waiting order as it was, and brings no words back after a sign-out', async () => {
    const server = guarded(shop(cover, LOST)), flow = await open(server, cover); await order(flow, cover); const lost = waiting(flow); resetNetworkState();
    for (const key of keychain.keys()) if (key.includes('consent')) keychain.delete(key);
    aiConsent.setPrompter(async () => false); await flow.confirm();
    expect(flow.snapshot().error).toBe('consent_declined'); expect(waiting(flow)).toEqual(lost);
    let decline = () => {}; aiConsent.setPrompter(() => new Promise(resolve => { decline = () => resolve(false); }));
    const checking = flow.confirm(); await jest.advanceTimersByTimeAsync(0); await wipeCache(); decline(); await checking;
    expect([...files.values()].join()).not.toContain('ambient'); await bindCacheUser('singer');
    const next = await open(server, cover); expect(next.attempts.snapshot()).toEqual({ phase: 'AMBIGUOUS', order: lost, input: null });
    expect(server.sent).toHaveLength(1); next.dispose();
});

test.each([['is in the bin', { ...generationSong, lifecycle_status: 'trashed' }], ['cannot load', new ApiError(0, 'network')]] as const)(
    'the order is still offered and answered when its song %s', async (_name, song) => {
        const server = shop(cover, LOST), first = await open(server, cover); await order(first, cover); first.dispose();
        if (song instanceof ApiError) server.request.mockRejectedValueOnce(song); else server.request.mockResolvedValueOnce(song);
        const second = await open(server, cover); expect(second.snapshot().status).not.toBe('on'); expect(waiting(second)).toBeDefined();
        await second.confirm(); expect(second.snapshot()).toMatchObject({ status: 'on', result: { idempotent: true } });
        expect(server.charges()).toBe(1); second.dispose();
    });

test('starting over gives the order up, also after a restart, and the next press is a new sale', async () => {
    const server = shop(cover, LOST, LOST), flow = await open(server, cover); await order(flow, cover); await flow.confirm();
    broken.write = true; await flow.confirm(); expect(flow.snapshot().error).toBe('order_not_kept'); broken.write = false;
    flow.startOver(); expect(flow.attempts.snapshot()).toBeNull(); expect(flow.snapshot().error).toBeNull(); flow.dispose(); await restartApp();
    const next = await open(server, cover); expect(next.attempts.snapshot()).toBeNull(); await order(next, cover);
    expect(server.charges()).toBe(2); next.dispose();
});

test('deleting the account leaves no order behind', async () => {
    const server = shop(cover, LOST), first = await open(server, cover); await order(first, cover); first.dispose();
    await forgetOrders('singer'); expect([...keychain.keys()].filter(key => key.includes('singer'))).toEqual([]);
    const next = await open(server, cover); expect(next.attempts.snapshot()).toBeNull(); next.dispose();
});

test('while the connection is tried the order cannot be given up, and while the screen loads it is not sent', async () => {
    const server = guarded(shop(cover, LOST)), flow = await open(server, cover); await order(flow, cover);
    const loading = flow.load(); await flow.confirm(); await loading; expect(server.sent).toHaveLength(1);
    const checking = flow.confirm(); flow.startOver(); expect(waiting(flow)).toBeDefined(); await checking;
    expect(flow.snapshot().result).toMatchObject({ idempotent: true }); expect(server.charges()).toBe(1); flow.dispose();
});

test('an order answered after Back shows what was ordered', async () => {
    const isolate = TOOLS[1], server = shop(isolate, LOST), first = await open(server, isolate); await order(first, isolate); first.dispose();
    const second = await open(server, isolate); await second.confirm(); expect(second.snapshot().input.parameters).toEqual(isolate.parameters); second.dispose();
});

test('a screen that closes while it loads keeps no order on show', async () => {
    const server = shop(cover, LOST), first = await open(server, cover); await order(first, cover); first.dispose();
    const second = createSongActionFlow(server.api, cover.spec(SONG_ID), SONG_ID), loading = second.load(); second.dispose(); await loading;
    expect(second.attempts.snapshot()).toBeNull();
});
