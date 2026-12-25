import { readVideoDraft } from '../../src/lib/music/video/drafts';
import { act, type ReactElement } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import MusicVideos from '../../src/app/(app)/music/videos/index';
import NewMusicVideo from '../../src/app/(app)/music/videos/new';
import MusicVideoScreen from '../../src/app/(app)/music/videos/[id]';
import { LibraryItem } from '../../src/components/LibraryItem';
import { ApiError } from '../../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../../src/lib/appCache';
import { resetVideosState } from '../../src/lib/music/video/videosState';
import { SONG_PROMPT_MAX } from '../../src/lib/music/createHandoff';
import { MUSIC_VIDEO_MODELS, buildProductionLook } from '../../src/lib/music/video/shared';
import { english } from '../../src/lib/i18n/binding';
import { MUSIC_VIDEO_TEMPLATES } from '../../../../app/veyrnox/_lib/music/video/templates.mjs';
import { buildStoryboard as webStoryboard } from '../../../../app/veyrnox/_lib/music/video/storyboard.mjs';
import { takeRequestedCreateType } from '../../src/lib/createType';
import { CREATE_LOOK } from '../../src/components/create/createLook';
import { paletteForScheme } from '../../src/theme';
import { plural, t } from '../../src/lib/i18n';
import { credits, number, plainT, shotName } from '../../src/lib/music/video/text';
import { listenForOffer } from '../../src/lib/paywallPrompt';
import { ID, accepted, joinRefunded, quote as fixedQuote, shot, video } from '../fixtures/musicVideo';

const mockRequest = jest.fn(), mockPush = jest.fn(), mockReplace = jest.fn(), mockDismissTo = jest.fn();
const mockApi = { request: mockRequest, getBalance: async () => ({ balance: 321, free_credits: 0, free_expires_at: null }) };
let mockParams: Record<string, string> = {};
const mockKeychain = new Map<string, string>();
jest.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: ({ children }: any) => children, useRouter: () => ({ push: mockPush, replace: mockReplace, dismissTo: mockDismissTo }),
    useLocalSearchParams: () => mockParams, useFocusEffect: (cb: () => void) => require('react').useEffect(() => { mockFocus.add(cb); const stop = cb() as any; mockBlur.set(cb, stop); return () => { mockFocus.delete(cb); stop?.(); }; }, [cb]) }));
const mockFocus = new Set<() => void>(), mockBlur = new Map<() => void, (() => void) | undefined>();
// Another screen comes to the front: every focus effect ends, and the screen stays mounted.
const leave = () => { for (const cb of mockFocus) { mockBlur.get(cb)?.(); mockBlur.delete(cb); } };
jest.mock('expo-secure-store', () => ({ getItem: (k: string) => mockKeychain.get(k) ?? null, setItem: (k: string, v: string) => { mockKeychain.set(k, v); }, getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined }));
let mockMounts = 0;
let mockKeys = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `00000000-0000-4000-8000-${String(++mockKeys).padStart(12, '0')}` }));
const mockPick = jest.fn(), mockDiscard = jest.fn();
jest.mock('../../src/lib/chatPhotos', () => ({ pickPhotos: (...args: unknown[]) => mockPick(...args) }));
jest.mock('../../src/lib/cacheFiles', () => ({ discardCacheCopy: (uri?: string | null) => { if (uri) mockDiscard(uri); } }));
jest.mock('expo-image', () => ({ Image: (p: any) => p.accessibilityLabel ? require('react').createElement(require('react-native').View, { accessibilityLabel: p.accessibilityLabel }) : null }));
jest.mock('../../src/components/music/MusicPlayer', () => ({ MusicPlayer: (p: any) => { require('react').useEffect(() => { mockMounts++; }, []); return require('react').createElement(require('react-native').View, { testID: 'player', accessibilityLabel: p.name, ...p }); } }));
jest.mock('../../src/components/InlineMedia', () => ({ InlineMedia: (p: any) => require('react').createElement(require('react-native').View, { testID: 'clip', accessibilityLabel: p.label }) }));
jest.mock('../../src/components/library/LibraryMedia', () => ({ LibraryMedia: () => null }));
jest.mock('../../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('../../src/lib/editsUsing', () => ({ editsUsing: async () => 0, deleteConfirmMessage: () => 'x' }));
jest.mock('../../src/lib/output', () => ({ saveOutput: jest.fn(), shareOutput: jest.fn() }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.TextInput];

let root: Root, n = 0, flag: 'on' | 'off' | 'down' = 'on';
let route: (path: string, init?: any) => unknown = () => { throw new ApiError(404, 'not_found'); };
const SONG = { id: ID(4), title: 'Salt', version_id: ID(5), audio_url: `/api/v1/jobs/${ID(6)}/asset`, job_id: ID(6) };
const flush = async () => { for (let i = 0; i < 15; i++) await act(async () => { await Promise.resolve(); }); };
const render = async (element: ReactElement) => { await act(async () => root.render(element)); await flush(); await act(async () => { await new Promise(r => setTimeout(r, 5)); }); await flush(); };
const nodes = (test: (p: any) => boolean) => root.container.queryAll(node => test(node.props));
const text = () => root.container.queryAll(node => node.children.some(c => typeof c === 'string')).flatMap(node => node.children.filter((c): c is string => typeof c === 'string')).join('\n');
const button = (label: string) => nodes(p => p.accessibilityRole === 'button' && p.accessibilityLabel === label)[0];
const click = async (label: string) => { await act(async () => button(label).props.onClick({ nativeEvent: {} })); await flush(); };
const fields = () => nodes(p => typeof p.onChangeText === 'function');
const posts = (name: string) => mockRequest.mock.calls.filter(([path]) => path === `/api/v1/music/videos/${name}`);
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks(); mockKeychain.clear(); mockParams = {}; flag = 'on'; resetCacheUser(); resetVideosState(); await bindCacheUser(`screens-${++n}`);
    mockRequest.mockImplementation(async (path: string, init?: any) => {
        if (path === '/api/v1/music/videos/song') throw flag === 'on' ? new ApiError(400, 'invalid_request') : flag === 'off' ? new ApiError(404, 'music_video_unavailable') : new ApiError(0, 'network');
        const answer = await route(path, init);
        if (answer !== undefined) return answer;
        throw new ApiError(404, 'not_found');
    });
    root = createRoot();
});
afterEach(async () => { await act(async () => { root.unmount(); resetCacheUser(); }); jest.restoreAllMocks(); });
// A name for every control: nothing that can be pressed or typed in is anonymous.
const unnamed = () => nodes(p => ['button', 'checkbox', 'radio', 'adjustable', 'switch', 'link'].includes(p.accessibilityRole) || typeof p.onChangeText === 'function').filter(node => !node.props.accessibilityLabel?.trim());

describe('the list', () => {
    test('shows each video with its song, state and facts, and pages', async () => {
        route = path => path.includes('before=') ? { videos: [video({ id: ID(7), song_title: null })], next_before: null } : { videos: [video(), joinRefunded()].map((v, i) => ({ ...v, id: ID(i + 1) })), next_before: ID(2) };
        await render(<MusicVideos />);
        expect(text()).toContain(t('app.music.video.progress.shots', { done: 1, total: 2 }));
        expect(text()).toContain(t('app.music.video.phase.failed'));
        expect(unnamed()).toEqual([]);
        await click(t('app.music.video.home.older'));
        expect(nodes(p => p.accessibilityRole === 'button' && /Salt|2026/.test(p.accessibilityLabel ?? ''))).toHaveLength(3);
    });
    test('with the feature off it still lists paid videos and offers no way to make one', async () => {
        flag = 'off'; route = () => ({ videos: [video()], next_before: null });
        await render(<MusicVideos />);
        expect(text()).toContain('Salt');
        expect(text()).toContain(t('musicVideo.off'));
        expect(button(t('music.video.home.create'))).toBeUndefined();
    });
    test('while the switch is not known no way to make one is offered', async () => {
        flag = 'down'; route = () => ({ videos: [], next_before: null });
        await render(<MusicVideos />);
        expect(button(t('music.video.home.create'))).toBeUndefined();
        expect(text()).toContain(t('app.music.video.home.emptyTitle'));
    });
    test('a failed read says so and can be tried again', async () => {
        route = () => { throw new ApiError(0, 'network'); };
        await render(<MusicVideos />);
        expect(text()).toContain(t('app.music.video.err.network_error'));
        route = () => ({ videos: [video()], next_before: null });
        await click(t('app.music.video.retry'));
        expect(text()).toContain('Salt');
    });
});

const songRoute = (more: (path: string, init?: any) => unknown = () => undefined) => (path: string, init?: any) => {
    if (path.startsWith('/api/v1/music/songs')) return { songs: [SONG] };
    if (path.startsWith('/api/v1/music/videos/song?')) return { duration_ms: 60_000, lyrics: 'one\ntwo\nthree\nfour' };
    return more(path, init);
};
// One-screen form: each setting opens from a chip labelled "<Setting>: <value>", on the page or, for the song and the storyboard, in a panel.
const SHEET = { song: t('beat.view.song'), model: t('app.music.video.model.label'), part: t('app.music.video.part.length'), shape: t('app.music.video.part.shape'), quality: t('app.music.video.output.quality'),
    look: t('app.music.video.step.look'), shots: t('app.music.video.step.storyboard'), more: t('create.composer.more') };
const chip = (setting: string) => nodes(p => p.accessibilityRole === 'button' && ((l: string) => l === setting || l.startsWith(`${setting}: `))(String(p.accessibilityLabel ?? '')))[0];
// A second press on a chip closes its list, so one that is already open is left alone.
const openSheet = async (setting: string) => { if (chip(setting).props.accessibilityState?.expanded) return; await act(async () => chip(setting).props.onClick({ nativeEvent: {} })); await flush(); await act(async () => { await new Promise(r => setTimeout(r, 5)); }); await flush(); };
const inScroll = (node: { type: unknown; parent: unknown } | null) => { for (let x = node; x; x = x.parent as typeof x) if (/ScrollView/.test(String(x.type))) return true; return false; };
// The pinned footer button carries the server's total once a fresh quote is in.
const quote = (over?: Parameters<typeof fixedQuote>[0]) => fixedQuote({ expires_at: new Date(Date.now() + 60000).toISOString(), ...over });
const waitForQuote = async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1250)); });
    await flush();
};
const MAKE = `${t('music.video.receipt.create')} · ${credits(41)}`;
// The newest ready song is chosen on arrival: the Song chip names it, and its sheet shows Change, not the picker.
const chooseSong = async () => {
    expect(chip(SHEET.song).props.accessibilityLabel).toBe(`${SHEET.song}: Salt`);
    await openSheet(SHEET.song);
    expect(button(`Salt, ${t('app.music.video.song.use')}`)).toBeUndefined();
    expect(button(t('app.music.video.song.change'))).toBeDefined();
    expect(nodes(p => p.testID === 'player')[0].props.input).toMatchObject({ songId: ID(4), jobId: ID(6) });
};
// resolution is sent from S5 on: the quote is for the 720p or 1080p the person chose (never a price).
const QUOTE_KEYS = ['aspect', 'length_seconds', 'look', 'resolution', 'shots', 'start_ms', 'version_id'];
const fill = async () => { await chooseSong(); await openSheet(SHEET.look); await click(t('app.music.video.look.neon.name')); };
describe('making one', () => {
    test('A1: a style, a template or a mode never clears the typed prompt, the character or an edited shot', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        await chooseSong();
        const typed = async (testID: string, value: string) => { await act(async () => fields().filter(x => x.props.testID === testID)[0].props.onChangeText(value)); await flush(); };
        const valueOf = (testID: string) => fields().filter(x => x.props.testID === testID).map(x => x.props.value);
        await openSheet(SHEET.look);
        await typed('video-look', 'My own words'); await typed('video-character', 'A singer in a red coat');
        await click(t('app.music.video.look.noir.name'));
        expect(valueOf('video-look').every(v => v === 'My own words')).toBe(true);
        expect(valueOf('video-character')).toEqual(['A singer in a red coat']);
        await openSheet(SHEET.shots);
        await typed('video-shot-1', 'mine');
        await openSheet(SHEET.more);
        await click(t('app.music.video.template.night-drive.name'));
        await openSheet(SHEET.look);
        expect(valueOf('video-look').every(v => v === 'My own words')).toBe(true);
        expect(valueOf('video-character')).toEqual(['A singer in a red coat']);
        await openSheet(SHEET.shots);
        expect(valueOf('video-shot-1')).toEqual(['mine']);
    });
    test('rapid typing and pasting shows the limit beside the main input', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        const input = fields().find(f => f.props.testID === 'video-look')!;
        await act(async () => input.props.onFocus({ nativeEvent: {} }));
        const max = MUSIC_VIDEO_MODELS[0].promptMax;
        for (let i = max - 40; i < max; i++) await act(async () => input.props.onChangeText('a'.repeat(i)));
        expect(nodes(p => p.testID === 'video-limit')).toHaveLength(0);
        await act(async () => input.props.onChangeText('a'.repeat(max)));
        expect(nodes(p => p.testID === 'video-limit')[0].props.children).toBe(t('app.music.video.limit.reached', { max: number(max) }));
        expect(inScroll(nodes(p => p.testID === 'video-limit')[0])).toBe(false);
        await act(async () => input.props.onChangeText('a'.repeat(max + 20)));
        expect(nodes(p => p.testID === 'video-limit')[0].props.children).toBe(t('app.music.video.limit.shortened', { max: number(max) }));
    }, 30000);
    test('a prompt over the old 280 is kept whole and priced', async () => {
        route = songRoute(path => path.endsWith('/quote') ? quote() : undefined);
        await render(<NewMusicVideo />);
        const long = 'a'.repeat(400);
        await act(async () => fields().find(f => f.props.testID === 'video-look')!.props.onChangeText(long));
        await waitForQuote();
        const { shots } = JSON.parse(posts('quote')[0][1].body);
        for (const shot of shots) expect(shot.endsWith(long)).toBe(true);
    });
    test('a prompt that fits the box but not a shot says by how much, keeps the words, and asks no price', async () => {
        route = songRoute(path => path.endsWith('/quote') ? quote() : undefined);
        await render(<NewMusicVideo />);
        const long = 'a'.repeat(1000);
        await act(async () => fields().find(f => f.props.testID === 'video-look')!.props.onChangeText(long));
        await waitForQuote();
        expect(fields().find(f => f.props.testID === 'video-look')!.props.value).toBe(long);
        expect(text()).toContain(t('app.music.video.problem.shotOver', { n: '1', over: '@', max: '800' }).split('@')[0]);
        expect(posts('quote')).toHaveLength(0);
    });
    test('typing a shot shrinks the prompt above the storyboard to one line, until the keyboard goes', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        await chooseSong();
        await act(async () => fields().find(x => x.props.testID === 'video-look')!.props.onChangeText('Rain on the bridge'));
        await openSheet(SHEET.shots);
        const field = fields().find(x => x.props.testID === 'video-shot-1')!;
        await act(async () => field.props.onFocus({ nativeEvent: {} }));
        const compact = () => nodes(p => p.testID === 'video-compact-prompt');
        expect(compact()).toHaveLength(0);
        await act(async () => RN.DeviceEventEmitter.emit('keyboardDidShow', { endCoordinates: { screenY: 407 } }));
        expect(compact()[0].props.numberOfLines).toBe(1);
        expect(compact()[0].children).toEqual(['Rain on the bridge']);
        await act(async () => RN.DeviceEventEmitter.emit('keyboardDidHide', {}));
        expect(compact()).toHaveLength(0);
    });
    test('A7: a panel that covers the form shows the prompt above it, as the same text as the box', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        await chooseSong();
        await act(async () => fields().filter(x => x.props.testID === 'video-look')[0].props.onChangeText('Rain on the bridge')); await flush();
        for (const setting of [SHEET.song, SHEET.shots]) {
            await openSheet(setting);
            const pinned = nodes(p => p.testID === 'video-prompt-pinned');
            expect({ setting, count: pinned.length }).toEqual({ setting, count: 1 });
            expect(nodes(p => p.testID === 'video-prompt-scroll').length).toBeGreaterThan(0);
            const body = pinned[0].queryAll(n => typeof n.props.onTextLayout === 'function')[0];
            await act(async () => body.props.onTextLayout({ nativeEvent: { lines: [ {}, {}, { y: 64, height: 32 }, { y: 96, height: 32 } ] } }));
            expect(RN.StyleSheet.flatten(nodes(p => p.testID === 'video-prompt-scroll')[0].props.style).maxHeight).toBe(96);
            expect(String(pinned[0].props.accessibilityLabel)).toContain('Rain on the bridge');
        }
    });
    test('every other setting opens on the page, one at a time, with the prompt still in view', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        await act(async () => fields().filter(x => x.props.testID === 'video-look')[0].props.onChangeText('Rain on the bridge')); await flush();
        for (const setting of [SHEET.shape, SHEET.quality, SHEET.model, SHEET.part, SHEET.look, SHEET.more]) {
            expect(chip(setting).props.accessibilityState.expanded).toBe(false);
            await openSheet(setting);
            expect({ setting, open: nodes(p => p.testID === 'option-list').length }).toEqual({ setting, open: 1 });
            expect(chip(setting).props.accessibilityState.expanded).toBe(true);
            expect(nodes(p => p.testID === 'video-prompt-pinned')).toHaveLength(0);
            expect(fields().filter(x => x.props.testID === 'video-look').map(x => x.props.value)).toEqual(['Rain on the bridge']);
        }
        await openSheet(SHEET.shots);
        expect(nodes(p => p.testID === 'option-list')).toHaveLength(0);
    });
    test('S4: shape and quality chosen before a song are kept when the song is picked, and the price asks for them', async () => {
        const radio = async (label: string) => { const node = nodes(p => p.accessibilityRole === 'radio' && p.accessibilityLabel === label)[0]; await act(async () => node.props.onClick({ nativeEvent: {} })); await flush(); };
        route = songRoute(path => path.endsWith('/quote') ? quote() : undefined);
        await render(<NewMusicVideo />);
        await openSheet(SHEET.shape);
        await radio(t('app.music.video.part.landscape'));
        expect(nodes(p => p.testID === 'option-list')).toHaveLength(0);
        expect(chip(SHEET.shape).props.accessibilityLabel).toBe(`${SHEET.shape}: 16:9`);
        await openSheet(SHEET.quality);
        await radio('1080p');
        await chooseSong();
        await fill();
        await waitForQuote();
        const body = JSON.parse(posts('quote')[0][1].body);
        expect(nodes(p => p.testID === 'video-receipt-settings')[0].props.children.join('')).toContain(t('app.music.video.quality.enlarged'));
        expect(body).toMatchObject({ aspect: '16:9', resolution: '1080p' });
    });
    test('the empty look box shows an example look, so the user knows what to write', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        const look = fields().find(f => f.props.testID === 'video-look');
        expect(look?.props.placeholder).toBe(t('app.music.video.look.cinematic.text'));
    });
    test('song, look, storyboard, receipt, one press; the look is not in the shots and the amounts are the server’s', async () => {
        route = songRoute((path) => path.endsWith('/quote') ? quote() : path.endsWith('/submit') ? accepted : undefined);
        await render(<NewMusicVideo />);
        expect(unnamed()).toEqual([]);
        await fill();
        expect(unnamed()).toEqual([]);
        await waitForQuote();
        const body = JSON.parse(posts('quote')[0][1].body);
        expect(body).toMatchObject({ version_id: ID(5), start_ms: 0, length_seconds: 15, aspect: '9:16', look: buildProductionLook({ mode: 'story', style: english('app.music.video.look.neon.text') }) });
        // Exactly these keys: never a price, never cuts or captions (m3b-1 T2, Security Architect C1; AC3).
        expect(Object.keys(body).sort()).toEqual(QUOTE_KEYS);
        expect(body.shots).toHaveLength(2);
        for (const prompt of body.shots) expect(prompt).not.toContain(body.look);
        expect(text()).toContain('41 Credits');
        // The receipt card is not on the form: its total is the label of the pinned footer button.
        expect(inScroll(button(MAKE))).toBe(false);
        expect(nodes(p => p.testID === 'video-receipt')).toHaveLength(0);
        expect(nodes(p => p.accessibilityLabel === `${t('app.music.video.receipt.total')}, 41 Credits`)).toHaveLength(0);
        await click(MAKE);
        expect(posts('submit')).toHaveLength(1);
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/music/videos/[id]', params: { id: ID(3) } });
    });
    const slide = async (id: string, name: string) => { const node = nodes(p => p.testID === id)[0]; await act(async () => node.props.onAccessibilityAction({ nativeEvent: { actionName: name } })); await flush(); };
    const radio = async (label: string) => { const node = nodes(p => p.accessibilityRole === 'radio' && p.accessibilityLabel === label)[0]; await act(async () => node.props.onClick({ nativeEvent: {} })); await flush(); };
    test.each<[string, () => Promise<void>]>([
        ['the look', () => click(t('app.music.video.look.noir.name'))],
        ['the start', async () => { await openSheet(SHEET.part); await slide('video-start', 'increment'); }],
        ['the length', async () => { await openSheet(SHEET.part); await slide('video-length', 'increment'); }],
        ['the shape', async () => { await openSheet(SHEET.shape); await radio(t('app.music.video.part.landscape')); }],
        ['a shot', async () => { await openSheet(SHEET.shots); const f = fields().filter(x => x.props.testID === 'video-shot-2')[0]; await act(async () => f.props.onChangeText('mine')); await flush(); }],
        ['the song', async () => { await openSheet(SHEET.song); await click(t('app.music.video.song.change')); }],
        ['the template', async () => { await openSheet(SHEET.more); await click(t('app.music.video.template.night-drive.name')); }],
    ])('changing %s drops the price', async (_name, change) => {
        route = songRoute(path => path.endsWith('/quote') ? quote() : undefined);
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote();
        expect(button(MAKE)).toBeDefined();
        await change();
        expect(button(MAKE)).toBeUndefined();
        expect(button(t(_name === 'the song' ? 'create.oneScreen.chooseSong' : 'editorAi.quoting'))).toBeDefined();
    });
    test('the part moves by its buttons, and only by a sideways drag', async () => {
        const create = jest.spyOn(RN.PanResponder, 'create');
        route = songRoute();
        await render(<NewMusicVideo />);
        await chooseSong();
        const config = create.mock.calls.map(([c]) => c).filter(c => c.onMoveShouldSetPanResponder)[0];
        const ask = (dx: number, dy: number) => config.onMoveShouldSetPanResponder!({} as never, { dx, dy } as never);
        expect([ask(0, 0), ask(2, 1), ask(3, 80), ask(30, 40), ask(40, 5)]).toEqual([false, false, false, false, true]);
        expect(config.onStartShouldSetPanResponder).toBeUndefined();
        await click(t('musicVideo.more', { name: t('app.music.video.part.length') }));
        expect(text()).toContain(t('app.music.video.part.seconds', { count: 16 }));
        await click(t('musicVideo.less', { name: t('app.music.video.part.length') }));
        expect(text()).toContain(t('app.music.video.part.seconds', { count: 15 }));
        expect(unnamed()).toEqual([]);
    });
    test('a press that is accepted behind another screen does not navigate: it says so where it was made', async () => {
        let release: (v: unknown) => void = () => undefined;
        route = songRoute(path => path.endsWith('/quote') ? quote({ quote_id: ID('b') }) : path.endsWith('/submit') ? new Promise(r => { release = r; }) : undefined);
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote(); await click(MAKE);
        await act(async () => leave());
        await act(async () => release({ ...accepted, request_id: ID('c') })); await flush();
        expect(mockReplace).not.toHaveBeenCalled();
        expect(nodes(p => p.testID === 'video-notice')).not.toHaveLength(0);
        expect(button(MAKE)).toBeUndefined();
    });
    test('the keychain locks while a press is out: it stays pending, nothing is said to be not bought, and no new price can be asked for', async () => {
        let fail: (e: unknown) => void = () => undefined;
        route = songRoute(path => path.endsWith('/quote') ? quote({ quote_id: ID('f') }) : path.endsWith('/submit') ? new Promise((_, r) => { fail = r; }) : undefined);
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote(); await click(MAKE);
        const get = jest.spyOn(mockKeychain, 'get').mockImplementation(() => { throw new Error('locked'); });
        const set = jest.spyOn(mockKeychain, 'set').mockImplementation(() => { throw new Error('locked'); });
        await act(async () => fail(new ApiError(0, 'network'))); await flush();
        expect(text()).not.toContain(t('app.music.video.pending.notBought'));
        await openSheet(SHEET.shots);
        const shot2 = () => fields().filter(x => x.props.testID === 'video-shot-2')[0];
        await act(async () => shot2().props.onChangeText('changed')); await flush();
        expect(button(t('chat.make.button')).props.accessibilityState.disabled).toBe(true);
        get.mockRestore(); set.mockRestore();
        expect(posts('submit')).toHaveLength(1);
    });
    test('a keychain that was never readable offers nothing to buy', async () => {
        const get = jest.spyOn(mockKeychain, 'get').mockImplementation(() => { throw new Error('locked'); });
        await bindCacheUser(`screens-cold-${n}`);
        mockRequest.mockClear();
        route = songRoute(path => path.endsWith('/quote') ? quote() : undefined);
        await render(<NewMusicVideo />);
        await fill();
        // The mirror of this process has no read of this account's slot.
        expect(text()).toContain(t('musicVideo.unreadable'));
        expect(button(t('chat.make.button')).props.accessibilityState.disabled).toBe(true);
        get.mockRestore();
    });
    test('a form that the phone cannot keep is not sent', async () => {
        const { userDocStorage } = require('../../src/lib/appCache');
        route = songRoute(path => path.endsWith('/quote') ? quote({ quote_id: ID('1a') }) : path.endsWith('/submit') ? accepted : undefined);
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote();
        const set = jest.spyOn(userDocStorage, 'set').mockRejectedValue(new Error('full'));
        await click(MAKE);
        expect(posts('submit')).toHaveLength(0);
        expect(text()).toContain(t('musicVideo.storageBlocked'));
        set.mockRestore();
    });
    test('failed submit keeps the pressed timestamp and resumes the recent older-song draft on reload', async () => {
        route = songRoute(path => { if (path.endsWith('/quote')) return quote(); if (path.endsWith('/submit')) throw new ApiError(422, 'text_refused'); return undefined; });
        await render(<NewMusicVideo />); await fill();
        await waitForQuote(); await click(MAKE);
        expect(posts('submit')).toHaveLength(1);
        const saved = readVideoDraft(`screens-${n}`)!;
        expect(saved.savedAt).toBeDefined(); expect(saved.pressed).toBeDefined();
        await act(async () => root.unmount()); root = createRoot();
        const previous = route;
        route = (path, init) => path === '/api/v1/music/songs?limit=50'
            ? { songs: [{ ...SONG, title: 'Newer song', version_id: ID('f'), created_at: new Date(Date.parse(saved.savedAt!) - 1000).toISOString() }] }
            : previous(path, init);
        await render(<NewMusicVideo />);
        expect(chip(SHEET.song).props.accessibilityLabel).toBe(`${SHEET.song}: Salt`);
        await openSheet(SHEET.song);
        expect(nodes(p => p.testID === 'player')[0].props.input).toMatchObject({ songId: ID(4), jobId: ID(6) });
        expect(readVideoDraft(`screens-${n}`)?.savedAt).toBe(saved.savedAt);
    });
    test('changing the part is another player', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        await chooseSong();
        const player = () => nodes(p => p.testID === 'player')[0];
        const before = mockMounts;
        await click(t('musicVideo.more', { name: t('app.music.video.part.length') }));
        expect(mockMounts).toBe(before + 1);
        expect(player().props.input.end).toBe(16);
    });
    test('two quick presses are one request', async () => {
        route = songRoute(path => path.endsWith('/quote') ? quote() : path.endsWith('/submit') ? new Promise(() => undefined) : undefined);
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote();
        const make = button(MAKE);
        await act(async () => { make.props.onClick({ nativeEvent: {} }); make.props.onClick({ nativeEvent: {} }); });
        await flush();
        expect(posts('submit')).toHaveLength(1);
    });
    test('a lost reply: no new price while it is unknown, then found in the list, with the key that was sent', async () => {
        let sent = '';
        route = songRoute((path, init) => {
            if (path.endsWith('/quote')) return quote();
            if (path.endsWith('/submit')) { sent = JSON.parse(init.body).idempotency_key; throw new ApiError(0, 'network'); }
            if (path.startsWith('/api/v1/music/videos?')) return { videos: [video({ id: ID(7), idempotency_key: sent })], next_before: null };
            return undefined;
        });
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote(); await click(MAKE);
        expect(nodes(p => p.testID === 'video-pending')).not.toHaveLength(0);
        expect(text()).not.toContain('Nothing was charged');
        expect(button(MAKE).props.accessibilityState.disabled).toBe(true);
        await click(t('app.music.video.pending.check'));
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/music/videos/[id]', params: { id: ID(7) } });
        expect(posts('submit')).toHaveLength(1);
    });
    test('a lost reply that is not in the list is sent again with the same body', async () => {
        let first = true;
        route = songRoute(path => {
            if (path.endsWith('/quote')) return quote({ quote_id: ID('e') });
            if (path.endsWith('/submit')) { if (first) { first = false; throw new ApiError(503, 'music_video_acceptance_unknown'); } return accepted; }
            if (path.startsWith('/api/v1/music/videos?')) return { videos: [], next_before: null };
            return undefined;
        });
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote(); await click(MAKE);
        await click(t('app.music.video.pending.check'));
        expect(text()).toContain(t('app.music.video.pending.missing'));
        await click(t('app.music.video.pending.retry'));
        expect(posts('submit')).toHaveLength(2);
        expect(posts('submit')[1][1].body).toBe(posts('submit')[0][1].body);
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/music/videos/[id]', params: { id: ID(3) } });
    });
    test('a press left by an earlier run of the app is offered before anything else', async () => {
        const owner = `screens-${n}`;
        mockKeychain.set(`veyrnox.musicVideo.press.v1.${owner}`, JSON.stringify({ [ID('d')]: JSON.stringify({ quoteId: ID('d'), expires: null, key: 'mvp-left-over-0001', at: 1, state: 'unknown' }) }));
        route = songRoute();
        await render(<NewMusicVideo />);
        expect(text()).toContain(t('app.music.video.pending.title'));
        await fill();
        expect(button(t('chat.make.button')).props.accessibilityState.disabled).toBe(true);
    });
    test.each([['shot', { field: 'shot', ordinal: 2 }], ['look', { field: 'look' }]])('refused text is marked at its own box: %s', async (_name, detail) => {
        route = songRoute(path => { if (path.endsWith('/quote')) throw new ApiError(422, 'text_refused', { error: 'text_refused', ...detail }); return undefined; });
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote(); await openSheet(SHEET.shots);
        if (detail.field === 'look') {
            await openSheet(SHEET.look);
            expect(nodes(p => p.testID === 'video-style-error')[0].props.children).toBe(t('app.music.video.problem.refusedLook'));
        } else {
            const marker = t('app.music.video.problem.refusedShot', { n: '2' });
            expect(fields().filter(f => f.props.accessibilityLabel.includes(marker)).map(f => f.props.testID)).toEqual(['video-shot-2']);
        }
    });
    test('a refused shot is named on the form, with a way to its box', async () => {
        route = songRoute(path => { if (path.endsWith('/quote')) throw new ApiError(422, 'text_refused', { error: 'text_refused', field: 'shot', ordinal: 2 }); return undefined; });
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote();
        expect(text()).toContain(t('app.music.video.problem.refusedShot', { n: '2' }));
        const go = nodes(p => p.testID === 'create-status')[0].queryAll(x => x.props.accessibilityRole === 'button' && x.props.accessibilityLabel === SHEET.shots)[0];
        await act(async () => go.props.onClick({ nativeEvent: {} })); await flush();
        expect(nodes(p => p.presentationStyle === 'pageSheet' && p.visible === true)).toHaveLength(1);
        expect(text()).toContain(shotName(2));
    });
    test('a refused look opens its choices on the page from the message, also when they are open already', async () => {
        route = songRoute(path => { if (path.endsWith('/quote')) throw new ApiError(422, 'text_refused', { error: 'text_refused', field: 'look' }); return undefined; });
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote();
        const go = async () => { await act(async () => nodes(p => p.testID === 'create-status')[0].queryAll(x => x.props.accessibilityRole === 'button' && x.props.accessibilityLabel === SHEET.look)[0].props.onClick({ nativeEvent: {} })); await flush(); };
        const open = () => nodes(p => p.testID === 'option-list').length;
        expect(open()).toBe(1);
        await go(); expect(open()).toBe(1);
        await act(async () => chip(SHEET.look).props.onClick({ nativeEvent: {} })); expect(open()).toBe(0);
        await go(); expect(open()).toBe(1);
        expect(nodes(p => p.testID === 'video-style-error')).toHaveLength(1);
    });
    // A refusal shows one message, the first of the status line, and names its place; "marked above" is never said.
    test.each([
        ['the look, no character', '', { field: 'look' }, t('app.music.video.problem.refusedLook'), 'video-look-refused', []],
        ['the look, with character direction', 'A singer in a red coat', { field: 'look' }, t('app.music.video.problem.refusedLook'), 'video-look-refused', []],
        ['a shot', '', { field: 'shot', ordinal: 2 }, t('app.music.video.problem.refusedShot', { n: '2' }), 'video-shot-refused', ['video-shot-2']],
        ['a field it did not name', '', { field: 'caption' }, t('app.music.video.problem.refused'), 'video-refused', []],
    ])('a refusal is one visible message and marks its box: %s', async (_name, character, detail, message, statusId, marked) => {
        route = songRoute(path => { if (path.endsWith('/quote')) throw new ApiError(422, 'text_refused', { error: 'text_refused', ...detail }); return undefined; });
        await render(<NewMusicVideo />);
        await chooseSong();
        await openSheet(SHEET.look);
        if (character) await act(async () => fields().filter(x => x.props.testID === 'video-character')[0].props.onChangeText(character));
        await flush();
        await click(t('app.music.video.look.neon.name'));
        await waitForQuote();
        const shown = nodes(p => p.testID === statusId);
        expect(shown).toHaveLength(1);
        expect(shown[0].props.children).toBe(message);
        expect(text()).not.toContain('marked above');
        expect(button(t('app.music.video.step.look')) !== undefined).toBe(detail.field === 'look');
        await openSheet(SHEET.shots);
        const markedNow = fields().filter(f => String(f.props.accessibilityLabel ?? '').includes(message)).map(f => f.props.testID);
        expect(markedNow).toEqual(marked);
    });
    test('not enough Credits offers Credits, and no press', async () => {
        route = songRoute(path => path.endsWith('/quote') ? quote({ affordable: false, balance: 3 }) : undefined);
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote();
        expect(button(MAKE)).toBeUndefined();
        expect(button(`${t('music.video.receipt.create')} · ${credits(41)}`)).toBeUndefined();
        expect(text()).toContain(plural('create.short', 38, { have: '3', need: '41' }));
        expect(button(t('app.music.video.receipt.again'))).toBeDefined();
        const offer = jest.fn();
        const stop = listenForOffer('credits', offer);
        try {
            await click(t('paywallOffer.createPrice', { credits: 41 }));
            expect(offer).toHaveBeenCalledWith('video');
            expect(posts('submit')).toHaveLength(0);
        } finally { stop(); }
    });
    test.each([['song_not_eligible', 404], ['song_too_large', 422], ['rate_limited', 429], ['song_read_unavailable', 503]])('a song the server refuses says why: %s', async (code, status) => {
        route = path => path.startsWith('/api/v1/music/songs') ? { songs: [SONG] } : (() => { throw new ApiError(status, code); })();
        await render(<NewMusicVideo />);
        await openSheet(SHEET.song); // nothing was preselected, so the picker shows in the Song sheet
        expect(button(`Salt, ${t('app.music.video.song.use')}`)).toBeDefined();
        await click(`Salt, ${t('app.music.video.song.use')}`);
        expect(text()).toContain(t(`app.music.video.err.${code}`));
        // Locked steps are now disabled chips (was: a locked step card with app.music.video.locked text).
        // Shape and quality can be chosen before a song, so they stay open (S4).
        for (const setting of [SHEET.part, SHEET.look, SHEET.shots]) expect(chip(setting).props.accessibilityState.disabled).toBe(true);
    });
    test('declining the AI question says so and charges nothing', async () => {
        route = songRoute(path => { if (path.endsWith('/quote')) throw new ApiError(400, 'consent_declined'); return undefined; });
        await render(<NewMusicVideo />);
        await fill(); await waitForQuote();
        expect(text()).toContain(t('aiConsent.youneedtoaccepttouseAI'));
    });
    // m3b-1 gap 6: the web's templates, imported, in the same order; a template sets the mode, the look and every shot
    // exactly as the web's chooseTemplate does. Its cut and caption choices are ignored on the phone (ADR-0381, AC3).
    test('the More sheet offers the web templates in the web order', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        await chooseSong(); await openSheet(SHEET.more);
        const names = MUSIC_VIDEO_TEMPLATES.map(tpl => t(`app.music.video.template.${tpl.id}.name`));
        const shown = nodes(p => p.accessibilityRole === 'button' && names.includes(p.accessibilityLabel)).map(node => node.props.accessibilityLabel);
        expect([...new Set(shown)]).toEqual(names);
        expect(button(names[0]).props.accessibilityHint).toBe(t(`app.music.video.template.${MUSIC_VIDEO_TEMPLATES[0].id}.blurb`));
        expect(unnamed()).toEqual([]);
    });
    test.each(MUSIC_VIDEO_TEMPLATES.map(tpl => [tpl.id, tpl] as const))('template %s sets mode, look and shots like the web, and sends no cuts or captions', async (id, tpl) => {
        route = songRoute(path => path.endsWith('/quote') ? quote() : undefined);
        await render(<NewMusicVideo />);
        await chooseSong();
        // An edited shot is kept when a template is chosen (A1): only the shots that were not typed take the template.
        await openSheet(SHEET.shots);
        await act(async () => fields().filter(x => x.props.testID === 'video-shot-1')[0].props.onChangeText('mine')); await flush();
        await openSheet(SHEET.more);
        await click(t(`app.music.video.template.${id}.name`));
        expect(button(t(`app.music.video.template.${id}.name`)).props.accessibilityState).toMatchObject({ selected: true });
        await waitForQuote();
        const body = JSON.parse(posts('quote')[0][1].body);
        expect(Object.keys(body).sort()).toEqual(QUOTE_KEYS);
        expect(body).not.toHaveProperty('cuts_ms'); expect(body).not.toHaveProperty('captions'); expect(body).not.toHaveProperty('caption_style');
        expect(body.look).toBe(buildProductionLook({ mode: tpl.mode, style: english(`app.music.video.template.${id}.look` as Parameters<typeof english>[0]) }));
        const templated = webStoryboard(plainT, { lyrics: 'one\ntwo\nthree\nfour', part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', durationMs: 60_000 }, mode: tpl.mode, templateId: id });
        expect(body.shots).toEqual(['mine', ...templated.slice(1)]);
        expect(readVideoDraft(`screens-${n}`)).toMatchObject({ templateId: id, mvMode: tpl.mode, lookId: null });
    });
    test('a manual look or mode change clears the selected template', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        await chooseSong(); await openSheet(SHEET.more);
        await click(t('app.music.video.template.night-drive.name'));
        expect(readVideoDraft(`screens-${n}`)).toMatchObject({ templateId: 'night-drive' });
        await openSheet(SHEET.look); await click(t('app.music.video.look.neon.name'));
        expect(readVideoDraft(`screens-${n}`)).toMatchObject({ templateId: null, lookId: 'neon' });
        await openSheet(SHEET.more); await click(t('app.music.video.template.night-drive.name'));
        await openSheet(SHEET.look); await click(t('app.music.video.mode.scenery'));
        expect(readVideoDraft(`screens-${n}`)).toMatchObject({ templateId: null, mvMode: 'scenery' });
    });
    test('opened from a song it starts with that song; with the feature off it shows no form', async () => {
        mockParams = { song: ID(4) };
        route = songRoute();
        const songs = route;
        route = (path, init) => path === `/api/v1/music/songs/${ID(4)}` ? (() => { throw new ApiError(404, 'not_found'); })() : songs(path, init);
        await render(<NewMusicVideo />);
        expect(text()).toContain(t('app.music.video.err.not_found'));
        await act(async () => root.unmount()); root = createRoot(); resetVideosState(); flag = 'off';
        await render(<NewMusicVideo />);
        expect(text()).toContain(t('musicVideo.off'));
        expect(fields()).toHaveLength(0);
    });
});

describe('the page has the website’s choices, names and order', () => {
    const roles = (role: string) => nodes(p => p.accessibilityRole === role && typeof p.onClick === 'function');
    const press = async (role: string, label: string) => { await act(async () => roles(role).find(n => n.props.accessibilityLabel === label)!.props.onClick({ nativeEvent: {} })); await flush(); };
    const TYPES = ['Image', 'Video', t('create.goal.musicVideo'), t('create.goal.song')];
    // The types are in a drop-down menu: its button names the current one and opens the list.
    const GOAL = t('app.create.goal.label');
    // In the one Create box (ADR-0406) the four types are buttons, all on screen at once.
    const BOX = process.env.EXPO_PUBLIC_ONE_CREATE_BOX === 'true';
    const row = () => nodes(p => p.testID === 'create-type-row')[0]?.queryAll(n => n.props.accessibilityRole === 'button') ?? [];
    const openTypes = async () => { if (!BOX) await press('button', GOAL); };
    const choose = async (label: string) => { await openTypes(); if (!BOX) { await press('menuitem', label); return; }
        await act(async () => row().find(n => n.props.accessibilityLabel === label)!.props.onClick({ nativeEvent: {} })); await flush(); };
    const typeNodes = () => BOX ? row() : roles('menuitem').slice(0, 4);
    const openFiles = async () => { if (BOX) await press('button', t('create.workspace.references')); };
    beforeEach(() => { takeRequestedCreateType(); mockPick.mockReset(); mockDiscard.mockClear(); });

    test.each(['on', 'off', 'down'] as const)('the four types are there while music video is %s, and Beats beside them', async state => {
        flag = state; route = songRoute();
        await render(<NewMusicVideo />);
        await openTypes(); expect(typeNodes().map(n => n.props.accessibilityLabel)).toEqual(TYPES);
        expect(typeNodes().filter(n => n.props.accessibilityState?.selected).map(n => n.props.accessibilityLabel)).toEqual([TYPES[2]]);
        await press(BOX ? 'button' : 'menuitem', t('beat.title')); expect(mockPush).toHaveBeenCalledWith('/beats');
    });
    test('another type takes the place of this page, so pages do not pile up', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        await choose(TYPES[3]); expect(mockReplace).toHaveBeenCalledWith(BOX ? { pathname: '/music/create', params: {} } : '/music/create');
        await choose(TYPES[0]); expect(mockDismissTo).toHaveBeenCalledWith('/create'); expect(takeRequestedCreateType()).toEqual({ type: 'image', words: '' });
        await choose(TYPES[1]); expect(takeRequestedCreateType()).toEqual({ type: 'video', words: '' });
        await choose(TYPES[2]);
        expect(mockPush).not.toHaveBeenCalled(); expect(mockReplace).toHaveBeenCalledTimes(1); expect(mockDismissTo).toHaveBeenCalledTimes(2);
    });
    test.each([[ID(4), 0], ['not-a-song', 1]])('opened with song %s there are %s menus for the type', async (song, count) => {
        mockParams = { song }; route = songRoute();
        await render(<NewMusicVideo />);
        expect(BOX ? nodes(p => p.testID === 'create-type-row') : roles('button').filter(n => n.props.accessibilityLabel === GOAL)).toHaveLength(count);
    });
    test('the box has its title, and the way to all videos is on the page', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        expect(text()).toContain(t('app.music.video.look.label'));
        await press('link', t('app.music.video.back')); expect(mockPush).toHaveBeenCalledWith('/music/videos');
    });
    test('the chips are in the website’s order', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        const order = roles('button').map(n => String(n.props.accessibilityLabel)).filter(l => Object.values(SHEET).some(x => l === x || l.startsWith(`${x}: `)));
        // Model, Length, Shape, Quality: the order of Create a Video on main (Model, then Length, then Shape), with Quality last (S1).
        expect(order.map(l => l.split(': ')[0])).toEqual([SHEET.song, SHEET.model, SHEET.part, SHEET.shape, SHEET.quality, SHEET.look, SHEET.shots, SHEET.more]);
    });
    test('without a song the button leads to the songs and the line says that the price comes first', async () => {
        route = path => path.startsWith('/api/v1/music/songs') ? { songs: [] } : undefined;
        await render(<NewMusicVideo />);
        expect(text()).toContain(t('app.music.video.receipt.before'));
        expect(button(t('chat.make.button'))).toBeUndefined();
        await click(t('create.oneScreen.chooseSong'));
        expect(posts('quote')).toHaveLength(0);
        expect(text()).toContain(t('app.music.video.song.create'));
    });
    test('no price is asked for until "Get price" is pressed, and the line above it changes with the form', async () => {
        route = songRoute(path => path.endsWith('/quote') ? quote() : undefined);
        await render(<NewMusicVideo />);
        // Both notes of the website: what is missing, and that the price comes first.
        expect(text()).toContain(t('app.music.video.receipt.incomplete')); expect(text()).toContain(t('app.music.video.receipt.before'));
        expect(button(t('chat.make.button')).props.accessibilityState.disabled).toBe(true);
        await fill();
        expect(text()).toContain(t('app.music.video.receipt.before'));
        expect(posts('quote')).toHaveLength(0);
        await waitForQuote();
        expect(posts('quote')).toHaveLength(1); expect(posts('submit')).toHaveLength(0);
        expect(button(MAKE)).toBeDefined(); expect(text()).not.toContain(t('app.music.video.receipt.before'));
    });
    test('"Get price" and "Choose a song" have the round green button of the other Create forms, also while they wait', async () => {
        const look = (name: string) => { const s = button(name).props.style; return RN.StyleSheet.flatten(typeof s === 'function' ? s({ pressed: false }) : s) as Record<string, unknown>; };
        route = songRoute();
        await render(<NewMusicVideo />);
        expect(button(t('chat.make.button')).props.accessibilityState.disabled).toBe(true);
        expect(look(t('chat.make.button'))).toMatchObject({ borderRadius: CREATE_LOOK.pill, backgroundColor: paletteForScheme('light').accent, opacity: 0.4 });
        route = path => path.startsWith('/api/v1/music/songs') ? { songs: [] } : undefined;
        await act(async () => root.unmount()); root = createRoot(); mockParams = {};
        await render(<NewMusicVideo />);
        expect(look(t('create.oneScreen.chooseSong'))).toMatchObject({ borderRadius: CREATE_LOOK.pill, backgroundColor: paletteForScheme('light').accent });
    });
    const picture = (uri: string) => ({ images: [{ id: uri, uri, preview: uri, width: 10, height: 10 }], problem: null });
    const pictures = () => nodes(p => p.accessibilityLabel === t('musicVideo.visual.yours')).length;
    test('a visual is shown, replaced and removed on the phone only: the request for the price is the same without it', async () => {
        route = songRoute(path => path.endsWith('/quote') ? quote() : undefined);
        await render(<NewMusicVideo />); await openFiles();
        expect(text()).toContain(t('musicVideo.visual.hint'));
        await fill(); await waitForQuote();
        mockPick.mockResolvedValueOnce(picture('file:///one.jpg')).mockResolvedValueOnce(picture('file:///two.jpg')).mockResolvedValueOnce({ images: [], problem: null });
        const calls = mockRequest.mock.calls.length;
        await click(t('musicVideo.visual.attach')); expect(pictures()).toBeGreaterThan(0);
        // It is no part of the form, so the price that was shown still holds.
        expect(button(MAKE)).toBeDefined();
        await click(t('musicVideo.visual.replace')); expect(mockDiscard).toHaveBeenCalledWith('file:///one.jpg');
        await click(t('musicVideo.visual.replace')); expect(pictures()).toBeGreaterThan(0);
        expect(mockRequest.mock.calls).toHaveLength(calls);
        const body = JSON.parse(posts('quote')[0][1].body);
        expect(Object.keys(body).sort()).toEqual(QUOTE_KEYS);
        await click(t('musicVideo.visual.remove')); expect(pictures()).toBe(0); expect(mockDiscard).toHaveBeenCalledWith('file:///two.jpg');
    });
    (BOX ? test : test.skip)('words too long for a song stay here whole, and it says by how much', async () => {
        route = songRoute();
        await render(<NewMusicVideo />);
        const long = 'a'.repeat(SONG_PROMPT_MAX + 2);
        await act(async () => fields().find(f => f.props.testID === 'video-look')!.props.onChangeText(long)); await flush();
        await choose(TYPES[3]);
        expect(mockReplace).not.toHaveBeenCalled();
        expect(text()).toContain(t('facelessReel.over', { over: 2 }));
        expect(fields().find(f => f.props.testID === 'video-look')!.props.value).toBe(long);
    });
    test('a picture that cannot be read says so; one picked after the page closed is thrown away', async () => {
        route = songRoute();
        await render(<NewMusicVideo />); await openFiles();
        mockPick.mockResolvedValueOnce({ images: [], problem: 'failed' });
        await click(t('musicVideo.visual.attach')); expect(text()).toContain(t('chat.attach.photoFailed'));
        let done!: (x: unknown) => void; mockPick.mockReturnValueOnce(new Promise(r => { done = r; }));
        await click(t('musicVideo.visual.attach')); await click(t('musicVideo.visual.attach')); expect(mockPick).toHaveBeenCalledTimes(2);
        await act(async () => root.unmount()); root = createRoot();
        await act(async () => { done(picture('file:///late.jpg')); }); await flush();
        expect(mockDiscard).toHaveBeenCalledWith('file:///late.jpg');
    });
    (BOX ? test : test.skip)('in the one box the words go along, and closing the files keeps the picture', async () => {
        mockParams = { idea: 'Rain on glass' }; route = songRoute();
        await render(<NewMusicVideo />); await openFiles();
        mockPick.mockResolvedValueOnce(picture('file:///one.jpg')); await click(t('musicVideo.visual.attach'));
        await openFiles(); expect(pictures()).toBeGreaterThan(0); expect(mockDiscard).not.toHaveBeenCalledWith('file:///one.jpg');
        await choose(TYPES[3]); expect(mockReplace).toHaveBeenCalledWith({ pathname: '/music/create', params: { templatePrompt: 'Rain on glass' } });
        await choose(TYPES[1]); expect(takeRequestedCreateType()).toEqual({ type: 'video', words: 'Rain on glass' });
    });
});

test('what one screen settles is told to the list that is still open under it', async () => {
    const owner = `screens-${n}`;
    const press = { quoteId: ID('0'), expires: null, key: 'mvp-two-screens-0001', at: 1, state: 'unknown' };
    mockKeychain.set(`veyrnox.musicVideo.press.v1.${owner}`, JSON.stringify({ [press.quoteId]: JSON.stringify(press) }));
    route = () => ({ videos: [], next_before: null });
    await render(<MusicVideos />);
    expect(nodes(p => p.testID === 'video-pending')).not.toHaveLength(0);
    const { videoPressStore } = require('../../src/lib/music/video/pressStorage');
    await act(async () => { videoPressStore(owner).settle(press, ID(3)); }); await flush();
    expect(text()).toContain(t('app.music.video.pending.bought'));
    expect(text()).not.toContain(t('app.music.video.pending.notBought'));
});
test('another account sees nothing of the first one', async () => {
    route = () => ({ videos: [video()], next_before: null });
    await render(<MusicVideos />);
    expect(text()).toContain('Salt');
    route = () => new Promise(() => undefined);
    await act(async () => { await bindCacheUser(`other-${n}`); }); await flush();
    expect(text()).not.toContain('Salt');
});
describe('one video', () => {
    const show = async (v: ReturnType<typeof video>, more: (path: string, init?: any) => unknown = () => undefined) => {
        mockParams = { id: v.id };
        route = (path, init) => path === `/api/v1/music/videos/${v.id}` ? v : path.endsWith('/asset') ? { url: 'https://file', mime_type: 'video/mp4' } : more(path, init);
        await render(<MusicVideoScreen />);
    };
    test('progress, receipt and cancel of one under way', async () => {
        await show(video(), path => path.endsWith('/cancel') ? { cancelled: true, refunded: 1, still_running: 1 } : undefined);
        expect(nodes(p => p.accessibilityRole === 'progressbar')[0].props.accessibilityValue).toMatchObject({ min: 0, max: 3, now: 1 });
        expect(unnamed()).toEqual([]);
        const alert = jest.spyOn(RN.Alert, 'alert').mockImplementation(() => undefined);
        await click(t('app.music.video.cancel.open'));
        expect(mockRequest.mock.calls.some(([path]) => String(path).endsWith('/cancel'))).toBe(false);
        await act(async () => alert.mock.calls[0][2]![1].onPress!()); await flush();
        expect(text()).toContain(t('app.music.video.cancel.doneRunning', { count: 1 }));
    });
    test('after a cancel the shots still running are counted from the video itself', async () => {
        jest.spyOn(RN.Alert, 'alert').mockImplementation((_t, _m, buttons) => { buttons![1].onPress!(); });
        let now = video();
        mockParams = { id: now.id };
        route = path => path.endsWith('/cancel') ? { still_running: 1 } : path === `/api/v1/music/videos/${now.id}` ? now : path.endsWith('/asset') ? { url: 'https://file', mime_type: 'video/mp4' } : undefined;
        await render(<MusicVideoScreen />);
        now = video({ status: 'cancelled', can_cancel: false, shots: [shot(1), shot(2)], join: { job_id: ID(8), state: 'failed', refunded: true } });
        await click(t('app.music.video.cancel.open')); await flush();
        expect(text()).toContain(t('app.music.video.cancel.done'));
        expect(text()).not.toContain(t('app.music.video.cancel.doneRunning', { count: 1 }));
    });
    test('a look that is not sent does not block joining again', async () => {
        await show(joinRefunded(), path => path.endsWith('/redo-quote') ? quote({ lines: [{ kind: 'join', credits: 27 }], total_credits: 27 }) : undefined);
        const box = () => nodes(p => p.accessibilityRole === 'checkbox')[0];
        await act(async () => box().props.onClick({ nativeEvent: {} })); await flush();
        const look = fields().filter(f => f.props.accessibilityLabel.startsWith(t('app.music.video.redo.look')))[0];
        await act(async () => look.props.onChangeText('   ')); await flush();
        expect(button(t('app.music.video.receipt.review')).props.accessibilityState.disabled).toBe(true);
        await act(async () => box().props.onClick({ nativeEvent: {} })); await flush();
        expect(button(t('app.music.video.receipt.review')).props.accessibilityState.disabled).toBe(false);
    });
    test('a refunded join: each refund and each kept charge is said, never that everything came back', async () => {
        await show(joinRefunded());
        expect(text()).toContain(t('app.music.video.out.joinFailed'));
        expect(text()).toContain(t('app.music.video.out.kept', { shots: 'Shot 1, Shot 2' }));
        expect(nodes(p => p.accessibilityLabel === `${t('app.music.video.ledger.charged')}, 41 Credits`)).not.toHaveLength(0);
        expect(nodes(p => p.accessibilityLabel === `${t('app.music.video.ledger.refunded')}, 27 Credits`)).not.toHaveLength(0);
        expect(text()).not.toMatch(/were refunded|all (your )?credits/i);
        expect(nodes(p => p.testID === 'clip')).not.toHaveLength(0);
    });
    test('two refund receipt rows are shown once as the server total', async () => {
        await show(video({ refunded_credits: 129, receipt: [
            { kind: 'shot', ordinal: 1, type: 'debit', credits: 40, created_at: '2026-12-01T10:00:00Z' },
            { kind: 'join', ordinal: null, type: 'debit', credits: 89, created_at: '2026-12-01T10:00:00Z' },
            { kind: 'shot', ordinal: 1, type: 'refund', credits: 67, created_at: '2026-12-01T10:30:00Z' },
            { kind: 'join', ordinal: null, type: 'refund', credits: 62, created_at: '2026-12-01T10:30:00Z' },
        ] }));
        expect(nodes(p => p.accessibilityLabel === `${t('app.music.video.ledger.refunded')}, 129 Credits`)).toHaveLength(1);
        expect(nodes(p => String(p.accessibilityLabel).includes('67 Credits'))).toHaveLength(0);
        expect(nodes(p => String(p.accessibilityLabel).includes('62 Credits'))).toHaveLength(0);
    });
    test('with the feature off everything paid is still there, and redo is not', async () => {
        flag = 'off';
        await show(joinRefunded());
        expect(text()).toContain(t('app.music.video.detail.receipt'));
        expect(nodes(p => p.testID === 'clip')).not.toHaveLength(0);
        expect(nodes(p => p.testID === 'video-redo')).toHaveLength(0);
        expect(nodes(p => String(p.testID ?? '').startsWith('redo-shot-'))).toHaveLength(0);
    });
    test('redo: a failed shot is fixed on, an empty box keeps the text, and a newly required shot is chosen', async () => {
        let asked = 0;
        const failed = video({ status: 'failed', shots: [shot(1, { state: 'failed', refunded: true }), shot(2)], join: { job_id: ID(8), state: 'failed', refunded: true }, can_redo: true, can_cancel: false });
        await show(failed, path => { if (path.endsWith('/redo-quote')) { if (!asked++) throw new ApiError(409, 'redo_required', { ordinals: [2] }); return quote({ reused: [] }); } return undefined; });
        const box = (i: number) => nodes(p => p.accessibilityRole === 'checkbox' && p.accessibilityLabel === t('app.music.video.redo.shot', { n: i }))[0];
        expect(box(1).props.accessibilityState).toMatchObject({ checked: true, disabled: true });
        expect(unnamed()).toEqual([]);
        await click(t('app.music.video.receipt.review'));
        expect(JSON.parse(posts('redo-quote')[0][1].body)).toEqual({ request_id: ID(9), ordinals: [1], prompts: {} });
        expect(box(2).props.accessibilityState).toMatchObject({ checked: true, disabled: true });
        await click(t('app.music.video.receipt.review'));
        expect(JSON.parse(posts('redo-quote')[1][1].body).ordinals).toEqual([1, 2]);
        expect(button(t('app.music.video.redo.make'))).toBeDefined();
    });
    test('the shot canvas: Redo this shot quotes only that shot and opens its box focused', async () => {
        const stored = video({ status: 'stored', shots: [shot(1), shot(2), shot(3)], join: { job_id: ID(8), state: 'succeeded', refunded: false }, can_redo: true, can_cancel: false });
        await show(stored, path => path.endsWith('/redo-quote') ? quote({ reused: [1, 3] }) : undefined);
        const redo = (i: number) => nodes(p => p.testID === `redo-shot-${i}` && p.accessibilityRole === 'button')[0];
        expect([1, 2, 3].map(i => redo(i).props.accessibilityLabel)).toEqual(Array(3).fill(t('app.music.video.canvas.redo')));
        await act(async () => redo(2).props.onClick({ nativeEvent: {} })); await flush();
        const box = fields().filter(f => f.props.accessibilityLabel.startsWith(t('app.music.video.redo.text', { n: 2 })));
        expect(box).toHaveLength(1);
        expect(box[0].props.autoFocus).toBe(true);
        await click(t('app.music.video.receipt.review'));
        expect(JSON.parse(posts('redo-quote')[0][1].body)).toEqual({ request_id: ID(9), ordinals: [2], prompts: {} });
    });
    test('join only: no shot chosen buys the join again', async () => {
        await show(joinRefunded(), path => path.endsWith('/redo-quote') ? quote({ lines: [{ kind: 'join', credits: 27 }], total_credits: 27, reused: [1, 2] }) : undefined);
        await click(t('app.music.video.receipt.review'));
        expect(JSON.parse(posts('redo-quote')[0][1].body)).toEqual({ request_id: ID(9), ordinals: [], prompts: {} });
        expect(button(t('app.music.video.redo.makeJoin'))).toBeDefined();
        expect(text()).toContain(t('app.music.video.receipt.reused'));
    });
    test('delete asks first, says that nothing is refunded, and says when a file is in use', async () => {
        const stored = video({ status: 'stored', shots: [shot(1), shot(2)], join: { job_id: ID(8), state: 'succeeded', refunded: false }, can_cancel: false });
        let answer: () => unknown = () => { throw new ApiError(409, 'used_by_music_video'); };
        await show(stored, (path, init) => init?.method === 'DELETE' && path === `/api/v1/jobs/${ID(8)}` ? answer() : undefined);
        const alert = jest.spyOn(RN.Alert, 'alert').mockImplementation(() => undefined);
        const label = t('app.music.video.clip.deleteLabel', { name: t('app.music.video.detail.player') });
        await click(label);
        expect(alert.mock.calls[0][1]).toBe(t('app.music.video.clip.deleteHelp'));
        await act(async () => alert.mock.calls[0][2]![1].onPress!()); await flush();
        expect(text()).toContain(t('app.music.video.clip.deleteInUse'));
        answer = () => ({ deleted: true });
        await click(label);
        await act(async () => alert.mock.calls[1][2]![1].onPress!()); await flush();
        expect(text()).toContain(t('app.music.video.clip.deleted'));
    });
    test.each([['held', new ApiError(423, 'held'), 'app.music.video.clip.held'], ['gone', new ApiError(404, 'not_found'), 'app.music.video.clip.gone']])('a file that is %s', async (_n, error, key) => {
        const stored = video({ status: 'stored', shots: [shot(1)], join: { job_id: ID(8), state: 'succeeded', refunded: false }, can_cancel: false });
        mockParams = { id: stored.id };
        route = path => path === `/api/v1/music/videos/${stored.id}` ? stored : (() => { throw error; })();
        await render(<MusicVideoScreen />);
        expect(text()).toContain(t(key));
    });
    test('one that cannot be read says so; one of nobody says it was not found', async () => {
        mockParams = { id: ID(9) };
        route = () => { throw new ApiError(404, 'not_found'); };
        await render(<MusicVideoScreen />);
        expect(text()).toContain(t('app.music.video.err.not_found'));
    });
});

test('a Library card of a video says no state of one shot, and reads its progress outside its own label', async () => {
    const noop = () => undefined;
    await render(<LibraryItem musicVideo facts={<RN.Text>2 of 3 ready</RN.Text>} job={{ job_id: 's', state: 'succeeded', credits: 7, model_id: 'veo-3.1-lite-kie', created_at: '2026-12-01', has_asset: false, music_video: { id: ID(9), part: 'shot', ordinal: 1, song_title: 'Salt' } }} retentionKnown now={0} name="Salt" kind="video" grid={false} starred={false} canSchedule={false} canReuse={false} onOpen={noop} onStar={noop} onSchedule={noop} onReuse={noop} />);
    expect(text()).not.toContain(t('library.status.ready'));
    expect(text()).not.toContain(t('library.fileUnavailable'));
    const facts = root.container.queryAll(node => node.children.includes('2 of 3 ready'))[0];
    let up = facts.parent;
    while (up) { expect(up.props.accessibilityRole).not.toBe('button'); up = up.parent; }
});
test('a Library card of a failed video names the song, says Not finished and no cost, refund or delete', async () => {
    const noop = () => undefined;
    await render(<LibraryItem musicVideo job={{ job_id: 'j', state: 'failed', refunded: false, credits: 27, model_id: 'editor-server-render', created_at: '2026-12-01', has_asset: false }} retentionKnown now={0} name="Salt" kind="video" grid starred={false} canSchedule={false} canReuse={false} onOpen={noop} onStar={noop} onSchedule={noop} onReuse={noop} />);
    const card = nodes(p => p.accessibilityRole === 'button' && p.accessibilityLabel?.startsWith('Salt'))[0].props.accessibilityLabel;
    expect(card).toContain(t('app.music.video.title'));
    expect(card).toContain(t('app.music.video.phase.failed'));
    expect(card + text()).not.toMatch(/refund|credit|27/i);
    expect(unnamed()).toEqual([]);
});
