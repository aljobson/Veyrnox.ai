jest.mock('../src/lib/voiceoverRecorder', () => ({ VOICEOVER_AVAILABLE: false }));
import { act } from 'react';
import { AccessibilityInfo, ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { barSays } from './helpers/editorBar';
import { FullEditorScreen } from '../src/components/editor/FullEditorScreen';
import { emptyTimeline, type Clip } from '../src/lib/nativeEditorModel';
import { envelope } from './fixtures/webSequenceV3';

void [AccessibilityInfo, ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View];
const projectId = '11111111-1111-4111-8111-111111111111';
const mockRequest = jest.fn(), mockApi = { request: mockRequest, getBalance: jest.fn().mockResolvedValue({ balance: 30 }) }, mockTask = () => ({ current: () => true });
jest.mock('../src/lib/projectSyncPreference', () => ({ projectSync: async () => 'on' }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/editorDrafts', () => ({ readDraft: jest.fn().mockResolvedValue(null), writeDraft: jest.fn().mockResolvedValue(true), removeDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { hydrate: jest.fn(async (_p: string, ids: string[]) => Object.fromEntries((ids ?? []).map(id => [id, `file:///${id}.mp4`]))), files: jest.fn().mockResolvedValue({}), copy: jest.fn().mockResolvedValue(null), backup: jest.fn().mockResolvedValue(null) } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn().mockResolvedValue(4) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'native-save-key' }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue('seen'), setItemAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' } }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-router', () => ({ Stack: { Screen: ({ options }: any) => options?.headerRight?.() ?? null }, usePreventRemove: () => () => {}, useRouter: () => ({ back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: mockTask }) }));
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));
jest.mock('../src/components/LibraryChooser', () => ({ LibraryChooser: () => null }));
// Every film is wide, so a clip in front of another one fills the picture.
jest.mock('../src/components/editor/EditorClipStrip', () => ({ EditorClipStrip: ({ media, onShape, over }: any) => {
    require('react').useEffect(() => { onShape(media.id, { width: 132, height: 74 }); }, [media.id, onShape]);
    return over;
} }));

// What the phone heard in each clip, and a change that the project could not be saved with.
let mockWaveforms: Record<string, number[]> = {}, mockRefuses: (timeline: any) => boolean = () => false;
jest.mock('../src/components/editor/useEditorTimelineWaveforms', () => ({ useEditorTimelineWaveforms: () => mockWaveforms }));
jest.mock('../src/lib/editorDocumentGate', () => { const real = jest.requireActual('../src/lib/editorDocumentGate');
    return { ...real, documentProblem: (doc: any) => mockRefuses(doc.timeline) ? 'invalid' : real.documentProblem(doc) }; });

let root: Root, serverDocument: unknown;
const clip = (id: string, start: number, len: number, trackId = 'video-0'): Clip => ({ id, mediaId: `m${id}`, start, len, in: 0, trackId, volume: 1, transition: 0 });
function film(...video: Clip[]) {
    const base = emptyTimeline(), [first] = base.tracks;
    return { ...base, seq: 9, aspect: '16:9', tracks: [first, { ...first, id: 'video-1', name: 'Video 2' }, ...base.tracks.slice(1)],
        media: Object.fromEntries(video.map(({ id, mediaId }) => [mediaId!, { id: mediaId!, kind: 'video', name: `Shot ${id}`, frames: 900, hasAudio: false, width: 1280, height: 720 }])), video };
}
const nodes = (test: (props: any) => boolean) => root.container.queryAll(node => test(node.props));
const labelled = (label: string) => nodes(props => props.accessibilityLabel === label && typeof props.onClick === 'function');
const visible = (text: string) => root.container.queryAll(node => node.children.includes(text)).length > 0;
async function press(label: string, nth = 0) { await act(async () => labelled(label)[nth].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); }
const select = (id: string) => act(async () => nodes(props => props.testID === `clip-${id}`)[0].props.onAccessibilityTap());
const places = () => Object.fromEntries(nodes(props => /^clip-v\d+$/.test(props.testID ?? '')).map(node => [node.props.testID.slice(5), StyleSheet.flatten(node.props.style).left]));
async function open(timeline: unknown, startAdvanced = false, cover?: object) {
    serverDocument = { ...envelope(timeline), project_id: projectId, ...(cover ? { cover } : {}) };
    await act(async () => root.render(<FullEditorScreen projectId={projectId} startAdvanced={startAdvanced} />));
    for (let turn = 0; turn < 4; turn++) await act(async () => Promise.resolve());
}
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); root = createRoot(); mockWaveforms = {}; mockRefuses = () => false;
    mockRequest.mockImplementation(async (path: string, init?: RequestInit) => init?.method === 'PUT' ? { revision: JSON.parse(init.body as string).expected_revision + 1 }
        : path.endsWith('/document') ? { revision: 4, document: serverDocument } : { project: { id: projectId, workspace_id: 'workspace', name: 'Native cut', version: 1 } });
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

test('deleting a clip closes the gap it leaves, and one Undo brings back the clip and every place', async () => {
    await open(film(clip('v1', 0, 90), clip('v2', 90, 60), clip('v3', 150, 90)));
    const before = places();
    await select('v2'); await press('Delete');
    expect(places()).toEqual({ v1: before.v1, v3: before.v2 });
    await press('Undo');
    expect(places()).toEqual(before);
});
test.each([['a long song', 9000, true, false], ['a sound that had played most of its file', 300, true, true], ['a sound that plays to its own end', 240, false, false]])('deleting a clip over %s', async (_, frames, closes, says) => {
    const silent = film(clip('v1', 0, 90), clip('v2', 90, 60), clip('v3', 150, 90)), song = { id: 'a4', mediaId: 'song', start: 0, len: 240, in: 0, trackId: 'audio-0', volume: 1, rate: 1, transition: 0 };
    await open({ ...silent, media: { ...silent.media, song: { id: 'song', kind: 'audio', name: 'Song', frames, hasAudio: true, width: 0, height: 0 } }, audio: [song] });
    const wide = () => StyleSheet.flatten(nodes(props => props.testID === 'clip-a4')[0].props.style).width, before = [places(), wide()];
    await select('v2'); await press('Delete');
    expect([places(), wide() < before[1], barSays(root, 'Music trimmed to fit your video.')]).toEqual([{ v1: before[0].v1, v3: closes ? before[0].v2 : before[0].v3 }, closes, says ? 'note' : undefined]);
    await press('Undo');
    expect([places(), wide()]).toEqual(before);
});
test.each([[true], [false]])('captions belong to the clips when those are heard to talk (%s), and to the music otherwise', async talk => {
    const three = film(clip('v1', 0, 90), clip('v2', 90, 60), clip('v3', 150, 90)), song = { id: 'a4', mediaId: 'song', start: 0, len: 240, in: 0, trackId: 'audio-0', volume: 1, rate: 1, transition: 0 };
    const media = Object.fromEntries(Object.entries(three.media).map(([id, file]) => [id, { ...file, hasAudio: true }]));
    const said = { id: 't1', text: 'Hello', start: 160, len: 40, x: .5, y: .8, size: 7, trackId: 'text-0', caption: true, words: [{ text: 'Hello', start: 0, len: 40 }], wordsEstimated: false };
    mockWaveforms = Object.fromEntries(['v1', 'v2', 'v3'].map(id => [id, talk ? [1, .5] : []]));
    await open({ ...three, media: { ...media, song: { id: 'song', kind: 'audio', name: 'Song', frames: 9000, hasAudio: true, width: 0, height: 0 } }, audio: [song], text: [said] });
    const before = places();
    await select('v2'); await press('Delete');
    expect(places()).toEqual({ v1: before.v1, v3: talk ? before.v2 : before.v3 });
});
test('when the closed film could not be saved, the clip still goes and the rest stays', async () => {
    await open(film(clip('v1', 0, 90), clip('v2', 90, 60), clip('v3', 150, 90)));
    const before = places();
    mockRefuses = timeline => timeline.video.some(({ id, start }: Clip) => id === 'v3' && start < 150);
    await select('v2'); await press('Delete');
    expect(places()).toEqual({ v1: before.v1, v3: before.v3 });
});
test('the cover of the project stays the picture that it was', async () => {
    const saved = () => mockRequest.mock.calls.filter(([, init]) => init?.method === 'PUT').map(([, init]) => JSON.parse(init.body).document).at(-1);
    await open(film(clip('v1', 0, 90), clip('v2', 90, 60), clip('v3', 150, 90)), false, { frame: 200, text: 'Hello', text_color: '#FFFFFF' });
    await select('v2'); await press('Delete');
    await act(async () => { await jest.advanceTimersByTimeAsync(30000); });
    expect([saved()?.timeline.video.map(({ start }: Clip) => start), saved()?.cover]).toEqual([[0, 90], { frame: 140, text: 'Hello', text_color: '#FFFFFF' }]);
});
test('in the advanced view a delete still follows the Ripple choice there', async () => {
    await open(film(clip('v1', 0, 90), clip('v2', 90, 60), clip('v3', 150, 90)), true);
    const before = places();
    await select('v2'); await press('Delete');
    expect(places()).toEqual({ v1: before.v1, v3: before.v3 });
});
test.each([[false], [true]])('words set behind a person go with that person, unless their row is locked (%s)', async (locked) => {
    const plain = film(clip('v1', 0, 90), clip('v2', 90, 60), clip('v3', 150, 90)), still = { kind: 'image', frames: 1, hasAudio: false, width: 1280, height: 720 };
    const person = { ...clip('v2', 90, 60), semanticMask: { version: 1, mediaId: 'mask', category: 'person', sourceFrame: 0 } };
    const words = { id: 't1', text: 'Hello', start: 100, len: 30, x: .5, y: .5, size: 8, trackId: 'text-0', behindSubject: 'v2' };
    await open({ ...plain, media: { ...plain.media, mv2: { id: 'mv2', name: 'Portrait', ...still }, mask: { id: 'mask', name: 'Mask', ...still } }, video: [plain.video[0], person, plain.video[2]], text: [words],
        tracks: plain.tracks.map(track => track.kind === 'text' ? { ...track, locked } : track) });
    const before = places();
    await select('v2'); await press('Delete');
    expect([places(), visible('Unlock or add a text track first.')]).toEqual([locked ? before : { v1: before.v1, v3: before.v2 }, locked]);
});
test('a clip with another one over it says that it is covered, and deleting it leaves the film as it was', async () => {
    await open(film(clip('v1', 0, 90), clip('v2', 90, 60), clip('v3', 150, 90), clip('v4', 90, 60, 'video-1')));
    expect(nodes(props => props.testID === 'unseen-v2-90')).toHaveLength(1);
    expect(nodes(props => /^unseen-v[134]-/.test(props.testID ?? ''))).toHaveLength(0);
    const before = places();
    await select('v2'); await press('Delete');
    expect(places()).toEqual({ v1: before.v1, v3: before.v3, v4: before.v4 });
});
test('All layers lists every row with what is on it, and can show what a covered clip holds', async () => {
    await open(film(clip('v1', 0, 90), clip('v4', 0, 90, 'video-1')));
    await press('Layers'); await press('All layers');
    for (const text of ['Shot v1', 'Shot v4', 'Nothing on this track']) expect(visible(text)).toBe(true);
    expect(visible('Lower layers sit in front and can cover the ones above. Text is always in front.')).toBe(true);
    expect(nodes(props => props.testID === 'unseen-v1-0')).toHaveLength(1);
    await press('Hide, Video 2');
    expect(nodes(props => props.testID === 'unseen-v1-0')).toHaveLength(0);
    expect(nodes(props => props.testID === 'unseen-v4-0')).toHaveLength(1);
    await press('Hide, Video 2');
    expect(nodes(props => props.testID === 'unseen-v1-0')).toHaveLength(1);
});
test('the media of the project is still one tap away under Layers', async () => {
    await open(film(clip('v1', 0, 90)));
    await press('Layers'); await press('Media');
    expect(visible('Shot v1')).toBe(true);
    expect(visible('Lower layers sit in front and can cover the ones above. Text is always in front.')).toBe(false);
});
test('All layers names the first five things on a row, so a long row of captions is not read out whole', async () => {
    const line = (k: number) => ({ id: `t${k}`, text: `Line ${k}`, start: k * 10, len: 10, x: .5, y: .8, size: 7, trackId: 'text-0', caption: true });
    await open({ ...film(clip('v1', 0, 90)), text: [1, 2, 3, 4, 5, 6, 7].map(line) });
    await press('Layers'); await press('All layers');
    expect(visible('Line 1, Line 2, Line 3, Line 4, Line 5…')).toBe(true);
});
