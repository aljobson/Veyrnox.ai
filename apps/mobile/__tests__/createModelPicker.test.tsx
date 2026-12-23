import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { readCreativeSourceHandoff } from '../src/lib/creativeSourceHandoff';
import { fetchPremiumModels } from '../src/lib/premiumModels';
import { plural, t } from '../src/lib/i18n';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { templateParams } from '../src/lib/templateHandoff';
import { ModelDropdown } from '../src/components/create/ModelDropdown';
// The one-screen layout mounts more on first render (attach panel); give a loaded machine the same room as createReceipt.
jest.setTimeout(20000);
const mockReplace = jest.fn();
let mockParams: Record<string, string>;
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void | (() => void)) => { const React = jest.requireActual('react'); React.useEffect(() => effect(), [effect]); }, Stack: { Screen: () => null }, useRouter: () => ({ replace: mockReplace, push: jest.fn() }), useLocalSearchParams: () => mockParams }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ beginSessionTask: () => ({ user: 'A', current: () => true }), api: {} }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
jest.mock('../src/lib/premiumModels', () => ({ fetchPremiumModels: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 1000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/createDraftStore', () => ({ restoreSignupDraft: jest.fn().mockResolvedValue(null), loadDraft: jest.fn().mockResolvedValue(null), saveDraft: jest.fn().mockResolvedValue(undefined), clearDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => null }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable];

const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
const image = (id: string, name: string, credits: number, extra: Partial<CatalogModel> = {}): CatalogModel => ({ id, name, modality: 'text-to-image', credits, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 800 } } }, ...extra });
const banana = image('nano-banana', 'Nano Banana', 2);
const sana = image('sana', 'Sana v1.5 4.8B', 1);
const seedream = image('seedream-v4', 'Seedream v4', 6);
const veo = image('veo', 'Veo 3.1 Lite', 4, { modality: 'text-to-video', durations: [8] });
let root: Root;
const byLabel = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label);
// One-screen Create: the model row became the Model chip, labelled "<Setting>: <value>".
const modelChipLabel = (name: string) => `${t('create.model')}: ${name}`;
const modelChip = () => root.container.queryAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith(`${t('create.model')}: `));
const modelRow = () => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === modelChipLabel('Nano Banana'));
const listOpen = () => root.container.queryAll(n => n.props.testID === 'model-dropdown').length > 0;
const secondScreen = () => root.container.queryAll(n => n.props.presentationStyle !== undefined && n.props.visible === true).length > 0;
const render = async () => act(async () => root.render(<Create />));

beforeEach(async () => {
    resetCacheUser(); const storage = createMemoryStorage(); await bindCacheUser('picker-owner', createCache(storage), storage, createMemoryStorage());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockReplace.mockClear();
    mockParams = { modelId: banana.id, prompt: 'A red kite over the sea' };
    jest.mocked(fetchCatalog).mockResolvedValue([seedream, banana, veo, sana]);
});
afterEach(async () => { await act(async () => root.unmount()); });

test('the Model chip drops down every image model with its catalog price, on the same page', async () => {
    await render();
    expect(listOpen()).toBe(false);
    await act(async () => modelRow()[0].props.onClick(event));
    expect(listOpen()).toBe(true);
    expect(secondScreen()).toBe(false);
    expect(byLabel(t('mobile.prompt')).length).toBeGreaterThan(0);
    expect(modelRow()[0].props.accessibilityState).toMatchObject({ expanded: true });
    for (const [m, price] of [[sana, 1], [banana, 2], [seedream, 6]] as const) {
        expect(byLabel(`${m.name}, ${plural('create.from', price)}`)).toHaveLength(1);
    }
    expect(root.container.queryAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Veo'))).toHaveLength(0);
});

test('a video model that needs a photo is listed without one attached, and its form asks for the photo', async () => {
    const photo = image('kling-photo', 'Kling Photo', 23, { modality: 'image-to-video', durations: [5], capabilities: { inputs: { prompt: { max: 800 } }, media: { image: { required: true } } } });
    jest.mocked(fetchCatalog).mockResolvedValue([veo, photo]);
    mockParams = { modelId: veo.id, prompt: 'A red kite over the sea' };
    await render();
    await act(async () => byLabel(modelChipLabel(veo.name))[0].props.onClick(event));
    await act(async () => byLabel(`Kling Photo, ${plural('create.from', 23)}`)[0].props.onClick(event));
    expect(mockReplace.mock.calls[0][0].params).toMatchObject({ modelId: photo.id, prompt: 'A red kite over the sea' });
    await act(async () => root.unmount()); root = createRoot();
    mockParams = { modelId: photo.id, prompt: 'A red kite over the sea' };
    await render();
    expect(root.container.queryAll(n => n.props.testID === 'create-readiness' && n.queryAll(line => String(line.props.children).startsWith('• ')).length === 1).length).toBeGreaterThan(0);
});

test('a Premium video model is listed with its tag and cannot be picked', async () => {
    const premium = image('veo-premium', 'Veo 3.1 (8s)', 90, { modality: 'text-to-video', durations: [5], gated: true });
    jest.mocked(fetchPremiumModels).mockResolvedValueOnce([premium]);
    const onPick = jest.fn();
    await act(async () => root.render(<ModelDropdown visible models={[veo]} currentId={veo.id} freeLeft={{}} onPick={onPick} />));
    const row = byLabel(`Veo 3.1 (8s), ${plural('create.from', 90)}, ${t('projectHome.premiumClosed')}`);
    expect(row).toHaveLength(1);
    expect(row[0].props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => row[0].props.onClick?.(event));
    expect(onPick).not.toHaveBeenCalled();
});

test('the Model chip is the one way to the picker and says it opens options', async () => {
    await render();
    expect(byLabel(`${t('create.workspace.settingsMeta')}. ${t('chat.model.change')}`)).toHaveLength(0);
    expect(modelRow()).toHaveLength(1);
    expect(modelRow()[0].props.accessibilityHint).toBe(t('create.composer.opensOptions'));
});

test('picking another model reopens Create on it and keeps the prompt', async () => {
    await render();
    await act(async () => modelRow()[0].props.onClick(event));
    await act(async () => byLabel(`${seedream.name}, ${plural('create.from', 6)}`)[0].props.onClick(event));
    expect(mockReplace).toHaveBeenCalledTimes(1);
    const route = mockReplace.mock.calls[0][0];
    expect(route).toMatchObject({ pathname: '/create/[modelId]', params: { modelId: seedream.id, prompt: 'A red kite over the sea' } });
    expect(readCreativeSourceHandoff(route.params.sourceHandoff, route.params.recipe, seedream.id)?.modelId).toBe(seedream.id);
});

test('picking the current model only closes the list', async () => {
    await render();
    await act(async () => modelRow()[0].props.onClick(event));
    await act(async () => byLabel(`${banana.name}, ${plural('create.from', 2)}`)[0].props.onClick(event));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(listOpen()).toBe(false);
});

test('opening the list scrolls the form so the Model chip and the list are both in view', async () => {
    const scrollTo = jest.spyOn(RN.ScrollView.prototype as unknown as { scrollTo: (to: object) => void }, 'scrollTo').mockImplementation(() => {});
    const layout = (y: number) => ({ nativeEvent: { layout: { x: 0, y, width: 360, height: 100 } } });
    await render();
    await act(async () => root.container.queryAll(n => n.props.testID === 'create-option-chips')[0].props.onLayout(layout(400)));
    await act(async () => modelRow()[0].props.onClick(event));
    expect(scrollTo).not.toHaveBeenCalled();
    const list = root.container.queryAll(n => n.props.testID === 'model-dropdown')[0].parent!;
    await act(async () => list.props.onLayout(layout(512)));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo.mock.calls[0][0]).toMatchObject({ y: 388 });
    scrollTo.mockRestore();
});

test('pressing the Model chip again closes the list', async () => {
    await render();
    expect(modelRow()[0].props.accessibilityState).toMatchObject({ expanded: false });
    await act(async () => modelRow()[0].props.onClick(event));
    await act(async () => modelRow()[0].props.onClick(event));
    expect(listOpen()).toBe(false);
    expect(mockReplace).not.toHaveBeenCalled();
});

test('a template keeps its model as the default and can still be changed', async () => {
    mockParams = { ...mockParams, ...templateParams({ title: 'Paper', needs: null, posterUrl: null }), tid: 'paper', tmodel: banana.id };
    await render();
    expect(modelRow()).toHaveLength(1);
});

test('a Tools recipe keeps its fixed model', async () => {
    mockParams = { ...mockParams, recipe: 'ai-avatar-generator' };
    await render();
    expect(byLabel(`${t('create.workspace.settingsMeta')}. ${t('chat.model.change')}`)).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.endsWith(t('chat.model.change')))).toHaveLength(0);
    // The chip still names the model but cannot be pressed.
    expect(modelChip()).toHaveLength(1);
    expect(modelChip()[0].props.accessibilityRole).toBeUndefined();
});

test('with only one model of the kind there is no picker', async () => {
    jest.mocked(fetchCatalog).mockResolvedValue([banana, veo]);
    await render();
    expect(modelRow()).toHaveLength(0);
    expect(modelChip().map(n => n.props.accessibilityLabel)).toEqual([modelChipLabel('Nano Banana')]);
});

test('a switch that fails keeps the form and says so', async () => {
    mockReplace.mockImplementationOnce(() => { throw new Error('navigation refused'); });
    await render();
    await act(async () => modelRow()[0].props.onClick(event));
    await act(async () => byLabel(`${seedream.name}, ${plural('create.from', 6)}`)[0].props.onClick(event));
    expect(root.container.queryAll(n => n.children.includes(t('form.modelLoad'))).length).toBeGreaterThan(0);
    expect(modelRow()).toHaveLength(1);
});

describe('price range chips (m3c)', () => {
    const tierChip = (key: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t(key));
    const listed = () => [sana, banana, seedream].filter(m => byLabel(`${m.name}, ${plural('create.from', m.credits)}`).length > 0).map(m => m.id);
    const sheet = (visible: boolean, models: CatalogModel[] = [sana, banana, seedream]) => <ModelDropdown visible={visible} models={models} currentId={banana.id} freeLeft={{}} onPick={() => undefined} />;
    test('Any price is the default and lists every model, with chips as selectable buttons', async () => {
        await act(async () => root.render(sheet(true)));
        for (const key of ['create.tier.all', 'create.tier.low', 'create.tier.medium', 'create.tier.high']) expect(tierChip(key)).toHaveLength(1);
        expect(tierChip('create.tier.all')[0].props.accessibilityState).toMatchObject({ selected: true });
        expect(tierChip('create.tier.low')[0].props.accessibilityState).toMatchObject({ selected: false });
        expect(listed()).toEqual([sana.id, banana.id, seedream.id]);
    });
    test('a tier filters the list and always keeps the current model', async () => {
        await act(async () => root.render(sheet(true)));
        await act(async () => tierChip('create.tier.high')[0].props.onClick(event));
        expect(tierChip('create.tier.high')[0].props.accessibilityState).toMatchObject({ selected: true });
        expect(listed()).toEqual([banana.id, seedream.id]);
        await act(async () => tierChip('create.tier.low')[0].props.onClick(event));
        expect(listed()).toEqual([sana.id, banana.id]);
    });
    test('reopening the list resets the filter to Any price', async () => {
        await act(async () => root.render(sheet(true)));
        await act(async () => tierChip('create.tier.high')[0].props.onClick(event));
        await act(async () => root.render(sheet(false)));
        await act(async () => root.render(sheet(true)));
        expect(tierChip('create.tier.all')[0].props.accessibilityState).toMatchObject({ selected: true });
        expect(listed()).toEqual([sana.id, banana.id, seedream.id]);
    });
    test('fewer than three prices hide the chips', async () => {
        await act(async () => root.render(sheet(true, [sana, banana])));
        expect(tierChip('create.tier.all')).toHaveLength(0);
        expect(byLabel(t('create.tierLabel'))).toHaveLength(0);
    });
});

describe('Find a model, as on the website', () => {
    const photo = image('kling-photo', 'Kling Photo', 23, { modality: 'image-to-video', capabilities: { inputs: { prompt: { max: 800 } }, media: { image: { required: true } } } });
    const sheet = (visible = true, models: CatalogModel[] = [sana, banana, seedream]) => <ModelDropdown visible={visible} models={models} currentId={banana.id} freeLeft={{}} onPick={() => undefined} />;
    const box = () => root.container.queryAll(n => n.props.testID === 'model-search' && typeof n.props.onChangeText === 'function')[0];
    const find = (text: string) => act(async () => { box().props.onChangeText(text); });
    const press = (label: string) => act(async () => { byLabel(label).find(n => n.props.accessibilityRole === 'button')!.props.onClick(event); });
    const listed = (models = [sana, banana, seedream]) => models.filter(m => byLabel(`${m.name}, ${plural('create.from', m.credits)}`).length > 0).map(m => m.id);
    const shows = (words: string) => root.container.queryAll(n => n.children.includes(words)).length > 0;
    test('the box has its name and lists only what matches, whatever the letters or spaces', async () => {
        await act(async () => root.render(sheet()));
        expect(shows(t('app.create.modelPicker.find'))).toBe(true);
        expect(box().props).toMatchObject({ accessibilityLabel: t('app.create.modelPicker.search'), placeholder: t('app.create.modelPicker.search') });
        await find('  SEEDream ');
        expect(listed()).toEqual([seedream.id]);
    });
    test('a model that needs a photo is found by what it needs', async () => {
        await act(async () => root.render(sheet(true, [banana, photo])));
        await find('image ref');
        expect(listed([banana, photo])).toEqual([photo.id]);
    });
    test('the clear button is there only with words, and brings the list back', async () => {
        await act(async () => root.render(sheet()));
        expect(byLabel(t('app.create.modelPicker.clear'))).toHaveLength(0);
        await find('sana');
        await press(t('app.create.modelPicker.clear'));
        expect(box().props.value).toBe(''); expect(listed()).toHaveLength(3);
        expect(byLabel(t('app.create.modelPicker.clear'))).toHaveLength(0);
    });
    test('no match says so and offers every model again, also from a price range', async () => {
        const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
        await act(async () => root.render(sheet()));
        await press(t('create.tier.low')); await find('zzz');
        expect(listed()).toEqual([]);
        expect(shows(t('app.create.modelPicker.none'))).toBe(true); expect(shows(t('app.create.modelPicker.noneHelp'))).toBe(true);
        expect(announce).toHaveBeenCalledWith(t('app.create.modelPicker.none'));
        await press(t('app.create.modelPicker.showAll'));
        expect(box().props.value).toBe(''); expect(listed()).toHaveLength(3); expect(shows(t('app.create.modelPicker.none'))).toBe(false);
        announce.mockRestore();
    });
    test('opening the list again starts with an empty box', async () => {
        await act(async () => root.render(sheet())); await find('sana');
        await act(async () => root.render(sheet(false))); await act(async () => root.render(sheet()));
        expect(box().props.value).toBe(''); expect(listed()).toHaveLength(3);
    });
});
