import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { automaticCaptionsErrorKey } from '../src/components/editor/tools/AutomaticCaptionsSection';
import { useEditorSpeechCaptions, type EditorSpeechCaptionActions } from '../src/components/editor/tools/useEditorSpeechCaptions';
import type { DocumentCommitResult } from '../src/lib/editorDocumentGate';
import { insertAutomaticCaptions, type EditorSpeechSegment } from '../src/lib/editorSpeechNative';
import { emptyTimeline, type Timeline } from '../src/lib/nativeEditorModel';
import { t } from '../src/lib/i18n';
jest.setTimeout(30_000);

let mockSegments: EditorSpeechSegment[] = [];
jest.mock('../src/lib/editorSpeechNative', () => ({ ...jest.requireActual('../src/lib/editorSpeechNative'), createEditorSpeechClient: () => ({
    capabilities: async () => ({ platform: 'ios', minimumIos: '16.4', automaticCaptions: true, onDeviceRecognition: true, translation: true, translationGate: null }),
    permission: async () => 'authorized',
    transcribePcm: async () => ({ ok: true, value: { locale: 'en-US', text: '', onDevice: true, segments: mockSegments } }) }) }));
jest.mock('../src/lib/editorMedia/artifacts', () => ({ editorMediaArtifacts: { setOwner: async () => undefined, release: async () => undefined,
    mixAudio: async () => ({ ok: true, value: { artifactId: 'sound' } }) } }));

const source = { uri: 'file:///clip.mp4', mediaId: 'media', startFrame: 0, inFrame: 0, lenFrames: 9_000, fps: 30 };
const speech = (count: number, every: number, length: number): EditorSpeechSegment[] =>
    Array.from({ length: count }, (_, i) => ({ text: 'hello', startMs: i * every, durationMs: length }));
const empty = (): Timeline => ({ ...emptyTimeline(), fps: 30 });
let actions: EditorSpeechCaptionActions, root: Root;
async function run(timeline: Timeline, segments: EditorSpeechSegment[], commit: DocumentCommitResult = { status: 'accepted' }) {
    const applied: Timeline[] = []; mockSegments = segments;
    function Probe() {
        actions = useEditorSpeechCaptions({ account: 'owner', projectId: 'project', source, sourceKey: 'clip',
            currentTimeline: () => timeline, applyTimeline: next => { applied.push(next); return commit; } });
        return null;
    }
    root = createRoot(); await act(async () => { root.render(<Probe />); });
    await act(async () => { actions.generate(); });
    return { applied, status: actions.status, added: actions.added, message: actions.error ? t(automaticCaptionsErrorKey(actions.error)) : null };
}
afterEach(async () => { await act(async () => { root.unmount(); }); });

test('adds captions for ordinary back-to-back speech', async () => {
    const result = await run(empty(), [{ text: 'Welcome', startMs: 20, durationMs: 450 }, { text: 'to', startMs: 470, durationMs: 117 }, { text: 'my', startMs: 587, durationMs: 150 }]);
    expect(result).toMatchObject({ status: 'done', added: 1, message: null });
    expect(result.applied[0].text[0]).toMatchObject({ text: 'Welcome to my', caption: true });
});

test('captions end with the clip they were made for', async () => {
    const result = await run(empty(), [{ text: 'good', startMs: 299_700, durationMs: 200 }, { text: 'bye', startMs: 299_990, durationMs: 500 }]);
    expect(Math.max(...result.applied[0].text.map(item => item.start + item.len))).toBe(source.startFrame + source.lenFrames);
});

const nearlyFull = () => {
    const filled = insertAutomaticCaptions(empty(), { locale: 'en-US', text: '', onDevice: true, segments: speech(149, 3_900, 500) });
    if ('refused' in filled) throw new Error(filled.refused);
    return filled;
};
const locked = (): Timeline => ({ ...empty(), tracks: empty().tracks.map(track => track.kind === 'text' ? { ...track, locked: true } : track) });
test.each<[string, () => Timeline, EditorSpeechSegment[], DocumentCommitResult, Parameters<typeof t>[0]]>([
    ['the track is full', nearlyFull, speech(2, 3_900, 500), { status: 'accepted' }, 'editorSpeech.autoFull'],
    ['the caption track is locked', locked, speech(3, 400, 300), { status: 'accepted' }, 'editorCaptionTools.locked'],
    ['the speech is too long to save', empty, speech(750, 400, 400), { status: 'accepted' }, 'editorEditGate.tooLarge'],
    ['the project would be too large to save', empty, speech(3, 400, 300), { status: 'refused', reason: 'tooLarge' }, 'editorEditGate.tooLarge'],
    ['the project was replaced meanwhile', empty, speech(3, 400, 300), { status: 'not-live' }, 'editorSpeech.autoStale'],
    ['the project refuses the change', empty, speech(3, 400, 300), { status: 'refused', reason: 'invalid' }, 'editorSpeech.autoFailed'],
    ['nothing was heard', empty, [], { status: 'accepted' }, 'editorSpeech.autoFailed'],
])('says so when %s', async (_name, timeline, segments, commit, key) => {
    expect(await run(timeline(), segments, commit)).toMatchObject({ status: 'error', added: 0, message: t(key) });
});
