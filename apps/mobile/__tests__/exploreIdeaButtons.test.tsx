import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Home from '../src/app/(app)/(tabs)/index';
import { PromptRing } from '../src/components/home/PromptRing';
import { t } from '../src/lib/i18n';
jest.mock('expo-router', () => ({ Link: ({ children }: any) => children, useRouter: () => mockRouter, useLocalSearchParams: () => ({}), useFocusEffect: (cb: any) => require('react').useEffect(cb, [cb]) }));
const mockRouter = { push: jest.fn() };
const model = (id: string, modality: string, credits: number) => ({ id, name: id, modality, credits, gated: false, durations: [5], capabilities: { inputs: { prompt: { max: 1000 } }, media: {} } });
const mockModels = [model('img', 'text-to-image', 5), model('vid', 'text-to-video', 20)];
let mockCatalogDown = false;
const mockAuth = { api: { request: jest.fn() }, status: 'signedOut' };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalogCached: async (cb: any) => { if (mockCatalogDown) throw new Error('offline'); cb(mockModels, { stale: false }); return mockModels; }, mediaApi: () => ({ listJobs: async () => ({ jobs: [] }) }) }));
jest.mock('../src/lib/presets', () => ({ ...jest.requireActual('../src/lib/presets'), fetchPresets: async () => require('../src/lib/presets').parsePresets({ presets: [{ id: 'a', title: 'A', modality: 'text-to-image', isNew: false, category: 'CINEMATIC', modelId: 'model', modelName: 'Model', prompt: 'p', credits: 3 }] }) }));
jest.mock('../src/lib/templateFilters', () => ({ ...jest.requireActual('../src/lib/templateFilters'), fetchPopularIds: async () => ['a'] }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: async () => null }));
jest.mock('../src/lib/firstGoalStore', () => ({ recordHomeStart: jest.fn(async () => {}) }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 100 }));
jest.mock('../src/components/credits/CheckInEntry', () => ({ CheckInEntry: () => null }));
jest.mock('../src/components/home/OddlingsBanner', () => ({ OddlingsBanner: () => null }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.ActivityIndicator];

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockRouter.push.mockClear(); mockCatalogDown = false; });
afterEach(async () => { await act(async () => root.unmount()); });

const button = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button').find(n => n.props.accessibilityLabel === label)!;
const field = () => root.container.queryAll(n => n.type === 'TextInput' && n.props.accessibilityLabel === t('explore.promptPlaceholder'))[0];
const press = (label: string) => act(async () => button(label).props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));

const pick = (label: string) => act(async () => button(label).props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const KINDS = [
    ['mediaKind.image', 'explore.makeImage', { pathname: '/create/[modelId]', params: { modelId: 'img', prompt: 'a red fox' } }],
    ['mediaKind.video', 'explore.makeVideo', { pathname: '/create/[modelId]', params: { modelId: 'vid', prompt: 'a red fox' } }],
    ['explore.kind.musicVideo', 'create.goal.musicVideo', { pathname: '/music/videos/new', params: { idea: 'a red fox' } }],
    ['explore.kind.song', 'create.goal.song', { pathname: '/music/create', params: { templatePrompt: 'a red fox' } }],
] as const;

test.each(KINDS)('%s: Create is off with nothing typed, then opens the right screen with the words', async (chip, action, href) => {
    await act(async () => root.render(<Home />));
    await pick(t(chip));
    expect(button(t(action)).props.accessibilityState.disabled).toBe(true);
    await act(async () => field().props.onChangeText('  a red fox  '));
    await press(t(action));
    expect(mockRouter.push).toHaveBeenCalledWith(href);
});

test('words too long for a song are kept and named, not cut or sent', async () => {
    await act(async () => root.render(<Home />));
    await pick(t('explore.kind.song'));
    await act(async () => field().props.onChangeText('x'.repeat(503)));
    expect(field().props.value).toHaveLength(503);
    expect(button(t('create.goal.song')).props.accessibilityState.disabled).toBe(true);
    expect(JSON.stringify(root.container.toJSON?.() ?? root.container.queryAll(n => n.type === 'Text').map(n => n.props.children))).toContain(t('facelessReel.over', { over: 3 }));
});

test('when the model list cannot be read, Make says so instead of doing nothing', async () => {
    mockCatalogDown = true;
    await act(async () => root.render(<Home />));
    await act(async () => field().props.onChangeText('a red fox'));
    await press(t('explore.makeVideo'));
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.props.accessibilityLiveRegion === 'polite').length).toBeGreaterThan(0);
});

test('the ring turns once on arrival and once on focus, not when the box is left or resized', async () => {
    const timing = jest.spyOn(RN.Animated, 'timing');
    const ring = async (active: boolean) => act(async () => root.render(<PromptRing active={active}><RN.View /></PromptRing>));
    const layout = async (width: number) => act(async () => root.container.queryAll(n => typeof n.props.onLayout === 'function')[0].props.onLayout({ nativeEvent: { layout: { width } } }));
    await ring(false);
    await layout(300);
    expect(timing).toHaveBeenCalledTimes(1);
    await ring(true);
    expect(timing).toHaveBeenCalledTimes(2);
    await ring(false);
    await layout(500);
    expect(timing).toHaveBeenCalledTimes(2);
    timing.mockRestore();
});

test('the prompt box wears the colour ring, and it is decoration that never takes a touch', async () => {
    await act(async () => root.render(<Home />));
    const band = root.container.queryAll(n => n.props.testID === 'prompt-ring-band')[0];
    expect(band.props.pointerEvents ?? band.props.style?.pointerEvents).toBe('none');
});
