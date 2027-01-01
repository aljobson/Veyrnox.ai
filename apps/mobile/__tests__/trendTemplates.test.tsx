import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import previews from '../../../app/veyrnox/_lib/trendPreviews.json';
import { trendModel } from '../../../app/veyrnox/_lib/trends.js';
import TrendPage from '../src/app/(app)/templates/trend/[id]';
import { TrendList } from '../src/components/templates/TrendList';
import { plural, t } from '../src/lib/i18n';
import { TRENDS, searchTrends, TREND_TAGS, trendById, trendHref, trendOffer } from '../src/lib/trendTemplates';
import { motionPosterUrl, motionVideoUrl } from '../src/lib/motionTemplates';
import type { CatalogModel } from '../src/lib/media';

const mockPush = jest.fn(), mockRequest = jest.fn(), mockLayer = jest.fn();
let mockId = 'ai-podcast-3', mockField: any, mockList: any, mockCatalog: CatalogModel[] = [];
const mockApi = { request: mockRequest };
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: ({ children }: any) => children, useRouter: () => ({ push: mockPush }), useLocalSearchParams: () => ({ id: mockId }), useFocusEffect: (cb: any) => require('react').useEffect(cb, [cb]) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalogCached: async (cb: any) => { cb(mockCatalog); return mockCatalog; } }));
jest.mock('../src/components/ui', () => ({ ...jest.requireActual('../src/components/ui'), TextField: (props: any) => { mockField = props; return null; } }));
jest.mock('../src/components/templates/TemplateAutoPreview', () => ({ TemplateAutoPreview: () => null }));
jest.mock('../src/components/templates/TemplatePreviewControls', () => ({ ...jest.requireActual('../src/components/templates/TemplatePreviewControls'), TemplateVideoLayer: (props: any) => { mockLayer(props.url); return null; } }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('react-native/Libraries/Lists/FlatList', () => ({ __esModule: true, default: (props: any) => {
    mockList = props; const React = require('react'); const { View } = require('react-native');
    return React.createElement(View, null, props.ListHeaderComponent, ...props.data.slice(0, 4).map((item: any) => React.createElement(View, { key: item.id }, props.renderItem({ item }))), props.data.length ? null : props.ListEmptyComponent);
} }));
void [RN.View, RN.Text, RN.StyleSheet, RN.Pressable, RN.ScrollView, RN.ActivityIndicator, RN.AppState];

const photo = (id: string, over: object = {}, inputs: object = {}): CatalogModel => ({ id, name: id, modality: 'image-to-video', credits: 99, gated: false, durations: [5, 10, 15, 20, 25, 30], capabilities: { inputs: { prompt: { max: 30000 }, ...inputs }, media: { image: { required: true, maxFiles: 1 } } }, ...over });
const flash = photo('seedance-2.6-flash-photo'), full = photo('seedance-2.0-photo-kie', { credits: 317, durations: [5, 10] }, { aspect_ratio: { values: ['9:16', '16:9'] } });
const adapted = trendById('ai-podcast-3')!, exact = TRENDS.find((item) => !item.adapted && item.draftSeconds === 10)!;
let root: Root;
const find = (label: string) => root.container.queryAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
const press = (label: string) => act(async () => find(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const text = () => JSON.stringify(root.container.queryAll((n) => n.children.some((c) => typeof c === 'string')).map((n) => n.children.join('')));
const openLabel = t('chat.draft.open');
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); mockId = 'ai-podcast-3'; mockCatalog = [flash, full]; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

describe('the list', () => {
    test('is the website\'s Trends, each with a published picture and clip', () => {
        expect(TRENDS.map((item) => item.id)).toEqual((previews as { id: string; playable?: boolean }[]).filter((item) => item.playable).map((item) => item.id));
        expect(TRENDS.length).toBeGreaterThanOrEqual(122);
        for (const item of TRENDS) for (const url of [motionPosterUrl(item, ''), motionVideoUrl(item, '')]) expect([url, existsSync(resolve(__dirname, `../../../public${url}`))]).toEqual([url, true]);
        expect(trendById('nope')).toBeNull();
    });

    test('is filtered by category and searched by name', () => {
        expect(searchTrends('', '')).toHaveLength(TRENDS.length);
        expect(searchTrends('', ' PODCAST ').map((item) => item.id)).toContain('ai-podcast-3');
        for (const tag of Object.keys(TREND_TAGS)) expect([tag, searchTrends(tag, '').map((item) => item.id)]).toEqual([tag, TRENDS.filter((item) => item.tags.includes(tag)).map((item) => item.id)]);
        expect(searchTrends('christmas', '').length).toBeGreaterThan(20);
        expect(searchTrends('', 'zzzz-none')).toEqual([]);
    });
});

describe('the model and price', () => {
    test('follow the website\'s rule for every trend', () => {
        const web = [flash, full].map((m) => ({ id: m.id, kind: 'video', gated: false, takesPrompt: true, promptMax: 30000, durations: m.durations, aspects: m.id === full.id ? ['9:16', '16:9'] : null, media: { image: { required: true } } }));
        for (const item of TRENDS) expect([item.id, trendOffer(item, [flash, full])?.model.id]).toEqual([item.id, trendModel(item, web)?.id]);
        expect(trendOffer(adapted, [flash, full])).toMatchObject({ credits: 99 * Math.ceil(adapted.draftSeconds / 5) });
    });

    test('are missing when the model is off, too short for the words, or needs more than a photo', () => {
        expect(trendOffer(adapted, [])).toBeNull();
        expect(trendOffer(adapted, [photo(flash.id, { gated: true })])).toBeNull();
        expect(trendOffer(adapted, [photo(flash.id, {}, { prompt: { max: 20 } })])).toBeNull();
        expect(trendOffer(adapted, [photo(flash.id, { durations: [5] })])).toBeNull();
        expect(trendOffer(adapted, [photo(flash.id, { capabilities: { inputs: { prompt: { max: 30000 } }, media: { image: { required: true }, audio: { required: true } } } })])).toBeNull();
    });

    test('a draft opens Create with its words, length and, when the model takes one, its shape', () => {
        expect(trendHref(adapted, trendOffer(adapted, [flash, full])!, 'words').params).toMatchObject({ modelId: flash.id, tmodel: flash.id, prompt: 'words', duration: String(adapted.draftSeconds), tpl: adapted.name });
        expect(trendHref(adapted, trendOffer(adapted, [flash, full])!, 'words').params).not.toHaveProperty('aspect');
        expect(trendHref(exact, trendOffer(exact, [flash, full])!, 'words').params).toMatchObject({ modelId: full.id, aspect: exact.aspect, duration: '10' });
    });
});

describe('Templates > Trends', () => {
    test('lists every trend with its price, narrows by words, and opens one', async () => {
        await act(async () => root.render(<TrendList />));
        expect(mockList.data).toHaveLength(TRENDS.length);
        await act(async () => mockField.onChangeText('ai podcast 3'));
        await press(`${adapted.name}, ${plural('credits.pack', trendOffer(adapted, [flash, full])!.credits)}`);
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/templates/trend/[id]', params: { id: adapted.id } });
        await act(async () => mockList.viewabilityConfigCallbackPairs[0].onViewableItemsChanged({ viewableItems: [{ item: adapted }] }));
        expect(mockLayer).toHaveBeenCalledWith(motionVideoUrl(adapted));
        await act(async () => mockField.onChangeText(''));
        await press(t('presets.cat.CHRISTMAS'));
        expect(mockList.data).toEqual(searchTrends('christmas', ''));
        await act(async () => mockField.onChangeText('zzzz-none'));
        expect(text()).toContain(t('presets.nomatchingeffects'));
    });
});

describe('a trend page', () => {
    const words = 'x'.repeat(adapted.promptLength);

    test('reads the draft only when asked, and opens it in Create without spending anything', async () => {
        mockRequest.mockResolvedValue({ prompt: words });
        await act(async () => root.render(<TrendPage />));
        expect(text()).toContain(t('trends.adaptedHelp'));
        expect(mockRequest).not.toHaveBeenCalled();
        await press(openLabel);
        expect(mockRequest).toHaveBeenCalledWith('/api/v1/trends/ai-podcast-3/draft');
        expect(mockPush).toHaveBeenCalledWith(trendHref(adapted, trendOffer(adapted, [flash, full])!, words));
    });

    test.each([['cannot be read', () => mockRequest.mockRejectedValue(new Error('offline')), 'presets.couldnotloadtemplatesCheckyourconnection'], ['is not the draft this app knows', () => mockRequest.mockResolvedValue({ prompt: 'short' }), 'presets.notavailablerightnow']] as const)('says so when the draft %s, and can be tried again', async (_why, arrange, notice) => {
        arrange();
        await act(async () => root.render(<TrendPage />));
        await press(openLabel);
        expect(mockPush).not.toHaveBeenCalled();
        expect(text()).toContain(t(notice));
        mockRequest.mockResolvedValue({ prompt: words });
        await press(openLabel);
        expect(mockPush).toHaveBeenCalledTimes(1);
    });

    test('is a preview only when no model can make it, and an unknown one says it is not available', async () => {
        mockCatalog = [];
        await act(async () => root.render(<TrendPage />));
        expect(text()).toContain(t('trends.previewHelp'));
        expect(find(openLabel)).toHaveLength(0);
        mockId = 'nope'; await act(async () => root.render(<TrendPage key="other" />));
        expect(text()).toContain(t('presets.thattemplateisnotavailablerightnow'));
    });
});
