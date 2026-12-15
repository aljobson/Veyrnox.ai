import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/(tabs)/create';
import Models from '../src/app/(app)/models';
import Tools from '../src/app/(app)/create/tools';
import { fetchPremiumModels } from '../src/lib/premiumModels';
import { type CatalogModel } from '../src/lib/media';
import { t } from '../src/lib/i18n';
const mockPush = jest.fn();
const mockOpen: CatalogModel = { id: 'open', name: 'Open image tool', modality: 'image-to-image', credits: 4, durations: [], gated: false, capabilities: { media: { image: { required: true } } } };
const mockPremium: CatalogModel = { ...mockOpen, id: 'premium', name: 'Gated image', gated: true };
const mockPrompt: CatalogModel = { id: 'prompt-image', name: 'Prompt image', modality: 'text-to-image', credits: 2, durations: [], gated: false, capabilities: { inputs: { prompt: {} } } };
const mockVideo: CatalogModel = { id: 'long-video', name: 'Ten second video', modality: 'text-to-video', credits: 7, durations: [10, 20], gated: false, capabilities: { inputs: { prompt: {} } } };
jest.mock('expo-router', () => ({ Link: ({ href, children }: any) => require('react').cloneElement(children, { onPress: () => mockPush(href) }), useRouter: () => ({ push: mockPush }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: async () => [mockOpen], fetchAllCatalog: async () => [mockOpen, mockPremium, mockVideo], fetchCatalogCached: async (cb: any) => { cb([mockOpen, mockPrompt]); return [mockOpen, mockPrompt]; } }));
jest.mock('../src/lib/premiumModels');
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}) }));
jest.mock('../src/lib/montage', () => ({ fetchAgentListing: async () => null }));
jest.mock('../src/lib/firstGoalStore', () => ({ readFirstGoal: async () => 'skipped', writeFirstGoal: async () => undefined, homeStartRecorded: () => false })); // the first-goal question is already answered
jest.mock('../src/auth/AuthProvider', () => { const api = {}; return { useAuth: () => ({ api }) }; }); // a stable client, so the first-goal effect runs once
jest.mock('../src/lib/firstGoalSync', () => ({ fetchRemoteFirstGoal: async () => ({ kind: 'unavailable' }), pushFirstGoal: jest.fn(async () => undefined) })); // the server is not asked here
jest.mock('react-native/Libraries/Lists/FlatList', () => ({ __esModule: true, default: (props: any) => {
    const React = require('react'); const { View } = require('react-native');
    return React.createElement(View, null, props.ListHeaderComponent, ...props.data.map((item: any) => React.createElement(View, { key: item.id }, props.renderItem({ item }))), props.ListFooterComponent);
} }));
// The form has its own tests; here it only says what the tab asked it to show.
jest.mock('../src/components/create/CreateForm', () => ({ CreateForm: ({ entry, host }: any) => {
    const { createElement: h } = require('react'); const { View } = require('react-native');
    return h(View, { testID: 'form', accessibilityValue: { text: JSON.stringify(entry) } }, host.question, host.below);
} }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.ActivityIndicator];
let root: Root;
const controls = () => root.container.queryAll(n => n.props.accessibilityRole === 'button');
const opened = () => { const form = root.container.queryAll(n => n.props.testID === 'form')[0]; return form && JSON.parse(form.props.accessibilityValue.text); };
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot(); mockPush.mockReset();
    jest.mocked(fetchPremiumModels).mockReset().mockResolvedValue([mockPremium]);
});
afterEach(async () => { await act(async () => root.unmount()); });
test('Create opens on the form with the starter model, never on a tool that needs a file', async () => {
    await act(async () => root.render(<Create />));
    expect(opened()).toEqual({ modelId: mockPrompt.id });
    for (const model of [mockOpen, mockPrompt, mockPremium]) expect(root.container.queryAll(n => n.children.includes(model.name))).toHaveLength(0);
    expect(mockPush).not.toHaveBeenCalled();
});
test('Models groups open and premium models together and every row opens details', async () => {
    await act(async () => root.render(<Models />));
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'header' && n.children.includes(t('catalog.kind.image')))).toHaveLength(1);
    for (const model of [mockOpen, mockPremium]) {
        const row = controls().find(n => String(n.props.accessibilityLabel).includes(model.name))!;
        if (model.gated) expect(row.props.accessibilityLabel).toContain(t('projectHome.premium'));
        await act(async () => row.props.onClick(event));
        expect(mockPush).toHaveBeenLastCalledWith(`/model/${encodeURIComponent(model.id)}`);
    }
});
test('Tools rows open the Create form and carry no separate Details button', async () => {
    await act(async () => root.render(<Tools />));
    const row = controls().find(n => String(n.props.accessibilityLabel).startsWith(`${mockOpen.name}.`))!;
    await act(async () => row.props.onClick(event));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/create/[modelId]', params: { modelId: mockOpen.id } });
    expect(controls().find(n => String(n.props.accessibilityLabel).endsWith(t('projectHome.details')))).toBeUndefined();
    // A prompt model is not a tool.
    expect(controls().find(n => String(n.props.accessibilityLabel).startsWith(`${mockPrompt.name}.`))).toBeUndefined();
});
test('Models shows the first clip price in visible and accessible copy when video starts above five seconds', async () => {
    await act(async () => root.render(<Models />));
    const label = t('mdl.rowLabel', { name: mockVideo.name, credits: 14 });
    expect(controls().find(n => n.props.accessibilityLabel === label)).toBeDefined();
    expect(controls().find(n => n.props.accessibilityLabel === t('mdl.rowLabel', { name: mockVideo.name, credits: 7 }))).toBeUndefined();
    expect(root.container.queryAll(n => n.children.includes(t('mdl.from', { credits: 14 })))).toHaveLength(1);
    expect(root.container.queryAll(n => n.children.includes(t('mdl.from', { credits: 7 })))).toHaveLength(0);
});
