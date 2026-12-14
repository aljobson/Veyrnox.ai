import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import MusicCreate from '../src/app/(app)/music/create';
import { useRequestedType } from '../src/components/create/createHost';
import { ApiError, type ApiClient } from '../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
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
const pause = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 800)); });
const TYPES = ['Image', 'Video', t('app.create.workflow.musicVideo.label'), t('app.create.workflow.song.label')];
const sent = (end: string) => mockApi.request.mock.calls.filter(([path]) => String(path).endsWith(end));

test('the four Create choices are above the form, with Song selected, and the Music Studio beside them', async () => {
    await mount();
    expect(names('tab').slice(0, 4)).toEqual(TYPES);
    expect(all('tab').slice(0, 4).map(n => n.props.accessibilityState.selected)).toEqual([false, false, false, true]);
    await press('link', t('beat.title')); expect(mockPush).toHaveBeenCalledWith('/beats');
});
test.each([['off', new ApiError(404, 'not_found')], ['not loaded', new ApiError(500, 'server')]])('the choices stay on screen when songs are %s', async (_name, error) => {
    mockApi.request.mockRejectedValue(error); await mount();
    expect(names('tab')).toEqual(TYPES);
});
test('the choices are on screen while the page loads', async () => {
    mockApi.request.mockImplementation(() => new Promise(() => {})); await mount();
    expect(shows(t('music.loading'))).toBe(true); expect(names('tab')).toEqual(TYPES);
});
test.each([{ sample: 'one' }, { challenge: 'one' }, { templatePrompt: 'Warm piano' }])('a song started from %p has no type choices: it is already a song', async params => {
    mockParams = params as unknown as Record<string, string>; await mount();
    expect(names('tab')).not.toContain(TYPES[0]);
});
test('another choice never puts a second page on top of this one', async () => {
    await mount();
    await press('tab', TYPES[2]); expect(mockReplace).toHaveBeenCalledWith('/music/videos/new');
    await press('tab', TYPES[1]); expect(mockDismissTo).toHaveBeenCalledWith('/create'); expect(takeRequestedCreateType()).toBe('video');
    await press('tab', TYPES[3]); expect(mockPush).not.toHaveBeenCalled();
});
test('the Create tab answers a choice made before and after it was there, once', async () => {
    const open = jest.fn();
    const Tab = ({ active }: { active: boolean }) => { useRequestedType(open, active); return null; };
    requestCreateType('video');
    await act(async () => root.render(<Tab active={false} />)); expect(open).not.toHaveBeenCalled();
    await act(async () => root.render(<Tab active />)); expect(open.mock.calls).toEqual([['video']]);
    await act(async () => requestCreateType('image')); expect(open.mock.calls).toEqual([['video'], ['image']]);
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
    await press('button', t('create.oneScreen.getPrice'));
    expect(sent('/generation-quotes')).toHaveLength(1); expect(sent('/generations')).toHaveLength(0);
    expect(names('button')).not.toContain(t('create.oneScreen.getPrice'));
    await pause(); await press('button', t('music.create.confirm', { credits: quote.total_credits }));
    expect(sent('/generations')).toHaveLength(1);
});
test('a quick double tap on Get price gives one price and no order; a later tap orders once', async () => {
    await mount(); await type(t('music.create.prompt'), 'Quiet piano');
    const confirm = t('music.create.confirm', { credits: quote.total_credits });
    await press('button', t('create.oneScreen.getPrice')); await press('button', confirm); await press('button', confirm);
    expect(sent('/generation-quotes')).toHaveLength(1); expect(sent('/generations')).toHaveLength(0);
    expect(names('button')).toContain(confirm);
    await pause(); await press('button', confirm);
    expect(sent('/generation-quotes')).toHaveLength(1); expect(sent('/generations')).toHaveLength(1);
});
test('every new price waits again: the pause of an older one does not count', async () => {
    await mount(); await type(t('music.create.prompt'), 'Quiet piano'); await press('button', t('create.oneScreen.getPrice')); await pause();
    mockApi.request.mockImplementation(async (path: string, init?: RequestInit) => { const value = await answer(path, init); return path.endsWith('/generation-quotes') ? { ...(value as object), quote_id: 'second-quote' } : value; });
    await type(t('music.create.prompt'), 'Loud piano'); await press('button', t('create.oneScreen.getPrice'));
    await press('button', t('music.create.confirm', { credits: quote.total_credits }));
    expect(sent('/generation-quotes')).toHaveLength(2); expect(sent('/generations')).toHaveLength(0);
});
test('a change after the price asks for a new price before anything is made', async () => {
    await mount(); await type(t('music.create.prompt'), 'Quiet piano'); await press('button', t('create.oneScreen.getPrice'));
    await type(t('music.create.prompt'), 'Loud piano');
    expect(names('button')).not.toContain(t('music.create.confirm', { credits: quote.total_credits }));
    await press('button', t('create.oneScreen.getPrice'));
    expect(sent('/generation-quotes')).toHaveLength(2); expect(sent('/generations')).toHaveLength(0);
});
test('Attach your audio is on the Describe side, under the website name', async () => {
    await mount(); expect(shows(t('music.create.attachAudio'))).toBe(true);
    await press('tab', t('music.create.lyrics')); expect(shows(t('music.create.attachAudio'))).toBe(false);
});
test('Your songs has the website’s plain name, starts closed when there are none and opens by itself for a new one', async () => {
    await mount();
    const row = () => all('button').find(n => n.props.accessibilityLabel === 'Your songs')!;
    expect(row().props.accessibilityState.expanded).toBe(false);
    await type(t('music.create.prompt'), 'Quiet piano'); await press('button', t('create.oneScreen.getPrice'));
    await pause(); await press('button', t('music.create.confirm', { credits: quote.total_credits }));
    expect(row().props.accessibilityState.expanded).toBe(true);
    expect(getMusicCreateSession(mockApi as unknown as ApiClient).tracker.activeCount()).toBe(1);
});
