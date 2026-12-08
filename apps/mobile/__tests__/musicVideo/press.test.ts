import { ApiError } from '../../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../../src/lib/appCache';
import { sendsContent } from '../../src/lib/aiConsent';
import { isPaidAction } from '../../src/lib/hardPaywall';
import { toVideoError, videoGateway } from '../../src/lib/music/video/client';
import { forgetVideoPresses, videoPressSlots, videoPressStore, type VideoPressStore } from '../../src/lib/music/video/pressStorage';
import { errorKey, pressVideo, resolvePress } from '../../src/lib/music/video/shared';
import { videoErrorText } from '../../src/lib/music/video/text';
import { t } from '../../src/lib/i18n';
import { onLibraryChanged } from '../../src/lib/libraryChanges';
import { ID, accepted, quote, secrets, video } from '../fixtures/musicVideo';

jest.mock('expo-crypto', () => ({ randomUUID: () => require('crypto').randomUUID() }));
const mockDeleted: string[] = [];
jest.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 7, getItem: jest.fn(() => null), setItem: jest.fn(), deleteItemAsync: async (k: string) => { mockDeleted.push(k); } }));
const request = jest.fn();
const api = { request };
const A = ID('a');
let store: VideoPressStore, disk: ReturnType<typeof secrets>, n = 0;
// The shared module remembers settled keys and bought quotes for the life of the process, so each test has its own account.
beforeEach(async () => { resetCacheUser(); await bindCacheUser(`acc${++n}`); request.mockReset(); disk = secrets(); store = videoPressStore(`acc${n}`, disk); });
afterEach(() => resetCacheUser());
const as = () => store.owner;
const go = () => pressVideo({ quote: quote(), store, gateway: videoGateway(api, as()) });

test('the key is saved in the keychain before the request leaves, and removed once the outcome is known', async () => {
    const changed = jest.fn(), off = onLibraryChanged(changed);
    let during = 0;
    request.mockImplementation(async () => { during = store.all().length; return accepted; });
    try {
        expect(await go()).toEqual({ kind: 'accepted', requestId: ID(3), quoteId: ID(2) });
        expect(changed).toHaveBeenCalledTimes(1);
        expect(during).toBe(1);
        expect(store.all()).toEqual([]);
        expect(store.bought(ID(2))).toBe(ID(3));
        const [path, init, call] = request.mock.calls[0];
        expect(path).toBe('/api/v1/music/videos/submit');
        expect(JSON.parse(init.body)).toEqual({ quote_id: ID(2), idempotency_key: expect.stringMatching(/^mvp-[0-9a-f-]{36}$/) });
        expect(init.signal).toBeUndefined();
        expect(call).toEqual({ owner: as(), timeoutMs: 45_000 });
    } finally { off(); }
});
test('a refused music-video press does not announce a Library change', async () => {
    const changed = jest.fn(), off = onLibraryChanged(changed);
    request.mockRejectedValue(new ApiError(402, 'insufficient_balance'));
    try {
        expect((await go()).kind).toBe('refused');
        expect(changed).not.toHaveBeenCalled();
    } finally { off(); }
});
test.each([
    ['no connection', new ApiError(0, 'network')], ['a timeout', new ApiError(0, 'network', { timedOut: true })], ['an unreadable answer', new ApiError(200, 'bad_response')],
    ['an edge page', new ApiError(413, 'unknown')], ['acceptance unknown', new ApiError(503, 'music_video_acceptance_unknown')], ['502', new ApiError(502, 'temporarily_unavailable')],
    ['an odd throw', new TypeError('boom')], ['the account changed', new ApiError(401, 'account_changed')],
])('%s leaves the press unknown, and repeating it sends the same key and body', async (_name, failure) => {
    request.mockRejectedValueOnce(failure).mockResolvedValueOnce(accepted);
    expect((await go()).kind).toBe('unknown');
    const saved = store.all()[0];
    expect(saved.state).toBe('unknown');
    expect((await pressVideo({ saved, store, gateway: videoGateway(api, as()) })).kind).toBe('accepted');
    expect(request.mock.calls[1][1].body).toBe(request.mock.calls[0][1].body);
});
test.each(['consent_declined', 'subscription_required'])('%s stops a first press before it is sent: not bought, key freed', async code => {
    request.mockRejectedValue(new ApiError(code === 'consent_declined' ? 400 : 402, code));
    const result = await go();
    expect(result.kind).toBe('refused');
    expect(store.all()).toEqual([]);
    expect(videoErrorText((result as { error: object }).error)).not.toBe(t('app.music.video.err.unknown'));
});
test('the same stop says nothing of an earlier send that was lost', async () => {
    request.mockRejectedValueOnce(new ApiError(0, 'network')).mockRejectedValueOnce(new ApiError(400, 'consent_declined'));
    await go();
    expect((await pressVideo({ saved: store.all()[0], store, gateway: videoGateway(api, as()) })).kind).toBe('unknown');
    expect(store.all()).toHaveLength(1);
});
test('a lost press is found in the list by its key, also on an older page', async () => {
    const changed = jest.fn(), off = onLibraryChanged(changed);
    request.mockRejectedValueOnce(new ApiError(0, 'network'));
    await go();
    const saved = store.all()[0];
    const other = { ...video({ idempotency_key: 'mvp-another-0001', created_at: new Date().toISOString() }) };
    request.mockResolvedValueOnce({ videos: [other], next_before: ID(9) }).mockResolvedValueOnce({ videos: [video({ id: ID(7), idempotency_key: saved.key })], next_before: null });
    try {
        expect(await resolvePress({ press: saved, store, gateway: videoGateway(api, as()) })).toEqual({ kind: 'accepted', requestId: ID(7), quoteId: ID(2) });
        expect(changed).toHaveBeenCalledTimes(1);
        expect(store.all()).toEqual([]);
    } finally { off(); }
});
test('a press that the keychain does not keep is not sent', async () => {
    for (const bad of [{ getItem: () => null, setItem: () => undefined }, { getItem: () => { throw new Error('locked'); }, setItem: () => { throw new Error('locked'); } }]) {
        const result = await pressVideo({ quote: quote(), store: videoPressStore(as(), bad), gateway: videoGateway(api, as()) });
        expect(result).toMatchObject({ kind: 'refused', error: { code: 'storage_blocked' } });
        expect(videoErrorText((result as { error: object }).error)).toBe(t('musicVideo.storageBlocked'));
    }
    expect(request).not.toHaveBeenCalled();
});
test('nothing is sent as another account', async () => {
    const gateway = videoGateway(api, as());
    await bindCacheUser('someone-else');
    expect((await pressVideo({ quote: quote(), store, gateway })).kind).toBe('refused');
    expect(request).not.toHaveBeenCalled();
});
test('an answer that arrives after the account changed is not believed', async () => {
    request.mockImplementation(async () => { await bindCacheUser('someone-else'); throw new ApiError(409, 'quote_expired'); });
    expect((await go()).kind).toBe('unknown');
    expect(store.all()).toHaveLength(1);
});
test('a lost press survives a restart and a sign-out, belongs to its account, and fits a keychain item', async () => {
    request.mockRejectedValue(new ApiError(0, 'network'));
    await go();
    const key = store.all()[0].key;
    expect(videoPressStore(as(), disk).all()[0].key).toBe(key);
    expect(videoPressStore('other', disk).all()).toEqual([]);
    for (let i = 0; i < 40; i++) store.settle({ quoteId: `${String(10000000 + i)}-1111-4111-8111-111111111111`, expires: null, key: `mvp-${i}-00000000`, at: Date.now(), state: 'sending' }, ID(3));
    expect(store.all()[0].key).toBe(key);
    for (const slot of videoPressSlots(as())) { expect(slot).toMatch(/^[A-Za-z0-9._-]+$/); expect((disk.getItem(slot) ?? '').length).toBeLessThan(2048); }
});
test('a keychain that cannot be read for a moment is never an empty one', async () => {
    request.mockRejectedValue(new ApiError(0, 'network'));
    await go();
    const key = store.all()[0].key, { getItem } = disk;
    disk.getItem = () => { throw new Error('locked'); };
    expect(store.all().map(p => p.key)).toEqual([key]);
    expect(store.unreadable()).toBe(false);
    disk.getItem = getItem;
    const cold = { getItem: () => { throw new Error('locked'); }, setItem: () => undefined };
    expect(videoPressStore(as(), cold).unreadable()).toBe(true);
});
test('a damaged press record is neither read as empty nor written over', async () => {
    const [slot] = videoPressSlots(as());
    disk.setItem(slot, '{damaged');
    expect(store.unreadable()).toBe(true);
    expect(await go()).toMatchObject({ kind: 'refused', error: { code: 'storage_blocked' } });
    expect(disk.getItem(slot)).toBe('{damaged');
    expect(request).not.toHaveBeenCalled();
});
test.each([['inner text', 'nonsense'], ['no key', '{"quoteId":"Q","at":1}'], ['a bad key', '{"quoteId":"Q","key":"x","at":1}'], ['no time', '{"quoteId":"Q","key":"mvp-something-here"}'], ['another quote', '{"quoteId":"other","key":"mvp-something-here","at":1}'], ['not text', null]])('a press with %s blocks buying instead of being skipped', async (_name, inner) => {
    const [slot] = videoPressSlots(as()), raw = JSON.stringify({ [ID(6)]: inner?.replace('"Q"', `"${ID(6)}"`) ?? inner });
    disk.setItem(slot, raw);
    expect(store.unreadable()).toBe(true);
    expect(await go()).toMatchObject({ kind: 'refused', error: { code: 'storage_blocked' } });
    expect(disk.getItem(slot)).toBe(raw);
    expect(request).not.toHaveBeenCalled();
});
test('a damaged entry of a press that is known to be bought locks nobody out, and is dropped by the next write', async () => {
    const [press, outcome] = videoPressSlots(as());
    disk.setItem(press, JSON.stringify({ [ID(6)]: 'nonsense' }));
    disk.setItem(outcome, JSON.stringify({ [ID(6)]: JSON.stringify({ quoteId: ID(6), requestId: ID(3), at: Date.now() }) }));
    expect(store.unreadable()).toBe(false);
    request.mockResolvedValue(accepted);
    expect((await go()).kind).toBe('accepted');
    expect(disk.getItem(press)).toBe('{}');
});
test('a refusal of the same quote is no proof that a damaged entry was settled: it may have been pressed again', () => {
    const [press, outcome] = videoPressSlots(as());
    disk.setItem(press, JSON.stringify({ [ID(6)]: 'nonsense' }));
    disk.setItem(outcome, JSON.stringify({ [ID(6)]: JSON.stringify({ quoteId: ID(6), requestId: null, at: Date.now() }) }));
    expect(store.unreadable()).toBe(true);
});
test('what was bought is kept longest when outcomes are dropped', async () => {
    const p = (i: number) => ({ quoteId: `${10000000 + i}-1111-4111-8111-111111111111`, expires: null, key: `mvp-keep-${i}-0000`, at: Date.now(), state: 'sending' });
    store.settle(p(0), ID(3));
    for (let i = 1; i < 30; i++) store.settle(p(i));
    expect(store.bought(p(0).quoteId)).toBe(ID(3));
});
test('every refusal of the real route is told apart from an unknown outcome', async () => {
    const { postMusicVideoSubmit } = require('../../../../lib/musicVideoApi.js');
    const answer = async (result: unknown) => {
        const response: Response = await postMusicVideoSubmit(new Request('https://veyrnox.test/api/v1/music/videos/submit', { method: 'POST', headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': A.replace(/a/g, '1') }, body: JSON.stringify({ quote_id: ID(1), idempotency_key: 'press-00000001' }) }),
            { env: { APP_RUNTIME_FLAGS: '{"musicVideo":true}' }, dbcfg: { supabaseUrl: 'http://x', serviceRoleKey: 'k' }, call: async () => { if (result instanceof Error) throw result; return result; } });
        const body = await response.json();
        return new ApiError(response.status, body.error ?? 'unknown', body);
    };
    const codes = ['NOT_FOUND', 'SONG_NOT_ELIGIBLE', 'INSUFFICIENT_BALANCE', 'ACCOUNT_FROZEN', 'ACCOUNT_ON_HOLD', 'AI_DISABLED', 'LIMIT_TOO_LOW', 'NOT_REUSABLE', 'QUOTE_USED', 'QUOTE_EXPIRED', 'PRICE_CHANGED', 'TOO_MANY_OPEN', 'RENDER_LIMIT', 'IDEMPOTENCY_CONFLICT', 'LOOK_REQUIRED', 'PROMPT_REQUIRED', 'RATE_LIMITED', 'NOT_ENABLED', 'PROVIDER_ADMISSION_PAUSED', 'INVALID_CREDITS', 'FEATURE_PAUSED', 'NO_BALANCE_ROW', 'INVALID_INPUTS'];
    for (const code of codes) {
        const error = await answer({ ok: false, code });
        expect([code, errorKey(toVideoError(error)) === 'app.music.video.err.unknown']).toEqual([code, false]);
        request.mockReset().mockRejectedValue(error);
        const own = videoPressStore(`${as()}-${code}`, secrets());
        await bindCacheUser(own.owner);
        expect([code, (await pressVideo({ quote: quote(), store: own, gateway: videoGateway(api, own.owner) })).kind]).toEqual([code, 'refused']);
        expect(own.all()).toEqual([]);
    }
    let i = 0;
    for (const result of [new Error('lost'), null, { ok: true }, { ok: false, code: 'NEVER_HEARD' }]) {
        request.mockReset().mockRejectedValue(await answer(result));
        const own = videoPressStore(`unknown-${i++}`, secrets());
        await bindCacheUser(own.owner);
        expect((await pressVideo({ quote: quote(), store: own, gateway: videoGateway(api, own.owner) })).kind).toBe('unknown');
        expect(own.all()).toHaveLength(1);
    }
});
test('text is sent only after the AI question; only the press needs a plan', () => {
    for (const name of ['quote', 'redo-quote', 'submit']) expect(sendsContent(`/api/v1/music/videos/${name}`, 'POST')).toBe(true);
    for (const path of ['', '/song', `/${ID(9)}/cancel`, `/${ID(9)}`]) expect(sendsContent(`/api/v1/music/videos${path}`, 'POST')).toBe(false);
    expect(['submit', 'quote', 'redo-quote', `${ID(9)}/cancel`].map(name => isPaidAction(`/api/v1/music/videos/${name}`, 'POST'))).toEqual([true, false, false, false]);
});
test('the keychain items can be read after the first unlock and stay on this device', () => {
    const native = require('expo-secure-store');
    videoPressStore('native').all();
    videoPressStore('native').put({ quoteId: ID(2), expires: null, key: 'mvp-native-0001', at: 1, state: 'sending' });
    for (const call of [...native.getItem.mock.calls.filter((c: string[]) => c[0].startsWith('veyrnox.musicVideo')).map((c: unknown[]) => c[1]), ...native.setItem.mock.calls.filter((c: string[]) => c[0].startsWith('veyrnox.musicVideo')).map((c: unknown[]) => c[2])]) expect(call).toEqual({ keychainAccessible: 7 });
    expect(native.setItem).toHaveBeenCalled();
});
test('account deletion removes both items, and its screen asks for it', async () => {
    await forgetVideoPresses('gone');
    expect(mockDeleted).toEqual([...videoPressSlots('gone')]);
    const source: string = require('fs').readFileSync(require('path').join(__dirname, '../../src/app/(app)/delete-account.tsx'), 'utf8');
    expect(source).toContain('await forgetVideoPresses(owner)');
});
