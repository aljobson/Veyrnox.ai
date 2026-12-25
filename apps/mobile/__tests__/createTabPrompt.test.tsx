import { requestCreateType } from '../src/lib/createType';
import { act, createContext, useContext, useEffect, type ReactNode } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import Create from '../src/app/(app)/(tabs)/create';
import CreatePage from '../src/app/(app)/create/[modelId]';
import { appCache, bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage, POLICIES } from '../src/lib/cache';
import { readCreateType } from '../src/lib/createType';
import { fetchCatalog, fetchCatalogCached, type CatalogModel } from '../src/lib/media';
import { t } from '../src/lib/i18n';
import { SourcePicker } from '../src/components/SourcePicker';
import { isCreateButton } from './fixtures/createButton';

jest.setTimeout(30000);

// The Create tab with the real form and the real draft store: what a person typed survives every way in and out of the tab.
let mockParams: Record<string, string> = {};
const mockPush = jest.fn(), mockRequest = jest.fn(), mockEnsure = jest.fn(async () => {});
let mockAgreed = true, mockFocused = 'home';
const mockListeners = new Set<() => void>();
const mockScreen = createContext('tab');
jest.mock('expo-router', () => {
    const React = jest.requireActual('react');
    const router = { push: (...args: unknown[]) => mockPush(...args), replace: jest.fn(), back: jest.fn() };
    return {
        Stack: { Screen: () => null }, useRouter: () => router, useLocalSearchParams: () => mockParams,
        // Like the real one: runs when this screen comes to the front, cleans up when another one covers it.
        useFocusEffect: (effect: () => void | (() => void)) => {
            const name = React.useContext(mockScreen);
            const focused = React.useSyncExternalStore((listen: () => void) => { mockListeners.add(listen); return () => mockListeners.delete(listen); }, () => mockFocused === name);
            React.useEffect(() => focused ? effect() : undefined, [effect, focused]);
        },
    };
});
jest.mock('../src/auth/AuthProvider', () => { const api = { request: (...args: unknown[]) => mockRequest(...args) }; const task = { user: 'A', current: () => true }; const auth = { generation: 1, beginSessionTask: () => task, api }; return { useAuth: () => auth }; });
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn(), fetchCatalogCached: jest.fn() }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 1000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ ...jest.requireActual('../src/lib/creatorProfileStore'), loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/montage', () => ({ fetchAgentListing: async () => null }));
jest.mock('../src/lib/firstGoalStore', () => ({ readFirstGoal: async () => 'skipped', writeFirstGoal: async () => undefined, homeStartRecorded: () => true }));
jest.mock('../src/lib/firstGoalSync', () => ({ fetchRemoteFirstGoal: async () => ({ kind: 'unavailable' }), pushFirstGoal: jest.fn(async () => undefined) }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('../src/components/SourcePicker', () => ({
    SourcePicker: jest.fn(() => null),
    getUploadPreview: (key: string) => key === 'uploads/owner/photo.jpg' ? 'file:///photo.jpg' : null,
}));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/create/CreateResult', () => ({ CreateResult: ({ batch }: any) => require('react').createElement(require('react-native').View, { testID: 'result', accessibilityValue: { text: batch.ids.join(',') } }) }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: () => mockEnsure(), hasAgreed: async () => mockAgreed, canAsk: () => true } }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable, useContext, useEffect];

const picture: CatalogModel = { id: 'picture', name: 'Picture', modality: 'text-to-image', credits: 5, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 800 } } } };
const picture2: CatalogModel = { ...picture, id: 'picture-2', name: 'Picture Two' };
const withPhoto: CatalogModel = { ...picture, capabilities: { inputs: { prompt: { max: 800 } }, media: { image: { required: false, maxFiles: 2 } } } };
const clip: CatalogModel = { ...picture, id: 'clip', name: 'Clip', modality: 'text-to-video', credits: 7, durations: [5, 10] };
let root: Root, account = 0;
const all = () => root.container.queryAll(() => true);
const inside = (screen: string) => root.container.queryAll(n => n.props.testID === `screen-${screen}`)[0];
const box = (screen = 'tab') => inside(screen)?.queryAll(n => !!n.props.onChangeText && n.props.accessibilityLabel === t('mobile.prompt'))[0];
const words = (screen = 'tab') => box(screen)?.props.value;
const control = (label: string | ((text: string) => boolean), screen = 'tab') => inside(screen).queryAll(n => ['button', 'tab'].includes(n.props.accessibilityRole) && typeof n.props.accessibilityLabel === 'string'
    && (typeof label === 'string' ? n.props.accessibilityLabel === label : label(n.props.accessibilityLabel)))[0];
// A plain label when there is nothing else to choose from, a button otherwise.
const model = () => inside('tab').queryAll(n => String(n.props.accessibilityLabel).startsWith(`${t('create.model')}: `))[0]?.props.accessibilityLabel;
// What to make is a drop-down menu: closed, its button names the current choice; open, it lists every choice.
const menu = () => inside('tab').queryAll(n => n.props.testID === 'create-type-menu')[0];
// In the one Create box (ADR-0406) the four choices are buttons, all on screen at once.
const row = () => inside('tab').queryAll(n => n.props.testID === 'create-type-row')[0];
const choices = () => row().queryAll(n => n.props.accessibilityRole === 'button');
const selected = () => row() ? choices().find(n => n.props.accessibilityState?.selected)?.props.accessibilityLabel : menu()?.props.accessibilityValue?.text;
const settle = (ms = 150) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
const type = (text: string, screen = 'tab') => act(async () => { box(screen)!.props.onChangeText(text); });
const press = async (node: TestInstance | undefined) => { expect(node).toBeDefined(); await act(async () => { node!.props.onClick({ nativeEvent: {} }); }); await settle(); };
const choose = async (label: string) => {
    if (row()) { await press(choices().find(n => n.props.accessibilityLabel === label)); return; }
    if (!menu()?.props.accessibilityState.expanded) await press(menu());
    await press(inside('tab').queryAll(n => n.props.accessibilityRole === 'menuitem' && n.props.accessibilityLabel === label)[0]);
};
const front = async (name: string) => { await act(async () => { mockFocused = name; mockListeners.forEach(listen => listen()); }); await settle(); };
const Screen = ({ name, children }: { name: string; children: ReactNode }) => <mockScreen.Provider value={name}><RN.View testID={`screen-${name}`}>{children}</RN.View></mockScreen.Provider>;
const show = (page: boolean) => root.render(<><Screen name="tab"><Create /></Screen>{page ? <Screen name="page"><CreatePage /></Screen> : null}</>);
const draw = async () => { await act(async () => show(false)); await settle(); };
// A page opens or closes and the focus moves in the same moment, as in the app.
const move = async (page: boolean) => { await act(async () => { mockFocused = page ? 'page' : 'tab'; show(page); mockListeners.forEach(listen => listen()); }); await settle(); };
const openPage = (modelId: string) => { mockParams = { modelId }; return move(true); };
const closePage = () => move(false);
const signIn = async (user: string, storage = createMemoryStorage()) => { await bindCacheUser(user, createCache(storage), storage, createMemoryStorage()); };
const priceButton = () => control(isCreateButton);

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    resetCacheUser(); await signIn(`owner-${++account}`); // a form that closes late never writes into the next test
    root = createRoot(); mockFocused = 'home'; mockAgreed = true; mockParams = {};
    mockPush.mockReset(); mockEnsure.mockClear();
    mockRequest.mockReset().mockRejectedValue(new Error('not in this test'));
    const models = [picture, picture2, clip];
    jest.mocked(fetchCatalog).mockReset().mockResolvedValue(models);
    jest.mocked(fetchCatalogCached).mockReset().mockImplementation(async (onData?: any) => { const meta = { fromCache: false, stale: false, savedAt: Date.now(), ageMs: 0 }; onData?.(models, meta); return { value: models, meta }; });
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('the tab opens on the prompt box, with the type and the model around it', async () => {
    await draw(); await front('tab');
    expect(words()).toBe('');
    expect(selected()).toBe('Image');
    expect(model()).toBe(`${t('create.model')}: Picture`);
    expect(priceButton()).toBeDefined();
});

test.each(['Image', 'Video'])('an empty %s form says to write a prompt first and that nothing was charged', async type => {
    const line = 'Write a prompt first. Nothing was charged.';
    const said = () => all().some(n => n.children.includes(line));
    await draw(); await front('tab'); await choose(type);
    expect(said()).toBe(true);
    await act(async () => { box('tab')!.props.onChangeText('A red kite'); });
    expect(said()).toBe(false);
});

test('1: words typed in a page on top win', async () => {
    await draw(); await front('tab');
    await type('A red kite');
    await openPage('picture-2');
    await type('A red kite at dawn', 'page');
    await closePage();
    expect(words()).toBe('A red kite at dawn');
    expect(model()).toBe(`${t('create.model')}: Picture Two`);
});

test('a type chosen on the Song page opens when the tab is in front again, with the words written there', async () => {
    await draw(); await front('tab'); await type('A red kite');
    await front('song'); await act(async () => requestCreateType('video', 'A slow waltz')); await settle();
    await front('tab');
    expect(model()).toBe(`${t('create.model')}: Clip`); expect(words()).toBe('A slow waltz');
    await front('song'); await act(async () => requestCreateType('video', 'A fast waltz')); await front('tab');
    expect(words()).toBe('A fast waltz');
    // Nothing written there: the words here stay.
    await front('song'); await act(async () => requestCreateType('image')); await front('tab');
    expect(model()).toBe(`${t('create.model')}: Picture`); expect(words()).toBe('A fast waltz');
});

test('a type and words sent here while a creation is being sent open once it has gone', async () => {
    let answer = (_: unknown) => {};
    await draw(); await front('tab'); await type('A red kite');
    mockRequest.mockImplementation((_path: string, init?: { method?: string }) => init?.method === 'POST' ? new Promise(resolve => { answer = resolve; }) : Promise.reject(new Error('not in this test')));
    await press(priceButton());
    expect(priceButton()?.props.accessibilityState?.busy ?? true).toBe(true);
    await front('song'); await act(async () => requestCreateType('video', 'A slow waltz')); await front('tab');
    expect(words()).toBe('A red kite');
    await act(async () => answer({ id: 'job-1', job_id: 'job-1', status: 'queued' })); await settle();
    expect(model()).toBe(`${t('create.model')}: Clip`); expect(words()).toBe('A slow waltz');
});

describe('a picture and its model, over Video and back', () => {
    const file = { slot: 'image' as const, origin: 'upload' as const, key: 'uploads/owner/photo.jpg' };
    const second = { ...file, key: 'uploads/owner/second.jpg' };
    const pro: CatalogModel = { ...withPhoto, id: 'picture-pro', name: 'Picture Pro', credits: 20 };
    const picker = () => jest.mocked(SourcePicker).mock.calls.at(-1)![0];
    const tile = () => inside('tab').queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityHint?.includes(t('create.composer.opensOptions')) && n.props.accessibilityLabel === 'Image' && typeof n.props.onClick === 'function')[0];
    const serve = (models: CatalogModel[]) => {
        jest.mocked(fetchCatalog).mockResolvedValue(models);
        jest.mocked(fetchCatalogCached).mockImplementation(async (onData?: any) => { const meta = { fromCache: false, stale: false, savedAt: Date.now(), ageMs: 0 }; onData?.(models, meta); return { value: models, meta }; });
    };
    const attach = (files: readonly (typeof file)[]) => act(async () => { picker().onReferences!(files); });
    // Picture Pro is not the model Image starts with, so coming back to it shows that the choice was kept.
    const start = async (files: readonly (typeof file)[] = [file]) => { await draw(); await front('tab'); await openPage('picture-pro'); await type('A red kite', 'page'); await closePage(); await attach(files); };
    const price = () => String(priceButton().props.accessibilityLabel);
    beforeEach(() => { jest.mocked(SourcePicker).mockClear(); serve([withPhoto, pro, clip]); });

    test('a video model that takes no picture leaves it out; Image has it again, with its model and price', async () => {
        await start();
        const before = price(); expect(before).toContain('20'); expect(tile().props.accessibilityState).toEqual({ selected: true });
        await choose('Video');
        expect(model()).toBe(`${t('create.model')}: Clip`); expect(tile()).toBeUndefined();
        expect(all().some(n => n.children.includes(t('handoff.noRoom', { model: 'Clip', count: 1 })))).toBe(true);
        jest.mocked(SourcePicker).mockClear();
        await choose('Image');
        expect(model()).toBe(`${t('create.model')}: Picture Pro`); expect(words()).toBe('A red kite');
        expect(picker().references).toEqual([file]); expect(price()).toBe(before);
        expect(tile().props.accessibilityState).toEqual({ selected: true });
        // Nothing was lost, so nothing says so.
        expect(all().some(n => n.children.includes(t('handoff.noRoom', { model: 'Picture Pro', count: 1 })))).toBe(false);
        await choose('Video'); await choose('Image');
        expect(picker().references).toEqual([file]); expect(model()).toBe(`${t('create.model')}: Picture Pro`);
    });
    test('the files come back in their order when the video model took some of them', async () => {
        serve([withPhoto, pro, { ...clip, capabilities: withPhoto.capabilities && { ...withPhoto.capabilities, media: { image: { required: false, maxFiles: 1 } } } }]);
        await start([file, second]);
        await choose('Video'); expect(picker().references).toEqual([file]);
        await choose('Image'); expect(picker().references).toEqual([file, second]);
    });
    test('a picture the person took out on Video stays out', async () => {
        serve([withPhoto, pro, { ...clip, capabilities: withPhoto.capabilities }]);
        await start();
        await choose('Video'); expect(picker().references).toEqual([file]);
        // The tile itself shows that a picture is in it: another icon and another line, the same words.
        const look = () => ({ line: RN.StyleSheet.flatten(tile().props.style).borderColor, icon: tile().queryAll(n => String(n.props.testID).startsWith('icon:'))[0].props.testID });
        const photo = () => tile().queryAll(n => n.props.testID === 'source-tile-thumb' && n.props.source?.uri === 'file:///photo.jpg');
        expect(photo()).toHaveLength(1);
        await act(async () => photo()[0].props.onLoad());
        const full = look(); expect(full.icon).toBe('icon:check');
        await attach([]);
        expect(photo()).toHaveLength(0);
        expect(look().icon).toBe('icon:paperclip'); expect(look().line).not.toBe(full.line);
        await choose('Image'); expect(picker().references).toEqual([]); expect(tile().props.accessibilityState).toEqual({ selected: false });
    });
    test('newer words from a page on top do not lose the picture that waits for Image', async () => {
        await start(); await choose('Video');
        await openPage('clip'); await type('A blue kite', 'page'); await closePage();
        expect(words()).toBe('A blue kite');
        await choose('Image'); expect(picker().references).toEqual([file]); expect(words()).toBe('A blue kite');
    });
    test('another account gets neither the picture nor the model', async () => {
        await start(); await choose('Video');
        await act(async () => { resetCacheUser(); await signIn('third-owner'); }); await settle();
        jest.mocked(SourcePicker).mockClear();
        await choose('Video'); await choose('Image');
        expect(model()).toBe(`${t('create.model')}: Picture`); expect(picker().references).toEqual([]);
    });
});

describe('with a file in the tab', () => {
    const file = { slot: 'image' as const, origin: 'upload' as const, key: 'uploads/owner/photo.jpg' };
    const picker = () => jest.mocked(SourcePicker).mock.calls.at(-1)![0];
    const stored = async () => (await appCache.read<{ prompt: string; modelId: string }>(POLICIES.createDraft, `owner-${account}`))?.value;
    beforeEach(() => {
        const models = [withPhoto, picture2, clip];
        jest.mocked(SourcePicker).mockClear();
        jest.mocked(fetchCatalog).mockResolvedValue(models);
        jest.mocked(fetchCatalogCached).mockImplementation(async (onData?: any) => { const meta = { fromCache: false, stale: false, savedAt: Date.now(), ageMs: 0 }; onData?.(models, meta); return { value: models, meta }; });
    });
    const fill = async (text: string) => { await draw(); await front('tab'); await type(text); await act(async () => { picker().onReferences!([file]); }); };

    test('1: newer words from a page on top are taken over and the file stays', async () => {
        await fill('My first words');
        await openPage('picture-2'); await type('Newer words from the page', 'page');
        await closePage();
        expect(words()).toBe('Newer words from the page');
        expect(picker().references).toEqual([file]); expect(model()).toBe(`${t('create.model')}: Picture`);
        // The next letter builds on the newer words, so the saved copy never goes back to the old ones.
        await type('Newer words from the page!'); await settle(800);
        expect(await stored()).toMatchObject({ prompt: 'Newer words from the page!', modelId: 'picture' });
    });
    test('words sent here while a file is still uploading wait for it, and the form says so', async () => {
        const said = () => all().some(n => n.children.includes(t('features.waitforeveryuploadtofinish')));
        await fill('My first words');
        await act(async () => { picker().onBusy!(true); });
        await front('song'); await act(async () => requestCreateType('image', 'A slow waltz')); await front('tab');
        expect(words()).toBe('My first words'); expect(said()).toBe(true);
        await act(async () => { picker().onBusy!(false); }); await settle();
        expect(words()).toBe('A slow waltz'); expect(said()).toBe(false); expect(picker().references).toEqual([file]);
    });
    test('words typed here while the sent ones wait are newer, and the type still opens', async () => {
        await fill('My first words');
        await act(async () => { picker().onBusy!(true); });
        await front('song'); await act(async () => requestCreateType('video', 'A slow waltz')); await front('tab');
        await type('Typed after coming back');
        await act(async () => { picker().onBusy!(false); }); await settle();
        expect(model()).toBe(`${t('create.model')}: Clip`); expect(words()).toBe('Typed after coming back');
    });
    test('words that wait for an upload never reach another account', async () => {
        await fill('My first words');
        await act(async () => { picker().onBusy!(true); });
        await front('song'); await act(async () => requestCreateType('image', 'A slow waltz')); await front('tab');
        await act(async () => { await signIn(`owner-${++account}`); });
        await act(async () => { picker().onBusy!(false); }); await settle();
        expect(words()).not.toBe('A slow waltz');
    });
    test('a page that was only looked at changes neither the words nor the file', async () => {
        await fill('My first words');
        await openPage('picture-2'); await closePage();
        expect(words()).toBe('My first words'); expect(picker().references).toEqual([file]);
    });
    test('words typed in the tab while the page is still saving are the newest', async () => {
        await fill('My first words');
        await openPage('picture-2'); await type('Words from the page', 'page');
        const write = appCache.write;
        let release = () => {};
        const gate = new Promise<void>(resolve => { release = resolve; });
        jest.spyOn(appCache, 'write').mockImplementationOnce(async (policy, value, user) => { await gate; return write.call(appCache, policy, value, user); });
        await closePage();
        await type('Typed after coming back');
        await act(async () => release()); await settle(800);
        expect(words()).toBe('Typed after coming back'); expect((await stored())?.prompt).toBe('Typed after coming back');
    });
});

test('1: a page for the same model opens with the words from the tab', async () => {
    await draw(); await front('tab');
    await type('A red kite');
    await openPage('picture');
    expect(words('page')).toBe('A red kite');
});

test('1: the newest words also win when the older save is slow', async () => {
    const write = appCache.write;
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    let held = false;
    jest.spyOn(appCache, 'write').mockImplementation(async (policy, value, user) => {
        if (policy === POLICIES.createDraft && !held) { held = true; await gate; }
        return write.call(appCache, policy, value, user);
    });
    await draw(); await front('tab');
    await type('Older words');
    await openPage('picture-2');
    await type('Newer words', 'page');
    await act(async () => release());
    await closePage(); await settle(100);
    expect(words()).toBe('Newer words');
});

test('a page that was only looked at does not take the words away', async () => {
    await draw(); await front('tab');
    await type('Keep me');
    await openPage('picture-2');
    await closePage();
    expect(words()).toBe('Keep me');
    expect(model()).toBe(`${t('create.model')}: Picture`);
});

test('2: another account starts empty, on its own type', async () => {
    await draw(); await front('tab');
    await choose('Video');
    await type('Private words');
    expect(selected()).toBe('Video');
    await act(async () => { resetCacheUser(); await signIn('second-owner'); });
    await settle();
    expect(words()).toBe('');
    expect(selected()).toBe('Image');
    expect(all().some(n => n.children.includes('Private words') || n.props.value === 'Private words')).toBe(false);
});

test('3: Image to Video and back keeps the words and stays in the tab', async () => {
    await draw(); await front('tab');
    await type('A red kite');
    await choose('Video');
    expect(model()).toBe(`${t('create.model')}: Clip`);
    expect(words()).toBe('A red kite');
    await expect(readCreateType()).resolves.toBe('video');
    await choose('Image');
    expect(model()).toBe(`${t('create.model')}: Picture`);
    expect(words()).toBe('A red kite');
    expect(mockPush).not.toHaveBeenCalled();
});

test('4: leaving the tab during a request and coming back sends nothing again and shows its one result', async () => {
    const sent: any[] = [];
    let answer = (_value: unknown) => {};
    mockRequest.mockImplementation(async (path: string, options: any) => {
        if (!path.includes('/generations')) throw new Error('not in this test');
        sent.push(options);
        return new Promise(resolve => { answer = resolve; });
    });
    await draw(); await front('tab');
    await type('A red kite');
    await press(priceButton());
    expect(sent).toHaveLength(1);
    await front('home'); await front('tab');
    await act(async () => answer({ job_id: 'job-1', balance_after: 995 }));
    await settle();
    expect(sent).toHaveLength(1);
    expect(all().filter(n => n.props.testID === 'result').map(n => n.props.accessibilityValue.text)).toEqual(['job-1']);
});

test('5: behind Home nothing is asked; the first visit asks for the AI agreement once', async () => {
    mockAgreed = false;
    await draw();
    expect(mockEnsure).not.toHaveBeenCalled();
    await front('tab');
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    await front('home'); await front('tab');
    await choose('Video');
    expect(mockEnsure).toHaveBeenCalledTimes(1);
});

test('6: when the model list cannot load, the reason, Retry and the other ways to start are there', async () => {
    jest.mocked(fetchCatalogCached).mockRejectedValue(new Error('offline'));
    await draw(); await front('tab');
    expect(all().some(n => n.children.includes(t('create.loadError')))).toBe(true);
    expect(control(t('recovery.retry'))).toBeDefined();
    for (const [label, href] of [[t('label.Templates'), '/create/presets'], [t('beat.title'), '/beats'], [t('musicLicensed.entry'), '/music/licensed']]) {
        await press(control(label));
        expect(mockPush).toHaveBeenLastCalledWith(href);
    }
    for (const [label, href] of [[t('create.goal.song'), '/music/create'], [t('create.goal.musicVideo'), '/music/videos/new']]) {
        await choose(label);
        expect(mockPush).toHaveBeenLastCalledWith(href);
    }
});

test('7: a draft on a model that left goes back to a working one, with one way out and no loop', async () => {
    // The saved list still has the model; the live one does not.
    jest.mocked(fetchCatalog).mockResolvedValue([picture2, clip]);
    await draw(); await front('tab');
    expect(all().some(n => n.children.includes(t('form.modelGone')))).toBe(true);
    await press(control(t('form.modelGoneChoose')));
    expect(model()).toBe(`${t('create.model')}: Picture Two`);
    expect(all().some(n => n.children.includes(t('form.modelGone')))).toBe(false);
});
