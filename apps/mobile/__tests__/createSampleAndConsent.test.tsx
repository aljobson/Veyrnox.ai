import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { sampleFor } from '../src/components/create/CreateArtwork';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { t } from '../src/lib/i18n';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { ConsentDeclinedError } from '../src/lib/aiConsent';

jest.setTimeout(20000);

// QA on Build 75 (2026-12-06): the sample said "Made with Nano Banana Pro" under Sana v1.5, and the AI-consent sheet
// opened only after Generate already showed its spinner.
let mockParams: Record<string, string>;
const mockRequest = jest.fn();
const mockEnsure = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void | (() => void)) => { const React = jest.requireActual('react'); React.useEffect(() => effect(), [effect]); }, Stack: { Screen: () => null }, useRouter: () => ({ replace: jest.fn(), push: jest.fn() }), useLocalSearchParams: () => mockParams }));
jest.mock('../src/auth/AuthProvider', () => { const api = { request: (...args: unknown[]) => mockRequest(...args) }; const task = { user: 'A', current: () => true }; return { useAuth: () => ({ generation: 1, beginSessionTask: () => task, api }) }; });
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 1000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/signupDraft', () => ({ ...jest.requireActual('../src/lib/signupDraft'), firstRunEnabled: () => true }));
jest.mock('../src/lib/createDraftStore', () => ({ connectDraftAccount: jest.fn(), restoreSignupDraft: jest.fn().mockResolvedValue(null), loadDraft: jest.fn().mockResolvedValue(null), saveDraft: jest.fn().mockResolvedValue(undefined), clearDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => null }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: (...args: unknown[]) => mockEnsure(...args), hasAgreed: async () => true } }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable];

const pro: CatalogModel = { id: 'nano-banana-pro-grsai', name: 'Nano Banana Pro', modality: 'text-to-image', credits: 12, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 800 } } } };
const sana: CatalogModel = { ...pro, id: 'sana-v1.5', name: 'Sana v1.5', credits: 2 };
let root: Root;
const all = () => root.container.queryAll(() => true);
const texts = () => all().flatMap(n => n.children.filter((c): c is string => typeof c === 'string'));
const sample = () => all().some(n => String(n.props.testID).startsWith('create-artwork'));
const generations = () => mockRequest.mock.calls.filter(([path]) => String(path).includes('/generations'));
const open = async (modelId: string) => { mockParams = { modelId, prompt: 'A red kite' }; await act(async () => root.render(<Create />)); };
const generateButton = () => all().find(n => n.props.accessibilityRole === 'button' && String(n.props.accessibilityLabel).startsWith(`${t('slip.generate')}. `))!;
const press = async () => { await act(async () => { generateButton().props.onClick({ nativeEvent: {} }); }); };

beforeEach(async () => {
    resetCacheUser(); const storage = createMemoryStorage(); await bindCacheUser('sample-owner', createCache(storage), storage, createMemoryStorage());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot();
    mockRequest.mockReset(); mockRequest.mockImplementation(async () => ({ job_id: 'job-1', balance_after: 990 }));
    mockEnsure.mockReset(); mockEnsure.mockResolvedValue(undefined);
    jest.mocked(fetchCatalog).mockResolvedValue([pro, sana]);
});
afterEach(async () => { await act(async () => root.unmount()); });

test('a sample shows only under the model that made it', () => {
    expect(sampleFor('image', 'Nano Banana Pro')).toBe('image');
    expect(sampleFor('image', ' nano banana pro ')).toBe('image');
    expect(sampleFor('video', 'Veo 3.1 Fast')).toBe('video');
    expect(sampleFor('image', 'Sana v1.5')).toBeNull();
    expect(sampleFor('image', 'Nano Banana Pro Edit')).toBeNull();
    expect(sampleFor('video', 'Nano Banana Pro')).toBeNull();
    expect(sampleFor('image', undefined)).toBeNull();
    expect(sampleFor('audio', 'Nano Banana Pro')).toBeNull();
});

test('Sana v1.5 shows no sample made by another model', async () => {
    await open('sana-v1.5');
    expect(sample()).toBe(false);
    expect(texts().some(s => s.includes('Nano Banana Pro'))).toBe(false);
});

test('the one-screen form shows no sample artwork, even for the model it was made by', async () => {
    await open('nano-banana-pro-grsai');
    expect(sample()).toBe(false);
});

test('consent is asked before the spinner starts and before anything is sent', async () => {
    let answer!: (agreed: boolean) => void;
    // Like the real gate: one sheet, and once agreed every later check passes at once (the send checks again).
    let agreed = false;
    mockEnsure.mockImplementation(() => agreed ? Promise.resolve() : new Promise<void>((resolve, reject) => { answer = ok => { agreed = ok; if (ok) resolve(); else reject(new ConsentDeclinedError()); }; }));
    await open('sana-v1.5');
    await press();
    expect(mockEnsure).toHaveBeenCalledWith('/api/v1/generations', 'POST');
    expect(generateButton().props.accessibilityState.busy).toBe(false);
    expect(generations()).toHaveLength(0);
    await press();
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    await act(async () => answer(true));
    expect(generations()).toHaveLength(1);
});

test('Not now keeps the form idle with the no-charge message', async () => {
    mockEnsure.mockRejectedValue(new ConsentDeclinedError());
    await open('sana-v1.5');
    await press();
    expect(generations()).toHaveLength(0);
    expect(generateButton().props.accessibilityState.busy).toBe(false);
    expect(texts()).toContain(t('aiConsent.youneedtoaccepttouseAI'));
});
