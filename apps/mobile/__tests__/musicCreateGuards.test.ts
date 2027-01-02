import { createApiClient } from '../src/lib/api';
import { aiConsent } from '../src/lib/aiConsentStore';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { setHardPaywallLocked } from '../src/lib/hardPaywall';
import { guardedBeforeSend } from '../src/lib/guardedBeforeSend';
import { markOffline, resetNetworkState } from '../src/lib/network';
import { actionMessage, orderMessage } from '../src/lib/music/actionMessages';
import { createMusicCreateFlow } from '../src/lib/music/createFlow';
import { createGenerationTracker } from '../src/lib/music/queue';
import { getGeneration } from '../src/lib/music/client';
import { entitlements, generation, input, quote, view } from './fixtures/musicCreate';
import { emptyPhone } from './fixtures/phoneStorage';
jest.mock('expo-secure-store', () => require('./fixtures/phoneStorage').secureStore);
jest.mock('expo-file-system', () => require('./fixtures/phoneStorage').fileSystem);
let fetchMock: jest.Mock, flow: ReturnType<typeof createMusicCreateFlow>;
const api = () => createApiClient({ baseUrl: 'https://mock.test', getAccessToken: async () => 'token', onSessionLost: jest.fn(), beforeSend: guardedBeforeSend });
beforeEach(async () => {
    resetNetworkState(); emptyPhone(); resetCacheUser(); await bindCacheUser('create-user'); aiConsent.setUser('create-user'); setHardPaywallLocked(false);
    fetchMock = jest.fn(async (url: string) => ({ ok: true, status: 200, headers: new Headers(), json: async () => url.endsWith('/entitlements') ? entitlements
        : url.endsWith('/generation-quotes') ? quote : url.endsWith('/generations') ? generation : view }));
    global.fetch = fetchMock; const client = api();
    flow = createMusicCreateFlow(client, createGenerationTracker({ api: client, subscribeAppState: () => () => {}, setTimer: () => () => {} }));
    await flow.load(); flow.edit(input);
});
afterEach(() => { flow.dispose(); resetCacheUser(); aiConsent.setPrompter(null); setHardPaywallLocked(false); resetNetworkState(); });
test('screen confirm path passes real consent guard before fetch', async () => {
    aiConsent.setPrompter(async () => false); await flow.review(); fetchMock.mockClear(); await flow.confirm();
    expect(fetchMock).not.toHaveBeenCalled(); expect(flow.snapshot().error).toBe('consent_declined');
    expect(flow.attempts.snapshot()?.phase).toBe('UNSUBMITTED');
});
test('screen confirm path passes real hard paywall; quote and generation GET remain open', async () => {
    setHardPaywallLocked(true); aiConsent.setPrompter(async () => false);
    await flow.review(); expect(flow.attempts.snapshot()).not.toBeNull(); fetchMock.mockClear();
    await flow.confirm(); expect(fetchMock).not.toHaveBeenCalled(); expect(flow.snapshot().error).toBe('subscription_required');
    expect(await getGeneration(api(), view.id)).toEqual(view); expect(fetchMock).toHaveBeenCalledTimes(1);
});
test('a locked paywall stops a first press before even the connection is tried', async () => {
    aiConsent.setPrompter(async () => true); await flow.review(); setHardPaywallLocked(true); markOffline(); fetchMock.mockClear();
    await flow.confirm(); expect(fetchMock).not.toHaveBeenCalled(); expect(flow.snapshot().error).toBe('subscription_required');
});
test('double confirm through real guarded client sends and charges once', async () => {
    aiConsent.setPrompter(async () => true); await flow.review(); fetchMock.mockClear();
    await Promise.all([flow.confirm(), flow.confirm()]);
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(flow.tracker.snapshot().entries).toHaveLength(1);
});

const sent = () => fetchMock.mock.calls.filter(([, init]) => init.method === 'POST').map(([, init]) => JSON.parse(init.body).idempotency_key);
test('a locked paywall does not keep back the answer to a song that may be paid for', async () => {
    aiConsent.setPrompter(async () => true); await flow.review();
    fetchMock.mockRejectedValueOnce(new Error('lost acknowledgement')); await flow.confirm();
    expect(flow.attempts.snapshot()?.phase).toBe('AMBIGUOUS'); setHardPaywallLocked(true); fetchMock.mockClear(); await flow.confirm();
    expect(sent()).toEqual([`create.${quote.quote_id}`]); expect(flow.snapshot().error).toBeNull(); expect(flow.attempts.snapshot()).toBeNull(); expect(flow.tracker.snapshot().entries).toHaveLength(1);
});

test('without a connection a price is not sent, and an order is not counted as sent again', async () => {
    aiConsent.setPrompter(async () => true); await flow.review(); const price = flow.attempts.snapshot(); const online = fetchMock.getMockImplementation()!;
    markOffline(); fetchMock.mockClear(); fetchMock.mockRejectedValue(new Error('offline')); await flow.confirm();
    expect(sent()).toEqual([]); expect(flow.attempts.snapshot()).toBe(price); expect(flow.snapshot()).toMatchObject({ error: 'offline', busy: false });
    expect(orderMessage('offline')).toBe(actionMessage('network'));
    resetNetworkState(); await flow.confirm(); const lost = flow.attempts.snapshot(); expect(lost).toMatchObject({ phase: 'AMBIGUOUS' });
    fetchMock.mockClear(); await flow.confirm(); expect(sent()).toEqual([]); expect(flow.attempts.snapshot()).toBe(lost); expect(flow.snapshot().error).toBe('offline');
    fetchMock.mockImplementation(online); await flow.confirm(); expect(sent()).toEqual([`create.${quote.quote_id}`]); expect(flow.attempts.snapshot()).toBeNull();
});

test('words changed while the connection is tried are never sold at the old price', async () => {
    aiConsent.setPrompter(async () => true); await flow.review(); markOffline(); fetchMock.mockClear();
    const pressing = flow.confirm(); flow.edit({ prompt: 'Something else' }); await pressing;
    expect(sent()).toEqual([]); expect(flow.attempts.snapshot()).toBeNull(); expect(flow.snapshot()).toMatchObject({ error: null, busy: false });
});

test('F2 a client-synthesised 401 preserves the attempt until authentication recovers', async () => {
    let authenticated = false;
    const client = createApiClient({ baseUrl: 'https://mock.test', getAccessToken: async () => authenticated ? 'token' : null,
        onSessionLost: jest.fn(), beforeSend: guardedBeforeSend });
    flow.dispose();
    flow = createMusicCreateFlow(client, createGenerationTracker({ api: client, subscribeAppState: () => () => {}, setTimer: () => () => {} }));
    authenticated = true; aiConsent.setPrompter(async () => true); await flow.load(); flow.edit(input); await flow.review();
    authenticated = false; fetchMock.mockClear(); await flow.confirm();
    expect(fetchMock).not.toHaveBeenCalled(); expect(flow.snapshot().error).toBe('not_authenticated');
    expect(flow.attempts.snapshot()).toMatchObject({ phase: 'UNSUBMITTED', quote: { quote_id: quote.quote_id } });
    authenticated = true; await flow.confirm();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).idempotency_key).toBe(`create.${quote.quote_id}`);
});
