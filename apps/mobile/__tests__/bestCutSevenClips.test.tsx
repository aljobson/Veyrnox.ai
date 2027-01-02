import { act } from 'react';
import { Modal, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import * as DocumentPicker from 'expo-document-picker';
import { ApiError, type ApiClient } from '../src/lib/api';
import { BestCutSheet } from '../src/components/editor/BestCutSheet';
import { t } from '../src/lib/i18n';
import { emptyTimeline, framesIn, type Timeline } from '../src/lib/nativeEditorModel';
import { SPEECH_PATH } from '../src/lib/speechAnalysis';

void [Modal, Pressable, ScrollView, Switch, Text, TextInput, View];
// The flow, planner and timeline compiler are real here. Only the phone and the network are replaced.
const mockFiles = jest.fn(), mockCopy = jest.fn();
jest.mock('expo-notifications', () => ({}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `00000000-0000-4000-8000-${String(++mockKey).padStart(12, '0')}` }));
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(), setStringAsync: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), VideoExportPreset: { Passthrough: 0 } }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue(null), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { files: (...args: unknown[]) => mockFiles(...args), copy: (...args: unknown[]) => mockCopy(...args) } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: async (uri: string) => uri.includes('long') ? 700 : 8 }));
jest.mock('../src/lib/editorImportSpace', () => ({ editorImportHasSpace: () => true }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => {} }, secureStorage: {} }));
jest.mock('../src/lib/aiConsent', () => ({ AI_CONSENT_TEXT: {}, createConsentGate: () => ({ setUser: jest.fn(), hasAgreed: async () => true, setPrompter: jest.fn(), ensure: async () => {} }) }));
jest.mock('../src/components/JobThumb', () => ({ JobThumb: () => null, useAssetLinks: () => ({}) }));
jest.mock('../src/components/LibraryChooser', () => ({ LibraryChooser: () => null }));
jest.mock('../src/components/editor/EditorPlayback', () => ({ PlaybackPreview: () => null }));
jest.mock('../src/components/editor/BestCutProgressCard', () => ({ BestCutProgressCard: () => null }));

const library = (n: number) => `j-${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const word = (start: number, text: string) => ({ start, end: start + .3, text });
const speech: Record<string, { start: number; end: number; text: string }[]> = {
    [library(2)]: [word(1, 'welcome'), word(1.4, 'to'), word(1.8, 'the'), word(2.2, 'garden')],
    [library(3)]: [word(1, 'these'), word(1.4, 'are'), word(1.8, 'my'), word(2.2, 'roses')],
    [library(6)]: [word(2, 'goodbye'), word(2.4, 'everyone')],
};
function project(ids: string[], kind: (id: string) => string = () => 'video'): Timeline {
    const base = { ...emptyTimeline(), fps: 30, seq: ids.length };
    return { ...base,
        media: Object.fromEntries(ids.map((id, i) => [id, { id, kind: kind(id), name: `Clip ${i + 1}`, frames: 150, hasAudio: true, width: 720, height: 1280 }])) as Timeline['media'],
        video: ids.map((mediaId, i) => ({ id: `v${i + 1}`, mediaId, start: i * 150, len: 150, in: 0, trackId: 'video-0', volume: 1, rate: 1, transition: 0 })) };
}
/** Clips with words are charged 5; clips without are charged and refunded; `refused` maps a clip to a preflight refusal. */
function server(refused: Record<string, string> = {}) {
    const started: string[] = [];
    const request = jest.fn(async (path: string, init?: { body?: string }) => {
        const body = init?.body ? JSON.parse(init.body) : {};
        if (path.endsWith('/preflight')) {
            const code = refused[`j-${body.sources[0].jobId}`];
            if (code) throw new ApiError(400, code);
            return { clips: [{ cached: false, credits: 5 }] };
        }
        if (path !== SPEECH_PATH) throw new Error(`unexpected ${path}`);
        const jobId = body.source?.jobId ?? body.jobId, chunks = speech[`j-${jobId}`];
        started.push(`j-${jobId}`);
        return chunks ? { id: 'x', status: 'completed', credits: 5, analysis: { version: 1, assetId: jobId, duration: 5, provider: 'fal-scribe-v2', transcript: chunks.map(c => c.text).join(' '), language: 'en', chunks } }
            : { id: 'x', status: 'completed', speech: false, refunded: true, credits: 5 };
    });
    return { started, api: { request, getBalance: async () => ({ balance: 100 }) } as unknown as ApiClient };
}
const quote = { credits: 5, max_seconds: 600, billing_block_seconds: 60, languages: ['en'] };
let root: Root;
const apply = jest.fn(), close = jest.fn();
const words = () => root.container.queryAll(n => n.children.some(c => typeof c === 'string')).map(n => n.children.filter(c => typeof c === 'string').join('')).join('\n');
async function open(api: ApiClient, timeline?: Timeline) {
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={quote} timeline={timeline} onClose={close} onApply={apply} />));
}
async function press(label: string) {
    const found = root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
    expect(found).toHaveLength(1);
    await act(async () => { found[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); await new Promise(resolve => setTimeout(resolve, 20)); });
}
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); root = createRoot();
    mockFiles.mockResolvedValue({}); apply.mockReturnValue({ status: 'accepted' });
    mockCopy.mockResolvedValue({ file: 'file:///project/clip.mp4', type: 'video/mp4', size: 1000, seconds: 8, verified: true });
});
afterEach(async () => { await act(async () => root.unmount()); });

const seven = [1, 2, 3, 4, 5, 6, 7].map(library);
const sourcesInOrder = (timeline: Timeline) => [...timeline.video].sort((a, b) => a.start - b.start).map(c => c.mediaId).filter((id, i, all) => id !== all[i - 1]);

test('seven clips, four without speech: all seven are in the film, in order', async () => {
    const { api } = server();
    await open(api, project(seven));
    await press(t('bestCut.title'));
    expect(apply).toHaveBeenCalledTimes(1);
    const { timeline, plan, captionsOmitted, refunded } = apply.mock.calls[0][0];
    expect(sourcesInOrder(timeline)).toEqual(seven);
    expect(framesIn(timeline)).toBeGreaterThan(20 * 30);
    expect(framesIn(timeline)).toBeLessThanOrEqual(35 * 30);
    // Nobody can see a clip that flashes by: each one stays at least two seconds.
    for (const id of seven) expect(timeline.video.filter((c: any) => c.mediaId === id).reduce((n: number, c: any) => n + c.len, 0)).toBeGreaterThanOrEqual(60);
    expect(plan.silentClips).toBe(4);
    expect(refunded).toBe(20);
    expect(captionsOmitted).toBe(false);
    expect(timeline.text.length).toBeGreaterThan(0);
});
test('a clip without a sound track stays in the film and does not stop the run', async () => {
    const { api, started } = server({ [library(4)]: 'source_no_audio' });
    await open(api, project(seven));
    await press(t('bestCut.title'));
    expect(sourcesInOrder(apply.mock.calls[0][0].timeline)).toEqual(seven);
    expect(started).not.toContain(library(4));
});
test('a Library clip the server refuses is named before any clip is charged', async () => {
    const { api, started } = server({ [library(7)]: 'source_unreadable' });
    await open(api, project(seven));
    await press(t('bestCut.title'));
    expect(started).toEqual([]);
    expect(words()).toContain(`Clip 7: ${t('editorSpeech.sourceUnreadable')}`);
});
test('a Library clip that is gone is named too', async () => {
    const { api, started } = server({ [library(7)]: 'not_found' });
    await open(api, project(seven));
    await press(t('bestCut.title'));
    expect(started).toEqual([]);
    expect(words()).toContain(`Clip 7: ${t('editorSpeech.sourceRejected')}`);
});
test('adding a video keeps the notes about clips that are still not used', async () => {
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///one.mp4', name: 'Clip 3', size: 1000, mimeType: 'video/mp4' }] } as never);
    const ids = [library(1), library(2), 'l-00000000-0000-4000-8000-00000000000a'];
    await open(server().api, project(ids, id => id === library(2) ? 'image' : 'video'));
    expect(words()).toContain(t('bestCut.skipMissing'));
    await press(t('bestCut.files'));
    expect(words()).toContain(`Clip 2: ${t('bestCut.skipPhoto')}`);
    expect(words()).not.toContain(t('bestCut.skipMissing'));
});
test('the screen names each clip that is left out and says when clips share a video', async () => {
    const ids = [library(1), library(2), 'l-00000000-0000-4000-8000-00000000000a', library(3)];
    const base = project(ids, id => id === library(3) ? 'image' : 'video');
    const again = { ...base.video[0], id: 'v9', start: 600 };
    await open(server().api, { ...base, seq: 9, video: [...base.video, again] });
    expect(words()).toContain(`Clip 3: ${t('bestCut.skipMissing')}`);
    expect(words()).toContain(`Clip 4: ${t('bestCut.skipPhoto')}`);
    expect(words()).toContain(t('bestCut.sameSource', { clips: 3, videos: 2 }));
});
test('one bad file does not lose the good ones picked with it', async () => {
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue({ canceled: false, assets: [
        { uri: 'file:///one.mp4', name: 'one.mp4', size: 1000, mimeType: 'video/mp4' },
        { uri: 'file:///long.mp4', name: 'long.mp4', size: 1000, mimeType: 'video/mp4' },
        { uri: 'file:///two.mp4', name: 'two.mp4', size: 1000, mimeType: 'video/mp4' },
    ] } as never);
    await open(server().api);
    await press(t('bestCut.files'));
    expect(mockCopy).toHaveBeenCalledTimes(2);
    expect(words()).toContain('one.mp4'); expect(words()).toContain('two.mp4');
    expect(words()).toContain(`long.mp4: ${t('bestCut.tooLong')}`);
});
test('ten stays the limit, and the clips past it are named', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `j-00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    const { api, started } = server();
    await open(api, project(ids));
    expect(words()).toContain(`Clip 11: ${t('bestCut.skipLimit')}`);
    expect(words()).toContain(`Clip 12: ${t('bestCut.skipLimit')}`);
    await press(t('bestCut.title'));
    expect(started).toHaveLength(10);
});
