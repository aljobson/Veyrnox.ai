import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Home from '../src/app/(app)/(tabs)/index';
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

test('with nothing typed, both Make buttons are off', async () => {
    await act(async () => root.render(<Home />));
    expect(button(t('explore.makeVideo')).props.accessibilityState.disabled).toBe(true);
    expect(button(t('explore.makeImage')).props.accessibilityState.disabled).toBe(true);
});

test.each([['explore.makeImage', 'img'], ['explore.makeVideo', 'vid']] as const)('%s opens Create on a model of that kind with the words typed', async (label, modelId) => {
    await act(async () => root.render(<Home />));
    await act(async () => field().props.onChangeText('  a red fox  '));
    await press(t(label));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: { modelId, prompt: 'a red fox' } });
});

test('when the model list cannot be read, Make says so instead of doing nothing', async () => {
    mockCatalogDown = true;
    await act(async () => root.render(<Home />));
    await act(async () => field().props.onChangeText('a red fox'));
    await press(t('explore.makeImage'));
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.props.accessibilityLiveRegion === 'polite').length).toBeGreaterThan(0);
});

test('the prompt box wears the colour ring, and it is decoration that never takes a touch', async () => {
    await act(async () => root.render(<Home />));
    const band = root.container.queryAll(n => n.props.testID === 'prompt-ring-band')[0];
    expect(band.props.pointerEvents ?? band.props.style?.pointerEvents).toBe('none');
});
