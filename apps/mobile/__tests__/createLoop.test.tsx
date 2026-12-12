import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { t } from '../src/lib/i18n';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { submittedHref, submittedRequests } from '../src/lib/submittedRequests';
jest.setTimeout(20000);
const mockRun = jest.fn();
let mockParams: Record<string, string>;
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void | (() => void)) => { const React = jest.requireActual('react'); React.useEffect(() => effect(), [effect]); }, Stack: { Screen: () => null }, useRouter: () => ({ replace: jest.fn(), push: jest.fn() }), useLocalSearchParams: () => mockParams }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ beginSessionTask: () => ({ user: 'A', current: () => true }), api: {} }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 1000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/createDraftStore', () => ({ restoreSignupDraft: jest.fn().mockResolvedValue(null), loadDraft: jest.fn().mockResolvedValue(null), saveDraft: jest.fn().mockResolvedValue(undefined), clearDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/generationSubmit', () => ({ ...jest.requireActual('../src/lib/generationSubmit'), createGenerationSubmit: () => ({ ...jest.requireActual('../src/lib/generationSubmit').createGenerationSubmit(), run: mockRun }) }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => undefined, hasAgreed: async () => true } }));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => null }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable, RN.Switch];

const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
let root: Root;
const render = async () => act(async () => root.render(<Create />));
const generate = () => root.container.queryAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith(t('slip.generate') + '.'))[0];
beforeEach(async () => {
    resetCacheUser(); const storage = createMemoryStorage(); await bindCacheUser('m3c-owner', createCache(storage), storage, createMemoryStorage());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot();
    mockRun.mockReset().mockImplementation(async (_api: unknown, _request: unknown, _count: number, onStarted?: (n: number) => void, onJob?: (id: string, index: number) => void) => { onStarted?.(1); onJob?.('job', 0); return 'job'; });
});
afterEach(async () => { await act(async () => root.unmount()); });

// m3c AC7-10: "Seamless loop" in the More sheet for the models that declare a `loop` bool.
const looping: CatalogModel = { id: 'loop-video', name: 'Loop Video', modality: 'text-to-video', credits: 4, gated: false, durations: [5], capabilities: { inputs: { prompt: { max: 800 }, loop: { type: 'bool' } } } as CatalogModel['capabilities'] };
const plain: CatalogModel = { ...looping, id: 'plain-video', name: 'Plain Video', capabilities: { inputs: { prompt: { max: 800 } } } };
const loopSwitch = () => root.container.queryAll(n => n.props.accessibilityLabel === t('opt.loop') && n.props.accessibilityRole === 'switch');
const openMore = async () => act(async () => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('create.composer.more'))[0].props.onClick(event));
const sent = () => mockRun.mock.calls.map(([, request]) => request.extraInputs);

test('a model that takes loop shows the switch with its help, off by default, and sends loop false', async () => {
    mockParams = { modelId: looping.id, prompt: 'Waves rolling on a beach' };
    jest.mocked(fetchCatalog).mockResolvedValue([looping]);
    await render(); await openMore();
    expect(loopSwitch()).toHaveLength(1);
    expect(loopSwitch()[0].props.value).toBe(false);
    expect(root.container.queryAll(n => n.props.children === t('opt.loopHelp')).length).toBeGreaterThan(0);
    await act(async () => generate().props.onClick(event));
    expect(sent()).toEqual([expect.objectContaining({ loop: false })]);
});

test('turning the switch on sends loop true at the same price', async () => {
    mockParams = { modelId: looping.id, prompt: 'Waves rolling on a beach' };
    jest.mocked(fetchCatalog).mockResolvedValue([looping]);
    await render(); await openMore();
    const before = generate().props.accessibilityLabel;
    await act(async () => loopSwitch()[0].props.onChange({ nativeEvent: { value: true } }));
    expect(loopSwitch()[0].props.value).toBe(true);
    expect(generate().props.accessibilityLabel).toBe(before);
    await act(async () => generate().props.onClick(event));
    expect(sent()).toEqual([expect.objectContaining({ loop: true })]);
});

test('a model without loop shows no switch and sends no loop', async () => {
    mockParams = { modelId: plain.id, prompt: 'Waves rolling on a beach' };
    jest.mocked(fetchCatalog).mockResolvedValue([plain]);
    await render(); await openMore();
    expect(root.container.queryAll(n => n.props.children === t('opt.loopHelp'))).toHaveLength(0);
    expect(loopSwitch()).toHaveLength(0);
    await act(async () => generate().props.onClick(event));
    expect(sent()[0]).not.toHaveProperty('loop');
});

test('a submitted job stores the loop choice, and reopening it shows the switch on and sends loop true again', async () => {
    mockParams = { modelId: looping.id, prompt: 'Waves rolling on a beach' };
    jest.mocked(fetchCatalog).mockResolvedValue([looping]);
    await render(); await openMore();
    await act(async () => loopSwitch()[0].props.onChange({ nativeEvent: { value: true } }));
    await act(async () => generate().props.onClick(event));
    expect((await submittedRequests.list()).find(r => r.id === 'job')?.settings.opts.loop).toBe(true);
    const href = await submittedHref({} as never, 'job', looping.id, () => true);
    await act(async () => root.unmount()); root = createRoot();
    mockParams = href!.params as Record<string, string>;
    await render(); await openMore();
    expect(loopSwitch()[0].props.value).toBe(true);
    await act(async () => generate().props.onClick(event));
    expect(sent()).toEqual([expect.objectContaining({ loop: true }), expect.objectContaining({ loop: true })]);
});
