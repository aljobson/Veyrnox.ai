var mockExportMp4 = jest.fn();
var mockRelease = jest.fn().mockResolvedValue(undefined);
var mockCreateAsset = jest.fn().mockResolvedValue({});
var mockNativeShare = jest.fn().mockResolvedValue({ ok: true, completed: true });
var mockKeepAwake = jest.fn().mockResolvedValue(undefined);
var mockExpoShare = jest.fn().mockResolvedValue(undefined);

jest.mock('../src/lib/editorLocalExport', () => {
    const actual = jest.requireActual('../src/lib/editorLocalExport');
    return { ...actual, exportEditorMp4: (...args: unknown[]) => mockExportMp4(...args) };
});
jest.mock('../src/lib/editorExportSources', () => ({
    withEditorExportSources: async (_request: unknown, run: (sources: Record<string, string>) => Promise<unknown>) => ({ ok: true, value: await run({}) }),
}));
jest.mock('../src/lib/editorCompositorNative', () => ({
    createNativeEditorLocalExportDependencies: () => ({}), createNativeEditorAudioExportDependencies: () => ({}),
}));
jest.mock('../src/lib/editorMedia/artifacts', () => ({ editorMediaArtifacts: { release: (...args: unknown[]) => mockRelease(...args) } }));
jest.mock('../src/lib/editorMedia/native', () => ({ optionalEditorMediaModule: () => ({ share: (...args: unknown[]) => mockNativeShare(...args), keepAwake: (...args: unknown[]) => mockKeepAwake(...args) }) }));
jest.mock('../src/lib/editorFontFiles', () => ({ editorFontStore: { exportSources: () => ({}) } }));
jest.mock('../src/auth/sessionTask', () => ({ useSessionTask: () => () => ({ current: () => true }) }));
jest.mock('../src/components/editor/ExportFootagePreview', () => ({ ExportFootagePreview: () => null }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn().mockResolvedValue(true), shareAsync: (...args: unknown[]) => mockExpoShare(...args) }));
jest.mock('expo-media-library', () => ({ Asset: { create: (...args: unknown[]) => mockCreateAsset(...args) }, requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }) }));

import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { requestPermissionsAsync } from 'expo-media-library';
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

test('1080p is handed to the cloud encoder without reserving a local-export charge', async () => {
    const onCloud = jest.fn(), onPrepare = jest.fn(), onCommit = jest.fn();
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={onCloud} onPrepare={onPrepare}
        onCommit={onCommit} onFinalize={jest.fn()} onCancel={jest.fn()} />));
    expect(root.container.queryAll(node => node.children.some(child => typeof child === 'string' && child.includes('1920×1080 · 30 FPS')))).not.toHaveLength(0);
    await press('Use cloud export instead');
    expect(onCloud).toHaveBeenCalledTimes(1); expect(onPrepare).not.toHaveBeenCalled(); expect(onCommit).not.toHaveBeenCalled();
});

test('a successful paid local export keeps its artifact and exposes Save and Share', async () => {
    const onPrepare = jest.fn().mockResolvedValue(5);
    const onCommit = jest.fn().mockResolvedValue(7);
    const onBeginDelivery = jest.fn().mockResolvedValue(7), onFinalize = jest.fn().mockResolvedValue(7), onCancel = jest.fn().mockResolvedValue(true);
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={jest.fn()} onPrepare={onPrepare} onCommit={onCommit}
        onBeginDelivery={onBeginDelivery} onFinalize={onFinalize} onCancel={onCancel} />));
    await startLocalExport();
    expect(onPrepare).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(5);
    expect(onFinalize).toHaveBeenCalledTimes(1); expect(onCancel).not.toHaveBeenCalled();
    expect(onCommit.mock.invocationCallOrder[0]).toBeLessThan(mockCreateAsset.mock.invocationCallOrder[0]);
    expect(onFinalize.mock.invocationCallOrder[0]).toBeLessThan(mockCreateAsset.mock.invocationCallOrder[0]);
    expect(root.container.queryAll(node => node.children.includes('Saved to your photo library.'))).not.toHaveLength(0);
    expect(labelled('Share export')).toHaveLength(1);
    expect(labelled('Export on this device')).toHaveLength(0);
    expect(mockRelease).not.toHaveBeenCalled();
});

test('a refused reservation does not render or expose Save or Share', async () => {
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={jest.fn()} onPrepare={jest.fn().mockResolvedValue(5)}
        onCommit={jest.fn().mockResolvedValue(null)} onFinalize={jest.fn()} onCancel={jest.fn()} />));
    await startLocalExport();
    expect(mockExportMp4).not.toHaveBeenCalled(); expect(mockRelease).not.toHaveBeenCalled();
    expect(labelled('Save to photo library')).toHaveLength(0);
    expect(labelled('Share export')).toHaveLength(0);
    expect(labelled('Export on this device')).toHaveLength(1);
});

test('same-content revision changes retain the render and retry completes automatic Photos save', async () => {
    const onCommit = jest.fn().mockResolvedValue(7), onFinalize = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(8);
    const props = { visible: true, api: { request: jest.fn() } as never, account: 'owner', projectId, timeline, canvas, localMediaUris: {},
        onClose: jest.fn(), onCloud: jest.fn(), onPrepare: jest.fn().mockResolvedValue(5), onCommit, onFinalize, onCancel: jest.fn().mockResolvedValue(true) };
    await act(async () => root.render(<LocalExportSheet {...props} revision={7} />));
    await startLocalExport();
    expect(mockCreateAsset).not.toHaveBeenCalled();
    await act(async () => root.render(<LocalExportSheet {...props} revision={8} />));
    expect(labelled('Try again')).toHaveLength(1);
    expect(mockRelease).not.toHaveBeenCalled();
    await press('Try again');
    expect(onCommit).toHaveBeenCalledTimes(1); expect(onCommit).toHaveBeenCalledWith(5);
    expect(onFinalize).toHaveBeenCalledTimes(2);
    expect(mockExportMp4).toHaveBeenCalledTimes(1);
    expect(mockRelease).not.toHaveBeenCalled();
    expect(mockCreateAsset).toHaveBeenCalledTimes(1);
    expect(labelled('Share export')).toHaveLength(1);
});

test('reserves credits before rendering or delivering the finished file', async () => {
    const commit = deferred<number | null>(), onCommit = jest.fn(() => commit.promise);
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={jest.fn()} onPrepare={jest.fn().mockResolvedValue(5)}
        onCommit={onCommit} onFinalize={jest.fn().mockResolvedValue(7)} onCancel={jest.fn().mockResolvedValue(true)} />));
    await press('720P');
    const started = press('Export on this device');
    await Promise.resolve(); await Promise.resolve();
    expect(onCommit).toHaveBeenCalledWith(5);
    expect(mockExportMp4).not.toHaveBeenCalled(); expect(mockCreateAsset).not.toHaveBeenCalled();
    commit.resolve(7); await started;
    expect(onCommit.mock.invocationCallOrder[0]).toBeLessThan(mockCreateAsset.mock.invocationCallOrder[0]);
});

test('with automatic Photos delivery off, reserve happens first and Share finalizes it', async () => {
    const onCommit = jest.fn().mockResolvedValue(7);
    const onBeginDelivery = jest.fn().mockResolvedValue(7), onFinalize = jest.fn().mockResolvedValue(7);
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={jest.fn()} onPrepare={jest.fn().mockResolvedValue(5)}
        onCommit={onCommit} onBeginDelivery={onBeginDelivery} onFinalize={onFinalize} onCancel={jest.fn().mockResolvedValue(true)} />));
    const autoSaveSwitch = labelled('Save to your photo library automatically')[0];
    expect(autoSaveSwitch).toBeDefined();
    await act(async () => autoSaveSwitch.props.onChange({ nativeEvent: { value: false } }));
    await startLocalExport();
    expect(onCommit).toHaveBeenCalledWith(5); expect(mockCreateAsset).not.toHaveBeenCalled(); expect(onFinalize).not.toHaveBeenCalled();
    expect(labelled('Share export')).toHaveLength(1);
    await press('Share export');
    expect(onBeginDelivery).toHaveBeenCalledTimes(1); expect(onFinalize).toHaveBeenCalledTimes(1);
    expect(onBeginDelivery.mock.invocationCallOrder[0]).toBeLessThan(onFinalize.mock.invocationCallOrder[0]);
    expect(onFinalize.mock.invocationCallOrder[0]).toBeLessThan(mockNativeShare.mock.invocationCallOrder[0]);
});

test('a zero-credit export keeps the existing Expo share fallback', async () => {
    const onBeginDelivery = jest.fn(), onFinalize = jest.fn(), onCancel = jest.fn();
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={jest.fn()} onPrepare={jest.fn().mockResolvedValue(0)}
        onCommit={jest.fn().mockResolvedValue(7)} onBeginDelivery={onBeginDelivery} onFinalize={onFinalize} onCancel={onCancel} />));
    await act(async () => labelled('Save to your photo library automatically')[0].props.onChange({ nativeEvent: { value: false } }));
    await startLocalExport();
    await press('Share export');
    expect(mockExpoShare).toHaveBeenCalledWith(artifact.uri, { mimeType: 'video/mp4' });
    expect(mockNativeShare).not.toHaveBeenCalled();
    expect(onBeginDelivery).not.toHaveBeenCalled(); expect(onFinalize).not.toHaveBeenCalled(); expect(onCancel).not.toHaveBeenCalled();
});

test('cancelling the credit confirmation does not render or show a false export error', async () => {
    const onCommit = jest.fn();
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={jest.fn()} onPrepare={jest.fn().mockResolvedValue(null)}
        onCommit={onCommit} onFinalize={jest.fn()} onCancel={jest.fn()} />));
    await startLocalExport();
    expect(mockExportMp4).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(labelled('Export on this device')).toHaveLength(1);
    expect(root.container.queryAll(node => node.children.includes('The edit was rendered, but it could not be saved because the manual-edit credit check did not complete. Nothing was exported.'))).toHaveLength(0);
});

test('a quote failure is shown before rendering with accurate copy', async () => {
    const onCommit = jest.fn();
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={jest.fn()} onPrepare={jest.fn().mockResolvedValue('failed')}
        onCommit={onCommit} onFinalize={jest.fn()} onCancel={jest.fn()} />));
    await startLocalExport();
    expect(mockExportMp4).not.toHaveBeenCalled(); expect(onCommit).not.toHaveBeenCalled();
    expect(root.container.queryAll(node => node.children.includes('The manual-edit credit check could not start. Nothing was rendered or exported. Check your connection and try again.'))).not.toHaveLength(0);
});

test('an unresolved finalization shows a non-cancellable verifying state and retains the artifact', async () => {
    const finalize = deferred<number | null>();
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={jest.fn()} onPrepare={jest.fn().mockResolvedValue(5)}
        onCommit={jest.fn().mockResolvedValue(7)} onFinalize={jest.fn(() => finalize.promise)} onCancel={jest.fn().mockResolvedValue(true)} />));
    await startLocalExport();
    expect(root.container.queryAll(node => node.children.includes('Verifying credits and finalizing export…'))).not.toHaveLength(0);
    expect(labelled('Cancel')).toHaveLength(0);
    expect(labelled('Close')[0].props.accessibilityState).toMatchObject({ disabled: true });
    expect(mockRelease).not.toHaveBeenCalled();
    await act(async () => finalize.resolve(7));
    expect(labelled('Share export')).toHaveLength(1); expect(mockRelease).not.toHaveBeenCalled();
});

const paid = () => ({ visible: true, api: { request: jest.fn() } as never, account: 'owner', projectId, revision: 7, timeline, canvas, localMediaUris: {},
    onClose: jest.fn(), onCloud: jest.fn(), onPrepare: jest.fn().mockResolvedValue(5), onCommit: jest.fn().mockResolvedValue(7),
    onBeginDelivery: jest.fn().mockResolvedValue(7), onFinalize: jest.fn().mockResolvedValue(7), onCancel: jest.fn().mockResolvedValue(true) });

test('a Cancel while the file is being finished saves nothing and returns the reserved fee', async () => {
    const props = paid(), finish = deferred<unknown>();
    mockExportMp4.mockReturnValue(finish.promise);
    await act(async () => root.render(<LocalExportSheet {...props} />));
    await startLocalExport(); await press('Cancel');
    await act(async () => finish.resolve({ ok: true, artifact }));
    expect(mockRelease).toHaveBeenCalledWith(projectId, artifact.artifactId);
    expect(mockCreateAsset).not.toHaveBeenCalled();
    expect(props.onBeginDelivery).not.toHaveBeenCalled(); expect(props.onFinalize).not.toHaveBeenCalled();
    expect(props.onCancel).toHaveBeenCalledTimes(1);
    expect(labelled('Export on this device')).toHaveLength(1); expect(labelled('Share export')).toHaveLength(0);
});

test('Cancel is gone once the export is being settled, and Photos gets the file only after that', async () => {
    const props = paid(), settle = deferred<number | null>(), photo = deferred<unknown>();
    props.onBeginDelivery.mockReturnValueOnce(settle.promise); mockCreateAsset.mockReturnValueOnce(photo.promise);
    await act(async () => root.render(<LocalExportSheet {...props} />));
    await startLocalExport();
    expect(labelled('Cancel')).toHaveLength(0); expect(mockCreateAsset).not.toHaveBeenCalled();
    await act(async () => settle.resolve(7));
    expect(props.onFinalize).toHaveBeenCalledTimes(1); expect(mockCreateAsset).toHaveBeenCalledTimes(1);
    await act(async () => photo.resolve({}));
    expect(shows('Saved to your photo library.')).toBe(true); expect(props.onCancel).not.toHaveBeenCalled();
});

const shows = (text: string) => root.container.queryAll(node => node.children.includes(text)).length > 0;
const creditFailed = 'The edit was rendered, but it could not be saved because the manual-edit credit check did not complete. Nothing was exported.';
const open = async (props: ReturnType<typeof paid>, more: object = {}) => act(async () => root.render(<LocalExportSheet {...props} {...more} />));
const autoSaveOff = async () => act(async () => labelled('Save to your photo library automatically')[0].props.onChange({ nativeEvent: { value: false } }));

describe('a saved export is always settled first', () => {
    // The two ways a file leaves the app: Photos (by itself or with the button) and the share sheet.
    const ways = [
        ['the automatic save', true, null, mockCreateAsset], ['the Save button', false, 'Save to photo library', mockCreateAsset],
        ['Share', false, 'Share export', mockNativeShare],
    ] as const;
    const deliver = async (props: ReturnType<typeof paid>, auto: boolean, button: string | null) => {
        await open(props); if (!auto) await autoSaveOff();
        await startLocalExport(); if (button) await press(button);
    };

    test.each(ways)('%s: no answer from the server hands nothing over, and Close cancels once', async (_name, auto, button, hand) => {
        const props = paid(); props.onBeginDelivery.mockRejectedValue(new Error('network'));
        await deliver(props, auto, button);
        expect(hand).not.toHaveBeenCalled(); expect(props.onFinalize).not.toHaveBeenCalled();
        expect(shows(creditFailed)).toBe(true); expect(labelled('Try again')).toHaveLength(1);
        expect(mockRelease).not.toHaveBeenCalled(); expect(props.onCancel).not.toHaveBeenCalled();
        await press('Close');
        expect(props.onCancel).toHaveBeenCalledTimes(1); expect(props.onClose).toHaveBeenCalledTimes(1);
        // The sheet stays in the tree. Opened again, it must not still offer the returned export.
        await open(props, { visible: false }); await open(props);
        expect(labelled('Save to photo library')).toHaveLength(0); expect(labelled('Share export')).toHaveLength(0);
        expect(labelled('Try again')).toHaveLength(0); expect(labelled('Export on this device')).toHaveLength(1);
        expect(mockRelease).toHaveBeenCalledTimes(1);
        await act(async () => root.unmount()); root = createRoot();
        expect(props.onCancel).toHaveBeenCalledTimes(1);
    });

    test.each(ways)('%s: Try again settles and then goes on with the same file', async (_name, auto, button, hand) => {
        const props = paid(); props.onBeginDelivery.mockResolvedValueOnce(null);
        await deliver(props, auto, button); expect(hand).not.toHaveBeenCalled();
        await press('Try again');
        expect(props.onBeginDelivery).toHaveBeenCalledTimes(2); expect(props.onFinalize).toHaveBeenCalledTimes(1);
        expect(hand).toHaveBeenCalledTimes(1); expect(hand.mock.calls[0][0]).toBe(artifact.uri);
        expect(mockExportMp4).toHaveBeenCalledTimes(1); expect(shows(creditFailed)).toBe(false);
    });

    test.each(ways.slice(0, 2))('%s: a save that fails keeps the file, and the next save needs no new settlement', async (_name, auto, button) => {
        const props = paid(); mockCreateAsset.mockRejectedValueOnce(new Error('full'));
        await deliver(props, auto, button);
        expect(shows('The MP4 is ready, but it could not be saved to your photo library. Try again.')).toBe(true);
        expect(mockRelease).not.toHaveBeenCalled(); expect(props.onCancel).not.toHaveBeenCalled();
        await press('Save to photo library');
        expect(shows('Saved to your photo library.')).toBe(true); expect(mockCreateAsset).toHaveBeenCalledTimes(2);
        expect(props.onBeginDelivery).toHaveBeenCalledTimes(1); expect(props.onFinalize).toHaveBeenCalledTimes(1);
        expect(props.onCommit).toHaveBeenCalledTimes(1);
        await press('Close'); expect(props.onCancel).not.toHaveBeenCalled();
    });

    test('a refused Photos permission keeps the file until it is allowed', async () => {
        const props = paid(); jest.mocked(requestPermissionsAsync).mockResolvedValueOnce({ granted: false } as never);
        await deliver(props, true, null);
        expect(shows('Allow Veyrnox.ai to add videos to your photo library, then try again.')).toBe(true);
        expect(mockRelease).not.toHaveBeenCalled(); expect(props.onCancel).not.toHaveBeenCalled();
        await press('Save to photo library');
        expect(mockCreateAsset).toHaveBeenCalledTimes(1); expect(shows('Saved to your photo library.')).toBe(true);
        expect(props.onBeginDelivery).toHaveBeenCalledTimes(1);
    });

    test.each([
        ['cancelled', { ok: true, completed: false }, 'Sharing did not work. Your file is still here.'],
        ['failed', { ok: false, code: 'share-failed' }, 'Sharing did not work. Your file is still here.'],
        ['unavailable', { ok: false, code: 'share-unavailable' }, 'Sharing is not available on this device.'],
    ])('a %s share keeps the file, and the next share needs no new settlement', async (_name, answer, text) => {
        const props = paid(); mockNativeShare.mockResolvedValueOnce(answer);
        await deliver(props, false, 'Share export');
        expect(shows(text)).toBe(true); expect(mockRelease).not.toHaveBeenCalled(); expect(props.onCancel).not.toHaveBeenCalled();
        await press('Share export');
        expect(mockNativeShare).toHaveBeenCalledTimes(2); expect(shows(text)).toBe(false);
        expect(props.onBeginDelivery).toHaveBeenCalledTimes(1); expect(props.onFinalize).toHaveBeenCalledTimes(1);
        await press('Close'); expect(props.onCancel).not.toHaveBeenCalled();
    });

    test('once delivery has begun, only the missing last step is asked again, and Close does not cancel', async () => {
        const props = paid(); props.onFinalize.mockRejectedValueOnce(new Error('network'));
        await deliver(props, true, null);
        expect(mockCreateAsset).not.toHaveBeenCalled(); expect(shows(creditFailed)).toBe(true);
        await press('Close'); expect(props.onCancel).not.toHaveBeenCalled();
        await press('Try again');
        expect(props.onBeginDelivery).toHaveBeenCalledTimes(1); expect(props.onFinalize).toHaveBeenCalledTimes(2);
        expect(mockCreateAsset).toHaveBeenCalledTimes(1);
    });

    test('a server revision that differs from the edit count does not remove the file before Photos has it', async () => {
        const props = { ...paid(), revision: 2 }; mockCreateAsset.mockRejectedValueOnce(new Error('full'));
        await deliver(props, true, null);
        expect(mockRelease).not.toHaveBeenCalled(); expect(labelled('Save to photo library')).toHaveLength(1);
    });

    const changed = { timeline: { ...(timeline as object), background: '#ffffff' } as never, revision: 8 };
    test('a project change after the export was settled keeps the file until the sheet closes, with no cancel', async () => {
        const props = paid(); mockCreateAsset.mockRejectedValueOnce(new Error('full'));
        await deliver(props, true, null);
        await open(props, changed);
        expect(mockRelease).not.toHaveBeenCalled(); expect(labelled('Save to photo library')).toHaveLength(1);
        await open(props, { ...changed, visible: false });
        expect(mockRelease).toHaveBeenCalledTimes(1); expect(props.onCancel).not.toHaveBeenCalled();
        await open(props, changed); expect(labelled('Export on this device')).toHaveLength(1);
    });
    test('a project change while the server is asked keeps the file, and the answer decides', async () => {
        const props = paid(), settle = deferred<number | null>(); props.onBeginDelivery.mockReturnValueOnce(settle.promise);
        await deliver(props, true, null); await open(props, changed);
        expect(mockRelease).not.toHaveBeenCalled(); expect(props.onCancel).not.toHaveBeenCalled();
        await act(async () => settle.resolve(7));
        expect(mockCreateAsset).toHaveBeenCalledTimes(1); expect(props.onCancel).not.toHaveBeenCalled();
    });
    test('a project change before anything was handed over still cancels once and drops the file', async () => {
        const props = paid(); await deliver(props, false, null); await open(props, changed);
        expect(props.onCancel).toHaveBeenCalledTimes(1); expect(mockRelease).toHaveBeenCalledTimes(1);
        expect(labelled('Export on this device')).toHaveLength(1);
    });

    test('leaving the screen while the server is asked hands nothing over; after the answer nothing is cancelled', async () => {
        const props = paid(), settle = deferred<number | null>(); props.onBeginDelivery.mockReturnValueOnce(settle.promise);
        await deliver(props, true, null);
        await act(async () => root.unmount()); root = createRoot();
        await act(async () => settle.resolve(7));
        expect(mockCreateAsset).not.toHaveBeenCalled(); expect(props.onCancel).toHaveBeenCalledTimes(1);
        const later = paid(); await deliver(later, true, null);
        await act(async () => root.unmount()); root = createRoot();
        expect(later.onCancel).not.toHaveBeenCalled();
    });

    test('a finished file that was not handed over is dropped with its fee on Close', async () => {
        const props = paid(); await deliver(props, false, null);
        expect(labelled('Save to photo library')).toHaveLength(1);
        await press('Close'); expect(props.onCancel).toHaveBeenCalledTimes(1);
        await open(props, { visible: false }); await open(props);
        expect(labelled('Save to photo library')).toHaveLength(0); expect(labelled('Share export')).toHaveLength(0);
    });
});

describe('the screen stays on only while the export works', () => {
    const states = () => mockKeepAwake.mock.calls.map(([on]) => on);
    const begin = async () => {
        const run = deferred<unknown>(), props = paid(); mockExportMp4.mockReturnValue(run.promise);
        await act(async () => root.render(<LocalExportSheet {...props} />));
        expect(states()).toEqual([]);
        await startLocalExport(); expect(states()).toEqual([true]);
        return { run, props };
    };
    test.each([
        ['a finished file', { ok: true, artifact }], ['a failure', { ok: false, code: 'native-media', nativeCode: 'interrupted', detail: { stage: 'write', code: 'interrupted' } }],
    ])('%s', async (_name, result) => {
        const { run } = await begin(); await act(async () => run.resolve(result));
        expect(states().at(-1)).toBe(false);
        expect(states().filter(Boolean)).toHaveLength(states().filter(on => !on).length);
    });
    test('a Cancel', async () => {
        const { run } = await begin(); await press('Cancel'); await act(async () => run.resolve({ ok: false, code: 'cancelled' }));
        expect(states()).toEqual([true, false]);
    });
    test('a sheet that closes', async () => {
        const { props } = await begin(); await act(async () => root.render(<LocalExportSheet {...props} visible={false} />));
        expect(states()).toEqual([true, false]);
    });
    test('a screen that goes away', async () => {
        await begin(); await act(async () => root.unmount()); root = createRoot();
        expect(states()).toEqual([true, false]);
    });
});
