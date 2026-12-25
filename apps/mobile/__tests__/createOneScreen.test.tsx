import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { templateParams } from '../src/lib/templateHandoff';
import { plural, t } from '../src/lib/i18n';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { ApiError } from '../src/lib/api';
import { createButtonText, isCreateButton } from './fixtures/createButton';

jest.setTimeout(20000);

// The one-screen Create layout (PLAN.md): header chip balance, prompt box, chip row, one status line, pinned price button.
let mockParams: Record<string, string>;
const mockScreenOptions: Record<string, any>[] = [];
const mockRequest = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void | (() => void)) => { const React = jest.requireActual('react'); React.useEffect(() => effect(), [effect]); }, Stack: { Screen: (props: { options: Record<string, any> }) => { mockScreenOptions.push(props.options); return null; } }, useRouter: () => ({ replace: jest.fn(), push: jest.fn() }), useLocalSearchParams: () => mockParams }));
jest.mock('../src/auth/AuthProvider', () => { const api = { request: (...args: unknown[]) => mockRequest(...args) }; const task = { user: 'A', current: () => true }; return { useAuth: () => ({ generation: 1, beginSessionTask: () => task, api }) }; });
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 1000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/signupDraft', () => ({ ...jest.requireActual('../src/lib/signupDraft'), firstRunEnabled: () => true }));
jest.mock('../src/lib/createDraftStore', () => ({ connectDraftAccount: jest.fn(), restoreSignupDraft: jest.fn().mockResolvedValue(null), loadDraft: jest.fn().mockResolvedValue(null), saveDraft: jest.fn().mockResolvedValue(undefined), clearDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
// A picker with local state: if the attach panel unmounted it on close, the count would reset.
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => {
    const React = jest.requireActual('react'); const { Pressable } = jest.requireActual('react-native');
    const [picks, setPicks] = React.useState(0);
    return <Pressable testID="picker-probe" accessibilityRole="button" accessibilityLabel={`picks ${picks}`} onPress={() => setPicks((n: number) => n + 1)} />;
} }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => {}, hasAgreed: async () => true } }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable];

const image: CatalogModel = { id: 'nano-banana', name: 'Nano Banana Pro', modality: 'text-to-image', credits: 338, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 800 } } } };
const video: CatalogModel = { ...image, id: 'clip', name: 'Veo 3.1 Fast', modality: 'text-to-video', credits: 7, durations: [5, 10], capabilities: { inputs: { prompt: { max: 800 }, aspect_ratio: { values: ['16:9', '9:16'] } } } };
const video2: CatalogModel = { ...video, id: 'clip-2', name: 'Kling 2.6' };
const withImage: CatalogModel = { ...image, id: 'edit', name: 'Photo Edit', credits: 20, capabilities: { inputs: { prompt: { max: 800 } }, media: { image: { required: false } } } };
const swap: CatalogModel = { ...video, id: 'swap-recast', name: 'Swap', durations: [], capabilities: { inputs: { prompt: { max: 5 } } } };
let root: Root;
const all = () => root.container.queryAll(() => true);
const texts = () => all().flatMap(n => n.children.filter((c): c is string => typeof c === 'string'));
const byTestID = (testID: string) => all().filter(n => n.props.testID === testID);
const button = (match: (label: string) => boolean) => all().find(n => n.props.accessibilityRole === 'button' && typeof n.props.accessibilityLabel === 'string' && match(n.props.accessibilityLabel));
const press = async (node: TestInstance | undefined) => { expect(node).toBeDefined(); await act(async () => { node!.props.onClick({ nativeEvent: {} }); }); };
const openSheets = () => all().filter(n => n.props.presentationStyle === 'pageSheet' && n.props.visible === true);
const inScroll = (node: TestInstance) => { for (let p = node.parent; p; p = p.parent) if (String(p.type).includes('ScrollView')) return true; return false; };
const open = async (modelId: string, prompt = 'A red kite') => { mockParams = { modelId, prompt }; await act(async () => root.render(<Create />)); };
const generateButton = () => button(isCreateButton);

beforeEach(async () => {
    resetCacheUser(); const storage = createMemoryStorage(); await bindCacheUser('one-screen-owner', createCache(storage), storage, createMemoryStorage());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockRequest.mockReset();
    jest.mocked(fetchCatalog).mockResolvedValue([image, video, video2, withImage, swap]);
});
afterEach(async () => { await act(async () => root.unmount()); });

test('the primary button sits in the pinned footer, outside the scroll content, and names the server price', async () => {
    await open('nano-banana');
    const primary = generateButton()!;
    expect(primary).toBeDefined();
    expect(inScroll(primary)).toBe(false);
    expect(primary.props.accessibilityLabel).toContain(plural('form.costs', 338));
    expect(texts()).toContain(createButtonText('image', 338));
    // The prompt itself is inside the scrolling form, so the check above is not vacuous.
    const prompt = all().find(n => n.props.accessibilityLabel === t('mobile.prompt') && n.props.onChangeText)!;
    expect(inScroll(prompt)).toBe(true);
});

test('the form does not repeat the Terms under the Create button', async () => {
    await open('nano-banana');
    expect(generateButton()).toBeDefined();
    expect(texts().join(' ')).not.toMatch(/\bTerms\b|Commercial use/);
    expect(button(label => /\bTerms\b/.test(label))).toBeUndefined();
});

test('the default form has no in-body balance and no receipt or cost card', async () => {
    await open('nano-banana');
    expect(texts()).not.toContain(t('create.workspace.balance', { credits: '1000' }));
    expect(texts().some(s => s.includes('1000'))).toBe(false);
    expect(byTestID('create-receipt')).toHaveLength(0);
    expect(texts()).not.toContain(plural('library.cost', 338));
    expect(texts()).not.toContain(t('create.workspace.cost', { credits: '338' }));
    expect(texts()).not.toContain(t('create.receipt.refund'));
});

test('every chip in the row is labelled, and each one drops its own list down on the page: nothing covers the form', async () => {
    await open('clip');
    const [row] = byTestID('create-option-chips');
    expect(row).toBeDefined();
    const chips = row.queryAll(n => typeof n.props.accessibilityLabel === 'string');
    expect(chips.map(c => c.props.accessibilityLabel)).toEqual([
        `${t('create.model')}: Veo 3.1 Fast`,
        `${t('chat.make.length')}: ${plural('form.seconds', 5)}`,
        `${t('opt.aspect')}: ${chips[2].props.accessibilityLabel.split(': ')[1]}`,
        t('create.composer.more'),
    ]);
    const [modelChip, ...listChips] = chips;
    await press(modelChip);
    expect(byTestID('model-dropdown')).toHaveLength(1);
    expect(openSheets()).toHaveLength(0);
    await press(modelChip);
    expect(byTestID('model-dropdown')).toHaveLength(0);
    expect(modelChip.props.accessibilityHint).toBe(t('create.composer.opensOptions'));
    for (const chip of listChips) {
        expect(chip.props.accessibilityLabel).toMatch(/^.+(: .+)?$/);
        expect(chip.props.accessibilityRole).toBe('button');
        expect(chip.props.accessibilityHint).toBe(t('create.composer.opensOptions'));
        expect(chip.props.accessibilityState.expanded).toBe(false);
        await press(chip);
        expect(byTestID('option-list')).toHaveLength(1); // the list before it closed
        expect(chip.props.accessibilityState.expanded).toBe(true);
        expect(openSheets()).toHaveLength(0);
    }
    // One list at a time, the Model list included.
    await press(modelChip);
    expect(byTestID('option-list')).toHaveLength(0); expect(byTestID('model-dropdown')).toHaveLength(1);
    await press(listChips[0]);
    expect(byTestID('model-dropdown')).toHaveLength(0); expect(byTestID('option-list')).toHaveLength(1);
    await press(listChips[0]);
    expect(byTestID('option-list')).toHaveLength(0);
});

test('the shape changes on the same screen: the words and the price stay, the chip shows the new shape and the list closes', async () => {
    await open('clip', 'A red kite');
    const shapeChip = () => button(label => label.startsWith(`${t('opt.aspect')}: `))!;
    const words = () => all().find(n => n.props.accessibilityLabel === t('mobile.prompt') && n.props.onChangeText)!.props.value;
    const price = generateButton()!.props.accessibilityLabel;
    await press(shapeChip());
    expect(words()).toBe('A red kite'); expect(generateButton()!.props.accessibilityLabel).toBe(price);
    const shapes = all().filter(n => n.props.accessibilityRole === 'radio');
    expect(shapes.filter(n => n.props.accessibilityState.checked)).toHaveLength(1);
    const other = shapes.find(n => !n.props.accessibilityState.checked)!, name = other.props.accessibilityLabel;
    await press(other);
    expect(shapeChip().props.accessibilityLabel).toBe(`${t('opt.aspect')}: ${name}`);
    expect(byTestID('option-list')).toHaveLength(0); expect(words()).toBe('A red kite');
});

test('the Duration list shows each length with its catalog figure', async () => {
    await open('clip');
    expect(texts()).not.toContain(t('create.lengthCost', { value1: '10', credits: '14' }));
    await press(button(label => label === `${t('chat.make.length')}: ${plural('form.seconds', 5)}`));
    expect(texts()).toContain(t('create.lengthCost', { value1: '10', credits: '14' }));
});

test('icon buttons have a label and draw their icon at 20 pt, chip arrows at 16', async () => {
    await open('edit');
    const attach = button(label => label === t('create.workspace.references'));
    const enhance = button(label => label === t('create.workspace.promptWriter'));
    for (const [node, icon] of [[attach, 'icon:paperclip'], [enhance, 'icon:sparkle']] as const) {
        expect(node).toBeDefined();
        expect(String(node!.props.accessibilityLabel).trim()).not.toBe('');
        const [drawn] = node!.queryAll(n => n.props.testID === icon);
        expect(drawn).toBeDefined();
        expect(RN.StyleSheet.flatten(drawn.props.style)).toMatchObject({ width: 20, height: 20 });
    }
    const [row] = byTestID('create-option-chips');
    const icons = row.queryAll(n => String(n.props.testID).startsWith('icon:'));
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) {
        const size = icon.props.testID === 'icon:caretDown' ? 16 : 20;
        expect(RN.StyleSheet.flatten(icon.props.style)).toMatchObject({ width: size, height: size });
    }
});

test('the status line is absent with nothing to say and appears once with an error', async () => {
    await open('nano-banana');
    expect(byTestID('create-status')).toHaveLength(0);
    mockRequest.mockImplementation(async (path: string) => { if (!path.includes('/generations')) return {}; throw new ApiError(500, 'provider_down', {}); });
    await press(generateButton());
    expect(byTestID('create-status')).toHaveLength(1);
});

test('a model list left open when Create is pressed stays closed after the run ends', async () => {
    await open('nano-banana');
    mockRequest.mockImplementation(async (path: string) => { if (!path.includes('/generations')) return {}; throw new ApiError(500, 'provider_down', {}); });
    await press(button(label => label.startsWith(`${t('create.model')}: `)));
    expect(byTestID('model-dropdown')).toHaveLength(1);
    await press(generateButton());
    expect(byTestID('create-status')).toHaveLength(1);
    expect(byTestID('model-dropdown')).toHaveLength(0);
});

test('a swap model with an error shows the error line and the consent caption together', async () => {
    await open('swap-recast', 'A red kite over the sea');
    expect(byTestID('create-status')).toHaveLength(1);
    const [status] = byTestID('create-status');
    const line = status.queryAll(() => true).flatMap(n => n.children.filter((c): c is string => typeof c === 'string'));
    expect(line).toEqual([t('public.TemplateRecipe.promptTooLong', { count: 23, max: 5 })]);
    expect(texts()).toContain(t('app.create.swapConsentNotice'));
});

test('the attach panel stays mounted when closed, so a picker keeps its state on reopening', async () => {
    await open('edit');
    const panel = () => byTestID('create-attach-panel')[0];
    const hidden = () => RN.StyleSheet.flatten(panel().props.style).display === 'none';
    expect(panel()).toBeDefined();
    expect(hidden()).toBe(true);
    await press(button(label => label === t('create.workspace.references')));
    expect(hidden()).toBe(false);
    await press(button(label => label === 'picks 0'));
    expect(button(label => label === 'picks 1')).toBeDefined();
    await press(panel().queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('common.close'))[0]);
    expect(panel()).toBeDefined();
    expect(hidden()).toBe(true);
    await press(button(label => label === t('create.workspace.references')));
    expect(hidden()).toBe(false);
    expect(byTestID('picker-probe').map(n => n.props.accessibilityLabel)).toEqual(['picks 1']);
});

test('a template that hides its prompt still offers attaching: a References chip opens the attach panel', async () => {
    const refsChip = () => byTestID('create-option-chips')[0].queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('create.workspace.references'));
    await open('clip');
    expect(refsChip()).toHaveLength(0); // the prompt box has its own paperclip
    mockParams = { modelId: 'clip', prompt: 'A red kite', tid: 'paper', ...templateParams({ title: 'Paper', needs: null, posterUrl: null }) };
    await act(async () => root.render(<Create />));
    expect(all().some(n => n.props.accessibilityLabel === t('mobile.prompt'))).toBe(false);
    expect(refsChip()).toHaveLength(1);
    await press(refsChip()[0]);
    expect(byTestID('create-attach-panel')[0].props.accessibilityViewIsModal).toBe(false);
});

test('inline attachments preserve the Create header and back gesture', async () => {
    await open('edit');
    const screens = mockScreenOptions;
    expect(screens.at(-1)?.headerRight).toEqual(expect.any(Function));
    await press(button(label => label === t('create.workspace.references')));
    expect(screens.at(-1)).toMatchObject({ headerBackVisible: true, gestureEnabled: true });
    expect(screens.at(-1)?.headerRight).toEqual(expect.any(Function));
    await press(byTestID('create-attach-panel')[0].queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('common.close'))[0]);
    expect(screens.at(-1)).toMatchObject({ headerBackVisible: true, gestureEnabled: true });
});

test('a blocking reason outranks the notices on the status line', async () => {
    await open('nano-banana', 'x'.repeat(801));
    const [status] = byTestID('create-status');
    const line = status.queryAll(() => true).flatMap(n => n.children.filter((c): c is string => typeof c === 'string'));
    expect(line).toEqual([t('public.TemplateRecipe.promptTooLong', { count: 801, max: 800 })]);
});

test('the chip row wraps onto a new line instead of hiding chips past the screen edge', async () => {
    await open('clip');
    const [row] = byTestID('create-option-chips');
    expect(row.props.horizontal).toBeUndefined();
    expect(RN.StyleSheet.flatten(row.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
});

test('a chip never grows wider than the row, so a long value ellipsizes', async () => {
    await open('clip');
    const [row] = byTestID('create-option-chips');
    const chip = row.queryAll(n => n.props.accessibilityRole === 'button')[0];
    expect(RN.StyleSheet.flatten(chip.props.style)).toMatchObject({ maxWidth: '100%' });
});
