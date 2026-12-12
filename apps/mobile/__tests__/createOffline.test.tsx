import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { t } from '../src/lib/i18n';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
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
import { markOffline, markOnline, resetNetworkState } from '../src/lib/networkState';

// m3c AC11-13: the composer says when the phone is offline, and stops saying it once the connection is back.
const video: CatalogModel = { id: 'wan-2.5-kie', name: 'Wan', modality: 'text-to-video', credits: 2, gated: false, durations: [5, 10], capabilities: { inputs: { prompt: { max: 800 } } } };
const offlineLine = () => root.container.queryAll(n => n.props.children === t('net.offlineAction'));
beforeEach(() => { resetNetworkState(); mockParams = { modelId: video.id, prompt: 'A quiet original scene', duration: '5' }; jest.mocked(fetchCatalog).mockResolvedValue([video]); });
afterEach(() => resetNetworkState());

test('online shows no offline line', async () => {
    await render();
    expect(offlineLine()).toHaveLength(0);
});

test('going offline shows the line and coming back removes it', async () => {
    await render();
    await act(async () => markOffline());
    expect(offlineLine().length).toBeGreaterThan(0);
    await act(async () => markOnline());
    expect(offlineLine()).toHaveLength(0);
});

test('opening Create while offline shows the line at once', async () => {
    markOffline();
    await render();
    expect(offlineLine().length).toBeGreaterThan(0);
});
