import { buildSamplePrompt, DISCOVER_SEEDS } from '../src/lib/music/discoverSeeds';
import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import * as RN from 'react-native';
import MusicCreate from '../src/app/(app)/music/create';
import { useRequestedType } from '../src/components/create/createHost';
import { ApiError, type ApiClient } from '../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { SONG_PROMPT_MAX } from '../src/lib/music/createHandoff';
import { requestCreateType, takeRequestedCreateType } from '../src/lib/createType';
import { t } from '../src/lib/i18n';
import { getMusicCreateSession } from '../src/lib/music/createSession';
import { MUSIC_PROMPT_SUGGESTIONS } from '../src/lib/music/musicWriting';
import controls from './fixtures/createControls.json';
import { crunDraft, crunEntitlements, generation, quote, view } from './fixtures/musicCreate';

// The Song page has the website's choices, names and order (issue: Create parity).
const mockApi = { request: jest.fn() }, mockPush = jest.fn(), mockReplace = jest.fn(), mockDismissTo = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: mockPush, setParams: jest.fn(), replace: mockReplace, dismissTo: mockDismissTo }),
    useLocalSearchParams: () => mockParams, useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]) }));
jest.mock('../src/components/music/MusicPlayer', () => ({ MusicPlayer: () => null }));
jest.mock('../src/components/music/MusicOwnedSourcesCard', () => ({ MusicOwnedSourcesCard: ({ title }: { title: string }) => require('react').createElement(require('react-native').Text, null, title) }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.setTimeout(30000);
const pro = { ...crunEntitlements, models: [crunEntitlements.models[1]], features: { ...crunEntitlements.features, sources: true } };
const answer = async (path: string, init?: RequestInit): Promise<unknown> => {
    if (path.endsWith('/entitlements')) return pro;
    if (path.endsWith('/drafts/custom')) return { draft: init ? { ...crunDraft, ...JSON.parse(init.body as string), revision: 1 } : crunDraft };
    if (path.endsWith('/generation-quotes')) return { ...quote, mode: JSON.parse(init!.body as string).mode, model_id: pro.models[0].id };
    if (path.endsWith('/generations')) return generation;
    return view;
};
let root: Root;
beforeEach(async () => {
    RN.AppState.currentState = 'active'; (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    resetCacheUser(); await bindCacheUser('music-parity-user'); jest.clearAllMocks(); mockParams = {}; takeRequestedCreateType();
    mockApi.request.mockImplementation(answer); root = createRoot();
});
afterEach(async () => { await act(async () => { root.unmount(); resetCacheUser(); }); jest.restoreAllMocks(); });
const mount = () => act(async () => { root.render(<MusicCreate />); });
const all = (role: string) => root.container.queryAll(n => n.props.accessibilityRole === role && typeof n.props.onClick === 'function');
const names = (role: string) => all(role).map(n => String(n.props.accessibilityLabel));
const press = async (role: string, start: string) => { await act(async () => all(role).find(n => String(n.props.accessibilityLabel).startsWith(start))!.props.onClick({ nativeEvent: {} })); };
const type = (label: string, value: string) => act(async () => { root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0].props.onChangeText(value); });
const prompt = () => String(root.container.queryAll(n => n.props.accessibilityLabel === t('music.create.prompt') && typeof n.props.onChangeText === 'function')[0].props.value);
const shows = (value: string) => root.container.queryAll(n => n.children.includes(value)).length > 0;
// Confirm counts only when the price has been on screen for a moment.
const waitForPrice = () => act(async () => {
    if ('clock' in setTimeout) jest.advanceTimersByTime(1201);
    else await new Promise(resolve => setTimeout(resolve, 1250));
});
const pause = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 800)); });
const TYPES = ['Image', 'Video', t('create.goal.musicVideo'), t('create.goal.song')];
// The choices are in a drop-down menu: its button names the current one and opens the list.
const GOAL = t('app.create.goal.label');
const openChoices = () => press('button', GOAL);
// In the one Create box (ADR-0406) the four choices are buttons inside it, all on screen at once.
const BOX = process.env.EXPO_PUBLIC_ONE_CREATE_BOX === 'true';
const row = () => root.container.queryAll(n => n.props.testID === 'create-type-row')[0]?.queryAll(n => n.props.accessibilityRole === 'button') ?? [];
const choices = async () => { if (!BOX) await openChoices(); return BOX ? row() : all('menuitem').slice(0, 4); };
const labels = (nodes: readonly TestInstance[]) => nodes.map(n => String(n.props.accessibilityLabel));
const choose = async (label: string) => { const found = (await choices()).find(n => n.props.accessibilityLabel === label)!; await act(async () => found.props.onClick({ nativeEvent: {} })); };
const sent = (end: string) => mockApi.request.mock.calls.filter(([path]) => String(path).endsWith(end));

test('the four Create choices are above the form, with Song selected, and the Music Studio beside them', async () => {
    await mount();
    const shown = await choices();
    expect(labels(shown)).toEqual(TYPES);
    expect(shown.map(n => n.props.accessibilityState.selected)).toEqual([false, false, false, true]);
    await press(BOX ? 'button' : 'menuitem', t('beat.title')); expect(mockPush).toHaveBeenCalledWith('/beats');
});
test.each([['off', new ApiError(404, 'not_found')], ['not loaded', new ApiError(500, 'server')]])('the choices stay on screen when songs are %s', async (_name, error) => {
    mockApi.request.mockRejectedValue(error); await mount();
    expect(labels(await choices())).toEqual(TYPES);
});
test('the choices are on screen while the page loads', async () => {
    mockApi.request.mockImplementation(() => new Promise(() => {})); await mount();
    expect(shows(t('music.loading'))).toBe(true); expect(labels(await choices())).toEqual(TYPES);
});
test.each([{ sample: 'one' }, { challenge: 'one' }, { templatePrompt: 'Warm piano' }])('a song started from %p has no type choices: it is already a song', async params => {
    mockParams = params as unknown as Record<string, string>; await mount();
    expect(names('button')).not.toContain(GOAL);
});
test('another choice never puts a second page on top of this one', async () => {
    await mount();
    await choose(TYPES[2]); expect(mockReplace).toHaveBeenCalledWith(BOX ? { pathname: '/music/videos/new', params: {} } : '/music/videos/new');
    await choose(TYPES[1]); expect(mockDismissTo).toHaveBeenCalledWith('/create'); expect(takeRequestedCreateType()).toEqual({ type: 'video', words: '' });
    await choose(TYPES[3]); expect(mockPush).not.toHaveBeenCalled();
});
test('the Create tab answers a choice made before and after it was there, once', async () => {
    const open = jest.fn();
    const Tab = ({ active }: { active: boolean }) => { useRequestedType(open, active); return null; };
    requestCreateType('video');
    await act(async () => root.render(<Tab active={false} />)); expect(open).not.toHaveBeenCalled();
    await act(async () => root.render(<Tab active />)); expect(open.mock.calls).toEqual([['video', '']]);
    await act(async () => requestCreateType('image', 'a red kite')); expect(open.mock.calls).toEqual([['video', ''], ['image', 'a red kite']]);
    await act(async () => root.render(<Tab active={false} />)); await act(async () => root.render(<Tab active />));
    expect(open).toHaveBeenCalledTimes(2);
});
test('Surprise me writes the next idea in the box, with no request', async () => {
    await mount(); mockApi.request.mockClear();
    for (const idea of [...MUSIC_PROMPT_SUGGESTIONS, MUSIC_PROMPT_SUGGESTIONS[0]]) { await press('button', t('app.music.suno.surprise')); expect(prompt()).toBe(idea); }
    expect(mockApi.request).not.toHaveBeenCalled();
});
test('the Lyrics chips are the website chips, in its order', async () => {
    await mount(); await press('tab', t('music.create.lyrics'));
    const labels = [...names('switch'), ...names('button')];
    const expected = { Vocals: t('music.create.instrumental'), Length: `${t('music.create.suno.duration')}: `, 'Model version': `${t('music.create.suno.model')}: `, Style: t('music.create.suno.style') };
    const found = controls.song.lyricsChips.map(({ label }) => labels.findIndex(name => name === expected[label as keyof typeof expected] || (expected[label as keyof typeof expected].endsWith(': ') && name.startsWith(expected[label as keyof typeof expected]))));
    expect(found).not.toContain(-1); expect([...found].sort((a, b) => a - b)).toEqual(found);
});
test('Get price asks only for the price, and says so; only the next tap makes the song', async () => {
    await mount(); await type(t('music.create.prompt'), 'Quiet piano');
    expect(names('button')).not.toContain(t('app.music.suno.createSong'));
    await waitForPrice();
    expect(sent('/generation-quotes')).toHaveLength(1); expect(sent('/generations')).toHaveLength(0);
    expect(names('button')).not.toContain(t('create.oneScreen.getPrice'));
    await pause(); await press('button', t('paywallOffer.createPrice', { credits: quote.total_credits }));
    expect(sent('/generations')).toHaveLength(1);
});
test('a quick double tap on Get price gives one price and no order; a later tap orders once', async () => {
    await mount(); await type(t('music.create.prompt'), 'Quiet piano');
    const confirm = t('paywallOffer.createPrice', { credits: quote.total_credits });
    await waitForPrice(); await press('button', confirm); await press('button', confirm);
    expect(sent('/generation-quotes')).toHaveLength(1); expect(sent('/generations')).toHaveLength(0);
    expect(names('button')).toContain(confirm);
    await pause(); await press('button', confirm);
    expect(sent('/generation-quotes')).toHaveLength(1); expect(sent('/generations')).toHaveLength(1);
});
test('every new price waits again: the pause of an older one does not count', async () => {
    await mount(); await type(t('music.create.prompt'), 'Quiet piano'); await waitForPrice(); await pause();
    mockApi.request.mockImplementation(async (path: string, init?: RequestInit) => { const value = await answer(path, init); return path.endsWith('/generation-quotes') ? { ...(value as object), quote_id: 'second-quote' } : value; });
    await type(t('music.create.prompt'), 'Loud piano'); await waitForPrice();
    await press('button', t('paywallOffer.createPrice', { credits: quote.total_credits }));
    expect(sent('/generation-quotes')).toHaveLength(2); expect(sent('/generations')).toHaveLength(0);
});
test('a change after the price asks for a new price before anything is made', async () => {
    await mount(); await type(t('music.create.prompt'), 'Quiet piano'); await waitForPrice();
    await type(t('music.create.prompt'), 'Loud piano');
    expect(names('button')).not.toContain(t('paywallOffer.createPrice', { credits: quote.total_credits }));
    await waitForPrice();
    expect(sent('/generation-quotes')).toHaveLength(2); expect(sent('/generations')).toHaveLength(0);
});
test('Attach your audio is on the Describe side, under the website name', async () => {
    await mount(); if (BOX) await press('button', t('create.workspace.references'));
    expect(shows(t('music.create.attachAudio'))).toBe(true);
    await press('tab', t('music.create.lyrics')); expect(shows(t('music.create.attachAudio'))).toBe(false);
});
test('Your songs has the website’s plain name, starts closed when there are none and opens by itself for a new one', async () => {
    await mount();
    const row = () => all('button').find(n => n.props.accessibilityLabel === 'Your songs')!;
    expect(row().props.accessibilityState.expanded).toBe(false);
    await type(t('music.create.prompt'), 'Quiet piano'); await waitForPrice();
    await pause(); await press('button', t('paywallOffer.createPrice', { credits: quote.total_credits }));
    expect(row().props.accessibilityState.expanded).toBe(true);
    expect(getMusicCreateSession(mockApi as unknown as ApiClient).tracker.activeCount()).toBe(1);
});

test('Describe instrumental at 180s accepts CRUN custom-promoted quote mode without error', async () => {
    const pro360 = {
        ...pro,
        models: [{
            ...pro.models[0],
            controls: { ...pro.models[0].controls, duration_seconds: { min: 1, max: 360, default: 180, custom_only: true } },
            limits: { ...pro.models[0].limits, duration_seconds: { min: 1, max: 360, default: 180, custom_only: true } },
        }],
    };
    mockApi.request.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path.endsWith('/entitlements')) return pro360;
        if (path.endsWith('/generation-quotes')) {
            const body = JSON.parse(init!.body as string);
            // Mirrors 0620 music_create_quote: non-60s Describe instrumental promotes mode to 'custom'.
            const promoted = body.mode === 'simple' && body.instrumental && body.duration_seconds !== 60;
            return { ...quote, mode: promoted ? 'custom' : body.mode, model_id: pro.models[0].id, provider_contract: 'crun-suno-v1' };
        }
        return answer(path, init);
    });
    await mount();
    await type(t('music.create.prompt'), 'Head-nod hip-hop instrumental, dusty drums');
    await press('switch', t('music.create.instrumental'));
    await waitForPrice();
    expect(sent('/generation-quotes')).toHaveLength(1);
    const body = JSON.parse(sent('/generation-quotes')[0][1]!.body as string);
    expect(body.instrumental).toBe(true);
    expect(body.duration_seconds).toBe(180);
    expect(names('button')).toContain(t('paywallOffer.createPrice', { credits: quote.total_credits }));
    expect(shows(t('music.create.error'))).toBe(false);
});

test.each([true, false])('another Discover template replaces the previous start and clears its quote (remount %s)', async remount => {
    mockParams = { sample: 'neon-rain' };
    await mount();
    expect(prompt()).toContain('Rain-soaked boom bap');
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    await act(async () => { await flow.review(); });
    expect(flow.attempts.snapshot()?.phase).toBe('UNSUBMITTED');
    if (remount) {
        await act(async () => root.unmount());
        root = createRoot();
    }
    mockParams = { sample: 'pocket-theory' };
    await mount();
    expect(prompt()).toBe(buildSamplePrompt(DISCOVER_SEEDS[1]));
    expect(flow.snapshot().input.title).toBe('Pocket Theory');
    expect(flow.attempts.snapshot()).toBeNull();
    mockParams = { templatePrompt: 'Warm piano', templateTitle: 'Rounding' };
    await mount();
    expect(prompt()).toBe('Warm piano');
    expect(flow.snapshot().input.title).toBe('Rounding');
    expect(sent('/generations')).toHaveLength(0);
});

test('a later template cannot silently overwrite personal edits', async () => {
    mockParams = { sample: 'neon-rain' };
    await mount();
    await type(t('music.create.prompt'), 'My own idea');
    await act(async () => root.unmount());
    root = createRoot();
    mockParams = { sample: 'pocket-theory' };
    await mount();
    expect(prompt()).toBe('My own idea');
    expect(sent('/generations')).toHaveLength(0);
});

test.each(['Instrumental', 'Style', 'licensed after Instrumental'])('%s does not pin the first template or its price', async change => {
    mockParams = { sample: 'neon-rain' };
    await mount();
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    if (change === 'Style') {
        await press('button', t('music.create.suno.style'));
        await press('button', t('music.create.smart.selected', { label: t('music.create.smart.genre'), value: 'Auto' }));
        await press('button', 'Rock');
    } else {
        await press('switch', t('music.create.instrumental'));
    }
    const first = flow.snapshot().input.prompt;
    expect(first).toContain(change === 'Style' ? 'Genre: Rock' : 'Voice: Instrumental');
    await act(async () => { await flow.review(); });
    expect(flow.attempts.snapshot()?.input?.prompt).toBe(first);
    await act(async () => root.unmount());
    root = createRoot();
    const licensed = change.startsWith('licensed');
    mockParams = licensed ? { templatePrompt: 'Warm piano', templateTitle: 'Rounding' } : { sample: 'pocket-theory' };
    await mount();
    const second = licensed ? 'Warm piano' : buildSamplePrompt(DISCOVER_SEEDS[1]);
    expect(prompt()).toBe(second);
    expect(flow.snapshot().input.prompt).toBe(second);
    expect(flow.snapshot().input.title).toBe(licensed ? 'Rounding' : 'Pocket Theory');
    expect(flow.attempts.snapshot()).toBeNull();
    expect(names('button')).not.toContain(t('musicLicensed.replace'));
    expect(names('button')).not.toContain(t('paywallOffer.createPrice', { credits: quote.total_credits }));
    expect(sent('/generations')).toHaveLength(0);
});

test.each([true, false])('a second sample opens in Describe after Lyrics (returned first: %s)', async returned => {
    mockParams = { sample: 'neon-rain' };
    await mount();
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    await press('tab', t('music.create.lyrics'));
    expect(flow.snapshot().input.mode).toBe('custom');
    if (returned) {
        await press('tab', t('music.create.describe'));
        await act(async () => { await flow.review(); });
        expect(flow.attempts.snapshot()?.phase).toBe('UNSUBMITTED');
    }
    await act(async () => root.unmount());
    root = createRoot();
    mockParams = { sample: 'pocket-theory' };
    await mount();
    expect(flow.snapshot().input.mode).toBe('simple');
    expect(prompt()).toBe(buildSamplePrompt(DISCOVER_SEEDS[1]));
    expect(flow.attempts.snapshot()).toBeNull();
    expect(sent('/generations')).toHaveLength(0);
});

test.each([true, false])('personal words get a working choice even with a price (licensed: %s)', async licensed => {
    mockParams = { sample: 'neon-rain' };
    await mount();
    await type(t('music.create.prompt'), 'My own idea');
    const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
    await act(async () => { await flow.review(); });
    expect(flow.attempts.snapshot()?.phase).toBe('UNSUBMITTED');
    await act(async () => root.unmount());
    root = createRoot();
    mockParams = licensed ? { templatePrompt: 'Warm piano' } : { sample: 'pocket-theory' };
    await mount();
    expect(prompt()).toBe('My own idea');
    const plain = BOX && licensed; // words without a title are the person's own, not a template
    expect(shows(t(plain ? 'musicLicensed.keptWords' : 'musicLicensed.keptNotice'))).toBe(true);
    expect(names('button')).not.toContain(t('paywallOffer.createPrice', { credits: quote.total_credits }));
    await press('button', t(plain ? 'beat.pattern.replaceAction' : 'musicLicensed.replace'));
    expect(prompt()).toBe(licensed ? 'Warm piano' : buildSamplePrompt(DISCOVER_SEEDS[1]));
    expect(flow.attempts.snapshot()).toBeNull();
    expect(sent('/generations')).toHaveLength(0);
});

(BOX ? describe : describe.skip)('the one Create box', () => {
    const inBox = (test: (p: Record<string, unknown>) => boolean) => root.container.queryAll(n => n.props.testID === 'create-one-box')[0].queryAll(n => test(n.props));
    const files = () => root.container.queryAll(n => n.props.testID === 'create-box-files')[0];
    test('the words, the choices, the settings and the files are inside it', async () => {
        await mount();
        expect(inBox(p => p.accessibilityLabel === t('music.create.prompt') && typeof p.onChangeText === 'function')).toHaveLength(1);
        expect(inBox(p => p.testID === 'create-type-row')).toHaveLength(1);
        expect(inBox(p => p.testID === 'create-option-chips')).toHaveLength(1);
        expect(files()).toBeUndefined();
        await press('button', t('create.workspace.references'));
        expect(inBox(p => p.testID === 'create-box-files')).toHaveLength(1);
    });
    test('closing the files hides them and keeps them, so an upload goes on', async () => {
        await mount(); await press('button', t('create.workspace.references')); await press('button', t('create.workspace.references'));
        expect(RN.StyleSheet.flatten(files().props.style).display).toBe('none');
    });
    test('the description goes along to every other choice', async () => {
        await mount(); await type(t('music.create.prompt'), ' A slow waltz ');
        await choose(TYPES[2]); expect(mockReplace).toHaveBeenCalledWith({ pathname: '/music/videos/new', params: { idea: 'A slow waltz' } });
        await choose(TYPES[0]); expect(takeRequestedCreateType()).toEqual({ type: 'image', words: 'A slow waltz' });
    });
    test('the longest song description goes to a music video whole, because that takes more', async () => {
        const longest = 'a'.repeat(SONG_PROMPT_MAX);
        await mount(); await type(t('music.create.prompt'), longest); await choose(TYPES[2]);
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/music/videos/new', params: { idea: longest } });
    });
    test('lyrics are never handed on as a description', async () => {
        await mount(); await type(t('music.create.prompt'), 'A slow waltz'); await press('tab', t('music.create.lyrics'));
        await choose(TYPES[0]); expect(takeRequestedCreateType()).toEqual({ type: 'image', words: '' });
    });
    test('words handed over can go on to another choice, and come back without a question', async () => {
        mockParams = { templatePrompt: 'A slow waltz' }; await mount();
        expect(prompt()).toBe('A slow waltz'); expect(labels(row())).toEqual(TYPES);
        await type(t('music.create.prompt'), 'A fast waltz');
        await act(async () => root.unmount()); root = createRoot(); mockParams = { templatePrompt: 'A fast waltz' }; await mount();
        expect(prompt()).toBe('A fast waltz'); expect(shows(t('musicLicensed.keptWords'))).toBe(false);
    });
    test('a template with its own title still offers no other choice', async () => {
        mockParams = { templatePrompt: 'Warm piano', templateTitle: 'Dusk' }; await mount();
        expect(row()).toHaveLength(0);
    });
    const reopen = async (params: Record<string, string>) => { await act(async () => root.unmount()); root = createRoot(); mockParams = params; await mount(); };
    test('words turned down here go back as they came: the older song words never replace them', async () => {
        await mount(); await type(t('music.create.prompt'), 'A slow waltz'); await reopen({ templatePrompt: 'A red kite' });
        expect(shows(t('musicLicensed.keptWords'))).toBe(true);
        for (const _ of ['offer open', 'cancelled']) {
            await choose(TYPES[0]); expect(takeRequestedCreateType()).toEqual({ type: 'image', words: 'A red kite' });
            if (shows(t('musicLicensed.keptWords'))) await press('button', t('beatLabs.cancel'));
        }
        expect(prompt()).toBe('A slow waltz');
        await type(t('music.create.prompt'), 'A slow waltz at dusk');
        await choose(TYPES[0]); expect(takeRequestedCreateType()).toEqual({ type: 'image', words: 'A slow waltz at dusk' });
    });
    test('the choices are still there after Chat, which comes back without the words in the address', async () => {
        mockParams = { templatePrompt: 'A slow waltz' }; await mount();
        mockParams = {}; await mount();
        expect(labels(row())).toEqual(TYPES);
    });
    test('words handed over leave the title that was typed', async () => {
        mockParams = { templatePrompt: 'A slow waltz' }; await mount();
        const flow = getMusicCreateSession(mockApi as unknown as ApiClient);
        await act(async () => flow.edit({ title: 'Dusk' }));
        await reopen({ templatePrompt: 'A fast waltz' });
        expect(prompt()).toBe('A fast waltz'); expect(flow.snapshot().input.title).toBe('Dusk');
    });
});
