import { listenForOffer } from '../src/lib/paywallPrompt';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { draftConflict } from './fixtures/musicCreate';
import MusicCreate from '../src/app/(app)/music/create';
import { MusicQueue } from '../src/components/music/MusicQueue';
import { MusicCandidateCard, candidatePlayback } from '../src/components/music/MusicCandidateCard';
import { MusicLyricsPanel, insertLyricsLabel } from '../src/components/music/MusicLyricsPanel';
import { ApiError, type ApiClient } from '../src/lib/api';
import { bindCacheUser, resetCacheUser, userDocStorage } from '../src/lib/appCache';
import { getMusicCreateSession } from '../src/lib/music/createSession';
import { t } from '../src/lib/i18n';
import { bindMusicLyricThread, consumeMusicLyricReview, musicLyricChatSeed, MUSIC_LYRIC_BEGIN, MUSIC_LYRIC_END, selectMusicLyricPersona, stageMusicLyricHandoff, stageMusicLyricProposal } from '../src/lib/music/lyricAssistantHandoff';
import { entitlements, draft, quote, generation, view, custom, crunEntitlements, crunDraft } from './fixtures/musicCreate';
import { JOB } from './fixtures/music';
import { buildMusicLyricSelectionPrompt, MUSIC_REPLACEMENT_END, MUSIC_REPLACEMENT_START, MUSIC_STYLE_DETAILS } from '../src/lib/music/musicWriting';
import { credits } from '../src/lib/music/video/text';
import { emptyPhone } from './fixtures/phoneStorage';
jest.mock('expo-secure-store', () => require('./fixtures/phoneStorage').secureStore);
jest.mock('expo-file-system', () => require('./fixtures/phoneStorage').fileSystem);
const mockApi = { request: jest.fn() }, mockPush = jest.fn(), mockSetParams = jest.fn(), mockReplace = jest.fn(), mockDismissTo = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: mockPush, setParams: mockSetParams, replace: mockReplace, dismissTo: mockDismissTo }),
    useLocalSearchParams: () => mockParams, useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]) }));
jest.mock('../src/components/music/MusicPlayer', () => ({ MusicPlayer: () => require('react').createElement(require('react-native').View, { testID: 'music-player' }) }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView];
let root: Root;
const sendAgain = (price: number) => `${t('app.music.video.pending.retry')} · ${credits(price)}`;
const REVIEW = t('chat.make.button'), RIGHTS = t('app.music.suno.rights'), RIGHTS_HINT = t('app.music.suno.hint.rights_required');
const text = (value: string) => root.container.queryAll(n => n.children.includes(value));
const button = (value: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === value)[0];
// One choice out of a few, in a list that is open on the page.
const choose = async (value: string) => { await act(async () => root.container.queryAll(n => n.props.accessibilityRole === 'radio' && n.props.accessibilityLabel === value)[0].props.onClick({ nativeEvent: {} })); };
const click = async (value: string) => { await act(async () => button(value).props.onClick({ nativeEvent: {} })); };
// Confirm counts only when the price has been on screen for a moment.
const waitForPrice = () => act(async () => {
    if ('clock' in setTimeout) jest.advanceTimersByTime(1201);
    else await new Promise(resolve => setTimeout(resolve, 1250));
});
const pause = () => act(async () => { if (jest.isMockFunction(setTimeout) || 'clock' in setTimeout) jest.advanceTimersByTime(750); else await new Promise(resolve => setTimeout(resolve, 750)); });
const field = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0];
// Style and title are behind the Style chip, so they are opened first when they are not in view.
const edit = async (key: string, value: string) => { if (!field(t(`music.create.${key}`)) && (key === 'styles' || key === 'songTitle')) await openSheet(SHEET.style); await act(async () => field(t(`music.create.${key}`)).props.onChangeText(value)); };
const mount = async () => { await act(async () => root.render(<MusicCreate />)); };
const remount = async () => { await act(async () => root.unmount()); root = createRoot(); await mount(); };
// One-screen layout: settings open on the page, under the chips labelled "<Setting>: <value>".
const SHEET = { model: t('create.model'), duration: t('music.create.suno.duration'), style: t('music.create.suno.style'), chat: t('app.music.suno.coWrite') };
const openSheet = async (setting: string) => {
    const chip = root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function'
        && ((l: string) => l === setting || l.startsWith(`${setting}: `))(String(n.props.accessibilityLabel ?? '')))[0];
    await act(async () => chip.props.onClick({ nativeEvent: {} }));
};
const inScroll = (node: { type: unknown; parent: unknown }) => {
    for (let n = node as { type: unknown; parent: unknown } | null; n; n = n.parent as typeof n) if (/ScrollView/.test(String(n.type))) return true;
    return false;
};
const modeTab = (value: string) => root.container.queryAll(n => n.props.accessibilityRole === 'tab'
    && n.props.accessibilityLabel === t(value === 'simple' ? 'music.create.describe' : 'music.create.lyrics') && typeof n.props.onClick === 'function')[0];
const mode = async (value: string) => { await act(async () => modeTab(value).props.onClick({ nativeEvent: {} })); };
const customVocal = async () => {
    await mode('custom');
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    await act(async () => { await flow.loadDraft(); flow.edit({ instrumental: false }); });
};
const ask = async (value: string) => { if (!field(t('music.lyricAssistant.request'))) await openSheet(SHEET.chat); await act(async () => field(t('music.lyricAssistant.request')).props.onChangeText(value)); };
const vocals = () => root.container.queryAll(n => n.props.accessibilityRole === 'switch' && n.props.accessibilityLabel === t('music.create.instrumental') && typeof n.props.onClick === 'function')[0];
const sing = async () => { await act(async () => vocals().props.onClick({ nativeEvent: {} })); };
const baseResponse = async (path: string, init?: RequestInit): Promise<unknown> => {
    if (path.endsWith('/entitlements')) return entitlements;
    if (path.endsWith('/drafts/custom')) return { draft: init ? { ...draft, ...JSON.parse(init.body as string), revision: 1 } : draft };
    if (path.endsWith('/generation-quotes')) return JSON.parse(init!.body as string).mode === 'custom' ? { ...quote, mode: 'custom', model_id: custom.model_id } : quote;
    if (path.endsWith('/generations')) return generation;
    return view;
};
beforeEach(async () => {
    RN.AppState.currentState = 'active'; emptyPhone();
    resetCacheUser(); await bindCacheUser('music-create-user'); await userDocStorage.remove('song-idea-music-create-user'); jest.clearAllMocks(); mockParams = {}; mockApi.request.mockImplementation(baseResponse);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot();
});
afterEach(async () => { await act(async () => { root.unmount(); resetCacheUser(); }); jest.restoreAllMocks(); jest.useRealTimers(); });
const longEntitlements = { ...entitlements, models: entitlements.models.map(model => ({ ...model, controls: {
    ...model.controls, duration_seconds: { ...model.controls.duration_seconds, max: 135, default: 135 }, duration_price_block_seconds: 60,
} })) };
test.each([undefined, 30, 60])('duration price hint is shown only for a 60-second block, received %p', async block => {
    const response = { ...entitlements, models: entitlements.models.map(model => ({ ...model,
        controls: { ...model.controls, ...(block === undefined ? {} : { duration_price_block_seconds: block }) },
    })) };
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? response : baseResponse(path, init));
    await mount(); await openSheet(SHEET.duration);
    const hint = t('music.create.durationPriceHint');
    if (block === 60) {
        expect(text(hint).length).toBeGreaterThan(0);
        expect(hint).toContain('60-second steps');
        expect(hint.replace('60-second', '')).not.toMatch(/\d/);
        expect(hint).not.toMatch(/\d+\s*credits?|credits?\s*[:=]?\s*\d+/i);
    } else expect(text(hint)).toHaveLength(0);
});
test.each(['foreground', 'focus'])('%s refreshes entitlements for an already-loaded session without losing the form', async trigger => {
    const listeners: ((state: RN.AppStateStatus) => void)[] = [];
    const appStateChanged = (state: RN.AppStateStatus) => listeners.forEach(fn => fn(state));
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation((_event, callback) => {
        listeners.push(callback); return { remove: jest.fn() };
    });
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? longEntitlements : baseResponse(path, init));
    await mount(); await edit('prompt', 'Quiet piano'); await openSheet(SHEET.style); await edit('songTitle', 'Evening');
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient), refresh = jest.spyOn(flow, 'refreshEntitlements');
    expect(flow.snapshot().status).toBe('on');
    await openSheet(SHEET.duration);
    expect(text(t('music.create.duration', { seconds: 135 })).length).toBeGreaterThan(0);
    mockApi.request.mockClear(); mockApi.request.mockImplementation(baseResponse);
    if (trigger === 'foreground') {
        await act(async () => appStateChanged('active'));
        await act(async () => appStateChanged('background'));
        expect(refresh).not.toHaveBeenCalled(); expect(mockApi.request).not.toHaveBeenCalled();
        await act(async () => appStateChanged('active'));
    } else await remount();
    expect(getMusicCreateSession(mockApi as unknown as ApiClient)).toBe(flow);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(mockApi.request.mock.calls).toEqual([['/api/v1/music/entitlements']]);
    expect(field(t('music.create.prompt')).props.value).toBe('Quiet piano');
    await openSheet(SHEET.style);
    expect(field(t('music.create.songTitle')).props.value).toBe('Evening');
    await openSheet(SHEET.duration);
    expect(text(t('music.create.duration', { seconds: 60 })).length).toBeGreaterThan(0);
    expect(text(t('music.create.durationPriceHint'))).toHaveLength(0);
});
test('a deferred submit cannot restore the old duration maximum or hint after a refresh', async () => {
    let finish!: (value: typeof generation) => void;
    const submitted = new Promise<typeof generation>(resolve => { finish = resolve; });
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? longEntitlements
        : path.endsWith('/generations') ? submitted : baseResponse(path, init));
    await mount(); await edit('prompt', 'Quiet piano'); await waitForPrice();
    await openSheet(SHEET.duration);
    expect(text(t('music.create.durationPriceHint')).length).toBeGreaterThan(0);
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    let confirming!: Promise<void>;
    await act(async () => { confirming = flow.confirm(); });
    expect(flow.snapshot().busy).toBe(true);
    expect(flow.attempts.snapshot()?.input?.duration).toBe(135);
    mockApi.request.mockImplementation(baseResponse);
    await act(async () => { await flow.refreshEntitlements(); });
    expect(text(t('music.create.duration', { seconds: 60 })).length).toBeGreaterThan(0);
    expect(button(t('music.create.longer')).props.accessibilityState.disabled).toBe(true);
    expect(text(t('music.create.durationPriceHint'))).toHaveLength(0);
    expect(flow.attempts.snapshot()?.input?.duration).toBe(135);
    const refreshed = flow.snapshot().entitlements;
    await act(async () => { finish(generation); await confirming; });
    expect(flow.snapshot().entitlements).toEqual({ ...refreshed, balance: generation.balance_after });
    expect(text(t('music.create.duration', { seconds: 60 })).length).toBeGreaterThan(0);
    expect(button(t('music.create.longer')).props.accessibilityState.disabled).toBe(true);
    expect(text(t('music.create.durationPriceHint'))).toHaveLength(0);
    expect(field(t('music.create.prompt')).props.value).toBe('');
});
test.each([new ApiError(404, 'music_unavailable'), { ...entitlements, available: false }])('off does not request drafts or quotes: %p', async response => {
    mockApi.request.mockImplementation(async () => { if (response instanceof Error) throw response; return response; });
    await mount(); expect(text(t('music.off')).length).toBeGreaterThan(0); expect(mockApi.request).toHaveBeenCalledTimes(1);
    await remount(); expect(mockApi.request).toHaveBeenCalledTimes(1);
});
test('the empty prompt box says what to write', async () => {
    await mount();
    expect(field(t('music.create.prompt')).props.placeholder).toBe(t('music.create.prompt'));
});
test('price and balance after appear before confirm and only confirm spends', async () => {
    await mount(); expect(button(t('paywallOffer.createPrice', { credits: 10 }))).toBeUndefined();
    await edit('prompt', 'Quiet piano'); await waitForPrice();
    // The server total rides on the pinned footer button; the quote card keeps the per-song price and the balance after.
    const confirm = button(t('paywallOffer.createPrice', { credits: 10 }));
    expect(confirm.props.accessibilityState.disabled).toBe(false);
    expect(inScroll(confirm)).toBe(false);
    expect(text(t('music.create.balance', { balance: 100, after: 90 })).length).toBeGreaterThan(0);
    expect(text(t('music.create.price', { each: 5, count: 2, total: 10 })).length).toBeGreaterThan(0);
    expect(root.container.queryAll(n => n.props.testID === 'create-status')).toHaveLength(0);
    expect(mockApi.request.mock.calls.some(([p]) => p.endsWith('/generations'))).toBe(false);
    await pause(); await click(t('paywallOffer.createPrice', { credits: 10 })); expect(mockApi.request.mock.calls.filter(([p]) => p.endsWith('/generations'))).toHaveLength(1);
});
test('zero balance offers a plan only on Create and preserves the song', async () => {
    mockApi.request.mockImplementation((path, init) => path.endsWith('/generation-quotes') ? { ...quote, affordable: false, balance: 0, balance_after: -10 } : baseResponse(path, init));
    const offer = jest.fn();
    const stop = listenForOffer('plan', offer);
    try {
        await mount(); await edit('prompt', 'Piano'); await waitForPrice();
        expect(offer).not.toHaveBeenCalled();
        await click(t('paywallOffer.createPrice', { credits: 10 }));
        expect(offer).toHaveBeenCalledWith('song');
        expect(mockApi.request.mock.calls.some(([p]) => p.endsWith('/generations'))).toBe(false);
        expect(field(t('music.create.prompt')).props.value).toBe('Piano');
    } finally { stop(); }
});
test('an affordable quote and a blocker other than balance show no Buy credits', async () => {
    await mount(); await edit('prompt', 'Piano'); await waitForPrice();
    expect(button(t('lowBalance.buy'))).toBeUndefined();
    await act(async () => root.unmount()); root = createRoot(); resetCacheUser(); await bindCacheUser('music-create-user');
    mockApi.request.mockImplementation((path, init) => path.endsWith('/generation-quotes') ? { ...quote, expires_at: '2000-01-01T00:00:00Z' } : baseResponse(path, init));
    await mount(); await edit('prompt', 'Piano'); await waitForPrice();
    expect(text(t('music.create.quote_expired')).length).toBeGreaterThan(0);
    expect(button(t('lowBalance.buy'))).toBeUndefined();
});
test('Music Pro without access asks for a plan despite a positive balance and never quotes or submits', async () => {
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? { ...entitlements, models: entitlements.models.filter(m => m.requires_paid_plan).map(m => ({ ...m, available: false })) } : baseResponse(path, init));
    await mount(); await edit('prompt', 'Piano');
    const offer = jest.fn();
    const stop = listenForOffer('plan', offer);
    try {
        await waitForPrice();
        expect(offer).not.toHaveBeenCalled();
        await click(t('paywallOffer.createPrice', { credits: 20 }));
        expect(offer).toHaveBeenCalledWith('song');
        expect(mockApi.request.mock.calls.filter(([p]) => /generation/.test(p))).toHaveLength(0);
    } finally { stop(); }
});
test('an eligible Music Pro model waits for Create and sends the reviewed quote exactly once', async () => {
    mockApi.request.mockImplementation((path, init) => path.endsWith('/generation-quotes')
        ? { ...quote, model_id: 'ace-step-1.5', total_credits: 20, credits_per_candidate: 10, balance_after: 80 } : baseResponse(path, init));
    await mount(); await openSheet(SHEET.model); await choose('ACE-Step 1.5');
    await edit('prompt', 'Piano solo'); await waitForPrice(); await pause();
    const sends = () => mockApi.request.mock.calls.filter(([path]) => path.endsWith('/generations'));
    expect(sends()).toHaveLength(0);
    await click(t('paywallOffer.createPrice', { credits: 20 }));
    expect(sends()).toHaveLength(1);
});

test('advanced controls are capability-gated progressive disclosure and never render in Custom', async () => {
    await mount(); await openSheet(SHEET.style);
    expect(button(t('music.create.advanced.show'))).toBeUndefined();
    await openSheet(SHEET.model); await choose('ACE-Step 1.5'); await openSheet(SHEET.style);
    const disclosure = button(t('music.create.advanced.show'));
    expect(disclosure.props.accessibilityState.expanded).toBe(false);
    await click(t('music.create.advanced.show'));
    const variety = root.container.queryAll(n => n.props.accessibilityRole === 'adjustable'
        && n.props.accessibilityLabel === t('music.create.advanced.variety'))[0];
    await act(async () => variety.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(getMusicCreateSession(mockApi as unknown as ApiClient).snapshot().input.variety).toBe(51);
    expect(field(t('music.create.advanced.excludeStyles'))).toBeDefined();
    const bpm = field(t('music.create.advanced.bpm'));
    await act(async () => bpm.props.onChangeText('221'));
    expect(text(t('music.create.advanced.bpmInvalid', { min: 40, max: 220 })).length).toBeGreaterThan(0);
    expect((button(REVIEW) ?? button(t('recovery.retry'))).props.accessibilityState.disabled).toBe(true);
    await click(t('music.create.advanced.hide'));
    expect(field(t('music.create.advanced.bpm'))).toBeUndefined();
    expect(text(t('music.create.advanced.bpmInvalid', { min: 40, max: 220 })).length).toBeGreaterThan(0);
    await mode('custom'); await openSheet(SHEET.style);
    expect(button(t('music.create.advanced.hide'))).toBeUndefined();
    expect(field(t('music.create.advanced.excludeStyles'))).toBeUndefined();
    expect(field(t('music.create.advanced.bpm'))).toBeUndefined();
    await mode('simple'); await openSheet(SHEET.style);
    expect(button(t('music.create.advanced.hide')).props.accessibilityState.expanded).toBe(true);
    expect(text(t('music.create.advanced.bpmInvalid', { min: 40, max: 220 })).length).toBeGreaterThan(0);
});
test('Lyricist profiles render only for Custom vocals', async () => {
    await mount(); expect(button(SHEET.chat)).toBeUndefined();
    await mode('custom');
    if (!vocals().props.accessibilityState.checked) await sing();
    expect(button(SHEET.chat).props.accessibilityState.disabled).toBe(true);
    await sing(); await openSheet(SHEET.chat);
    expect(text(t('musicLyricist.title')).length).toBeGreaterThan(0);
    await sing();
    expect(text(t('musicLyricist.title'))).toHaveLength(0); expect(button(SHEET.chat).props.accessibilityState.disabled).toBe(true);
    await mode('simple'); expect(button(SHEET.chat)).toBeUndefined();
});
test('custom saves draft then quotes saved revision and resolves conflict', async () => {
    await mount(); await mode('custom'); await edit('lyrics', 'My lyrics'); await openSheet(SHEET.style); await edit('styles', 'warm piano');
    let conflicted = false;
    mockApi.request.mockImplementation((path, init) => {
        if (init?.method === 'PUT' && !conflicted) { conflicted = true; throw draftConflict({ ...draft, revision: 9, lyrics: 'server lyrics' }); }
        return baseResponse(path, init);
    });
    await waitForPrice(); expect(text('server lyrics').length).toBeGreaterThan(0);
    await click(t('music.create.keepMine'));
    const puts = mockApi.request.mock.calls.filter(([, init]) => init?.method === 'PUT'); expect(JSON.parse(puts[1][1].body)).toMatchObject({ revision: 9, lyrics: 'My lyrics' });
    const body = JSON.parse(mockApi.request.mock.calls.find(([p]) => p.endsWith('/generation-quotes'))![1].body);
    expect(body.draft_revision).toBe(1);
});
test('custom vocal creation stages only an opaque Lyricist handoff and does not quote', async () => {
    await mount(); await customVocal(); await openSheet(SHEET.chat);
    expect(field(t('music.lyricAssistant.request'))).toBeDefined();
    await ask('Make the chorus more vivid.');
    mockApi.request.mockClear();
    await click(t('music.lyricAssistant.work'));
    const route = mockPush.mock.calls.at(-1)?.[0];
    expect(route.pathname).toBe('/chat/new');
    expect(route.params.lyricHandoff).toMatch(/^lyrics-/);
    expect(JSON.stringify(route)).not.toContain('chorus');
    expect(mockApi.request.mock.calls.some(([path]) => String(path).includes('generation'))).toBe(false);
});
test('Work with Lyricist stages nothing when the account switches during its save', async () => {
    await mount(); await customVocal(); await edit('lyrics', 'Old account words');
    await ask('Make it brighter.');
    let release: (() => void) | undefined;
    mockApi.request.mockImplementation((path, init) => String(path).endsWith('/drafts/custom') && init?.method === 'PUT'
        ? new Promise(resolve => { release = () => resolve(baseResponse(path, init)); }) : baseResponse(path, init));
    mockPush.mockClear();
    await click(t('music.lyricAssistant.work'));
    expect(release).toBeDefined();
    await act(async () => bindCacheUser('another-user'));
    await act(async () => { release!(); await Promise.resolve(); });
    expect(mockPush).not.toHaveBeenCalled();
});
test('Work with Lyricist saves pending words first, so the returned proposal still matches the draft', async () => {
    await mount(); await customVocal(); await edit('lyrics', 'Fresh words');
    await ask('Make it brighter.');
    mockApi.request.mockClear();
    await click(t('music.lyricAssistant.work'));
    const puts = mockApi.request.mock.calls.filter(([path, init]) => String(path).endsWith('/drafts/custom') && init?.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(JSON.parse(puts[0][1].body)).toMatchObject({ lyrics: 'Fresh words' });
    const token = mockPush.mock.calls.at(-1)?.[0].params.lyricHandoff as string;
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient), current = flow.snapshot();
    selectMusicLyricPersona(token, 'p'); bindMusicLyricThread(token, 'p', 't');
    expect(stageMusicLyricProposal(token, 't', 'a', `${MUSIC_LYRIC_BEGIN}\nBrighter words\n${MUSIC_LYRIC_END}`)).toBe(true);
    expect(consumeMusicLyricReview(token, { sourceLyrics: current.input.lyrics, lyricLimit: 3000,
        draftId: current.draft!.id, draftRevision: current.draft!.revision })).toEqual({ ok: true, lyrics: 'Brighter words' });
});
const off = (label: string) => button(label).props.accessibilityState?.disabled;
test.each(['the choice card is open', 'a Review save runs'])('Work with Lyricist is off while %s', async when => {
    await mount(); await customVocal(); await edit('styles', 'warm piano');
    await ask('Make it brighter.');
    expect(off(t('music.lyricAssistant.work'))).toBeFalsy();
    let release = () => {};
    mockApi.request.mockImplementation((path, init) => {
        if (init?.method !== 'PUT') return baseResponse(path, init);
        if (when === 'the choice card is open') throw draftConflict({ ...draft, revision: 9, lyrics: 'server lyrics' });
        return new Promise(resolve => { release = () => resolve(baseResponse(path, init)); });
    });
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    await act(async () => { flow.edit({ lyrics: 'My words' }, true); });
    let review: Promise<void> | undefined; await act(async () => { review = flow.review(); await Promise.resolve(); });
    expect(flow.snapshot()).toMatchObject(when === 'the choice card is open' ? { error: 'conflict' } : { busy: true });
    expect(off(t('music.lyricAssistant.work'))).toBe(true);
    if (when === 'the choice card is open') await click(t('music.create.useServer')); else await act(async () => { release(); await review; });
    expect(off(t('music.lyricAssistant.work'))).toBeFalsy();
});
test('Work with Lyricist stays on the screen when its own save opens the choice card', async () => {
    await mount(); await customVocal(); await edit('lyrics', 'My words');
    await ask('Make it brighter.');
    mockApi.request.mockImplementation((path, init) => { if (init?.method === 'PUT') throw draftConflict({ ...draft, revision: 9, lyrics: 'server lyrics' }); return baseResponse(path, init); });
    mockApi.request.mockClear(); mockPush.mockClear();
    await click(t('music.lyricAssistant.work'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockApi.request.mock.calls.map(([path, init]) => `${init?.method ?? 'GET'} ${path}`)).toEqual(['PUT /api/v1/music/drafts/custom']);
    // The sheet closes, so the choice is in view, with both answers.
    expect(text('server lyrics').length).toBeGreaterThan(0); expect(field(t('music.lyricAssistant.request'))).toBeUndefined();
    expect(button(t('music.create.keepMine'))).toBeDefined(); expect(button(t('music.create.useServer'))).toBeDefined();
});
test('a draft that does not load keeps its error and Retry while the person types, until it loads', async () => {
    let fails = true;
    mockApi.request.mockImplementation((path, init) => { if (fails && path.endsWith('/drafts/custom')) throw new ApiError(0, 'network'); return baseResponse(path, init); });
    await mount(); await mode('custom');
    const shown = () => [text(t('music.create.error')).length > 0, !!button(t('recovery.retry'))];
    expect(shown()).toEqual([true, true]);
    await edit('lyrics', 'Typed words'); expect(shown()).toEqual([true, true]);
    fails = false; await click(t('recovery.retry'));
    expect(shown()).toEqual([false, false]);
    expect(getMusicCreateSession(mockApi as unknown as ApiClient).snapshot()).toMatchObject({ error: null, input: { lyrics: 'Typed words' } });
});
test('the Lyricist section is also available for the Suno custom-vocal contract', async () => {
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? crunEntitlements
        : path.endsWith('/drafts/custom') && !init ? { draft: crunDraft } : baseResponse(path, init));
    await mount(); await customVocal(); await openSheet(SHEET.chat);
    expect(field(t('music.lyricAssistant.request'))).toBeDefined();
});
test('returned Lyricist proposal requires review, resets rights, and never quotes on Apply', async () => {
    await mount(); await customVocal(); await edit('lyrics', 'Old words'); await edit('styles', 'warm piano');
    const rights = root.container.queryAll(n => n.props.accessibilityRole === 'checkbox')[0];
    await act(async () => rights.props.onClick({ nativeEvent: {} }));
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient), current = flow.snapshot();
    expect(current.rights).toBe(true);
    const token = stageMusicLyricHandoff({ sourceLyrics: current.input.lyrics, lyricLimit: 3000, request: 'Rewrite it.',
        draftId: current.draft!.id, draftRevision: current.draft!.revision })!;
    selectMusicLyricPersona(token, 'persona-one'); bindMusicLyricThread(token, 'persona-one', 'thread-one');
    stageMusicLyricProposal(token, 'thread-one', 'assistant-one', `${MUSIC_LYRIC_BEGIN}\nNew words\n${MUSIC_LYRIC_END}`);
    mockApi.request.mockClear(); mockParams = { lyricHandoff: token };
    await act(async () => root.render(<MusicCreate />));
    expect(button(t('music.lyricAssistant.apply'))).toBeUndefined(); await click(t('music.lyricAssistant.reviewInMusic'));
    expect(button(t('music.lyricAssistant.apply'))).toBeDefined();
    expect(flow.snapshot().input.lyrics).toBe('Old words');
    await click(t('music.lyricAssistant.apply'));
    expect(flow.snapshot().input.lyrics).toBe('New words');
    expect(flow.snapshot().rights).toBe(false);
    expect(mockSetParams).toHaveBeenCalledWith({ lyricHandoff: undefined });
    expect(mockApi.request.mock.calls.some(([path]) => String(path).includes('generation'))).toBe(false);
});
test('a stale returned proposal is rejected and a reviewed proposal can be discarded idempotently', async () => {
    await mount(); await customVocal(); await edit('lyrics', 'Source words'); await edit('styles', 'piano');
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient), current = flow.snapshot();
    const stale = stageMusicLyricHandoff({ sourceLyrics: current.input.lyrics, lyricLimit: 3000, request: 'Rewrite.',
        draftId: current.draft!.id, draftRevision: current.draft!.revision })!;
    selectMusicLyricPersona(stale, 'p'); bindMusicLyricThread(stale, 'p', 't');
    stageMusicLyricProposal(stale, 't', 'a', `${MUSIC_LYRIC_BEGIN}\nProposal\n${MUSIC_LYRIC_END}`);
    await edit('lyrics', 'Locally changed'); mockParams = { lyricHandoff: stale };
    await act(async () => root.render(<MusicCreate />));
    expect(button(t('music.lyricAssistant.apply'))).toBeUndefined();
    expect(text(t('music.lyricAssistant.stale')).length).toBeGreaterThan(0);

    const freshState = flow.snapshot();
    const fresh = stageMusicLyricHandoff({ sourceLyrics: freshState.input.lyrics, lyricLimit: 3000, request: 'Rewrite.',
        draftId: freshState.draft!.id, draftRevision: freshState.draft!.revision })!;
    selectMusicLyricPersona(fresh, 'p'); bindMusicLyricThread(fresh, 'p', 't2');
    stageMusicLyricProposal(fresh, 't2', 'a2', `${MUSIC_LYRIC_BEGIN}\nDiscard me\n${MUSIC_LYRIC_END}`);
    mockParams = { lyricHandoff: fresh }; await act(async () => root.render(<MusicCreate />));
    await click(t('music.lyricAssistant.reviewInMusic')); await click(t('music.lyricAssistant.discard'));
    expect(flow.snapshot().input.lyrics).toBe('Locally changed');
    await act(async () => root.render(<MusicCreate />));
    expect(button(t('music.lyricAssistant.apply'))).toBeUndefined();
});
test('a returned proposal is withdrawn if the active lyric limit shrinks before Apply', async () => {
    await mount(); await customVocal(); await edit('lyrics', 'Source'); await edit('styles', 'piano');
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient), current = flow.snapshot();
    const token = stageMusicLyricHandoff({ sourceLyrics: current.input.lyrics, lyricLimit: 3000, request: 'Rewrite.',
        draftId: current.draft!.id, draftRevision: current.draft!.revision })!;
    selectMusicLyricPersona(token, 'p'); bindMusicLyricThread(token, 'p', 't');
    stageMusicLyricProposal(token, 't', 'a', `${MUSIC_LYRIC_BEGIN}\nLong proposal\n${MUSIC_LYRIC_END}`);
    mockParams = { lyricHandoff: token }; await act(async () => root.render(<MusicCreate />));
    expect(button(t('music.lyricAssistant.apply'))).toBeUndefined(); await click(t('music.lyricAssistant.reviewInMusic'));
    expect(button(t('music.lyricAssistant.apply'))).toBeDefined();
    const smaller = { ...entitlements, custom_drafts: { ...entitlements.custom_drafts, lyrics_max: 3 } };
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? smaller : baseResponse(path, init));
    await act(async () => { await flow.refreshEntitlements(); });
    expect(button(t('music.lyricAssistant.apply'))).toBeUndefined();
    expect(text(t('music.lyricAssistant.overLength')).length).toBeGreaterThan(0);
});
test('a lost reply is offered again after its price expired and the screen was closed, with the words that were sent', async () => {
    jest.useFakeTimers(); let sends = 0; const keys: string[] = [], soon = new Date(Date.now() + 2400).toISOString();
    mockApi.request.mockImplementation(async (path, init) => {
        if (path.endsWith('/generation-quotes')) return { ...quote, mode: 'custom', model_id: custom.model_id, expires_at: soon };
        if (path.endsWith('/generations')) {
            keys.push(JSON.parse(init.body).idempotency_key); sends++;
            if (sends === 1) throw new ApiError(503, 'pair_acceptance_unknown'); return { ...generation, idempotent: true };
        }
        return baseResponse(path, init);
    });
    await mount(); await mode('custom'); await edit('lyrics', 'Submitted words'); await openSheet(SHEET.style); await edit('styles', 'warm piano');
    await act(async () => getMusicCreateSession(mockApi as unknown as ApiClient).edit({ instrumental: false }));
    const rights = root.container.queryAll(n => n.props.accessibilityRole === 'checkbox')[0];
    await act(async () => rights.props.onClick({ nativeEvent: {} }));
    await waitForPrice(); await pause(); await click(t('paywallOffer.createPrice', { credits: 10 }));
    await act(async () => jest.advanceTimersByTime(2000)); await remount();
    expect(field(t('music.create.lyrics'))).toBeUndefined(); expect(text('warm piano').length).toBeGreaterThan(0);
    await click(t('music.create.submittedLyrics')); expect(text('Submitted words').length).toBeGreaterThan(0);
    expect(button(sendAgain(10)).props.accessibilityState.disabled).toBe(false);
    await click(sendAgain(10)); expect(keys).toEqual([keys[0], keys[0]]);
    expect(button(sendAgain(10))).toBeUndefined(); expect(field(t('music.create.lyrics')).props.value).toBe('');
});
test('unsubmitted expiry disables confirm and account change removes quote', async () => {
    jest.useFakeTimers(); mockApi.request.mockImplementation((path, init) => path.endsWith('/generation-quotes') ? { ...quote, expires_at: new Date(Date.now() + 1000).toISOString() } : baseResponse(path, init));
    await mount(); await edit('prompt', 'Piano'); await waitForPrice();
    expect(button(t('paywallOffer.createPrice', { credits: 10 })).props.accessibilityState.disabled).toBe(false);
    // One primary button: once the quote expires the footer offers a fresh quote (Review) and no Confirm can spend.
    await act(async () => jest.advanceTimersByTime(1001)); expect(button(t('paywallOffer.createPrice', { credits: 10 }))).toBeUndefined();
    expect(button(t('editorAi.quoting'))).toBeDefined(); expect(text(t('music.create.quote_expired')).length).toBeGreaterThan(0);
    await act(async () => bindCacheUser('another-user')); expect(button(t('paywallOffer.createPrice', { credits: 10 }))).toBeUndefined();
    expect(text(t('music.create.quote_expired'))).toHaveLength(0);
});
const ready = { ...view.candidates[0], state: 'ready', song_id: 'song-id', job_id: JOB, audio_url: `/api/v1/jobs/${JOB}/asset` };
test('candidate selection mounts only one player and song navigation works', async () => {
    const entries = [{ id: view.id, createdAt: 0, missing: false, input: custom, view: { ...view, candidates: [ready, { ...ready, ordinal: 2, label: 'B', song_id: 'other-song' }] } }];
    await act(async () => root.render(<MusicQueue entries={entries} activeCount={1} limit={4} />));
    expect(root.container.queryAll(n => n.props.testID === 'music-player')).toHaveLength(0);
    await click(t('music.playNamed', { title: 'A' })); await click(t('music.playNamed', { title: 'B' }));
    expect(root.container.queryAll(n => n.props.testID === 'music-player')).toHaveLength(1);
    await click(t('music.create.openSong')); expect(mockPush).toHaveBeenCalledWith({ pathname: '/music/[id]', params: { id: 'song-id' } });
});
test.each(['failed', 'refunded', 'future_state'])('candidate %s has correct terminal copy', async state => {
    await act(async () => root.render(<MusicCandidateCard candidate={{ ...ready, state }} onPlay={jest.fn()} />));
    expect(text(t(`music.create.${state === 'future_state' ? 'running' : state}`)).length).toBeGreaterThan(0);
    if (state === 'failed') expect(text(t('music.create.refunded'))).toHaveLength(0);
    expect(button(t('music.playNamed', { title: 'A' }))).toBeUndefined();
});
test('unsafe candidate paths are never playable', () => {
    for (const audio_url of ['https://evil.test/asset', `${ready.audio_url}?x=1`, `/api/v1/jobs/${view.id}/asset`, `${ready.audio_url}\n`]) expect(candidatePlayback({ ...ready, audio_url })).toBeNull();
});
test('lyrics insertion uses selection, appends, and respects max; instrumental result hidden', async () => {
    expect(insertLyricsLabel('abc', '[Verse]', 100)?.value).toBe('abc\n[Verse]\n');
    expect(insertLyricsLabel('abc', '[Verse]', 100, { start: 0, end: 1 })?.value).toBe('[Verse]\nbc');
    expect(insertLyricsLabel('abc', '[Verse]', 3)).toBeNull();
    await act(async () => root.render(<MusicLyricsPanel value="words" instrumental />)); expect(button(t('music.create.submittedLyrics'))).toBeUndefined();
});
test('poll off propagates to screen and stops all future requests', async () => {
    jest.useFakeTimers();
    mockApi.request.mockImplementation((path, init) => path.includes('/generations/') ? Promise.reject(new ApiError(404, 'music_unavailable')) : baseResponse(path, init));
    await mount(); await edit('prompt', 'Piano'); await waitForPrice(); await pause(); await click(t('paywallOffer.createPrice', { credits: 10 }));
    await act(async () => jest.advanceTimersByTimeAsync(800)); expect(text(t('music.off')).length).toBeGreaterThan(0);
    const count = mockApi.request.mock.calls.length; await remount(); await act(async () => jest.advanceTimersByTimeAsync(20000));
    expect(mockApi.request).toHaveBeenCalledTimes(count);
});
test('server concurrency rejection displays the local slot message', async () => {
    mockApi.request.mockImplementation((path, init) => path.endsWith('/generations') ? Promise.reject(new ApiError(409, 'concurrency_limit')) : baseResponse(path, init));
    await mount(); await edit('prompt', 'Piano'); await waitForPrice(); await pause(); await click(t('paywallOffer.createPrice', { credits: 10 }));
    expect(text(t('music.create.no_slot')).length).toBeGreaterThan(0);
});
test('editing while a saved draft loads keeps local text and asks which words to keep', async () => {
    let finish!: (value: unknown) => void;
    mockApi.request.mockImplementation((path, init) => path.endsWith('/drafts/custom') && !init ? new Promise(resolve => { finish = resolve; }) : baseResponse(path, init));
    await mount(); await mode('custom'); await edit('lyrics', 'New local words'); await openSheet(SHEET.style); await edit('styles', 'warm piano');
    await act(async () => finish({ draft: { ...draft, lyrics: 'Old server words' } }));
    expect(field(t('music.create.lyrics')).props.value).toBe('New local words');
    expect(text('Old server words').length).toBeGreaterThan(0); expect(button(t('music.create.useServer'))).toBeDefined();
    expect((button(REVIEW) ?? button(t('recovery.retry'))).props.accessibilityState.disabled).toBe(true);
    const puts = () => mockApi.request.mock.calls.filter(([, init]) => init?.method === 'PUT'); expect(puts()).toHaveLength(0);
    await click(t('music.create.keepMine'));
    expect(JSON.parse(puts()[0][1].body)).toMatchObject({ lyrics: 'New local words', styles: 'warm piano' });
    expect(text('Old server words')).toHaveLength(0); expect(button(t('music.create.useServer'))).toBeUndefined();
});

test('F1 a waiting order can be sent again when current model or text limits change', async () => {
    const changed = { ...entitlements, models: entitlements.models.map(model => ({ ...model })), custom_drafts: { ...entitlements.custom_drafts } };
    let sends = 0; const keys: string[] = [];
    mockApi.request.mockImplementation((path, init) => {
        if (path.endsWith('/entitlements')) return changed;
        if (path.endsWith('/generations')) {
            keys.push(JSON.parse(init.body).idempotency_key);
            if (++sends === 1) throw new ApiError(503, 'pair_acceptance_unknown');
        }
        return baseResponse(path, init);
    });
    await mount(); await edit('prompt', 'Piano'); await openSheet(SHEET.style); await edit('songTitle', 'Evening');
    await waitForPrice(); await pause(); await click(t('paywallOffer.createPrice', { credits: 10 }));
    changed.models[0].available = false; changed.custom_drafts.title_max = 1;
    await remount(); expect(button(sendAgain(10)).props.accessibilityState.disabled).toBe(false);
    await click(sendAgain(10)); expect(keys).toEqual([keys[0], keys[0]]);
});

test('starting over is offered only after sending again found nothing out, and asks first', async () => {
    jest.useFakeTimers(); const alert = jest.spyOn(RN.Alert, 'alert').mockImplementation(() => undefined), startOver = t('app.music.suno.startOver');
    mockApi.request.mockImplementation((path, init) => path.endsWith('/generations')
        ? Promise.reject(new ApiError(503, 'pair_acceptance_unknown')) : baseResponse(path, init));
    await mount(); await edit('prompt', 'Piano'); await waitForPrice(); await pause(); await click(t('paywallOffer.createPrice', { credits: 10 }));
    expect(button(startOver)).toBeUndefined(); expect(button(t('paywallOffer.createPrice', { credits: 10 }))).toBeUndefined();
    expect(button(t('app.music.suno.yourSongs'))).toBeDefined(); await click(sendAgain(10)); expect(text(t('app.music.video.pending.unclear')).length).toBeGreaterThan(0);
    const requests = mockApi.request.mock.calls.length;
    await click(startOver); expect(alert).toHaveBeenCalledWith(startOver, t('app.music.suno.order.startOverWarning'), expect.any(Array));
    expect(button(sendAgain(10))).toBeDefined();
    await act(async () => alert.mock.calls[0][2]!.find(action => action.style === 'destructive')!.onPress?.());
    expect(mockApi.request).toHaveBeenCalledTimes(requests); expect(button(sendAgain(10))).toBeUndefined();
    await remount(); expect(button(sendAgain(10))).toBeUndefined();
    await edit('prompt', 'New piano idea'); await waitForPrice(); expect(button(t('paywallOffer.createPrice', { credits: 10 }))).toBeDefined();
});

test.each([[400, 'prompt_not_allowed'], [503, 'model_unavailable'], [503, 'plan_unavailable']] as const)(
    'F3 %i %s displays specific localized copy', async (status, code) => {
        mockApi.request.mockImplementation((path, init) => path.endsWith('/generation-quotes')
            ? Promise.reject(new ApiError(status, code)) : baseResponse(path, init));
        await mount(); await edit('prompt', 'Piano'); await waitForPrice();
        expect(text(t(`music.create.${code}`)).length).toBeGreaterThan(0);
        expect(text(t('music.create.error'))).toHaveLength(0);
    });

test('F3 the rights blocker has its own message, separate from the checkbox label', async () => {
    await mount(); await mode('custom'); await edit('lyrics', 'My lyrics'); await openSheet(SHEET.style); await edit('styles', 'warm piano');
    await act(async () => getMusicCreateSession(mockApi as unknown as ApiClient).edit({ instrumental: false }));
    expect(RIGHTS_HINT).not.toBe(RIGHTS);
    expect(text(RIGHTS_HINT).length).toBeGreaterThan(0);
    expect((button(REVIEW) ?? button(t('recovery.retry'))).props.accessibilityState.disabled).toBe(true);
    const rights = root.container.queryAll(n => n.props.accessibilityRole === 'checkbox')[0];
    expect(rights.props.accessibilityLabel).toBe(RIGHTS);
    await act(async () => rights.props.onClick({ nativeEvent: {} }));
    expect(text(RIGHTS_HINT)).toHaveLength(0);
    expect(button(t('editorAi.quoting')).props.accessibilityState.disabled).toBe(true);
});

test('the vocals chip sits below the prompt box, not inside it, and one tap changes it', async () => {
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? { ...crunEntitlements, models: [crunEntitlements.models[1]] } : baseResponse(path, init));
    await mount();
    const on = () => vocals().props.accessibilityState.checked, before = on();
    expect(field(t('music.create.prompt')).parent!.queryAll(n => n.props.accessibilityRole === 'switch')).toHaveLength(0);
    await sing(); expect(on()).toBe(!before);
    expect(getMusicCreateSession(mockApi as unknown as ApiClient).snapshot().input.instrumental).toBe(!before);
});

describe('lyrics autosave (gap 5)', () => {
    const puts = () => mockApi.request.mock.calls.filter(([path, init]) => String(path).endsWith('/drafts/custom') && init?.method === 'PUT');
    const lyrics = (value: string) => act(async () => field(t('music.create.lyrics')).props.onChangeText(value));
    test('the caption shows Saving… then the Saved tick, politely announced', async () => {
        // With a style and the rights tick nothing is missing, so the status line is free for the save.
        await mount(); await customVocal(); await edit('styles', 'warm piano');
        await act(async () => root.container.queryAll(n => n.props.accessibilityRole === 'checkbox')[0].props.onClick({ nativeEvent: {} }));
        mockApi.request.mockClear();
        let release!: () => void;
        mockApi.request.mockImplementation(async (path: string, init?: RequestInit) => {
            if (init?.method === 'PUT') await new Promise<void>(resolve => { release = resolve; });
            return baseResponse(path, init);
        });
        jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
        await lyrics('[Verse]\nfirst line');
        expect(text(t('music.draft.saving'))).toHaveLength(0);
        await act(async () => { await jest.advanceTimersByTimeAsync(650); });
        const saving = text(t('music.draft.saving'));
        expect(saving).toHaveLength(1);
        expect(saving[0].props.accessibilityLiveRegion).toBe('polite');
        await act(async () => { release(); await jest.advanceTimersByTimeAsync(0); });
        expect(text(t('music.draft.saving'))).toHaveLength(0);
        // Saved is the tick in the prompt box: an icon with its name, never shown before a real save.
        expect(root.container.queryAll(n => n.props.accessibilityLabel === t('music.draft.saved'))).toHaveLength(1);
        expect(puts()).toHaveLength(1);
    });
    test('pending words are saved at once when the app goes to background and when the screen closes', async () => {
        const listeners: ((state: RN.AppStateStatus) => void)[] = [];
        jest.spyOn(RN.AppState, 'addEventListener').mockImplementation((_event, callback) => { listeners.push(callback); return { remove: jest.fn() }; });
        await mount(); await customVocal();
        await lyrics('background words');
        expect(puts()).toHaveLength(0);
        await act(async () => { listeners.forEach(fn => fn('background')); });
        expect(puts()).toHaveLength(1);
        expect(JSON.parse(puts()[0][1].body as string)).toMatchObject({ lyrics: 'background words' });
        await lyrics('closing words');
        await act(async () => { root.unmount(); });
        expect(puts()).toHaveLength(2);
        expect(JSON.parse(puts()[1][1].body as string)).toMatchObject({ lyrics: 'closing words' });
        root = createRoot();
    });
});

describe('lyric tools (gap 4)', () => {
    const select = async (start: number, end: number) => act(async () => field(t('music.create.lyrics')).props.onSelectionChange({ nativeEvent: { selection: { start, end } } }));
    test('Edit selected lines saves first, then opens Chat with the web prompt unsent: no Chat message is posted', async () => {
        await mount(); await customVocal(); await edit('lyrics', '[Verse]\nOld line\nKeep this');
        await select(8, 16);
        await click(t('music.lyricTools.editLines'));
        expect(text(t('music.lyricTools.noAutoSend')).length).toBeGreaterThan(0);
        await act(async () => field(t('music.lyricTools.request')).props.onChangeText('Brighter'));
        mockApi.request.mockClear(); mockPush.mockClear();
        await click(t('music.lyricTools.editInChat'));
        const calls = mockApi.request.mock.calls.map(([path, init]) => `${init?.method ?? 'GET'} ${path}`);
        expect(calls).toEqual(['PUT /api/v1/music/drafts/custom']);
        expect(calls.some(call => call.includes('/chat/'))).toBe(false);
        const route = mockPush.mock.calls.at(-1)?.[0];
        expect(route.pathname).toBe('/chat/new');
        expect(JSON.stringify(route)).not.toContain('Brighter');
        const token = route.params.lyricHandoff as string;
        selectMusicLyricPersona(token, 'p'); bindMusicLyricThread(token, 'p', 't');
        expect(musicLyricChatSeed(token, 't')).toBe(buildMusicLyricSelectionPrompt({ lyrics: '[Verse]\nOld line\nKeep this', selectionStart: 8, selectionEnd: 16, request: 'Brighter' }));
        // The returned reply replaces only the selected lines, after review.
        expect(stageMusicLyricProposal(token, 't', 'a', `${MUSIC_REPLACEMENT_START}\nBright line\n${MUSIC_REPLACEMENT_END}`)).toBe(true);
        mockParams = { lyricHandoff: token }; await act(async () => root.render(<MusicCreate />));
        await click(t('music.lyricAssistant.reviewInMusic')); await click(t('music.lyricAssistant.apply'));
        expect(getMusicCreateSession(mockApi as unknown as ApiClient).snapshot().input.lyrics).toBe('[Verse]\nBright line\nKeep this');
        expect(mockApi.request.mock.calls.some(([path]) => String(path).includes('/chat/') || String(path).includes('generation'))).toBe(false);
    }, 20000);
    test('Edit selected lines asks for a selection first and goes nowhere without one', async () => {
        await mount(); await customVocal(); await edit('lyrics', 'Some words');
        await click(t('music.lyricTools.editLines'));
        await act(async () => field(t('music.lyricTools.request')).props.onChangeText('Brighter'));
        mockPush.mockClear();
        await click(t('music.lyricTools.editInChat'));
        expect(text(t('music.lyricTools.selectLines')).length).toBeGreaterThan(0);
        expect(mockPush).not.toHaveBeenCalled();
    });
    const suno = (path: string, init?: RequestInit) => path.endsWith('/entitlements') ? crunEntitlements
        : path.endsWith('/drafts/custom') && !init ? { draft: crunDraft } : baseResponse(path, init);
    test.each([['crossing', 2990, 3010], ['past', 3100, 3120]])('a selection %s character 3,000 is refused with the reason and sends nothing', async (_name, start, end) => {
        mockApi.request.mockImplementation((path, init) => suno(path, init) as Promise<unknown>);
        const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
        await mount(); await customVocal(); await edit('lyrics', 'word '.repeat(700)); await select(start, end);
        await click(t('music.lyricTools.editLines'));
        await act(async () => field(t('music.lyricTools.request')).props.onChangeText('Brighter'));
        mockApi.request.mockClear(); mockPush.mockClear(); announce.mockClear();
        await click(t('music.lyricTools.editInChat'));
        expect(text(t('music.lyricTools.selectionTooFar')).length).toBeGreaterThan(0);
        expect(announce).toHaveBeenCalledWith(t('music.lyricTools.selectionTooFar'));
        expect(mockPush).not.toHaveBeenCalled(); expect(mockApi.request).not.toHaveBeenCalled();
        await select(2980, 3000); await click(t('music.lyricTools.editInChat'));
        expect(text(t('music.lyricTools.selectionTooFar'))).toHaveLength(0);
        expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/chat/new' }));
    }, 20000);
    test('Edit selected lines is off while the choice card is open or a Review save runs, and stays when its own save opens the card', async () => {
        await mount(); await customVocal(); await edit('styles', 'warm piano'); await edit('lyrics', 'Old line'); await select(0, 8);
        await click(t('music.lyricTools.editLines'));
        await act(async () => field(t('music.lyricTools.request')).props.onChangeText('Brighter'));
        // The sheet closes on the way to Chat; its button above the lyrics is then the only way in.
        const state = () => !!off(t('music.lyricTools.editLines'));
        expect([state(), !!off(t('music.lyricTools.editInChat'))]).toEqual([false, false]);
        mockApi.request.mockImplementation((path, init) => { if (init?.method === 'PUT') throw draftConflict({ ...draft, revision: 9, lyrics: 'server lyrics' }); return baseResponse(path, init); });
        mockPush.mockClear(); await click(t('music.lyricTools.editInChat'));
        expect(mockPush).not.toHaveBeenCalled(); expect(text('server lyrics').length).toBeGreaterThan(0); expect(state()).toBe(true);
        let release = () => {};
        mockApi.request.mockImplementation((path, init) => init?.method === 'PUT' ? new Promise(resolve => { release = () => resolve(baseResponse(path, init)); }) : baseResponse(path, init));
        const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
        await act(async () => { flow.keepMine(); flow.edit({}, true); });
        expect(state()).toBe(false);
        let review: Promise<void> | undefined; await act(async () => { review = flow.review(); await Promise.resolve(); });
        expect(state()).toBe(true);
        await act(async () => { release(); await review; }); expect(state()).toBe(false);
    }, 20000);
    test('Expand style appends the next fixed phrase without any request', async () => {
        await mount(); await customVocal(); await edit('styles', 'warm piano');
        mockApi.request.mockClear();
        await click(t('music.lyricTools.expandStyle'));
        const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
        expect(flow.snapshot().input.styles).toBe(`warm piano; ${MUSIC_STYLE_DETAILS[0]}`);
        expect(mockApi.request).not.toHaveBeenCalled();
        expect(t('music.lyricTools.expandStyle')).not.toMatch(/\bAI\b/);
    });
    test('Expand style changes only the words and keeps the Smart direction block last (QA F1)', async () => {
        await mount(); await customVocal(); await edit('styles', 'Lo-fi piano\n[Smart direction: Genre: Pop]');
        await click(t('music.lyricTools.expandStyle'));
        expect(getMusicCreateSession(mockApi as unknown as ApiClient).snapshot().input.styles)
            .toBe(`Lo-fi piano; ${MUSIC_STYLE_DETAILS[0]}\n[Smart direction: Genre: Pop]`);
    });
    test('the "select lines first" error is announced on iOS (QA F2)', async () => {
        const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
        await mount(); await customVocal(); await edit('lyrics', 'Some words');
        await click(t('music.lyricTools.editLines'));
        await act(async () => field(t('music.lyricTools.request')).props.onChangeText('Brighter'));
        announce.mockClear();
        await click(t('music.lyricTools.editInChat'));
        expect(announce).toHaveBeenCalledWith(t('music.lyricTools.selectLines'));
    });
    test('Expand style is hidden for the Suno contract, where web hides it too', async () => {
        mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? crunEntitlements
            : path.endsWith('/drafts/custom') && !init ? { draft: crunDraft } : baseResponse(path, init));
        await mount(); await customVocal();
        expect(button(t('music.lyricTools.focus'))).toBeDefined();
        expect(button(t('music.lyricTools.expandStyle'))).toBeUndefined();
    });
    test('the full-screen editor edits the same lyrics, offers local rhyme hints and keeps the text on Done', async () => {
        await mount(); await customVocal(); await edit('lyrics', 'Under the night');
        await click(t('music.lyricTools.focus'));
        mockApi.request.mockClear();
        await act(async () => field(t('music.lyricTools.focusField')).props.onSelectionChange({ nativeEvent: { selection: { start: 15, end: 15 } } }));
        await click(t('music.lyricTools.findReferences'));
        expect(text(t('music.lyricTools.referenceWord', { word: 'night' })).length).toBeGreaterThan(0);
        expect(text(t('music.lyricTools.rhymes', { list: 'light · sight · height · bright' })).length).toBeGreaterThan(0);
        await act(async () => field(t('music.lyricTools.focusField')).props.onChangeText('Under the night\nWe hold on tight'));
        await click(t('music.lyricTools.done'));
        expect(field(t('music.lyricTools.focusField'))).toBeUndefined();
        expect(field(t('music.create.lyrics')).props.value).toBe('Under the night\nWe hold on tight');
        expect(mockApi.request.mock.calls.some(([path]) => !String(path).endsWith('/drafts/custom'))).toBe(false);
    });
});

test('a fal song title is capped at 80 UTF-16 units without splitting an emoji', async () => {
    await mount(); await edit('prompt', 'Quiet piano'); await openSheet(SHEET.style);
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    const emoji = (n: number) => '🎵'.repeat(n);
    expect(field(t('music.create.songTitle'))!.props.maxLength).toBeUndefined();
    await edit('songTitle', emoji(41));
    expect(flow.snapshot().input.title).toBe(emoji(40));
    await edit('songTitle', `${emoji(39)}a🎵`);
    expect(flow.snapshot().input.title).toBe(`${emoji(39)}a`);
});

test('Suno Describe title counts emoji as one character and an 80-emoji title stays editable', async () => {
    const pro = { ...crunEntitlements, models: [crunEntitlements.models[1]] };
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? pro : baseResponse(path, init));
    await mount(); await edit('prompt', 'Quiet piano'); await openSheet(SHEET.style);
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    await act(async () => flow.edit({ instrumental: true }));
    // iOS maxLength counts UTF-16 units, so the field must not set one: the cap is applied by code point instead.
    expect(field(t('music.create.songTitle'))!.props.maxLength).toBeUndefined();
    const emoji = (n: number) => '🎵'.repeat(n);
    await edit('songTitle', emoji(80));
    expect(Array.from(flow.snapshot().input.title)).toHaveLength(80);
    await edit('songTitle', emoji(81));
    expect(flow.snapshot().input.title).toBe(emoji(80));
    // A template title of 80 emoji (160 UTF-16 units) can still be shortened by a backspace.
    await act(async () => flow.edit({ title: emoji(80) }));
    await edit('songTitle', emoji(79));
    expect(flow.snapshot().input.title).toBe(emoji(79));
});

test('Suno Describe offers title and length for an instrumental only, and sends what was chosen', async () => {
    const pro = { ...crunEntitlements, models: [crunEntitlements.models[1]] };
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? pro : baseResponse(path, init));
    const slider = () => root.container.queryAll(n => n.props.accessibilityRole === 'adjustable' && n.props.accessibilityLabel === SHEET.duration)[0];
    const lengthChip = () => root.container.queryAll(n => String(n.props.accessibilityLabel ?? '').startsWith(`${SHEET.duration}: `));
    await mount(); await edit('prompt', 'Quiet piano'); await openSheet(SHEET.style);
    // Suno sings by default: neither control applies.
    expect(field(t('music.create.songTitle'))).toBeUndefined();
    expect(lengthChip()[0].props).toMatchObject({ accessibilityLabel: `${SHEET.duration}: ${t('music.create.suno.gender.auto')}`, accessibilityState: expect.objectContaining({ disabled: true }) });
    expect(lengthChip()[0].props.accessibilityHint).toBe(t('music.create.suno.autoLength'));
    expect(lengthChip()[0].queryAll(n => n.props.testID === 'icon:caretDown')).toHaveLength(0);
    expect(text(t('music.create.suno.autoLength')).length).toBeGreaterThan(0);
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    await act(async () => flow.edit({ instrumental: true }));
    expect(text(t('music.create.suno.autoLength'))).toHaveLength(0);
    await edit('songTitle', 'Evening');
    expect(lengthChip().length).toBeGreaterThan(0);
    await openSheet(SHEET.duration);
    const before = flow.snapshot().input.duration;
    await act(async () => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    const chosen = flow.snapshot().input.duration;
    expect(chosen).toBeGreaterThan(before);
    await waitForPrice();
    const call = mockApi.request.mock.calls.find(([path]) => path.endsWith('/generation-quotes'))!;
    expect(JSON.parse(call[1].body)).toMatchObject({ title: 'Evening', duration_seconds: chosen, variety: null, instrumental: true });
});

test('an open list closes when the switch that owns its chip changes', async () => {
    const open = () => root.container.queryAll(n => n.props.testID === 'option-list');
    const suno = crunEntitlements.models[1];
    mockApi.request.mockImplementation((path, init) => path.endsWith('/entitlements') ? { ...crunEntitlements, models: [suno] } : baseResponse(path, init));
    await mount(); await mode('custom');
    await openSheet(SHEET.duration); expect(open()).toHaveLength(1);
    await mode('simple'); expect(open()).toHaveLength(0);
    await openSheet(SHEET.style); expect(open()).toHaveLength(1);
    await sing(); expect(open()).toHaveLength(0);
});
