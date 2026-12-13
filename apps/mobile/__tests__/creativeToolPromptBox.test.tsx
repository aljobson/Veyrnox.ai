import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import CreativeFeatureDetail from '../src/app/(app)/features/[slug]';
import { CREATE_LOOK } from '../src/components/create/createLook';
import { CREATIVE_FEATURES } from '../src/lib/creativeFeatures';
import { t } from '../src/lib/i18n';

const mockPush = jest.fn(), mockReplace = jest.fn(), mockScreen = { slug: '', focused: true };
let mockLive = true;
jest.mock('expo-router', () => ({ useIsFocused: () => mockScreen.focused, useFocusEffect: () => undefined, Stack: { Screen: () => null },
    useLocalSearchParams: () => ({ slug: mockScreen.slug }), useRouter: () => ({ push: mockPush, replace: mockReplace }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: {} }) }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({ addListener: () => ({ remove: () => undefined }) }), VideoView: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'),
    fetchCatalog: async () => mockLive ? jest.requireActual('../src/lib/creativeFeatures').CREATIVE_FEATURES.map((f: any) => ({ id: f.model, credits: 1 })) : [] }));
jest.mock('../src/lib/sources', () => ({ ...jest.requireActual('../src/lib/sources'), requiredNamedSlots: (_: unknown, media: string[]) => media.map(slot => ({ slot, required: true })) }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: (props: any) => jest.requireActual('react').createElement('SourcePicker', props) }));
void [RN.View, RN.Pressable, RN.Text, RN.ScrollView, RN.TextInput];
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const open = async (slug: string) => { mockScreen.slug = slug; root = createRoot(); await act(async () => root.render(<CreativeFeatureDetail />)); };
const find = (test: (p: any) => boolean) => root.container.queryAll(n => test(n.props))[0];
const improve = () => find(p => p.accessibilityRole === 'button' && p.accessibilityLabel === t('create.workspace.promptWriter'));
const box = () => find(p => p.onChangeText && p.maxLength === 1000);
const write = async (text: string) => { const field = box(); await act(async () => field.props.onChangeText(text)); };
const press = async (node: any) => { await act(async () => node.props.onClick({ stopPropagation() {}, nativeEvent: {} })); };
beforeEach(() => { mockPush.mockClear(); mockReplace.mockClear(); mockScreen.focused = true; mockLive = true; });
afterEach(async () => { await act(async () => root.unmount()); });

test.each(CREATIVE_FEATURES.map(f => f.slug))('%s has the website box: Improve is dimmed while empty, and no microphone yet', async slug => {
    await open(slug);
    const tool = CREATIVE_FEATURES.find(f => f.slug === slug)!;
    expect(box().props).toMatchObject({ accessibilityLabel: tool.input, placeholder: tool.placeholder, maxLength: 1000 });
    expect(improve().queryAll(n => n.props.testID === 'icon:sparkle')).toHaveLength(1);
    expect(improve().props.accessibilityState).toMatchObject({ disabled: true });
    expect(RN.StyleSheet.flatten(improve().props.style).opacity).toBe(CREATE_LOOK.disabledOpacity);
    await write('   ');
    expect(improve().props.accessibilityState).toMatchObject({ disabled: true });
    await write('Pale stone');
    expect(improve().props.accessibilityState).toMatchObject({ disabled: false });
    expect(root.container.queryAll(n => n.props.testID === 'icon:microphone')).toHaveLength(0);
});

test('the box has the website corners, and an accent outline while you type', async () => {
    await open('product-image-generator');
    const card = () => root.container.queryAll(n => RN.StyleSheet.flatten(n.props.style)?.borderRadius === CREATE_LOOK.boxRadius)[0];
    const resting = RN.StyleSheet.flatten(card().props.style).borderColor;
    await act(async () => box().props.onFocus({ nativeEvent: {} }));
    expect(RN.StyleSheet.flatten(card().props.style).borderColor).not.toBe(resting);
    await act(async () => box().props.onBlur({ nativeEvent: {} }));
    expect(RN.StyleSheet.flatten(card().props.style).borderColor).toBe(resting);
});

test('the counter follows the text and the text stops at 1000', async () => {
    await open('product-image-generator');
    await write('x'.repeat(1200));
    expect(box().props.value).toHaveLength(1000);
    expect(root.container.queryAll(n => n.children.join('') === '1000/1000').length).toBeGreaterThan(0);
});

test('Improve hands over the typed text, with the model only when it is live', async () => {
    await open('product-image-generator');
    await write('Pale stone');
    await press(improve());
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/chat/skills', params: { skill: 'prompt-writer', prompt: 'Pale stone', modelId: 'nano-banana-pro-edit-grsai' } });
    await act(async () => root.unmount());
    mockLive = false;
    await open('product-image-generator');
    await write('Pale stone');
    await press(improve());
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/chat/skills', params: { skill: 'prompt-writer', prompt: 'Pale stone' } });
    expect(mockReplace).not.toHaveBeenCalled();
});

test('coming back from the Prompt writer keeps the text and the chosen files', async () => {
    await open('product-image-generator');
    const file = { slot: 'image', origin: 'asset', asset_id: 'job_1' };
    const picker = () => root.container.queryAll(n => n.type === 'SourcePicker')[0];
    await act(async () => picker().props.onReferences([file]));
    await write('Pale stone');
    await press(improve());
    for (const focused of [false, true]) { mockScreen.focused = focused; await act(async () => root.render(<CreativeFeatureDetail />)); }
    expect(box().props.value).toBe('Pale stone');
    expect(picker().props.references).toEqual([file]);
});
