import { createApiClient } from '../src/lib/api';
import { aiConsent } from '../src/lib/aiConsentStore';
import { sendsContent } from '../src/lib/aiConsent';
import { isPaidAction, setHardPaywallLocked } from '../src/lib/hardPaywall';
import { guardedBeforeSend } from '../src/lib/guardedBeforeSend';
import { markOffline, resetNetworkState } from '../src/lib/network';
import { createSongActionFlow } from '../src/lib/music/actionFlow';
import { sectionAction as generationAction } from '../src/lib/music/sectionAction';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import type { GenerationActionStart } from '../src/lib/music/generationActionTypes';
import { createAddSectionQuote, createReplaceQuote, commitReplaceTake, cropSong } from '../src/lib/music/client';
import { cropResult, SONG_ID, VERSION_ID } from './fixtures/musicActions';
import { sectionSong as actionSong, addSectionQuote as extendQuote, replaceQuote as coverQuote, addParameters, replaceParameters, generationStart as stemStart, generationReplay as stemReplay, generationView as stemRequest } from './fixtures/musicSectionActions';
import { emptyPhone, keychain } from './fixtures/phoneStorage';
jest.mock('expo-secure-store', () => require('./fixtures/phoneStorage').secureStore);
jest.mock('expo-file-system', () => require('./fixtures/phoneStorage').fileSystem);
for (const kind of ['add_section', 'replace_section'] as const) describe(kind, () => {
const route = kind === 'add_section' ? 'sections' : 'replacements', quoteRoute = kind === 'add_section' ? 'add-section-quotes' : 'replace-quotes';
const actionQuote = kind === 'add_section' ? extendQuote : coverQuote;
let fetchMock: jest.Mock, flow: ReturnType<typeof createSongActionFlow<GenerationActionStart, typeof stemRequest>>;
const originalFetch = global.fetch;
const forgetConsent = () => { for (const key of keychain.keys()) if (!key.startsWith('veyrnox.musicOrder.')) keychain.delete(key); };
const api = () => createApiClient({ baseUrl: 'https://mock.test', getAccessToken: async () => 'token', onSessionLost: jest.fn(), beforeSend: guardedBeforeSend });
const response = (body: unknown, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body });
beforeEach(async () => {
    resetNetworkState(); emptyPhone(); resetCacheUser(); await bindCacheUser('stems-user'); aiConsent.setUser('stems-user'); aiConsent.setPrompter(async () => false); setHardPaywallLocked(false);
    fetchMock = jest.fn(async (url: string) => response(url.endsWith(`/${quoteRoute}`) ? actionQuote : url.endsWith(`/${route}`) ? stemStart
        : url.endsWith('/crop') ? cropResult : actionSong)); global.fetch = fetchMock;
    flow = createSongActionFlow(api(), generationAction(kind, SONG_ID), SONG_ID, { poll: { initialAppState: 'inactive', subscribeAppState: () => () => {} } });
    await flow.load(); flow.edit({ rights_confirmed: true, parameters: kind === 'add_section' ? addParameters : replaceParameters });
});
afterEach(() => { flow.dispose(); resetCacheUser(); setHardPaywallLocked(false); aiConsent.setPrompter(null); resetNetworkState(); global.fetch = originalFetch; });
test.each(['crop', quoteRoute, 'replacements/commit'])('%s is never paid or content-sending', path => {
    for (const suffix of ['', '?test=1', '/']) {
        expect(isPaidAction(`/api/v1/music/songs/${SONG_ID}/${path}${suffix}`, 'POST')).toBe(false);
        expect(sendsContent(`/api/v1/music/songs/${SONG_ID}/${path}${suffix}`, 'POST')).toBe(false);
    }
});
test('stems POST is registered in both central guards, reads are not', () => {
    for (const suffix of ['', '?test=1']) {
        const path = `/api/v1/music/songs/${SONG_ID}/${route}${suffix}`;
        expect(isPaidAction(path, 'POST')).toBe(true); expect(sendsContent(path, 'POST')).toBe(true);
        expect(isPaidAction(path, 'GET')).toBe(false); expect(sendsContent(path, 'GET')).toBe(false);
    }
});
test('declining consent sends nothing and preserves the same unsubmitted key for acceptance', async () => {
    await flow.review(); const before = flow.attempts.snapshot(); fetchMock.mockClear(); await flow.confirm();
    expect(fetchMock).not.toHaveBeenCalled(); expect(flow.snapshot().error).toBe('consent_declined'); expect(flow.attempts.snapshot()).toEqual(before);
    aiConsent.setPrompter(async () => true); await flow.confirm(); expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).idempotency_key).toBe(`${kind === 'add_section' ? 'addsection' : 'replace'}.${actionQuote.quote_id}`);
});
test('locked paywall blocks submit before consent or transport, while quotes and crop stay free', async () => {
    const prompt = jest.fn(async () => false); aiConsent.setPrompter(prompt); setHardPaywallLocked(true);
    expect(await (kind === 'add_section' ? createAddSectionQuote(api(), SONG_ID, VERSION_ID, addParameters) : createReplaceQuote(api(), SONG_ID, VERSION_ID, { prompt: 'ambient', start_seconds: 0, end_seconds: 1 }))).toEqual(actionQuote);
    expect(await cropSong(api(), SONG_ID, { version_id: VERSION_ID, start_seconds: 0, end_seconds: 2 }, 'crop.test-1234')).toEqual(cropResult);
    await flow.review(); const before = flow.attempts.snapshot(); fetchMock.mockClear(); await flow.confirm();
    expect(fetchMock).not.toHaveBeenCalled(); expect(prompt).not.toHaveBeenCalled();
    expect(flow.snapshot().error).toBe('subscription_required'); expect(flow.attempts.snapshot()).toEqual(before);
});
test('declined consent during recovery cannot reveal a lost acknowledgement or mint a new key', async () => {
    aiConsent.setPrompter(async () => true); await flow.review();
    fetchMock.mockResolvedValueOnce(response({ error: 'pair_acceptance_unknown' }, 503)); await flow.confirm();
    const pending = flow.attempts.snapshot()!; expect(pending.phase).toBe('AMBIGUOUS');
    forgetConsent(); aiConsent.setPrompter(async () => false);
    fetchMock.mockClear(); await flow.confirm(); expect(fetchMock).not.toHaveBeenCalled();
    expect(flow.attempts.snapshot()).toEqual(pending); expect(flow.snapshot().result).toBeNull();
    aiConsent.setPrompter(async () => true); fetchMock.mockResolvedValueOnce(response(stemReplay)); await flow.confirm();
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(JSON.parse(fetchMock.mock.calls[0][1].body).idempotency_key).toBe(`${kind === 'add_section' ? 'addsection' : 'replace'}.${actionQuote.quote_id}`);
    expect(flow.snapshot().balance).toBeNull();
});
test.each(['consent', 'paywall'])('offline %s refusal also prevents the connectivity HEAD probe', async guard => {
    await flow.review(); markOffline(); if (guard === 'paywall') setHardPaywallLocked(true);
    const pending = flow.attempts.snapshot(); fetchMock.mockClear(); await flow.confirm();
    expect(fetchMock).not.toHaveBeenCalled(); expect(flow.attempts.snapshot()).toEqual(pending);
    expect(flow.snapshot().error).toBe(guard === 'paywall' ? 'subscription_required' : 'consent_declined');
});
test('unreachable connectivity probe never submits or queues a paid action', async () => {
    aiConsent.setPrompter(async () => true); await flow.review(); const pending = flow.attempts.snapshot();
    markOffline(); fetchMock.mockClear(); fetchMock.mockRejectedValue(new Error('offline')); await flow.confirm();
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(fetchMock.mock.calls[0][1].method).toBe('HEAD');
    expect(flow.attempts.snapshot()).toEqual(pending); expect(flow.snapshot().result).toBeNull();
});
test('commit uses the real client without content or payment guards', async () => {
    setHardPaywallLocked(true); aiConsent.setPrompter(async () => false);
    fetchMock.mockResolvedValueOnce(response({ version_id: VERSION_ID, idempotent: false }));
    await expect(commitReplaceTake(api(), SONG_ID, VERSION_ID, VERSION_ID)).resolves.toEqual({ version_id: VERSION_ID, idempotent: false });
});
test('double confirm through the real guarded client sends exactly once', async () => {
    aiConsent.setPrompter(async () => true); await flow.review(); fetchMock.mockClear();
    await Promise.all([flow.confirm(), flow.confirm()]); expect(fetchMock).toHaveBeenCalledTimes(1);
});

test.each([`${route}-more`, `${route}/nested`, quoteRoute, 'replacements/commit'])('anchored guards do not match %s', name => {
    const path = `/api/v1/music/songs/${SONG_ID}/${name}`;
    expect(isPaidAction(path, 'POST')).toBe(false); expect(sendsContent(path, 'POST')).toBe(false);
});

});
