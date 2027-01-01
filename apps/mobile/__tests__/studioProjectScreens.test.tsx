import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import MotionTemplatePage from '../src/app/(app)/templates/motion/[id]';
import { StudioProjectList } from '../src/components/templates/StudioProjectList';
import { plural, t } from '../src/lib/i18n';
import { motionPosterUrl, motionShots } from '../src/lib/motionTemplates';
import { STUDIO_GROUPS, STUDIO_PROJECTS, studioProjectById } from '../src/lib/studioProjects';
import type { CatalogModel } from '../src/lib/media';

const mockPush = jest.fn(), mockCreate = jest.fn(), mockLayer = jest.fn(), mockPreview = jest.fn(), mockShortfall = jest.fn();
let mockId = 'brief:marketplace-pocket', mockField: any, mockList: any, mockResults: Record<string, any> = {}, mockUser = 'me', mockBalance = 500, users = 0;
const mockApi = {};
jest.mock('expo-crypto', () => { let n = 0; return { randomUUID: () => `key-${++n}` }; });
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: ({ children }: any) => children, useRouter: () => ({ push: mockPush }), useLocalSearchParams: () => ({ id: mockId }), useFocusEffect: (cb: any) => require('react').useEffect(cb, [cb]) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('../src/lib/appCache', () => ({ ...jest.requireActual('../src/lib/appCache'), getCacheUser: () => mockUser, subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => undefined, hasAgreed: async () => true } }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => mockBalance }));
jest.mock('../src/lib/paywallPrompt', () => ({ requestShortfall: (...a: any[]) => mockShortfall(...a) }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalogCached: async (cb: any) => { cb(mockCatalog); return mockCatalog; }, mediaApi: () => ({ createGeneration: mockCreate }) }));
jest.mock('../src/components/ui', () => ({ ...jest.requireActual('../src/components/ui'), TextField: (props: any) => { mockField = props; return null; } }));
jest.mock('../src/components/templates/TemplateAutoPreview', () => ({ TemplateAutoPreview: (props: any) => { mockPreview(props); return null; } }));
jest.mock('../src/components/templates/TemplatePreviewControls', () => ({ ...jest.requireActual('../src/components/templates/TemplatePreviewControls'), TemplateVideoLayer: (props: any) => { mockLayer(props.url); return null; } }));
jest.mock('../src/components/create/CreateResult', () => ({ CreateResult: (props: any) => { mockResults[props.batch.ids[0]] = props; return null; } }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('react-native/Libraries/Lists/FlatList', () => ({ __esModule: true, default: (props: any) => {
    mockList = props; const React = require('react'); const { View } = require('react-native');
    return React.createElement(View, null, props.ListHeaderComponent, ...props.data.slice(0, 4).map((item: any) => React.createElement(View, { key: item.id }, props.renderItem({ item }))), props.data.length ? null : props.ListEmptyComponent);
} }));
void [RN.View, RN.Text, RN.StyleSheet, RN.Pressable, RN.ScrollView, RN.ActivityIndicator, RN.AppState];

const inputs = { prompt: { max: 20000 }, aspect_ratio: { values: ['9:16', '16:9', '1:1', '4:5', '3:4'] } };
const model = (id: string, modality: string, credits: number, media?: Record<string, { required: boolean; maxFiles: number }>): CatalogModel => ({ id, name: id, modality, credits, gated: false, durations: [5], capabilities: { inputs, ...(media ? { media } : {}) } });
const mockCatalog = [model('film', 'text-to-video', 23), model('muse-video-2', 'text-to-video', 40), { ...model('nano-banana-pro-edit-grsai', 'image-to-image', 9, { image: { required: true, maxFiles: 4 } }), capabilities: { inputs: { ...inputs, aspect_ratio: { values: ['auto', ...inputs.aspect_ratio.values] } }, media: { image: { required: true, maxFiles: 4 } } } }, model('still', 'text-to-image', 3), model('film-photo', 'image-to-video', 99, { image: { required: true, maxFiles: 1 } }), model('still-photo', 'image-to-image', 5, { image: { required: true, maxFiles: 4 } })];
let root: Root;
const find = (label: string, role = 'button') => root.container.queryAll((n) => n.props.accessibilityRole === role && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
const press = (label: string) => act(async () => find(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const text = () => JSON.stringify(root.container.queryAll((n) => n.children.some((c) => typeof c === 'string')).map((n) => n.children.join('')));
const open = (id: string) => act(async () => { mockId = id; root.render(<MotionTemplatePage />); });
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); mockResults = {}; mockField = undefined; mockBalance = 500; mockUser = `user-${++users}`; root = createRoot();
    let n = 0; mockCreate.mockImplementation(async () => ({ job_id: `job-${++n}` }));
});
afterEach(async () => { await act(async () => root.unmount()); });

describe('Templates > Collections', () => {
    test('lists every Studio project with its price, and narrows by collection and words', async () => {
        await act(async () => root.render(<StudioProjectList />));
        expect(mockList.data).toHaveLength(STUDIO_PROJECTS.length);
        for (const { name } of STUDIO_GROUPS) expect(find(name)).toHaveLength(1);
        await press('Product photography');
        expect(mockList.data.map((item: any) => item.id)).toContain('kit:shot-optics');
        await press(t('explore.type.all'));
        await act(async () => mockField.onChangeText('marketplace product reveal'));
        await press(`Marketplace product reveal, ${t('motionTemplates.price', { count: 4, credits: 92 })}`);
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/templates/motion/[id]', params: { id: 'brief:marketplace-pocket' } });
        await act(async () => mockField.onChangeText('zzzz-none'));
        expect(text()).toContain(t('presets.nomatchingeffects'));
    });

    test('a project of one picture shows one price, and a card with no clip has nothing to play', async () => {
        await act(async () => root.render(<StudioProjectList />));
        const still = STUDIO_PROJECTS.find((item) => item.clip === null)!;
        await act(async () => mockField.onChangeText(still.name));
        expect(find(`${still.name}, ${plural('credits.pack', 3)}`)).toHaveLength(1);
        await act(async () => mockList.viewabilityConfigCallbackPairs[0].onViewableItemsChanged({ viewableItems: [{ item: still }] }));
        expect(mockLayer).not.toHaveBeenCalled();
        expect(find(`${t('music.pause')}, ${still.name}`)).toHaveLength(0);
        expect(find(`${t('music.play')}, ${still.name}`)).toHaveLength(0);
    });
});

describe('a project page', () => {
    test('shows the subject and every shot, and one press makes all four', async () => {
        await open('brief:marketplace-pocket');
        const item = studioProjectById('brief:marketplace-pocket')!;
        expect(text()).toContain(item.direction);
        for (const step of item.steps) expect(text()).toContain(step);
        await press(t('motionTemplates.makeAll', { count: 4, credits: 92 }));
        expect(mockCreate.mock.calls.map(([r]) => r.extraInputs.prompt)).toEqual(motionShots(item, '').map((shot) => shot.prompt));
        expect(Object.keys(mockResults)).toHaveLength(4);
    });

    test('a single picture says its price once and is made as a picture', async () => {
        const still = STUDIO_PROJECTS.find((item) => item.clip === null && item.steps.length === 1)!;
        await open(still.id);
        expect(text()).toContain(plural('credits.pack', 3));
        expect(text()).not.toContain(t('motionTemplates.cost', { credits: 3, count: 1, total: 3 }));
        expect(mockPreview).not.toHaveBeenCalled();
        expect(root.container.queryAll((n) => n.props.source?.uri === motionPosterUrl(still) || n.props.source?.[0]?.uri === motionPosterUrl(still)).length).toBeGreaterThan(0);
        await press(t('paywallOffer.createPrice', { credits: 3 }));
        expect(mockCreate.mock.calls[0][0]).toMatchObject({ modelId: 'still', analyticsKind: 'image', durationSeconds: null, confirmedCredits: 3 });
        expect(mockResults['job-1'].batch).toMatchObject({ kind: 'image', duration: null, aspect: still.ratio });
    });

    test.each([['kit:car-detail', 'image'], ['brief:marketplace-pocket', 'video']] as const)('%s with no credits asks for the %s offer', async (id, kind) => {
        mockBalance = 0;
        await open(id);
        await press(t('lowBalance.buy'));
        expect(mockShortfall).toHaveBeenCalledWith(kind, 0);
        expect(mockCreate).not.toHaveBeenCalled();
    });

    test.each([['brief:photo-ad', 'motionTemplates.addPhoto', 'film-photo'], ['brief:fitting', 'motionTemplates.addTwoPhotos', 'still-photo']] as const)('%s needs your photo: it is added in Create, and nothing is sent without it', async (id, note, modelId) => {
        await open(id);
        const item = studioProjectById(id)!;
        expect(text()).toContain(t(note));
        expect(text()).not.toContain(t('motionTemplates.how'));
        expect(root.container.queryAll((n) => n.props.accessibilityRole === 'button' && /credits$/.test(String(n.props.accessibilityLabel)))).toHaveLength(0);
        await press(t('motionTemplates.makeShot', { number: 1 }));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: expect.objectContaining({ modelId, prompt: motionShots(item, '')[0].prompt }) });
        expect(mockCreate).not.toHaveBeenCalled();
    });

    test('an idea with its own words shows them, asks for no subject, and is made on its own model', async () => {
        await open('idea:lantern-boat');
        const item = studioProjectById('idea:lantern-boat')!;
        expect(text()).toContain(item.prompt);
        expect(mockField).toBeUndefined();
        await press(t('paywallOffer.createPrice', { credits: 40 }));
        expect(mockCreate).toHaveBeenCalledTimes(1);
        expect(mockCreate.mock.calls[0][0]).toMatchObject({ modelId: 'muse-video-2', confirmedCredits: 40, extraInputs: { prompt: item.prompt, aspect_ratio: '16:9' } });
    });

    test('a portrait that needs two photos says which goes first, and opens Create on its own model', async () => {
        await open('portrait:party-recast');
        const item = studioProjectById('portrait:party-recast')!;
        expect(text()).toContain(t('motionTemplates.addInOrder', { photos: 'Your portrait, Party scene' }));
        expect(text()).not.toContain(t('motionTemplates.addTwoPhotos'));
        await press(t('motionTemplates.makeShot', { number: 1 }));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: expect.objectContaining({ modelId: 'nano-banana-pro-edit-grsai', prompt: item.prompt, aspect: 'auto' }) });
        expect(mockCreate).not.toHaveBeenCalled();
    });

    test('an unknown project says it is not available', async () => {
        await open('kit:nope');
        expect(text()).toContain(t('presets.thattemplateisnotavailablerightnow'));
    });
});
