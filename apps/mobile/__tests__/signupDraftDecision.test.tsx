import { keepSongIdea, readSongIdea } from '../src/lib/music/songIdea';
import { act } from 'react';
import { Alert, AppState } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { FirstRunGate } from '../src/components/FirstRunGate';
import Create from '../src/app/(app)/create/[modelId]';
import * as cacheModule from '../src/lib/appCache';
import { appCache, appStorage, bindCacheUser, createFileStorage, resetCacheUser } from '../src/lib/appCache';
import { POLICIES } from '../src/lib/cache';
import { clearDraft, loadDraft, restoreSignupDraft, saveDraft } from '../src/lib/createDraftStore';
import { decideSignupDraft } from '../src/lib/signupDraftDecision';
import { claimSignupDraft } from '../src/lib/signupClaim';
import { forgetSignupDraft, pendingSignupDraft, resetSignupArrival, retireSignupDraft, SIGNUP_DRAFT_SLOT, signupDraftDirectory, writeSignupDraft } from '../src/lib/signupDraft';
import { resetWelcomeRedirect, FIRST_RUN_SLOT } from '../src/lib/firstRun';
import { setFirstRunUser } from '../src/lib/firstRunPending';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { loadFirstOnboarding } from '../src/lib/firstProfileStore';
import { t } from '../src/lib/i18n';
import { loadVibe } from '../src/lib/creatorProfileStore';
import { stageCreativeSourceHandoff } from '../src/lib/creativeSourceHandoff';
import { DEFAULT_CINEMA } from '../src/lib/cinemaCamera';
import { signupDraftHeld, signupDecisionSettled } from '../src/lib/signupDraft';
import { isCreateButton } from './fixtures/createButton';

const mockPush = jest.fn(), mockReplace = jest.fn(), mockRequest = jest.fn(), mockRun = jest.fn();
const mockRouter = { push: mockPush, replace: mockReplace }, mockApi = { request: mockRequest };
let mockParams: Record<string, string> = {};
let mockUser = 'A', mockEpoch = 0, mockPath = '/', mockModel = 'wan-2.5-kie';
const mockBegin = () => { const epoch = mockEpoch; return { user: mockUser, current: () => epoch === mockEpoch }; };
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => { jest.requireActual('react').useEffect(effect, [effect]); }, usePathname: () => mockPath, useRootNavigationState: () => ({ key: 'root' }), useRouter: () => mockRouter, useLocalSearchParams: () => ({ modelId: mockModel, ...mockParams }), Stack: { Screen: () => null } }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: mockBegin }) }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => '1'), setItemAsync: jest.fn(async () => {}) }));
jest.mock('../src/lib/analytics/consent', () => ({ isAnalyticsEnabled: () => true, readConsent: jest.fn(async () => 'denied') }));
jest.mock('../src/lib/firstProfileStore', () => ({ ...jest.requireActual('../src/lib/firstProfileStore'), loadFirstOnboarding: jest.fn() }));
jest.mock('../src/lib/preAuthOnboarding', () => ({ applyPendingPreAuthOnboarding: jest.fn(async () => false) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 1000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn(async () => null) }));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => null }));
jest.mock('../src/components/AttachFromDevice', () => ({ AttachFromDevice: () => null }));
jest.mock('../src/lib/generationSubmit', () => ({ ...jest.requireActual('../src/lib/generationSubmit'), createGenerationSubmit: () => ({ ...jest.requireActual('../src/lib/generationSubmit').createGenerationSubmit(), run: mockRun }) }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => undefined, hasAgreed: async () => true } })); // agreed: Create asks before sending
const words = { kind: 'image', modelId: 'flux-schnell', prompt: 'New signed-out words' } as const;
const old = { v: 1 as const, modelId: 'wan-2.5-kie', prompt: 'Older saved words', duration: 5, aspect: '16:9', count: 1, seed: '123', negative: 'blur' };
const video: CatalogModel = { id: old.modelId, name: 'Wan', modality: 'text-to-video', credits: 2, gated: false, durations: [5, 10], capabilities: { inputs: { prompt: { max: 800 }, aspect_ratio: { values: ['16:9', '9:16'] } } } };
const recordStore = createFileStorage(signupDraftDirectory);
const record = async () => JSON.parse((await recordStore.get(SIGNUP_DRAFT_SLOT)) ?? 'null');
const response = (draft: unknown = null, at = Date.now()) => ({ favourites: [], draft, draft_updated_at: new Date(at).toISOString() });
let gate: Root, screen: Root, alert: jest.SpyInstance, write: jest.SpyInstance;
const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
let foreground: (state: 'active') => void;
const mountGate = () => act(async () => { gate.render(<FirstRunGate />); });
const mountScreen = () => act(async () => { screen.render(<Create />); });
const choose = (index: number) => act(async () => { alert.mock.calls.at(-1)?.[2]?.[index]?.onPress?.(); });
const dismiss = () => act(async () => { alert.mock.calls.at(-1)?.[3]?.onDismiss?.(); });
const writes = () => write.mock.calls.filter(([policy]) => policy === POLICIES.createDraft);
const sends = () => mockRequest.mock.calls.filter(([, init]) => ['PUT', 'DELETE'].includes(init?.method));
const unchanged = () => { expect(writes()).toHaveLength(0); expect(sends()).toHaveLength(0); expect(mockPush).not.toHaveBeenCalled(); expect(mockReplace).not.toHaveBeenCalled(); };
const input = () => screen.container.queryAll(n => n.props.accessibilityLabel === t('mobile.prompt'))[0];
const edit = () => act(async () => { input().props.onChangeText('Deliberate later edit'); });
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
    mockParams = {};
    jest.mocked(loadVibe).mockReset().mockResolvedValue(null);
    mockEpoch++; mockUser = 'A'; mockPath = '/'; mockModel = old.modelId;
    resetCacheUser(); await bindCacheUser('A'); await appCache.clear(); await forgetSignupDraft();
    resetWelcomeRedirect(); await appStorage.remove(FIRST_RUN_SLOT); setFirstRunUser(null); setFirstRunUser('A');
    jest.clearAllMocks(); mockRequest.mockReset().mockResolvedValue(response());
    jest.mocked(fetchCatalog).mockResolvedValue([video]);
    mockRun.mockImplementation(async (_a, _r, _n, started, job) => { started(1); job('job', 0); });
    gate = createRoot(); screen = createRoot();
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => { foreground = listener; return { remove: jest.fn() }; });
    write = jest.spyOn(appCache, 'write');
    await writeSignupDraft(words);
});
afterEach(async () => {
    await act(async () => { gate.unmount(); screen.unmount(); });
    jest.useRealTimers(); jest.restoreAllMocks(); setFirstRunUser(null);
});
afterAll(() => { process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; });
async function saved(phone: boolean, account: boolean) {
    if (phone) await appCache.write(POLICIES.createDraft, old, 'A');
    mockRequest.mockResolvedValue(response(account ? old : null)); write.mockClear();
}

test.each(['none', 'off'])('no draft (%s): approves and applies without asking', async mode => {
    if (mode === 'off') mockRequest.mockRejectedValue({ status: 404 });
    await mountGate();
    expect(alert).not.toHaveBeenCalled(); expect(mockPush).toHaveBeenCalledTimes(1);
    expect((await record()).approved).toBe(true);
    expect(await pendingSignupDraft('A', words.modelId, () => true)).toEqual(words);
    const restored = await restoreSignupDraft(words.modelId, 'A', () => true, undefined, mockApi as never);
    expect(restored?.prompt).toBe(words.prompt);
    expect((await loadDraft(words.modelId, undefined, 'A'))?.prompt).toBe(words.prompt);
});

test.each([[true, false], [false, true], [true, true]])('phone %s / account %s asks before any draft mutation', async (phone, account) => {
    await saved(phone, account); await mountGate(); unchanged();
    expect(alert).toHaveBeenCalledTimes(1); expect(alert.mock.calls[0][1]).toContain(old.prompt);
    expect(alert.mock.calls[0][1]).toContain(words.prompt);
    expect(await pendingSignupDraft('A', words.modelId, () => true)).toBeNull();
    await saveDraft({ ...old, prompt: 'Premature autosave' }, undefined, 'A', mockApi as never);
    await clearDraft(undefined, 'A', mockApi as never); await retireSignupDraft('A', () => true);
    unchanged(); expect((await record()).approved).not.toBe(true);
});

test.each(['keep', 'dismiss'])('%s keeps the entire saved draft, removes arrival and opens nothing', async choice => {
    await saved(true, true); await mountGate();
    if (choice === 'keep') await choose(0); else await dismiss();
    unchanged(); expect(await record()).toBeNull();
    expect((await appCache.read(POLICIES.createDraft, 'A'))?.value).toEqual(old);
    mockPath = '/library'; await mountGate(); expect(alert).toHaveBeenCalledTimes(1); expect(loadFirstOnboarding).not.toHaveBeenCalled();
});

test('use new approves once and restores to both copies', async () => {
    await saved(true, true); await mountGate(); unchanged(); await choose(1); await dismiss();
    expect(mockPush).toHaveBeenCalledTimes(1);
    await restoreSignupDraft(words.modelId, 'A', () => true, undefined, mockApi as never);
    expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.prompt).toBe(words.prompt);
    expect(sends()).toEqual([['/api/v1/library-sync/draft', expect.objectContaining({ method: 'PUT', body: expect.stringContaining(words.prompt) }), { owner: 'A', timeoutMs: 10000 }]]);
});

test('identical model and words preserve saved settings and open ordinary recovery', async () => {
    const identical = { ...old, modelId: words.modelId, prompt: words.prompt };
    await appCache.write(POLICIES.createDraft, identical, 'A'); mockRequest.mockResolvedValue(response(identical)); write.mockClear();
    await mountGate();
    expect(alert).not.toHaveBeenCalled(); expect(writes()).toHaveLength(0); expect(sends()).toHaveLength(0);
    expect(await record()).toBeNull(); expect(mockPush).toHaveBeenCalledTimes(1);
    expect(await restoreSignupDraft(words.modelId, 'A', () => true)).toBeNull();
    expect(await loadDraft(words.modelId, undefined, 'A', mockApi as never)).toMatchObject({ seed: '123', negative: 'blur', duration: 5 });
});

test.each(['account', 'phone', 'identical-but-unreadable'])('%s unreadable: once per launch, no change, retry next launch', async failure => {
    await saved(true, true);
    if (failure === 'phone') {
        const get = appStorage.get.bind(appStorage);
        jest.spyOn(appStorage, 'get').mockImplementation(key => key.includes('create-draft') ? Promise.reject(new Error('disk read')) : get(key));
    } else {
        if (failure === 'identical-but-unreadable') await appCache.write(POLICIES.createDraft, { ...old, modelId: words.modelId, prompt: words.prompt }, 'A');
        mockRequest.mockRejectedValue(new Error('offline'));
    }
    write.mockClear(); await mountGate(); unchanged();
    expect(alert).toHaveBeenCalledTimes(1); expect((await record()).approved).not.toBe(true);
    mockPath = '/library'; await mountGate(); unchanged(); expect(alert).toHaveBeenCalledTimes(1);
    expect(loadFirstOnboarding).not.toHaveBeenCalled();
    await saveDraft({ ...old, prompt: 'Ordinary later edit' }, undefined, 'A', undefined, () => true, false, true); expect(writes()).toHaveLength(1);
    resetSignupArrival(); mockPath = '/'; await mountGate(); expect(alert).toHaveBeenCalledTimes(2);
    expect((await record()).prompt).toBe(words.prompt);
});

test('rerouting and foregrounding cannot stack decisions, and account changes invalidate buttons', async () => {
    await saved(true, true); await mountGate(); mockPath = '/library'; await mountGate();
    await act(async () => { foreground('active'); });
    expect(alert).toHaveBeenCalledTimes(1);
    mockEpoch++; mockUser = 'B';
    await choose(1); await choose(0); await dismiss(); unchanged();
    expect((await record()).owner).toBe('A'); expect((await record()).approved).not.toBe(true);
});

test.each([0, 1])('the alert uses account words only when strictly newer (%s ms)', async newer => {
    await saved(true, false);
    const at = (await appCache.read(POLICIES.createDraft, 'A'))!.meta.savedAt;
    mockRequest.mockResolvedValue(response({ ...old, prompt: 'Newer account B' }, at + newer));
    await mountGate(); expect(alert).toHaveBeenCalledTimes(1); expect(alert.mock.calls[0][1]).toContain(newer ? 'Newer account B' : old.prompt);
});

test.each(['unowned', 'claimed'])('%s arrival blocks nonempty and empty autosave, discard and submission retirement', async state => {
    await saved(true, true); await loadDraft(old.modelId, undefined, 'A', mockApi as never);
    if (state === 'claimed') await claimSignupDraft('A', () => true);
    await saveDraft({ ...old, prompt: 'Overwrite' }, undefined, 'A', mockApi as never);
    await saveDraft({ ...old, prompt: '', seed: '', negative: '' }, undefined, 'A', mockApi as never, () => true, true);
    await clearDraft(undefined, 'A', mockApi as never); await retireSignupDraft('A', () => true);
    unchanged(); expect(await record()).not.toBeNull();
});

test('switch off preserves ordinary save and clear even with a claimed arrival', async () => {
    await saved(true, true); await claimSignupDraft('A', () => true);
    await loadDraft(old.modelId, undefined, 'A', mockApi as never); process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'false';
    await saveDraft(old, undefined, 'A', mockApi as never); await clearDraft(undefined, 'A', mockApi as never);
    expect(writes()).toHaveLength(2); expect(sends().map(([, init]) => init.method)).toEqual(['PUT', 'DELETE']);
});

test.each(['reject', 'hang'])('known hold survives later %s record reads', async failure => {
    await saved(true, true); await mountGate();
    const original = cacheModule.createFileStorage;
    let release!: (value: null) => void;
    const stalled = new Promise<null>(resolve => { release = resolve; });
    jest.spyOn(cacheModule, 'createFileStorage').mockImplementation((...args) => ({ ...original(...args), get: () => failure === 'reject' ? Promise.reject(new Error('disk')) : stalled }));
    jest.useFakeTimers();
    const work = Promise.all([saveDraft(old, undefined, 'A', mockApi as never), clearDraft(undefined, 'A', mockApi as never)]);
    await jest.advanceTimersByTimeAsync(3000);
    try { unchanged(); } finally { release(null); await work; }
});

test('real different-model Create cannot autosave, discard or flush while asking', async () => {
    await saved(true, true); await mountGate(); unchanged(); jest.useFakeTimers(); await mountScreen();
    expect(input().props.value).toBe(old.prompt);
    await act(async () => { await jest.advanceTimersByTimeAsync(601); }); unchanged();
    const discard = screen.container.queryAll(n => n.props.accessibilityLabel === t('opt.draftClear'))[0];
    await act(async () => { discard.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
    await act(async () => { screen.unmount(); }); await choose(0); unchanged();
    expect((await appCache.read(POLICIES.createDraft, 'A'))?.value).toEqual(old); expect(mockRun).not.toHaveBeenCalled();
});

test.each(['keep', 'unreadable'])('settle %s before a scheduled autosave deadline, then unmount: no stale writes', async decision => {
    await saved(true, true); await forgetSignupDraft(); jest.useFakeTimers(); await mountScreen();
    await writeSignupDraft(words);
    if (decision === 'unreadable') mockRequest.mockRejectedValue(new Error('offline'));
    await mountGate(); if (decision === 'keep') await choose(0);
    await act(async () => { screen.unmount(); await jest.advanceTimersByTimeAsync(601); }); unchanged();
});

test.each(['keep', 'unreadable'])('real recovery in flight across %s stays unsaved until a deliberate edit', async decision => {
    await saved(true, true); jest.useFakeTimers();
    let release!: (value: unknown) => void;
    mockRequest.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await mountScreen();
    if (decision === 'unreadable') mockRequest.mockRejectedValue(new Error('offline'));
    await mountGate(); if (decision === 'keep') await choose(0);
    await act(async () => { release(response(old)); });
    await act(async () => { await jest.advanceTimersByTimeAsync(601); }); unchanged();
    await edit(); await act(async () => { await jest.advanceTimersByTimeAsync(601); });
    expect(writes()).toHaveLength(1); expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.prompt).toBe('Deliberate later edit');
});

test.each(['keep', 'unreadable'])('real delayed empty recovery across %s cannot clear on unmount', async decision => {
    await saved(true, false); mockModel = 'flux-schnell';
    jest.mocked(fetchCatalog).mockResolvedValue([{ ...video, id: mockModel, modality: 'text-to-image' }]);
    jest.useFakeTimers(); let release!: (value: unknown) => void;
    mockRequest.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); await mountScreen();
    if (decision === 'unreadable') mockRequest.mockRejectedValue(new Error('offline'));
    await mountGate(); if (decision === 'keep') await choose(0);
    await act(async () => { release(response()); });
    await act(async () => { await jest.advanceTimersByTimeAsync(601); screen.unmount(); }); unchanged();
    expect((await appCache.read(POLICIES.createDraft, 'A'))?.value).toEqual(old);
});

test.each(['reject', 'hang'])('initial %s record discovery is bounded and ordinary saving still completes', async failure => {
    await forgetSignupDraft();
    const original = cacheModule.createFileStorage;
    let release!: (value: null) => void;
    const stalled = new Promise<null>(resolve => { release = resolve; });
    jest.spyOn(cacheModule, 'createFileStorage').mockImplementation((...args) => ({ ...original(...args), get: () => failure === 'reject' ? Promise.reject(new Error('disk')) : stalled }));
    jest.useFakeTimers(); let done = false;
    const work = saveDraft(old, undefined, 'A').then(() => { done = true; });
    await jest.advanceTimersByTimeAsync(1000);
    try { expect(done).toBe(true); } finally { release(null); await work; }
    expect(writes()).toHaveLength(1);
});

test('session change during account read cannot approve, navigate or show an alert', async () => {
    let release!: (value: unknown) => void;
    mockRequest.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })); await mountGate();
    expect(mockRequest).toHaveBeenCalledWith('/api/v1/library-sync', undefined, undefined);
    mockEpoch++; await act(async () => { release(response()); });
    unchanged(); expect(alert).not.toHaveBeenCalled(); expect((await record()).approved).not.toBe(true);
});


test.each(['keep', 'unreadable'])('submission cleanup captured before %s cannot clear the saved slot', async decision => {
    await saved(true, true); await forgetSignupDraft(); jest.useFakeTimers(); await mountScreen();
    await writeSignupDraft(words);
    if (decision === 'unreadable') mockRequest.mockRejectedValue(new Error('offline'));
    let finish!: () => void;
    mockRun.mockImplementationOnce(async (_api, _request, _count, started, job) => {
        await new Promise<void>(resolve => { finish = resolve; }); started(1); job('job', 0);
    });
    const button = screen.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    let sent!: Promise<void>;
    await act(async () => { sent = button.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
    expect(mockRun).toHaveBeenCalledTimes(1);
    await mountGate(); if (decision === 'keep') await choose(0);
    await act(async () => { finish(); await sent; await jest.advanceTimersByTimeAsync(601); screen.unmount(); });
    unchanged(); expect((await appCache.read(POLICIES.createDraft, 'A'))?.value).toEqual(old);
    if (decision === 'unreadable') expect((await record()).approved).not.toBe(true);
});


test.each([{ ...old, v: 2 }, 'unrecognised payload', { ...old, modelId: 123 }])('present unreadable account draft is protected: %j', async value => {
    mockRequest.mockResolvedValue(response(value));
    await mountGate();
    unchanged(); expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0][0]).toBe(t('tryCreate.draftUnreadableTitle'));
    expect((await record()).approved).not.toBe(true);
});

test('a claim with no record settles silently', async () => {
    await forgetSignupDraft();
    await decideSignupDraft('A', mockApi as never, () => true, mockPush);
    expect(alert).not.toHaveBeenCalled(); unchanged();
});

test('missing checked reader is unreadable and releases the active decision', async () => {
    const reader = appCache.readChecked;
    appCache.readChecked = undefined;
    try {
        await expect(decideSignupDraft('A', mockApi as never, () => true, mockPush)).resolves.toBeUndefined();
        expect(alert).toHaveBeenCalledTimes(1); unchanged();
    } finally { appCache.readChecked = reader; }
});

test.each(['account', 'vibe'])('typing during pending %s keeps defaults and typed words without an automatic switch note', async pending => {
    await forgetSignupDraft(); jest.useFakeTimers();
    let release!: (value: unknown) => void;
    mockParams = { switched: '1', tpl: 'Template', tnegative: 'Template negative' };
    if (pending === 'account') mockRequest.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    else jest.mocked(loadVibe).mockImplementationOnce(() => new Promise(resolve => { release = resolve as (value: unknown) => void; }));
    await mountScreen(); await edit();
    await act(async () => { release(pending === 'account' ? response(old) : null); });
    expect(input().props.value).toBe('Deliberate later edit');
    expect(screen.container.queryAll(n => n.props.children === t('handoff.switchedModel', { model: video.name })).length).toBe(0);
    await act(async () => { await jest.advanceTimersByTimeAsync(601); });
    expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value).toMatchObject({ prompt: 'Deliberate later edit', aspect: '16:9', negative: 'Template negative' });
    expect(mockRequest).toHaveBeenCalledWith('/api/v1/library-sync', undefined, undefined);
    expect(JSON.parse(sends().at(-1)?.[1].body).draft).toMatchObject({ prompt: 'Deliberate later edit', aspect: '16:9', negative: 'Template negative' });
});

test.each(['absent', 'changed', 'deleted'])('arrival uses the decision revision when the account was %s', async state => {
    const seen = state === 'absent' ? null : '2026-11-28T00:00:00.000Z';
    mockRequest.mockResolvedValue({ ...response(state === 'changed' ? old : null), draft_updated_at: seen });
    await mountGate(); if (state === 'changed') await choose(1);
    expect((await record()).approved).toBe(true);
    resetSignupArrival(); // persisted approval must carry the decision revision across a restart
    const newer = { ...old, modelId: words.modelId, prompt: 'Saved elsewhere after the decision' };
    mockRequest.mockImplementation(async (_path, init) => {
        if (init?.method === 'PUT') throw { status: 409, code: 'draft_conflict' };
        return response(newer, Date.now() - 1000);
    });
    await restoreSignupDraft(words.modelId, 'A', () => true, undefined, mockApi as never);
    expect(JSON.parse(sends()[0][1].body).base).toBe(seen);
    expect((await record()).approved).not.toBe(true);
    expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.prompt).toBe(words.prompt);
    resetSignupArrival(); mockPush.mockClear(); alert.mockClear();
    await decideSignupDraft('A', mockApi as never, () => true, mockPush);
    expect(alert.mock.calls[0][0]).toBe(t('tryCreate.draftChoiceTitle'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(alert.mock.calls[0][1]).toContain(newer.prompt);
    await choose(0);
    expect((await loadDraft(words.modelId, undefined, 'A', mockApi as never))?.prompt).toBe(newer.prompt);
});

test.each([false, true])('conflicting phone draft survives reopen, including expired signup record (%s)', async expire => {
    jest.useFakeTimers();
    mockModel = words.modelId;
    jest.mocked(fetchCatalog).mockResolvedValue([{ ...video, id: words.modelId, modality: 'text-to-image' }]);
    await mountGate();
    mockRequest.mockImplementation(async (_path, init) => {
        if (init?.method === 'PUT') throw { status: 409, code: 'draft_conflict' };
        return response({ ...old, modelId: words.modelId });
    });
    if (expire) jest.setSystemTime(Date.now() + (24 * 60 - 1) * 60 * 1000);
    await restoreSignupDraft(words.modelId, 'A', () => true, undefined, mockApi as never);
    if (expire) { jest.setSystemTime(Date.now() + 2 * 60 * 1000); resetSignupArrival(); }
    mockRequest.mockClear();
    await mountScreen();
    await act(async () => { await jest.advanceTimersByTimeAsync(601); screen.unmount(); });
    expect(sends()).toHaveLength(0);
    expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.prompt).toBe(words.prompt);
    screen = createRoot(); await mountScreen(); await edit();
    await act(async () => { await jest.advanceTimersByTimeAsync(601); });
    expect(sends()).toHaveLength(1);
});


test('typing during an approved arrival connection retires it without applying its words', async () => {
    mockModel = words.modelId;
    jest.mocked(fetchCatalog).mockResolvedValue([{ ...video, id: words.modelId, modality: 'text-to-image' }]);
    await mountGate(); jest.useFakeTimers();
    let release!: (value: unknown) => void;
    mockRequest.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await mountScreen(); await edit();
    await act(async () => { release(response()); });
    expect(input().props.value).toBe('Deliberate later edit');
    await act(async () => { await jest.advanceTimersByTimeAsync(601); });
    expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.prompt).toBe('Deliberate later edit');
    expect(await record()).toBeNull();
});


test.each(['reject', 'timeout', 'verify'])('a %s claim keeps the hold and reports unreadable', async failure => {
    if (failure !== 'verify') await claimSignupDraft('A', () => true);
    const original = cacheModule.createFileStorage;
    let release!: (value: string | null) => void;
    const stalled = new Promise<string | null>(resolve => { release = resolve; });
    jest.spyOn(cacheModule, 'createFileStorage').mockImplementation((...args) => {
        const storage = original(...args);
        return failure === 'verify' ? { ...storage, set: async () => {} } : {
            ...storage, get: () => failure === 'reject' ? Promise.reject(new Error('disk')) : stalled,
        };
    });
    jest.useFakeTimers();
    const work = decideSignupDraft('A', mockApi as never, () => true, mockPush);
    try {
        await jest.advanceTimersByTimeAsync(2001); await work;
        expect(alert.mock.calls[0]?.[0]).toBe(t('tryCreate.draftUnreadableTitle'));
        expect(signupDecisionSettled('A')).toBe(false);
        expect(await signupDraftHeld('A')).toBe(true);
        await saveDraft(old, undefined, 'A', mockApi as never); unchanged();
        await decideSignupDraft('A', mockApi as never, () => true, mockPush);
        expect(alert).toHaveBeenCalledTimes(1);
    } finally { release(null); await work; }
});

test.each(['failed', 'delayed'])('a %s approval never releases conflict protection first', async failure => {
    await saved(false, true);
    await appCache.write(POLICIES.createDraft, { ...old, modelId: words.modelId, prompt: words.prompt, signupConflict: true }, 'A');
    await mountGate();
    const original = cacheModule.createFileStorage;
    let release!: () => void;
    const delayed = new Promise<void>(resolve => { release = resolve; });
    jest.spyOn(cacheModule, 'createFileStorage').mockImplementation((...args) => {
        const storage = original(...args);
        return { ...storage, set: async (key, value) => {
            if (failure === 'failed') throw new Error('disk');
            await delayed; await storage.set(key, value);
        } };
    });
    await choose(1);
    try {
        expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.signupConflict).toBe(true);
        expect((await record()).approved).not.toBe(true);
    } finally { await act(async () => { release(); await pendingSignupDraft('A', words.modelId, () => true); }); }
    if (failure === 'delayed') expect((await record()).approved).toBe(true);
});


test.each(['settings', 'preset'])('typing during initialization still applies %s handoff intent', async handoff => {
    await forgetSignupDraft(); jest.useFakeTimers();
    mockParams = { prompt: 'Handoff words', switched: '1' };
    if (handoff === 'settings') {
        mockParams.recipe = 'model-switch';
        mockParams.sourceHandoff = stageCreativeSourceHandoff({
            recipe: mockParams.recipe, modelId: mockModel, uploaded: {}, fromLibrary: {},
            settings: { opts: { aspect: '9:16', count: 1, seed: '', negative: '', voice: '', audioSeconds: '' },
                cameraOn: false, cinema: DEFAULT_CINEMA, characterOn: false, character: {} },
        });
    }
    let release!: () => void;
    jest.mocked(loadVibe).mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(null); }));
    await mountScreen(); await edit();
    await act(async () => { release(); });
    expect(input().props.value).toBe('Handoff words');
    expect(screen.container.queryAll(n => n.props.children === t('handoff.switchedModel', { model: video.name })).length).toBe(0);
    await act(async () => { await jest.advanceTimersByTimeAsync(601); });
    expect((await appCache.read<any>(POLICIES.createDraft, 'A'))?.value.aspect).toBe(handoff === 'settings' ? '9:16' : '16:9');
});

test('the song reaches only its owning account without a create request', async () => {
    await writeSignupDraft({ kind: 'song', modelId: 'ace-step-1.5', prompt: 'Quiet piano' });
    await mountGate();
    expect(mockPush).toHaveBeenCalledWith('/music/create');
    expect(await readSongIdea('A')).toEqual({ prompt: 'Quiet piano', modelId: 'ace-step-1.5' });
    expect(mockRun).not.toHaveBeenCalled();
    expect(mockRequest.mock.calls.some(([path]) => path.endsWith('/generations'))).toBe(false);
    await bindCacheUser('B');
    expect(await readSongIdea('B')).toBeNull();
    expect(await readSongIdea('A')).toBeNull();
});

test.each([0, 1])('a previous song is never overwritten before the decision %i', async choice => {
    await keepSongIdea('A', 'Saved song', 'ace-step-1.5');
    await writeSignupDraft({ kind: 'song', modelId: 'ace-step-1.5', prompt: 'New song' });
    await mountGate();
    expect(alert).toHaveBeenCalledTimes(1);
    expect((await readSongIdea('A'))?.prompt).toBe('Saved song');
    await choose(choice);
    expect((await readSongIdea('A'))?.prompt).toBe(choice ? 'New song' : 'Saved song');
    expect(mockRun).not.toHaveBeenCalled();
});

test.each(['rejection', 'malformed'])('song read %s keeps existing idea and reports the failure', async failure => {
    await keepSongIdea('A', 'Saved song', 'ace-step-1.5');
    await writeSignupDraft({ kind: 'song', modelId: 'ace-step-1.5', prompt: 'New song' });
    const docs = cacheModule.userDocStorage;
    const get = docs.get.bind(docs);
    const spy = jest.spyOn(docs, 'get').mockImplementation(key => key === 'song-idea-A'
        ? failure === 'rejection' ? Promise.reject(new Error('disk')) : Promise.resolve('{')
        : get(key));
    await mountGate();
    spy.mockRestore();
    expect((await readSongIdea('A'))?.prompt).toBe('Saved song');
    expect(alert).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalledWith('/music/create');
});
