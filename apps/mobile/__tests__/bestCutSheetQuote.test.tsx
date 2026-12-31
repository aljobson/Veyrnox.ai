import { act } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import type { ApiClient } from '../src/lib/api';
import { BestCutSheet } from '../src/components/editor/BestCutSheet';
import { useBestCutEditor } from '../src/components/editor/useBestCutEditor';
import type { useFullEditorSession } from '../src/components/editor/useFullEditorSession';
import { emptyTimeline, type Timeline } from '../src/lib/nativeEditorModel';
import { t } from '../src/lib/i18n';

void [ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View];
jest.setTimeout(30000);
let mockQuote: unknown = null;
let mockPick: (value: any) => void = () => {};
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'test-key' }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue(null), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
const mockFiles = jest.fn(async () => ({}));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { files: () => mockFiles() } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn() }));
jest.mock('../src/components/JobThumb', () => ({ JobThumb: () => null, useAssetLinks: () => ({}) }));
jest.mock('../src/components/LibraryChooser', () => ({ LibraryChooser: (props: any) => { mockPick = props.onPick; return null; } }));
jest.mock('../src/lib/editorLibraryLength', () => ({ libraryMedia: async () => ({ id: 'j-33333333-3333-4333-8333-333333333333', kind: 'video', name: 'Take', frames: 300, hasAudio: true, width: 0, height: 0 }) }));
jest.mock('../src/lib/aiConsent', () => ({ ...jest.requireActual('../src/lib/aiConsent'), createConsentGate: () => ({ setUser: jest.fn(), hasAgreed: async () => true, setPrompter: jest.fn(), ensure: async () => {}, forget: async () => {} }) }));
jest.mock('../src/lib/bestCutFlow', () => ({ ...jest.requireActual('../src/lib/bestCutFlow'), createBestCutFlow: jest.fn(() => ({ run: jest.fn() })) }));
jest.mock('../src/components/editor/useBestCutAvailability', () => ({
    ...jest.requireActual('../src/components/editor/useBestCutAvailability'),
    useBestCutAvailability: () => ({ quote: mockQuote, status: mockQuote ? 'ready' : 'loading', retry: () => {} }),
}));

const quote = { credits: 5, max_seconds: 600, billing_block_seconds: 60, languages: ['en'], source_types: ['job', 'upload'] };
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; mockQuote = null; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('a sheet opened before the price arrived fetches the price itself instead of staying unavailable', async () => {
    const request = jest.fn().mockResolvedValue(quote);
    const api = { request, getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={null} onClose={jest.fn()} onApply={jest.fn()} />));
    expect(request).toHaveBeenCalledWith('/api/v1/editor/speech-analyses/quote?capability=best-cut', expect.anything());
    const price = t('bestCut.priceMax', { n: 0, price: 5, total: 0 });
    expect(root.container.queryAll(n => n.children.includes(price)).length).toBeGreaterThan(0);
});

test('the editor offers Best Cut only once its price is known', async () => {
    const session = { api: {}, document: null, sync: { draftDecided: true }, getEditRevision: () => 0, setPlaying: jest.fn() } as unknown as ReturnType<typeof useFullEditorSession>;
    let available = true;
    function Harness() { available = useBestCutEditor(session, 'project', false).available; return null; }
    await act(async () => root.render(<Harness />));
    expect(available).toBe(false);
    mockQuote = quote;
    await act(async () => root.render(<Harness />));
    expect(available).toBe(true);
});

test('the AI-sharing consent appears inside the Best Cut sheet, not under it, and Agree lets the run continue', async () => {
    const { AI_CONSENT_TEXT } = jest.requireActual('../src/lib/aiConsent');
    let answered: Promise<boolean> | undefined;
    const run = jest.fn(async (_clips, _quote, _signal, _report, _language, ask: () => Promise<boolean>) => {
        answered = ask(); await answered; return { inputs: [], silent: [], refunded: 0 };
    });
    const { createBestCutFlow } = jest.requireMock('../src/lib/bestCutFlow');
    jest.mocked(createBestCutFlow).mockReturnValue({ run });
    const api = { request: jest.fn(), getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={quote} onClose={jest.fn()} onApply={jest.fn()} />));
    const library = root.container.queryAll(n => n.props.accessibilityLabel === t('bestCut.library') && typeof n.props.onClick === 'function');
    await act(async () => library[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    await act(async () => mockPick({ jobId: '33333333-3333-4333-8333-333333333333', name: 'Take' }));
    const create = root.container.queryAll(n => n.props.accessibilityLabel === t('bestCut.title') && typeof n.props.onClick === 'function');
    expect(create).toHaveLength(1);
    await act(async () => { create[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); for (let i = 0; i < 5; i++) await new Promise(done => setTimeout(done, 0)); });
    const sheets = root.container.queryAll(n => n.props.visible === true && typeof n.props.onRequestClose === 'function');
    expect(sheets).toHaveLength(1);
    expect(sheets[0].queryAll(n => n.children.includes(AI_CONSENT_TEXT.title)).length).toBeGreaterThan(0);
    const agree = sheets[0].queryAll(n => n.props.accessibilityLabel === AI_CONSENT_TEXT.agree && typeof n.props.onClick === 'function');
    expect(agree).toHaveLength(1);
    await act(async () => agree[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    await expect(answered).resolves.toBe(true);
    expect(root.container.queryAll(n => n.children.includes(AI_CONSENT_TEXT.title))).toHaveLength(0);
});

test.each([
    ['Original takes the shape of a tall video', 'source', '16:9', { seconds: 10, width: 720, height: 1280 }, '9:16'],
    ['Original keeps the project shape when the size of the video is unknown', 'source', '16:9', null, 'source'],
    ['a new empty edit starts on Original, not on the default 16:9', '16:9', '16:9', { seconds: 10, width: 720, height: 1280 }, '9:16'],
    ['an empty edit keeps a canvas the person already chose', '16:9', '1:1', { seconds: 10, width: 720, height: 1280 }, '1:1'],
] as const)('%s', async (_name, timelineAspect, canvasAspect, info, expected) => {
    const mediaId = 'j-33333333-3333-4333-8333-333333333333';
    const chunks = ['hello', 'there', 'my', 'friends.'].map((text, index) => ({ start: 3 + index * 0.4, end: 3.3 + index * 0.4, text }));
    const run = jest.fn().mockResolvedValue({ inputs: [{ mediaId, analysis: { version: 1, assetId: mediaId, duration: 10, provider: 'fal-scribe-v2',
        transcript: 'hello there my friends.', language: 'en', chunks } }], silent: [], refunded: 0 });
    const { createBestCutFlow } = jest.requireMock('../src/lib/bestCutFlow');
    jest.mocked(createBestCutFlow).mockReturnValue({ run });
    const request = jest.fn(async (path: string) => { if (path.endsWith('/media-info') && info) return info; throw new Error('not found'); });
    const api = { request, getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    const onApply = jest.fn().mockReturnValue({ status: 'accepted' });
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={quote} canvasAspect={canvasAspect} timeline={{ aspect: timelineAspect, media: {}, video: [], audio: [], text: [] } as never} onClose={jest.fn()} onApply={onApply} />));
    const tap = async (label: string) => act(async () => {
        root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 });
        for (let i = 0; i < 5; i++) await new Promise(done => setTimeout(done, 0));
    });
    await tap(t('bestCut.library'));
    await act(async () => mockPick({ jobId: '33333333-3333-4333-8333-333333333333', name: 'Take' }));
    await tap(t('bestCut.title'));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0].timeline.aspect).toBe(expected);
});

test('an upright recording in an unchosen 16:9 project starts on Original, and pause length leaves the style alone', async () => {
    const base = emptyTimeline(), trackId = base.tracks.find(track => track.kind === 'video')!.id;
    const upright = { ...base, aspect: '16:9', seq: 1, media: { m: { id: 'm', kind: 'video', name: 'Screen', frames: 300, hasAudio: true, width: 1320, height: 2868 } },
        video: [{ id: 'v1', mediaId: 'm', start: 0, in: 0, len: 300, trackId, volume: 1, transition: 0 }] } as unknown as Timeline;
    const api = { request: jest.fn(), getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={quote} timeline={upright} onClose={jest.fn()} onApply={jest.fn()} />));
    const chip = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function')[0];
    const press = (label: string) => act(async () => chip(label).props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    const chosen = (label: string) => chip(label).props.accessibilityState?.selected;
    await press(t('editorParity.moreAiEditSettings'));
    expect(chosen('16:9')).toBe(false);
    const pauses = () => root.container.queryAll(n => n.props.accessibilityLabel === t('editorParity.pausesBetweenCuts') && !!n.props.accessibilityValue)[0];
    expect(pauses().props.accessibilityValue.text).toBe(t('editorParity.natural'));
    await press(t('bestCut.vlog')); await act(async () => pauses().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(chosen(t('bestCut.vlog'))).toBe(true); expect(pauses().props.accessibilityValue.text).toBe(t('editorParity.relaxed'));
});
