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

test('the code goes away with the next try, and a stopped export shows none', async () => {
    mockExportMp4.mockResolvedValueOnce({ ok: false, code: 'native-media', nativeCode: 'corrupt-media', detail: { stage: 'sound', code: 'corrupt-media', reason: 'audio-reader-ended-early' } })
        .mockResolvedValueOnce({ ok: false, code: 'cancelled' });
    const prepare = jest.fn().mockResolvedValue(0);
    await show(prepare); await startLocalExport();
    expect(all()).toContain('Code: sound, audio-reader-ended-early');
    prepare.mockResolvedValueOnce('failed'); await press('Export on this device');
    expect(all()).not.toContain('Code:');
    await press('Export on this device');
    expect(all()).not.toContain('Code:'); expect(warn).toHaveBeenCalledTimes(1);
});
