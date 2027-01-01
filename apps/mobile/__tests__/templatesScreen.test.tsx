let mockSwapOffer: any = null;
let mockSwapRuntime = false;
jest.mock('../src/lib/templateSwap/runtimeFlag', () => ({ get TEMPLATE_SWAP_RUNTIME() { return mockSwapRuntime; } }));
jest.mock('../src/lib/templateSwap/availability', () => ({ useSwapAvailability: () => mockSwapOffer, useSwapRedirect: jest.fn() }));
jest.mock('../src/components/templates/SwapComposer', () => ({ SwapComposer: () => require('react').createElement(require('react-native').Text, null, 'swap-composer') }));
jest.mock('../src/components/templates/SwapAttemptStatus', () => ({ SwapAttemptStatus: () => require('react').createElement(require('react-native').Text, null, 'swap-money-history') }));
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Templates from '../src/app/(app)/create/presets';
import TemplatePage from '../src/app/(app)/templates/[id]';
import { MOTION_TEMPLATES } from '../src/lib/motionTemplates';
import { STUDIO_PROJECTS } from '../src/lib/studioProjects';
import { TRENDS } from '../src/lib/trendTemplates';
import { parsePresets } from '../src/lib/presets';
import { t } from '../src/lib/i18n';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
const mockRouter = { push: jest.fn() };
const mockFetch = jest.fn(); const mockPopular = jest.fn(); const mockCopy = jest.fn();
const mockPlayers: { play: jest.Mock; pause: jest.Mock; muted: boolean; loop: boolean; emit(event: { status: string }): void }[] = [];
let mockList: any, mockTextField: any, mockFocused = true;
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => mockRouter, useLocalSearchParams: () => ({ id: 'p-0' }), useFocusEffect: (cb: any) => require('react').useEffect(() => mockFocused ? cb() : undefined, [cb, mockFocused]) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
jest.mock('../src/lib/presets', () => ({ ...jest.requireActual('../src/lib/presets'), fetchPresets: () => mockFetch() }));
jest.mock('../src/lib/templateFilters', () => ({ ...jest.requireActual('../src/lib/templateFilters'), fetchPopularIds: () => mockPopular() }));
const mockCrun = jest.fn();
jest.mock('../src/lib/crunTemplateSummary', () => ({ ...jest.requireActual('../src/lib/crunTemplateSummary'), fetchCrunTemplateCatalog: (...args: unknown[]) => mockCrun(...args) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: async () => null }));
jest.mock('../src/lib/clipboard', () => ({ copyText: (text: string) => mockCopy(text) }));
jest.mock('../src/components/TemplateCollage', () => ({ TemplateCollage: () => null }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: {} }) }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 100 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/components/create/CreateResult', () => ({ CreateResult: () => null }));
jest.mock('../src/components/InlineMedia', () => ({ InlineMedia: () => null }));
jest.mock('../src/components/ui', () => ({ ...jest.requireActual('../src/components/ui'), TextField: (props: any) => { mockTextField = props; return null; } }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('expo-video', () => ({
    VideoView: jest.requireActual('react-native').View,
    useVideoPlayer: (_url: string, setup: any) => require('react').useMemo(() => { const p = { play: jest.fn(), pause: jest.fn(), addListener: (_name: string, listener: any) => { p.emit = listener; return { remove: jest.fn() }; }, emit: (_event: { status: string }) => {}, muted: false, loop: false }; setup(p); mockPlayers.push(p); return p; }, []),
}));
jest.mock('react-native/Libraries/Lists/FlatList', () => ({ __esModule: true, default: (props: any) => {
    mockList = props; const React = require('react'); const { View } = require('react-native');
    return React.createElement(View, null, props.ListHeaderComponent, ...props.data.slice(0, 4).map((item: any) => React.createElement(View, { key: item.id }, props.renderItem({ item }))), props.ListFooterComponent);
} }));
void [RN.View, RN.Text, RN.StyleSheet, RN.Pressable, RN.ScrollView, RN.ActivityIndicator];
const feed = parsePresets({ presets: Array.from({ length: 51 }, (_, i) => ({ id: `p-${i}`, title: `Template ${i}`, category: i % 2 ? 'PET' : 'STYLE', modelId: 'model', modelName: 'Model', modality: 'image-to-video', prompt: 'original', credits: 3, previewUrl: 'https://preview', isNew: i === 0 })) });
const originalModel: CatalogModel = { id: 'model', name: 'Original model', modality: 'image-to-video', credits: 3, gated: false, durations: [5, 10], capabilities: { inputs: { prompt: {}, aspect_ratio: { values: ['16:9', '9:16'] } } } };
const otherModel: CatalogModel = { ...originalModel, id: 'other', name: 'Other model', credits: 7, durations: [4, 8], capabilities: { inputs: { prompt: {}, aspect_ratio: { values: ['1:1', '4:3'] } } } };
let root: Root;
const controls = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label);
async function click(label: string, index = 0) { await act(async () => controls(label)[index].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); }
const pressTab = (label: string) => act(async () => root.container.queryAll(n => n.props.accessibilityRole === 'tab' && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const isPlaying = (name: string) => controls(`${t('music.pause')}, ${name}`).length === 1;
// What the list reports as it scrolls: the tiles at least half on screen, then those with any part on screen.
const report = (half: any[], any: any[] = half) => act(async () => [half, any].forEach((items, i) => mockList.viewabilityConfigCallbackPairs[i].onViewableItemsChanged({ viewableItems: items.map(item => ({ item })) })));
const showFirst = (count: number) => report(mockList.data.slice(0, count));
// The phone's own Reduce Motion switch: what it answers when asked, and what it tells every listener when it changes.
const reduceMotion = (on: boolean) => {
    jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(on);
    for (const [name, tell] of jest.mocked(RN.AccessibilityInfo.addEventListener).mock.calls as unknown as [string, (value: boolean) => void][]) if (name === 'reduceMotionChanged') tell(on);
};
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); mockSwapOffer = null; mockSwapRuntime = false; mockFocused = true; mockPlayers.length = 0; mockFetch.mockResolvedValue(feed); jest.mocked(fetchCatalog).mockResolvedValue([originalModel]); mockPopular.mockResolvedValue(['p-2', 'p-0']); mockCopy.mockResolvedValue(true); reduceMotion(false); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
test('filters chips, batches fifty, and opens a template page', async () => {
    await act(async () => root.render(<Templates />)); expect(mockList.data).toHaveLength(50);
    await click(t('libraryCreate.showMore')); expect(mockList.data).toHaveLength(51);
    await click(t('libraryCreate.popular')); expect(mockList.data.map((p: any) => p.id)).toEqual(['p-2', 'p-0']);
    await click(t('explore.new')); expect(mockList.data).toHaveLength(1);
    await click('Template 0'); expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/templates/[id]', params: { id: 'p-0' } });
});
test('Popular is hidden on failed popular fetch and search uses the new placeholder', async () => {
    mockPopular.mockResolvedValue([]); await act(async () => root.render(<Templates />));
    expect(controls(t('libraryCreate.popular'))).toHaveLength(0); expect(mockTextField.placeholder).toBe(t('libraryCreate.searchTemplates'));
    await act(async () => mockTextField.onChangeText('Template 50')); expect(mockList.data).toHaveLength(1);
});
test('previews on screen play by themselves, muted; a tap pauses one tile, and another tap resumes it', async () => {
    await act(async () => root.render(<Templates />)); expect(mockPlayers).toHaveLength(0);
    await showFirst(2);
    expect(mockPlayers).toHaveLength(2); expect(mockPlayers[0].muted).toBe(true); expect(mockPlayers[0].play).toHaveBeenCalledTimes(1); expect(mockPlayers[1].play).toHaveBeenCalledTimes(1);
    await click(`${t('music.pause')}, Template 0`); expect(mockPlayers[0].pause).toHaveBeenCalledTimes(1); expect(mockPlayers[1].pause).not.toHaveBeenCalled();
    await report(mockList.data.slice(2, 4)); await showFirst(2); expect([isPlaying('Template 0'), isPlaying('Template 1')]).toEqual([false, true]);
    await click(`${t('music.play')}, Template 0`);
    await report(mockList.data.slice(2, 4)); await showFirst(2); expect([isPlaying('Template 0'), isPlaying('Template 1')]).toEqual([true, true]);
});
test('with Reduce Motion on no preview starts by itself, and a tap plays one at a time', async () => {
    reduceMotion(true);
    await act(async () => root.render(<Templates />)); await showFirst(2);
    expect(mockPlayers).toHaveLength(0);
    const before = mockList.extraData;
    await click(`${t('music.play')}, Template 0`);
    expect(mockPlayers[0].play).toHaveBeenCalledTimes(1); expect([isPlaying('Template 0'), isPlaying('Template 1')]).toEqual([true, false]);
    expect(mockList.extraData).not.toBe(before);
    await click(`${t('music.play')}, Template 1`);
    expect(mockPlayers[0].pause).toHaveBeenCalledTimes(1); expect([isPlaying('Template 0'), isPlaying('Template 1')]).toEqual([false, true]);
    await click(`${t('music.pause')}, Template 1`);
    expect([isPlaying('Template 0'), isPlaying('Template 1')]).toEqual([false, false]);
});
const appState = (state: RN.AppStateStatus) => act(async () => { for (const [name, tell] of jest.mocked(RN.AppState.addEventListener).mock.calls) if (name === 'change') tell(state); });
const focus = (focused: boolean) => act(async () => { mockFocused = focused; root.render(<Templates />); });
const waysToLeave: [string, () => Promise<void>][] = [
    ['scrolling away and back', async () => { await report(mockList.data.slice(2, 4)); await showFirst(2); }],
    ['choosing another filter', () => click(t('libraryCreate.popular'))],
    ['a search with no results', async () => { await act(async () => mockTextField.onChangeText('zzzz')); await act(async () => mockTextField.onChangeText('')); }],
    ['looking at another tab', async () => { await pressTab('Motion'); await pressTab(t('templates.kind.video')); }],
    ['opening a template and coming back', async () => { await focus(false); await focus(true); }],
    ['leaving the app and coming back', async () => { await appState('background'); await appState('active'); }],
];
test.each(waysToLeave)('with Reduce Motion on a preview waits for another tap after %s', async (_way, leaveAndReturn) => {
    reduceMotion(true);
    await act(async () => root.render(<Templates />)); await showFirst(2);
    await click(`${t('music.play')}, Template 0`); expect(isPlaying('Template 0')).toBe(true);
    await leaveAndReturn();
    expect(controls(`${t('music.play')}, Template 0`)).toHaveLength(1); expect(isPlaying('Template 0')).toBe(false);
});
test.each([false, true])('a tap plays a tile that is less than half on screen, until none of it shows (Reduce Motion %s)', async reduced => {
    reduceMotion(reduced);
    await act(async () => root.render(<Templates />));
    const [top, next] = mockList.data; await report([top], [top, next]);
    expect([isPlaying('Template 0'), isPlaying('Template 1')]).toEqual([!reduced, false]);
    await click(`${t('music.play')}, Template 1`);
    expect([isPlaying('Template 0'), isPlaying('Template 1')]).toEqual([!reduced, true]);
    await report([top]); await report([top], [top, next]);
    expect([isPlaying('Template 0'), isPlaying('Template 1')]).toEqual([!reduced, false]);
});
test('turning Reduce Motion on stops the previews; turning it off brings back all but the one that was paused', async () => {
    await act(async () => root.render(<Templates />)); await showFirst(3);
    await click(`${t('music.pause')}, Template 0`);
    const before = mockList.extraData;
    await act(async () => reduceMotion(true));
    expect([0, 1, 2].map(i => isPlaying(`Template ${i}`))).toEqual([false, false, false]); expect(mockList.extraData).not.toBe(before);
    await act(async () => reduceMotion(false));
    expect([0, 1, 2].map(i => isPlaying(`Template ${i}`))).toEqual([false, true, true]);
});
test('template page copies the edited prompt and uses it with the validated template id', async () => {
    await act(async () => root.render(<TemplatePage />));
    await click(t("app.create.templatePrompt.edit"));
    expect(mockTextField.maxLength).toBeUndefined(); await act(async () => mockTextField.onChangeText('edited words'));
    await click(t('editor.copy')); expect(mockCopy).toHaveBeenCalledWith('edited words');
    expect(root.container.queryAll(n => n.children.includes(t('libraryCreate.copied')))).toHaveLength(1);
    await click(t('libraryCreate.editBeforeGenerating')); expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: expect.objectContaining({ tid: 'p-0', prompt: 'edited words' }) });
});
test('non-runnable exact text stays visible and copyable, with no second prompt and Use enabled', async () => {
    const adapted = { ...feed[0], prompt: 'Veyrnox adaptation', promptOrigin: 'veyrnox-adaptation' as const, sourcePrompt: 'Exact @image1 community text', sourcePromptOrigin: 'community-source-exact' as const, sourcePromptRunnable: false, sourcePromptIssues: ['reference-image-input-required'] };
    mockFetch.mockResolvedValue([adapted]);
    await act(async () => root.render(<TemplatePage />));
    await click(t("app.create.templatePrompt.edit"));
    expect(mockTextField.accessibilityLabel).toBe(t('public.TemplateRecipe.exactCommunityPrompt'));
    expect(mockTextField.value).toBe('Exact @image1 community text');
    expect(root.container.queryAll(n => n.props.accessibilityLabel === t('public.TemplateRecipe.generationPrompt'))).toHaveLength(0);
    await click(t('public.TemplateRecipe.copyExactCommunityPrompt'));
    expect(mockCopy).toHaveBeenCalledWith('Exact @image1 community text');
    const use = root.container.queryAll(n => n.props.accessibilityLabel === t('libraryCreate.editBeforeGenerating'))[0];
    expect(use?.props.disabled ?? use?.props.accessibilityState?.disabled).toBeFalsy();
    await click(t('libraryCreate.editBeforeGenerating'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: expect.objectContaining({ prompt: adapted.sourcePrompt, tid: adapted.id, tmodel: originalModel.id }) });
    for (const key of ['public.TemplateRecipe.sourcePromptCopyOnly', 'public.TemplateRecipe.sourcePromptModelLimitCopyOnly'] as const) {
        expect(root.container.queryAll(n => n.children.includes(t(key)))).toHaveLength(0);
    }
});

test('picker defaults to the original model and snaps preview shape; changes update choices and live cost', async () => {
    mockFetch.mockResolvedValue([{ ...feed[0], previewAspect: '9 / 16', durationSeconds: 10 }]);
    jest.mocked(fetchCatalog).mockResolvedValue([otherModel, originalModel]);
    await act(async () => root.render(<TemplatePage />));
    await click(t('libraryCreate.editBeforeGenerating'));
    expect(mockRouter.push.mock.calls.at(-1)[0].params).toMatchObject({ modelId: 'model', aspect: '9:16', duration: '10' });
    await click(otherModel.name);
    expect(controls('9:16')).toHaveLength(0);
    expect(controls(t('create.lengthCost', { value1: 4, credits: '7' }))).toHaveLength(1);
    await click('4:3'); await click(t('create.lengthCost', { value1: 8, credits: '14' }));
    await click(t("app.create.templatePrompt.edit"));
    await act(async () => mockTextField.onChangeText('My edit'));
    await click(t('libraryCreate.editBeforeGenerating'));
    expect(mockRouter.push.mock.calls.at(-1)[0].params).toMatchObject({ modelId: 'other', aspect: '4:3', duration: '8', prompt: 'My edit', tid: 'p-0', tpl: feed[0].title, tmodel: 'model' });
    await click(originalModel.name); await click(t('libraryCreate.editBeforeGenerating'));
    expect(mockRouter.push.mock.calls.at(-1)[0].params).toMatchObject({ modelId: 'model', aspect: '9:16', duration: '10' });
});
test.each(['single', 'failed', 'loading'])('model picker is hidden with %s catalog', async state => {
    if (state === 'failed') jest.mocked(fetchCatalog).mockRejectedValue(new Error('offline'));
    if (state === 'loading') jest.mocked(fetchCatalog).mockReturnValue(new Promise(() => {}));
    await act(async () => root.render(<TemplatePage />));
    expect(controls(originalModel.name)).toHaveLength(0);
    expect(controls(otherModel.name)).toHaveLength(0);
    await click(t(state === 'single' ? 'libraryCreate.editBeforeGenerating' : 'libraryCreate.useTemplate'));
    expect(mockRouter.push.mock.calls.at(-1)[0].params.modelId).toBe('model');
});
test('picker rejects topic, edit, plan, gated and different-modality catalog rows', async () => {
    const excluded = [
        { ...otherModel, id: 'topic', capabilities: { inputs: { topic: {} } } },
        { ...otherModel, id: 'edit', capabilities: { inputs: { prompt: {}, clips: {} } } },
        { ...otherModel, id: 'plan', capabilities: { inputs: { prompt: {}, plan_id: {} } } },
        { ...otherModel, id: 'gated', gated: true },
        { ...otherModel, id: 'modality', modality: 'text-to-video' },
    ];
    jest.mocked(fetchCatalog).mockResolvedValue([originalModel, ...excluded]);
    await act(async () => root.render(<TemplatePage />));
    expect(controls(otherModel.name)).toHaveLength(0);
    expect(controls(originalModel.name)).toHaveLength(0);
});
test.each(['text-to-image', 'text-to-audio'])('%s hides seconds and models without ratios hide aspect', async modality => {
    mockFetch.mockResolvedValue([{ ...feed[0], modality }]);
    jest.mocked(fetchCatalog).mockResolvedValue([{ ...originalModel, modality, capabilities: { inputs: { prompt: {} } } }]);
    await act(async () => root.render(<TemplatePage />));
    expect(controls('16:9')).toHaveLength(0);
    expect(controls(t('create.lengthCost', { value1: 5, credits: '3' }))).toHaveLength(0);
    await click(t(modality === 'text-to-audio' ? 'libraryCreate.useTemplate' : 'libraryCreate.editBeforeGenerating'));
    expect(mockRouter.push.mock.calls.at(-1)[0].params.duration).toBeUndefined();
});
test.each(['', 'x'.repeat(30001)])('empty or over-limit prompt disables Use', async prompt => {
    await act(async () => root.render(<TemplatePage />));
    await click(t("app.create.templatePrompt.edit"));
    await act(async () => mockTextField.onChangeText(prompt));
    expect(controls(t('libraryCreate.editBeforeGenerating'))[0].props.accessibilityState.disabled).toBe(true);
});

test('a prompt-only template offers Generate on its own page and keeps Edit before generating; one that needs a photo keeps Use template only', async () => {
    await act(async () => root.render(<TemplatePage />));
    expect(controls(t('slip.generate'))).toHaveLength(1);
    expect(controls(t('libraryCreate.editBeforeGenerating'))).toHaveLength(1);
    expect(controls(t('libraryCreate.useTemplate'))).toHaveLength(0);
});
test('a template that needs a photo keeps Use template only, with no Generate', async () => {
    mockFetch.mockResolvedValue([{ ...feed[0], needs: 'Your photo' }]);
    await act(async () => root.render(<TemplatePage />));
    expect(controls(t('slip.generate'))).toHaveLength(0);
    expect(controls(t('libraryCreate.useTemplate'))).toHaveLength(1);
});
test('an exact prompt that needs a source video we cannot supply is inspiration only: a note, no Generate, no Use template', async () => {
    mockFetch.mockResolvedValue([{ ...feed[0], promptOrigin: 'community-source-exact' as const, sourcePrompt: 'Replace the performer in @video1 with @image1', sourcePromptOrigin: 'community-source-exact' as const, sourcePromptIssues: ['reference-image-input-required', 'reference-video-not-supported'] }]);
    await act(async () => root.render(<TemplatePage />));
    expect(root.container.queryAll(n => n.children.includes(t('public.TemplateRecipe.sourceVideoUnsupported'))).length).toBeGreaterThan(0);
    for (const key of ['slip.generate', 'libraryCreate.editBeforeGenerating', 'libraryCreate.useTemplate']) expect(controls(t(key))).toHaveLength(0);
});
test('the preview says it is a sample and states the length the video will actually have', async () => {
    mockFetch.mockResolvedValue([{ ...feed[0], durationSeconds: 10 }]);
    await act(async () => root.render(<TemplatePage />));
    expect(root.container.queryAll(n => n.children.includes(t('libraryCreate.previewSample', { seconds: '10' })))).toHaveLength(1);
    mockFetch.mockResolvedValue([{ ...feed[0], durationSeconds: 7 }]);
    await act(async () => { root.unmount(); root = createRoot(); });
    await act(async () => root.render(<TemplatePage />));
    expect(root.container.queryAll(n => n.children.includes(t('libraryCreate.previewSample', { seconds: '5' })))).toHaveLength(1);
});

test('O1 offer suppresses legacy runs-on, unsupported notice and CTAs even for unavailable legacy model', async () => {
    mockSwapRuntime = true; mockSwapOffer = { id: 'p-0', model: 'kling-o1-reference', credits: 47, durationSeconds: 5, images: 2, role: 'main character' };
    mockFetch.mockResolvedValue([{ ...feed[0], available: false, prompt: '@video1 unsupported' }]);
    jest.mocked(fetchCatalog).mockResolvedValue([]);
    await act(async () => root.render(<TemplatePage />));
    const output = () => root.container.queryAll(n => typeof n.props.children === 'string').map(n => n.props.children).join('\n');
    expect(output()).toContain('swap-composer'); expect(output()).toContain('swap-money-history');
    expect(output()).not.toContain(t('public.TemplateRecipe.sourceVideoUnsupported'));
    expect(output()).not.toContain(t('libraryCreate.runsOn', { model: 'Model' }));
    expect(controls(t('libraryCreate.useTemplate'))).toHaveLength(0);
    mockSwapOffer = null; await act(async () => root.render(<TemplatePage />));
    expect(output()).not.toContain('swap-composer'); expect(output()).toContain('swap-money-history');
    expect(output()).toContain(t('public.TemplateRecipe.sourceVideoUnsupported'));
    // With the build switch off (the default) the screen carries no swap node at all, even with an offer.
    mockSwapRuntime = false; mockSwapOffer = null; await act(async () => root.render(<TemplatePage />));
    expect(output()).not.toContain('swap-money-history');
});

test('the Motion tab lists the motion templates, and the last tab is called Effects', async () => {
    await act(async () => root.render(<Templates />));
    const tab = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'tab' && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
    expect(tab('Effects')).toHaveLength(1);
    await act(async () => tab('Motion')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockList.data.map((item: any) => item.id)).toEqual(MOTION_TEMPLATES.map(item => item.id));
});

test('the Collections tab lists the website\'s Studio projects', async () => {
    await act(async () => root.render(<Templates />));
    const tab = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'tab' && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
    await act(async () => tab('Collections')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockList.data.map((item: any) => item.id)).toEqual(STUDIO_PROJECTS.map(item => item.id));
});

test('the Trends tab lists the website\'s Trends', async () => {
    await act(async () => root.render(<Templates />));
    const tab = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'tab' && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
    await act(async () => tab('Trends')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockList.data.map((item: any) => item.id)).toEqual(TRENDS.map(item => item.id));
});

describe('CRUN template subjects', () => {
    const crunItem = (id: string, name: string, extra: object) => ({ catalogId: `kling:${id}`, id, providerTemplateId: id, name, category: 'Effects', minInputCount: 1, maxInputCount: 1, credits: 40, ...extra });
    const crunPage = { provider: 'kling', total: 4, page: 1, pageSize: 50, templates: [
        crunItem('wiggle_faces_pets', 'Wiggle Faces', { category: 'Pet', requirements: [{ label: 'Recommended Image Types', value: 'Single animal' }] }),
        crunItem('magic_carpet', 'Magic Carpet', { requirements: [{ label: 'Recommended Image Types', value: 'Single person' }] }),
        crunItem('giant_pet_hug', 'Giant Pet Hug', { minInputCount: 2, maxInputCount: 2, requirements: [{ label: 'Recommended Image Types', value: 'One image of a person, one image of an animal' }] }),
        crunItem('beverage', 'Bottle Pop', { requirements: [{ label: 'Recommended Image Types', value: 'Beverage product' }] }),
    ] };
    const tab = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'tab' && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function')[0];
    async function press(control: any) { await act(async () => control.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); }
    const names = () => mockList.data.map((item: any) => item.name);

    describe('previews', () => {
        const openCrun = async (provider: string) => {
            const templates = crunPage.templates.map(item => ({ ...item, previewKind: 'video', previewUrl: `https://preview/${item.id}.mp4` }));
            mockCrun.mockImplementation(async (asked: string) => require('../src/lib/crunTemplateSummary').parseCrunTemplateCatalog({ ...crunPage, provider: asked, templates }));
            await act(async () => root.render(<Templates />));
            await press(tab(t('templates.kind.crun')));
            if (provider !== 'Kling') await press(tab(provider));
            await showFirst(2);
        };

        test('Kling plays one large preview at a time, and a tap moves it to another tile', async () => {
            await openCrun('Kling');
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([true, false]);
            const before = mockList.extraData;
            await click(`${t('music.play')}, Magic Carpet`);
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, true]);
            expect(mockList.extraData).not.toBe(before); // the real list redraws its tiles when this changes
            await click(`${t('music.pause')}, Magic Carpet`);
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, false]);
        });

        test('a Kling clip that cannot load hands over to the next tile', async () => {
            await openCrun('Kling');
            await act(async () => mockPlayers[0].emit({ status: 'error' }));
            await act(async () => mockPlayers[1].emit({ status: 'error' }));
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, true]);
        });

        test('a supplier with small previews still plays every tile on screen', async () => {
            await openCrun('Seedance');
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([true, true]);
        });

        test.each(['Kling', 'Seedance'])('with Reduce Motion on no %s preview starts by itself, not even when the one being watched scrolls away', async provider => {
            reduceMotion(true);
            await openCrun(provider);
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, false]);
            const before = mockList.extraData;
            await click(`${t('music.play')}, Wiggle Faces`);
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([true, false]);
            expect(mockList.extraData).not.toBe(before);
            await click(`${t('music.play')}, Magic Carpet`);
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, true]);
            await showFirst(1);
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, false]);
            await showFirst(2);
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, false]);
        });

        test('with Reduce Motion on a supplier preview waits for another tap after the subject or the supplier changes', async () => {
            reduceMotion(true);
            await openCrun('Seedance');
            await click(`${t('music.play')}, Wiggle Faces`); expect(isPlaying('Wiggle Faces')).toBe(true);
            await pressTab(t('crunTemplates.subject.filter.people')); await pressTab(t('crunTemplates.subject.filter.all'));
            expect(controls(`${t('music.play')}, Wiggle Faces`)).toHaveLength(1);
            await click(`${t('music.play')}, Wiggle Faces`); expect(isPlaying('Wiggle Faces')).toBe(true);
            await pressTab('Kling');
            expect(controls(`${t('music.play')}, Wiggle Faces`)).toHaveLength(1);
        });

        test('a tapped Kling tile plays alone until none of it shows, then the first tile on screen takes over', async () => {
            await openCrun('Kling');
            const [top, next] = mockList.data; await report([top], [top, next]);
            await click(`${t('music.play')}, Magic Carpet`);
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, true]);
            await report([top]);
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([true, false]);
        });

        test('with Reduce Motion on a clip that cannot load goes back to its picture and no other tile takes over', async () => {
            reduceMotion(true);
            await openCrun('Kling');
            await click(`${t('music.play')}, Wiggle Faces`);
            await act(async () => mockPlayers[0].emit({ status: 'error' }));
            await act(async () => mockPlayers[1].emit({ status: 'error' }));
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, false]);
        });

        test('turning Reduce Motion on does not start the Kling tile that was paused last', async () => {
            await openCrun('Kling');
            await click(`${t('music.pause')}, Wiggle Faces`);
            await act(async () => reduceMotion(true));
            expect([isPlaying('Wiggle Faces'), isPlaying('Magic Carpet')]).toEqual([false, false]);
            expect(mockPlayers).toHaveLength(1);
        });
    });

    test('subject tabs narrow the loaded templates, show an empty note, and the run screen receives the subject', async () => {
        mockCrun.mockResolvedValue(require('../src/lib/crunTemplateSummary').parseCrunTemplateCatalog(crunPage));
        await act(async () => root.render(<Templates />));
        await press(tab(t('templates.kind.crun')));
        expect(names()).toEqual(['Wiggle Faces', 'Magic Carpet', 'Giant Pet Hug', 'Bottle Pop']);
        expect(root.container.queryAll(n => n.props.testID === 'crun-subject:pet')).toHaveLength(1);
        await press(tab(t('crunTemplates.subject.filter.pets'))); expect(names()).toEqual(['Wiggle Faces']);
        await press(tab(t('crunTemplates.subject.filter.people'))); expect(names()).toEqual(['Magic Carpet']);
        await press(tab(t('crunTemplates.subject.filter.personPet'))); expect(names()).toEqual(['Giant Pet Hug']);
        await press(tab(t('crunTemplates.subject.filter.other'))); expect(names()).toEqual(['Bottle Pop']);
        expect(mockList.ListEmptyComponent.props.children).toBe(t('crunTemplates.subject.emptyComplete'));
        await press(tab(t('crunTemplates.subject.filter.pets')));
        await act(async () => controls(t('crunTemplates.previewLabel', { name: 'Wiggle Faces' }))[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
        expect(mockRouter.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/create/catalog-template', params: expect.objectContaining({ catalogId: 'kling:wiggle_faces_pets', subject: 'pet' }) }));
    });

    test('the empty-filter note says "loaded yet" only while more pages remain (QA-P3-01)', async () => {
        const people = crunPage.templates.slice(1, 2);
        mockCrun.mockResolvedValue(require('../src/lib/crunTemplateSummary').parseCrunTemplateCatalog({ ...crunPage, total: 120, templates: people }));
        await act(async () => root.render(<Templates />));
        await press(tab(t('templates.kind.crun')));
        await press(tab(t('crunTemplates.subject.filter.pets')));
        expect(names()).toEqual([]);
        expect(mockList.ListEmptyComponent.props.children).toBe(t('crunTemplates.subject.empty'));
        await act(async () => root.unmount()); root = createRoot();
        mockCrun.mockResolvedValue(require('../src/lib/crunTemplateSummary').parseCrunTemplateCatalog({ ...crunPage, total: 1, templates: people }));
        await act(async () => root.render(<Templates />));
        await press(tab(t('templates.kind.crun')));
        await press(tab(t('crunTemplates.subject.filter.pets')));
        expect(mockList.ListEmptyComponent.props.children).toBe(t('crunTemplates.subject.emptyComplete'));
        expect(t('crunTemplates.subject.emptyComplete')).not.toMatch(/loaded yet/i);
    });
});
