import * as intro from '../src/lib/introDraft';
import { act } from 'react';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { createRoot, type Root } from 'test-renderer';
import TryCreate from '../src/app/try-create';
import { fetchAllCatalog, type CatalogModel } from '../src/lib/media';
import { readSignupDraft, writeSignupDraft } from '../src/lib/signupDraft';
import { t, plural } from '../src/lib/i18n';

declare const __dirname: string;
jest.setTimeout(20000);

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockRedirect = jest.fn();
let mockStatus = 'signedOut';
let mockParams: Record<string, string> = {};
let mockEnabled = true;
const mockApiRequest = jest.fn();
jest.mock('expo-router', () => ({
    Redirect: (props: { href: string }) => { mockRedirect(props.href); return null; },
    useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), canGoBack: () => true }),
    useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ status: mockStatus, api: { request: mockApiRequest } }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchAllCatalog: jest.fn() }));
jest.mock('../src/lib/signupDraft', () => ({
    firstRunEnabled: () => mockEnabled,
    readSignupDraft: jest.fn(async () => null),
    writeSignupDraft: jest.fn(async () => true),
}));

const image: CatalogModel = { id: 'cheap-image', name: 'Nano Banana Pro', modality: 'text-to-image', credits: 3, durations: [], gated: false, capabilities: { inputs: { prompt: {} } } };
const video: CatalogModel = { id: 'cheap-video', name: 'Veo 3.1 Fast', modality: 'text-to-video', credits: 20, durations: [5, 10], gated: false, capabilities: { inputs: { prompt: {} } } };

let root: Root;
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
const all = () => root.container.queryAll(() => true);
const hasText = (text: string) => all().some(n => n.children.includes(text));
// Generate's accessible name also says the price, which the receipt shows.
const labelled = (label: string) => all().find(n => (n.props.accessibilityLabel === label || (label === t('tryCreate.generate') && String(n.props.accessibilityLabel).startsWith(`${label}. `))) && n.props.onClick);
const press = async (label: string) => { await act(async () => { labelled(label)!.props.onClick(event); }); };
const field = () => all().find(n => n.props.onChangeText)!;
const mount = async () => { await act(async () => root.render(<TryCreate />)); };
const price = (credits: number) => plural('library.cost', credits);

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
    mockStatus = 'signedOut';
    mockParams = {};
    mockEnabled = true;
    for (const fn of [mockPush, mockReplace, mockRedirect, mockApiRequest]) fn.mockClear();
    jest.mocked(fetchAllCatalog).mockReset().mockResolvedValue([video, image]);
    jest.mocked(readSignupDraft).mockReset().mockResolvedValue(null);
    jest.mocked(writeSignupDraft).mockReset().mockResolvedValue(true);
});
afterEach(async () => { await act(async () => root.unmount()); });

test('is a route outside the signed-in area', () => {
    const app = (...p: string[]) => join(__dirname, '..', 'src', 'app', ...p);
    expect(existsSync(app('try-create.tsx'))).toBe(true);
    expect(existsSync(app('(app)', 'try-create.tsx'))).toBe(false);
});

test('never reaches for the signed-in API', () => {
    const source = readFileSync(join(__dirname, '../src/app/try-create.tsx'), 'utf8');
    expect(source).not.toMatch(/\/api\/v1|api\.request|captureEvent/);
});

test('shows a filled-in example and the catalog price, then switches kind', async () => {
    await mount();
    expect(field().props.value).toBe(t('create.firstGoal.example.image'));
    expect(hasText(price(3))).toBe(true);
    await press(t('tryCreate.kind.video'));
    expect(field().props.value).toBe(t('create.firstGoal.example.video'));
    expect(hasText(price(20))).toBe(true);
    expect(mockApiRequest).not.toHaveBeenCalled();
    expect(writeSignupDraft).not.toHaveBeenCalled();
});

test('opens on the kind it was sent', async () => {
    mockParams = { kind: 'video' };
    await mount();
    expect(hasText(price(20))).toBe(true);
});

test('Generate keeps the kind, model and typed words, then goes to sign-up', async () => {
    await mount();
    await act(async () => { field().props.onChangeText('My own words'); });
    expect(writeSignupDraft).not.toHaveBeenCalled();
    await press(t('tryCreate.generate'));
    expect(writeSignupDraft).toHaveBeenCalledWith({ kind: 'image', modelId: 'cheap-image', prompt: 'My own words' });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'create' } });
    expect(JSON.stringify(mockPush.mock.calls)).not.toContain('My own words');
    expect(mockApiRequest).not.toHaveBeenCalled();
});

test('Browse examples leaves the price screen without saving, signing in or calling an account API', async () => {
    await mount();
    await press(t('onboarding.preview'));
    expect(mockReplace).toHaveBeenCalledWith('/preview');
    expect(writeSignupDraft).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockApiRequest).not.toHaveBeenCalled();
});

test('Generate and Browse have one navigation owner while the local draft write is pending', async () => {
    let finishWrite!: (saved: boolean) => void;
    jest.mocked(writeSignupDraft).mockImplementationOnce(() => new Promise(resolve => { finishWrite = resolve; }));
    await mount();
    const staleBrowse = labelled(t('onboarding.preview'))!;
    await press(t('tryCreate.generate'));
    await act(async () => staleBrowse.props.onClick(event));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    await act(async () => { finishWrite(true); await Promise.resolve(); });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'create' } });
});

test('a stale Generate event cannot run after Browse owns navigation', async () => {
    await mount();
    const staleGenerate = labelled(t('tryCreate.generate'))!;
    await press(t('onboarding.preview'));
    await act(async () => staleGenerate.props.onClick(event));
    expect(mockReplace).toHaveBeenCalledWith('/preview');
    expect(writeSignupDraft).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
});

test('stays on the screen and says so when the words cannot be kept', async () => {
    jest.mocked(writeSignupDraft).mockResolvedValue(false);
    await mount();
    await press(t('tryCreate.generate'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(hasText(t('tryCreate.saveFailed'))).toBe(true);
});

test('Generate is disabled with no words', async () => {
    await mount();
    await act(async () => { field().props.onChangeText('   '); });
    const button = labelled(t('tryCreate.generate'))!;
    expect(button.props.accessibilityState.disabled).toBe(true);
});

test('brings back words kept before going to sign-up', async () => {
    jest.mocked(readSignupDraft).mockResolvedValue({ kind: 'video', modelId: 'cheap-video', prompt: 'Kept words' });
    await mount();
    expect(field().props.value).toBe('Kept words');
    expect(hasText(price(20))).toBe(true);
});

test('a failed price read can be retried', async () => {
    jest.mocked(fetchAllCatalog).mockRejectedValueOnce(new Error('offline'));
    await mount();
    expect(hasText(t('tryCreate.error'))).toBe(true);
    await press(t('tryCreate.retry'));
    expect(hasText(price(3))).toBe(true);
});

test.each([['with the switch off', false, 'signedOut'], ['when signed in', true, 'signedIn']])('%s it sends the person home and reads nothing', async (_name, enabled, status) => {
    mockEnabled = enabled as boolean;
    mockStatus = status as string;
    await mount();
    expect(mockRedirect).toHaveBeenCalledWith('/');
    expect(fetchAllCatalog).not.toHaveBeenCalled();
});

test('a kept model that is no longer available gives way to the current starter, named and priced', async () => {
    jest.mocked(readSignupDraft).mockResolvedValue({ kind: 'image', modelId: 'withdrawn-model', prompt: 'Kept words' });
    await mount();
    expect(field().props.value).toBe('Kept words');
    expect(hasText(image.name)).toBe(true);
    expect(hasText(price(3))).toBe(true);
    await press(t('tryCreate.generate'));
    expect(writeSignupDraft).toHaveBeenCalledWith({ kind: 'image', modelId: image.id, prompt: 'Kept words' });
});

test('errors are announced on iOS and the error text is a live alert', async () => {
    const rn = require('react-native');
    const announce = jest.spyOn(rn.AccessibilityInfo, 'announceForAccessibility');
    jest.mocked(writeSignupDraft).mockResolvedValue(false);
    await mount(); await press(t('tryCreate.generate'));
    expect(all().some(n => n.props.accessibilityRole === 'alert' && n.props.accessibilityLiveRegion === 'polite')).toBe(true);
    if (rn.Platform.OS === 'ios') expect(announce).toHaveBeenCalledWith(t('tryCreate.saveFailed'));
    announce.mockRestore();
});

test('no sample when the chosen model did not make it', async () => {
    jest.mocked(fetchAllCatalog).mockResolvedValue([video, { ...image, name: 'Sana v1.5' }]);
    await mount();
    expect(all().some(n => String(n.props.testID).startsWith('create-artwork'))).toBe(false);
    expect(all().some(n => n.children.includes('Nano Banana Pro'))).toBe(false);
});

test('shows the artwork of the chosen kind, then the words, then one price with the refund promise, then Generate', async () => {
    await mount();
    const order = (test: (n: ReturnType<typeof all>[number]) => boolean) => all().findIndex(test);
    const artwork = order(n => n.props.testID === 'create-artwork-image');
    const words = order(n => !!n.props.onChangeText);
    const receipt = order(n => n.props.testID === 'create-receipt');
    const generate = order(n => String(n.props.accessibilityLabel).startsWith(`${t('tryCreate.generate')}. `));
    expect(artwork).toBeGreaterThanOrEqual(0);
    expect([artwork, words, receipt, generate]).toEqual([artwork, words, receipt, generate].sort((a, b) => a - b));
    expect(all().filter(n => n.children.includes(price(3)))).toHaveLength(1);
    expect(hasText(t('create.receipt.refund'))).toBe(true);
    await press(t('tryCreate.kind.video'));
    expect(all().some(n => n.props.testID === 'create-artwork-video')).toBe(true);
    expect(all().some(n => n.props.testID === 'create-artwork-image')).toBe(false);
});

test('song uses the current Music Pro price and never puts typed words in the sign-in route', async () => {
    mockParams = { kind: 'song' };
    jest.mocked(fetchAllCatalog).mockResolvedValue([{ ...image, id: 'ace-step-1.5', name: 'Music Pro', modality: 'text-to-audio', credits: 17 }]);
    await mount();
    expect(field().props.value).toBe('');
    await act(async () => field().props.onChangeText('Quiet piano'));
    expect(hasText(price(17))).toBe(true);
    await press(t('tryCreate.generate'));
    expect(writeSignupDraft).toHaveBeenCalledWith({ kind: 'song', modelId: 'ace-step-1.5', prompt: 'Quiet piano' });
    expect(JSON.stringify(mockPush.mock.calls)).not.toContain('Quiet piano');
    expect(mockApiRequest).not.toHaveBeenCalled();
});

test('explicit Video survives late Image hydration without importing or rewriting its words', async () => {
    mockParams = { kind: 'video' };
    let resolve!: (draft: Awaited<ReturnType<typeof readSignupDraft>>) => void;
    jest.mocked(readSignupDraft).mockReturnValueOnce(new Promise(done => { resolve = done; }));
    await mount();
    expect(hasText(price(20))).toBe(true);
    expect(field().props.value).toBe('');
    await act(async () => { field().props.onChangeText('Video words'); });
    await act(async () => { resolve({ kind: 'image', modelId: image.id, prompt: 'Old image' } as never); });
    expect(field().props.value).toBe('Video words');
    expect(hasText(price(20))).toBe(true);
    expect(writeSignupDraft).not.toHaveBeenCalled();
});

test('guest uses the faster measured video and its quote when Lite is absent', async () => {
    mockParams = { kind: 'video' };
    const fast = { ...video, id: 'wan-2.5-kie', name: 'Wan Fast', credits: 39 };
    jest.mocked(fetchAllCatalog).mockResolvedValueOnce([{ ...video, id: 'seedance-2.0-fast', credits: 5 }, fast]);
    await mount();
    expect(hasText(price(39))).toBe(true);
    expect(all().some(node => node.children.some(child => typeof child === 'string' && child.includes('Wan Fast')))).toBe(true);
});

test.each(['story', 'none', 'rejection'])('video presents input, receipt and Create together after delayed %s', async outcome => {
    mockParams = { kind: 'video' };
    let resolve!: (value: Awaited<ReturnType<typeof intro.readIntro>>) => void;
    let reject!: (error: Error) => void;
    const read = jest.spyOn(intro, 'readIntro').mockReturnValue(new Promise((done, fail) => { resolve = done; reject = fail; }));
    try {
        await mount();
        expect(fetchAllCatalog).toHaveBeenCalled();
        expect(field()).toBeUndefined();
        expect(hasText(price(20))).toBe(false);
        expect(labelled(t('tryCreate.generate'))).toBeUndefined();
        await act(async () => {
            if (outcome === 'rejection') reject(new Error('locked'));
            else resolve(outcome === 'story' ? { goal: 'video', choice: 'video', step: 3, exited: true, preset: 'story' } : null);
        });
        expect(hasText(price(20))).toBe(true);
        expect(labelled(t('tryCreate.generate'))).toBeDefined();
        expect(field().props.placeholder).toBe(outcome === 'story' ? t('onboarding.intro.storyHint') : undefined);
        await act(async () => { field().props.onFocus(event); });
        await act(async () => { field().props.onChangeText('My scene'); });
        expect(field().props.value).toBe('My scene');
        await press(t('tryCreate.kind.image'));
        await press(t('tryCreate.kind.video'));
        expect(field().props.value).toBe('My scene');
    } finally { read.mockRestore(); }
});
