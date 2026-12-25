import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { plural, t } from '../src/lib/i18n';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { aspectLabel } from '../src/lib/platformFormats';
import { aspectLabel as webAspectLabel } from '../../../lib/platformFormats.js';
import { isCreateButton } from './fixtures/createButton';

jest.setTimeout(20000);

// The exact bytes the Create form sends for one picture, three pictures and a video. Written before the form's look
// changed (c3 slice 1), so a change of layout can never change a request, a price or a retry key.
let mockParams: Record<string, string>;
const mockRequest = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void | (() => void)) => { const React = jest.requireActual('react'); React.useEffect(() => effect(), [effect]); }, Stack: { Screen: () => null }, useRouter: () => ({ replace: jest.fn(), push: jest.fn(), setParams: jest.fn() }), useLocalSearchParams: () => mockParams }));
let mockKeys = 0;
jest.mock('expo-crypto', () => ({ ...jest.requireActual('expo-crypto'), randomUUID: () => `key-${++mockKeys}` }));
jest.mock('../src/auth/AuthProvider', () => { const api = { request: (...args: unknown[]) => mockRequest(...args) }; const task = { user: 'A', current: () => true }; return { useAuth: () => ({ generation: 1, beginSessionTask: () => task, api }) }; });
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 1000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/createDraftStore', () => ({ connectDraftAccount: jest.fn(), restoreSignupDraft: jest.fn().mockResolvedValue(null), loadDraft: jest.fn().mockResolvedValue(null), saveDraft: jest.fn().mockResolvedValue(undefined), clearDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => null }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => {}, hasAgreed: async () => true } }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable];

const shapes = { aspect_ratio: { values: ['1:1', '16:9', '9:16'] } };
const image: CatalogModel = { id: 'nano-banana', name: 'Nano Banana', modality: 'text-to-image', credits: 5, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 800 }, ...shapes } } };
const video: CatalogModel = { id: 'clip', name: 'Clip', modality: 'text-to-video', credits: 7, gated: false, durations: [5, 10], capabilities: { inputs: { prompt: { max: 800 }, ...shapes } } };
let root: Root;
const all = () => root.container.queryAll(() => true);
const button = (match: (label: string) => boolean) => all().find(n => n.props.accessibilityRole === 'button' && typeof n.props.accessibilityLabel === 'string' && typeof n.props.onClick === 'function' && match(n.props.accessibilityLabel));
const press = async (match: (label: string) => boolean) => { const node = button(match); expect(node).toBeDefined(); await act(async () => { node!.props.onClick({ nativeEvent: {} }); }); };
const choose = async (match: (label: string) => boolean) => { const node = all().find(n => n.props.accessibilityRole === 'radio' && typeof n.props.onClick === 'function' && match(String(n.props.accessibilityLabel))); expect(node).toBeDefined(); await act(async () => { node!.props.onClick({ nativeEvent: {} }); }); };
const open = async (modelId: string) => { mockParams = { modelId }; await act(async () => root.render(<Create />)); };
const type = async (value: string) => { await act(async () => all().find(n => n.props.accessibilityLabel === t('mobile.prompt') && n.props.onChangeText)!.props.onChangeText(value)); };
const shape = async (value: string) => { await press(label => label.startsWith(`${t('opt.aspect')}: `)); await choose(label => label === value || label.startsWith(`${value},`) || label.startsWith(`${value} `)); };
const generate = () => press(isCreateButton);
const paid = () => mockRequest.mock.calls.filter(([path, init]) => path === '/api/v1/generations' && init?.method === 'POST');
const bodies = () => paid().map(([, init]) => JSON.parse(init.body));
const KEY = /^key-\d+$/;

beforeEach(async () => {
    resetCacheUser(); const storage = createMemoryStorage(); await bindCacheUser('payload-owner', createCache(storage), storage, createMemoryStorage());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); let job = 0;
    mockRequest.mockReset().mockImplementation(async (path: string, init?: { method?: string }) => path === '/api/v1/generations' && init?.method === 'POST' ? { job_id: `job-${++job}` } : {});
    jest.mocked(fetchCatalog).mockResolvedValue([image, video]);
});
afterEach(async () => { await act(async () => root.unmount()); });

test('one picture sends one request with the typed words, shape and confirmed price', async () => {
    await open('nano-banana'); await type('A red kite over the sea'); await shape('9:16'); await generate();
    expect(bodies()).toEqual([{ model_id: 'nano-banana', idempotency_key: expect.stringMatching(KEY), confirmed_credits: 5, max_charge_credits: 5,
        inputs: { aspect_ratio: '9:16', prompt: 'A red kite over the sea' }, references: [] }]);
});

test('every shape says which networks use it, by the same names as on the website', async () => {
    await open('nano-banana'); await press(label => label.startsWith(`${t('opt.aspect')}: `));
    for (const value of shapes.aspect_ratio.values) {
        expect(aspectLabel(value)).not.toBe(value); expect(aspectLabel(value)).toBe(webAspectLabel(value));
        expect(all().some(n => n.children.includes(aspectLabel(value) as never))).toBe(true);
    }
});

test('three pictures send three requests, each with its own key and its own price', async () => {
    await open('nano-banana'); await type('A red kite over the sea'); await shape('1:1');
    await press(label => label === `${t('opt.count')}: ×1`); await choose(label => label === '3');
    await generate();
    const sent = bodies();
    const one = { model_id: 'nano-banana', idempotency_key: expect.stringMatching(KEY), confirmed_credits: 5, max_charge_credits: 5, inputs: { aspect_ratio: '1:1', prompt: 'A red kite over the sea' }, references: [] };
    expect(sent).toEqual([one, one, one]);
    expect(new Set(sent.map(body => body.idempotency_key)).size).toBe(3);
});

test('a video sends its length, shape and the price of that length', async () => {
    await open('clip'); await type('Waves rolling on a beach'); await shape('16:9');
    await press(label => label === `${t('chat.make.length')}: ${plural('form.seconds', 5)}`);
    await choose(label => label.startsWith(`${plural('form.seconds', 10)}, `));
    await generate();
    expect(bodies()).toEqual([{ model_id: 'clip', idempotency_key: expect.stringMatching(KEY), confirmed_credits: 14, max_charge_credits: 14,
        inputs: { aspect_ratio: '16:9', prompt: 'Waves rolling on a beach', duration_seconds: 10 }, references: [] }]);
});
