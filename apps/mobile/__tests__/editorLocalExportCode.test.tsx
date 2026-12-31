let mockExportMp4 = jest.fn();
let mockSourceFailure: unknown = null;
let mockRelease = jest.fn().mockResolvedValue(undefined);
let mockCreateAsset = jest.fn().mockResolvedValue({});
let mockNativeShare = jest.fn().mockResolvedValue({ ok: true, completed: true });
let mockExpoShare = jest.fn().mockResolvedValue(undefined);

jest.mock('../src/lib/editorLocalExport', () => {
    const actual = jest.requireActual('../src/lib/editorLocalExport');
    return { ...actual, exportEditorMp4: (...args: unknown[]) => mockExportMp4(...args) };
});
jest.mock('../src/lib/editorExportSources', () => ({
    withEditorExportSources: async (_request: unknown, run: (sources: Record<string, string>) => Promise<unknown>) => mockSourceFailure ?? ({ ok: true, value: await run({}) }),
}));
jest.mock('../src/lib/editorCompositorNative', () => ({
    createNativeEditorLocalExportDependencies: () => ({}), createNativeEditorAudioExportDependencies: () => ({}),
    readEditorExportLimits: async () => jest.requireActual('../src/lib/editorMedia/exportLimits').FIRST_EXPORT_LIMITS,
}));
jest.mock('../src/lib/editorMedia/artifacts', () => ({ editorMediaArtifacts: { release: (...args: unknown[]) => mockRelease(...args) } }));
jest.mock('../src/lib/editorMedia/native', () => ({ optionalEditorMediaModule: () => ({ share: (...args: unknown[]) => mockNativeShare(...args) }) }));
jest.mock('../src/lib/editorFontFiles', () => ({ editorFontStore: { exportSources: () => ({}) } }));
jest.mock('../src/auth/sessionTask', () => ({ useSessionTask: () => () => ({ current: () => true }) }));
jest.mock('../src/components/editor/ExportFootagePreview', () => ({ ExportFootagePreview: () => null }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn().mockResolvedValue(true), shareAsync: (...args: unknown[]) => mockExpoShare(...args) }));
jest.mock('expo-media-library', () => ({ Asset: { create: (...args: unknown[]) => mockCreateAsset(...args) }, requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }) }));

import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { LocalExportSheet } from '../src/components/editor/LocalExportSheet';

const projectId = '11111111-1111-4111-8111-111111111111';
const timeline = { schemaVersion: 3, fps: 30, seq: 1, aspect: '16:9', background: '#000000', media: {},
    video: [{ id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 30, trackId: 'video-0' }], audio: [], text: [], tracks: [], markers: [] } as never;
const canvas = { aspect_ratio: '16:9', frame_rate: 30 } as const;
const artifact = { artifactId: 'vx-mp4-paid', uri: 'file:///paid.mp4', kind: 'mp4' as const, size: 1_500_000,
    width: 1280, height: 720, fps: 30, frames: 30, durationUs: 1_000_000, videoCodec: 'avc1' as const };
let root: Root;
const labelled = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label);
const press = async (label: string) => act(async () => labelled(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const startLocalExport = async () => { await press('720P'); await press('Export on this device'); };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    mockExportMp4.mockResolvedValue({ ok: true, artifact });
    mockNativeShare.mockResolvedValue({ ok: true, completed: true });
    root = createRoot();
});
afterEach(async () => act(async () => root.unmount()));

const all = () => root.container.queryAll(node => node.children.some(child => typeof child === 'string')).map(node => node.children.join('')).join('\n');
const show = async (onPrepare = jest.fn().mockResolvedValue(0)) => act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner"
    projectId={projectId} revision={7} timeline={timeline} canvas={canvas} localMediaUris={{ m1: 'file:///holiday.mov' }} onClose={jest.fn()} onCloud={jest.fn()}
    onPrepare={onPrepare} onCommit={jest.fn().mockResolvedValue(7)} onFinalize={jest.fn().mockResolvedValue(7)} onCancel={jest.fn().mockResolvedValue(true)} />));
let warn: jest.SpyInstance;
beforeEach(() => { mockSourceFailure = null; warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => warn.mockRestore());

test('a failed export shows its code under the message and writes the same line to the device log', async () => {
    mockExportMp4.mockResolvedValue({ ok: false, code: 'write-failed', frame: 0,
        detail: { stage: 'picture', code: 'corrupt-media', reason: 'compositor-filter-failed', frame: 0 } });
    await show(); await startLocalExport();
    expect(all()).toContain('Code: picture, compositor-filter-failed, frame 0');
    expect(warn.mock.calls).toEqual([['[editor-export] picture, compositor-filter-failed, frame 0']]);
});

test('the code and the log never carry a file, a project, a clip or a title', async () => {
    mockExportMp4.mockResolvedValue({ ok: false, code: 'write-failed', frame: 0, detail: { stage: 'picture', code: 'unknown', reason: 'unknown', frame: 0 } });
    await show(); await startLocalExport();
    for (const text of [all(), JSON.stringify(warn.mock.calls)]) expect(text).not.toMatch(/holiday|file:|11111111|v1|m1|owner/);
    expect(all()).toContain('Code: picture, unknown, frame 0');
});

test('a source which is not ready shows its code too', async () => {
    mockSourceFailure = { ok: false, code: 'expired', mediaId: 'm1' };
    await show(); await startLocalExport();
    expect(all()).toContain('Code: sources, expired');
});

test('the code goes away with the next try, and the person’s own Cancel shows none', async () => {
    mockExportMp4.mockResolvedValueOnce({ ok: false, code: 'native-media', nativeCode: 'corrupt-media', detail: { stage: 'sound', code: 'corrupt-media', reason: 'audio-reader-ended-early' } })
        .mockImplementationOnce((request: { signal: AbortSignal }) => new Promise(resolve => request.signal.addEventListener('abort', () => resolve({ ok: false, code: 'cancelled' }))));
    const prepare = jest.fn().mockResolvedValue(0);
    await show(prepare); await startLocalExport();
    expect(all()).toContain('Code: sound, audio-reader-ended-early');
    prepare.mockResolvedValueOnce('failed'); await press('Export on this device');
    expect(all()).not.toContain('Code:');
    await press('Export on this device'); await press('Cancel');
    expect(all()).not.toContain('Code:'); expect(all()).not.toContain(INTERRUPTED); expect(warn).toHaveBeenCalledTimes(1);
    expect(labelled('Export on this device')).toHaveLength(1);
});

const failedWith = (stage: string, code: string, reason?: string) => ({ ok: false, code: 'native-media', nativeCode: code, detail: { stage, code, ...(reason ? { reason } : {}) } });
const PICTURE = 'We could not create this video on your phone. Your edit is safe. Try again, or contact support with the code below.';
const SOUND = 'We could not prepare the sound for this video. Your edit is safe. Try again, or contact support with the code below.';
const FULL = 'There is not enough free space on your phone. Free some space and try again.';
const INTERRUPTED = 'The export was interrupted before the file was ready. Your edit is safe. Please try again and keep the app open.';
const LIMIT = 'The editor’s own working files reached their limit. Your edit is safe. Close the app, open it again and try once more.';
const withoutPhotos = async () => act(async () => labelled('Save to your photo library automatically')[0].props.onChange({ nativeEvent: { value: false } }));

test.each([
    ['a picture', failedWith('picture', 'corrupt-media', 'compositor-filter-failed'), PICTURE, 'Code: picture, compositor-filter-failed'],
    ['the sound', failedWith('sound', 'corrupt-media', 'audio-reader-ended-early'), SOUND, 'Code: sound, audio-reader-ended-early'],
    ['the end of the file', failedWith('finish', 'write-failed'), PICTURE, 'Code: finish, write-failed'],
    ['a full phone', failedWith('write', 'disk-full'), FULL, 'Code: write, disk-full'],
    ['the limit of the app itself', failedWith('picture', 'work-limit'), LIMIT, 'Code: picture, work-limit'],
    ['a time limit', failedWith('write', 'interrupted'), INTERRUPTED, 'Code: write, interrupted'],
    ['a stop that nobody asked for', { ok: false, code: 'cancelled' }, INTERRUPTED, 'Code: start, interrupted'],
])('a stop at %s gets its own message', async (_name, result, message, code) => {
    mockExportMp4.mockResolvedValue(result);
    await show(); await startLocalExport();
    expect(all()).toContain(message); expect(all()).toContain(code);
    expect(/space|storage/i.test(message)).toBe(message === FULL);
    expect(all()).not.toContain('Check free storage');
});

test('a stop without a reason from the phone still shows a code', async () => {
    mockExportMp4.mockRejectedValue(new Error('file:///holiday.mov'));
    await show(); await startLocalExport();
    expect(all()).toContain(PICTURE); expect(all()).toContain('Code: start, unknown'); expect(all()).not.toContain('holiday');
});

test('a share that did not work says that the file is still here, and it is', async () => {
    mockExpoShare.mockRejectedValueOnce(new Error('no'));
    await show(); await withoutPhotos(); await startLocalExport(); await press('Share export');
    expect(all()).toContain('Sharing did not work. Your file is still here.');
    expect(mockRelease).not.toHaveBeenCalled(); expect(labelled('Share export')).toHaveLength(1);
});

test('a paid share that did not work keeps the file and says so', async () => {
    mockNativeShare.mockResolvedValueOnce({ ok: false, code: 'write-failed' });
    await show(jest.fn().mockResolvedValue(5));
    await withoutPhotos(); await startLocalExport(); await press('Share export');
    expect(all()).toContain('Sharing did not work. Your file is still here.');
    expect(mockRelease).not.toHaveBeenCalled(); expect(labelled('Share export')).toHaveLength(1);
    await act(async () => root.unmount()); root = createRoot();
    await show(); await press('Share export');
    expect(mockNativeShare).toHaveBeenCalledTimes(2);
    expect(mockNativeShare.mock.calls[1]).toEqual(mockNativeShare.mock.calls[0]);
    expect(mockExportMp4).toHaveBeenCalledTimes(1);
});

test('a source step that stopped without a Cancel says so', async () => {
    mockSourceFailure = { ok: false, code: 'cancelled' };
    await show(); await startLocalExport();
    expect(all()).toContain(INTERRUPTED); expect(all()).toContain('Code: sources, interrupted');
});

test('after an export finishes, Export again brings the choices back and drops the old file', async () => {
    await show(); await withoutPhotos(); await startLocalExport();
    expect(labelled('Share export')).toHaveLength(1);
    // A free file the person has not saved is still theirs to replace.
    await press('Export again');
    expect(mockRelease).toHaveBeenCalledWith(projectId, artifact.artifactId);
    expect(labelled('Share export')).toHaveLength(0);
    expect(labelled('720P')).toHaveLength(1);
    await startLocalExport();
    expect(mockExportMp4).toHaveBeenCalledTimes(2);
});

test('a paid file that was not delivered yet cannot be thrown away by Export again', async () => {
    await show(jest.fn().mockResolvedValue(5)); await withoutPhotos(); await startLocalExport();
    expect(labelled('Share export')).toHaveLength(1);
    expect(labelled('Export again')).toHaveLength(0);
    await press('Share export');
    expect(labelled('Export again')).toHaveLength(1);
});

test('a change made while a finished file was showing does not stop the next export', async () => {
    const paid = jest.fn().mockResolvedValue(5), cancel = jest.fn().mockResolvedValue(true);
    const render = async (background: string, revision: number) => act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner"
        projectId={projectId} revision={revision} timeline={{ ...(timeline as object), background } as never} canvas={canvas} localMediaUris={{ m1: 'file:///holiday.mov' }} onClose={jest.fn()} onCloud={jest.fn()}
        onPrepare={paid} onCommit={jest.fn().mockResolvedValue(revision)} onFinalize={jest.fn().mockResolvedValue(revision)} onCancel={cancel} />));
    await render('#000000', 7); await withoutPhotos(); await startLocalExport(); await press('Share export');
    await render('#FFFFFF', 8);
    await press('Export again'); await startLocalExport();
    expect(mockExportMp4).toHaveBeenCalledTimes(2);
    expect(cancel).not.toHaveBeenCalled();
    expect(labelled('Share export')).toHaveLength(1);
});
