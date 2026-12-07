import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { PriceReceipt } from '../src/components/create/PriceReceipt';
import { artworkKind } from '../src/components/create/CreateArtwork';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { plural, t } from '../src/lib/i18n';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { ApiError } from '../src/lib/api';

jest.setTimeout(20000);

// ADR-0380 phase 5: the B + C layout of the signed-in form, behind EXPO_PUBLIC_FIRST_RUN_ENABLED.
let mockParams: Record<string, string>;
let mockEnabled = true;
const mockRequest = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void | (() => void)) => { const React = jest.requireActual('react'); React.useEffect(() => effect(), [effect]); }, Stack: { Screen: () => null }, useRouter: () => ({ replace: jest.fn(), push: jest.fn() }), useLocalSearchParams: () => mockParams }));
jest.mock('../src/auth/AuthProvider', () => { const api = { request: (...args: unknown[]) => mockRequest(...args) }; const task = { user: 'A', current: () => true }; return { useAuth: () => ({ generation: 1, beginSessionTask: () => task, api }) }; });
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 1000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/signupDraft', () => ({ ...jest.requireActual('../src/lib/signupDraft'), firstRunEnabled: () => mockEnabled }));
jest.mock('../src/lib/createDraftStore', () => ({ connectDraftAccount: jest.fn(), restoreSignupDraft: jest.fn().mockResolvedValue(null), loadDraft: jest.fn().mockResolvedValue(null), saveDraft: jest.fn().mockResolvedValue(undefined), clearDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => null }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => {}, hasAgreed: async () => true } }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable];

const image: CatalogModel = { id: 'nano-banana', name: 'Nano Banana Pro', modality: 'text-to-image', credits: 338, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 800 } } } };
const video: CatalogModel = { ...image, id: 'clip', name: 'Veo 3.1 Fast', modality: 'text-to-video', credits: 7, durations: [5, 10] };
const speech: CatalogModel = { ...image, id: 'voice', name: 'Voice', modality: 'text-to-speech', credits: 3 };
let root: Root;
const all = () => root.container.queryAll(() => true);
const texts = () => all().flatMap(n => n.children.filter((c): c is string => typeof c === 'string'));
const has = (testID: string) => all().some(n => n.props.testID === testID);
const pressButton = async (match: (label: string) => boolean) => {
    const button = all().find(n => n.props.accessibilityRole === 'button' && typeof n.props.accessibilityLabel === 'string' && match(n.props.accessibilityLabel));
    expect(button).toBeDefined();
    await act(async () => { button!.props.onClick({ nativeEvent: {} }); });
};
const open = async (modelId: string) => { mockParams = { modelId, prompt: 'A red kite' }; await act(async () => root.render(<Create />)); };

beforeEach(async () => {
    resetCacheUser(); const storage = createMemoryStorage(); await bindCacheUser('receipt-owner', createCache(storage), storage, createMemoryStorage());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockEnabled = true; mockRequest.mockReset();
    jest.mocked(fetchCatalog).mockResolvedValue([image, video, speech]);
});
afterEach(async () => { await act(async () => root.unmount()); });

// One-screen Create (PLAN.md): the empty-stage artwork and the receipt card are gone; the price is said once, on the
// pinned Generate button, and the refund line moved into the More sheet.
test.each([['nano-banana', 338], ['clip', 7]])('%s says its price once, on the Generate button', async (id, credits) => {
    await open(id);
    expect(all().some(n => String(n.props.testID).startsWith('create-artwork'))).toBe(false);
    expect(has('create-receipt')).toBe(false);
    expect(texts().filter(s => s === t('create.workspace.generate', { credits: String(credits) }))).toHaveLength(1);
    expect(texts()).not.toContain(plural('library.cost', credits));
    expect(texts()).not.toContain(t('create.workspace.refund'));
    expect(texts()).not.toContain(t('create.receipt.refund'));
    await pressButton(label => label === `${t('create.composer.more')}: ${t('create.composer.more')}`);
    expect(texts()).toContain(t('create.workspace.refund'));
});

test('Generate keeps the price in its accessible name', async () => {
    await open('nano-banana');
    const button = all().find(n => n.props.accessibilityRole === 'button' && String(n.props.accessibilityLabel).startsWith(`${t('slip.generate')}. `))!;
    expect(button.props.accessibilityLabel).toContain(plural('form.costs', 338));
});

test('the length chip shows the selected length without a figure and its sheet keeps the other lengths\' figures', async () => {
    await open('clip');
    expect(texts()).toContain(plural('form.seconds', 5));
    expect(texts()).not.toContain(t('create.lengthCost', { value1: '10', credits: '14' }));
    await pressButton(label => label === `${t('create.workspace.settings')}: ${plural('form.seconds', 5)}`);
    expect(texts()).toContain(t('create.lengthCost', { value1: '10', credits: '14' }));
});

test('speech has no artwork', async () => {
    await open('voice');
    expect(all().some(n => String(n.props.testID).startsWith('create-artwork'))).toBe(false);
    expect(artworkKind('audio')).toBeNull();
});

test('with the switch off the form is the earlier one', async () => {
    mockEnabled = false;
    await open('nano-banana');
    expect(has('create-receipt')).toBe(false);
    expect(has('create-artwork-image')).toBe(false);
    // The separate cost card was removed with the one-screen layout; the button still carries the price.
    expect(texts()).not.toContain(t('create.workspace.cost', { credits: '338' }));
    expect(texts()).toContain(t('create.workspace.generate', { credits: '338' }));
});

test('a free run promises no refund', async () => {
    await act(async () => root.render(<PriceReceipt item="Nano Banana" credits={0} />));
    expect(texts()).toContain(t('library.costFree'));
    expect(texts()).not.toContain(t('create.receipt.refund'));
});

// Walk failure 1 (ADR-0380): after a refused price the button must show the new figure and "Try again" must confirm it.
const generationPosts = () => mockRequest.mock.calls.filter(([path]) => String(path).includes('/generations')).map(([, init]) => JSON.parse(init.body));

test.each(['price_changed', 'credit_confirmation_mismatch'])('%s: the button shows the quoted price and the next press confirms exactly that', async (code) => {
    mockRequest.mockImplementation(async (path: string) => {
        if (!path.includes('/generations')) return {};
        throw new ApiError(409, code, { expected_credits: 900 });
    });
    await open('nano-banana');
    await pressButton(label => label.startsWith(`${t('slip.generate')}. `));
    expect(texts().filter(s => s === t('app.create.confirmPrice', { credits: '900' }))).toHaveLength(1);
    expect(texts().some(s => s.includes('338'))).toBe(false);
    mockRequest.mockClear();
    await pressButton(label => label === t('app.create.confirmPrice', { credits: '900' }));
    const [again] = generationPosts();
    expect(again.confirmed_credits).toBe(900);
});

test('credit_confirmation_mismatch without a quote re-reads the catalog and shows its price on the button', async () => {
    mockRequest.mockImplementation(async (path: string) => { if (!path.includes('/generations')) return {}; throw new ApiError(409, 'credit_confirmation_mismatch', {}); });
    await open('nano-banana');
    jest.mocked(fetchCatalog).mockResolvedValue([{ ...image, credits: 500 }, video, speech]);
    await pressButton(label => label.startsWith(`${t('slip.generate')}. `));
    expect(texts().filter(s => s === t('app.create.confirmPrice', { credits: '500' }))).toHaveLength(1);
    expect(texts().some(s => s.includes('338'))).toBe(false);
    mockRequest.mockClear();
    await pressButton(label => label === t('app.create.confirmPrice', { credits: '500' }));
    expect(generationPosts()[0].confirmed_credits).toBe(500);
});
