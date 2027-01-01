const mockExportMp4 = jest.fn();
const mockRelease = jest.fn().mockResolvedValue(undefined);
const mockCreateAsset = jest.fn().mockResolvedValue({});
const mockNativeShare = jest.fn().mockResolvedValue({ ok: true, completed: true });
const mockKeepAwake = jest.fn().mockResolvedValue(undefined);
let mockLimits: 'FIRST_EXPORT_LIMITS' | 'LARGEST_EXPORT_LIMITS' = 'FIRST_EXPORT_LIMITS';
const mockExpoShare = jest.fn().mockResolvedValue(undefined);

jest.mock('../src/lib/editorLocalExport', () => {
    const actual = jest.requireActual('../src/lib/editorLocalExport');
    return { ...actual, exportEditorMp4: (...args: unknown[]) => mockExportMp4(...args) };
});
jest.mock('../src/lib/editorExportSources', () => ({
    withEditorExportSources: async (_request: unknown, run: (sources: Record<string, string>) => Promise<unknown>) => ({ ok: true, value: await run({}) }),
}));
jest.mock('../src/lib/editorCompositorNative', () => ({
    createNativeEditorLocalExportDependencies: () => ({}), createNativeEditorAudioExportDependencies: () => ({}),
    readEditorExportLimits: async () => jest.requireActual('../src/lib/editorMedia/exportLimits')[mockLimits],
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
import { t } from '../src/lib/i18n';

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
    jest.clearAllMocks(); mockLimits = 'FIRST_EXPORT_LIMITS';
    mockExportMp4.mockReset().mockResolvedValue({ ok: true, artifact });
    mockNativeShare.mockResolvedValue({ ok: true, completed: true });
    root = createRoot();
});
afterEach(async () => act(async () => root.unmount()));

test('1080p is handed to the cloud encoder without reserving a local-export charge', async () => {
    const onCloud = jest.fn(), onPrepare = jest.fn(), onCommit = jest.fn();
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={onCloud} onPrepare={onPrepare}
        onCommit={onCommit} onFinalize={jest.fn()} onCancel={jest.fn()} />));
    expect(labelled('720P')[0].props.accessibilityState.checked).toBe(true);
    await press('1080P');
    expect(root.container.queryAll(node => node.children.some(child => typeof child === 'string' && child.includes('1920×1080 · 30 FPS')))).not.toHaveLength(0);
    await press('Use cloud export instead');
    expect(onCloud).toHaveBeenCalledTimes(1); expect(onPrepare).not.toHaveBeenCalled(); expect(onCommit).not.toHaveBeenCalled();
    expect(onCloud).toHaveBeenCalledWith('1080p');
});
test('4K is handed to the cloud encoder as 2160p, the size that was picked', async () => {
    const onCloud = jest.fn();
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={onCloud} onPrepare={jest.fn()}
        onCommit={jest.fn()} onFinalize={jest.fn()} onCancel={jest.fn()} />));
    await press(t('editorParity.fourK'));
    await press('Use cloud export instead');
    expect(onCloud).toHaveBeenCalledTimes(1); expect(onCloud).toHaveBeenCalledWith('2160p');
    await press(t('editorParity.audioOnly'));
    await press('Use cloud export instead');
    expect(onCloud).toHaveBeenLastCalledWith(undefined); // no size is on show for sound, so the cloud screen keeps its own
});

test('a phone that can make 4K makes it itself, and says when a clip is too small for it', async () => {
    mockLimits = 'LARGEST_EXPORT_LIMITS';
    const onCloud = jest.fn(), says = (text: string) => root.container.queryAll(node => node.children.includes(text)).length > 0;
    const small = { ...(timeline as object), media: { m1: { id: 'm1', kind: 'video', frames: 30, width: 1280, height: 720 } } } as never;
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={7}
        timeline={small} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={onCloud} onPrepare={jest.fn().mockResolvedValue(0)}
        onCommit={jest.fn().mockResolvedValue(7)} onFinalize={jest.fn()} onCancel={jest.fn()} />));
    const warning = t('editorParity.softClips', { size: '4K' });
    expect(warning).toContain('4K'); expect(says(warning)).toBe(false);
    await press(t('editorParity.fourK'));
    expect(says(warning)).toBe(true);
    expect(says(t('editorParity.fourKHelp'))).toBe(false); // it says that 4K uses the cloud
    await press('Export on this device');
    expect(mockExportMp4.mock.calls[0][0]).toMatchObject({ width: 3840, height: 2160 });
    expect(onCloud).not.toHaveBeenCalled();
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
        expect(shows(text)).toBe(_name !== 'cancelled'); expect(mockRelease).not.toHaveBeenCalled(); expect(props.onCancel).not.toHaveBeenCalled();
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
        await act(async () => root.unmount()); root = createRoot();
        await open(props); await press('Save to photo library');
        expect(mockCreateAsset).toHaveBeenCalledTimes(2); expect(props.onCommit).toHaveBeenCalledTimes(1);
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

    test.each(['authorization', 'finalization'])('leaving during %s retains the paid file for the same owner and project', async step => {
        const props = paid(), answer = deferred<number | null>();
        (step === 'authorization' ? props.onBeginDelivery : props.onFinalize).mockReturnValueOnce(answer.promise);
        await deliver(props, true, null);
        await act(async () => root.unmount()); root = createRoot();
        expect(props.onCancel).not.toHaveBeenCalled(); expect(mockRelease).not.toHaveBeenCalled();
        await open(props, { account: 'other' });
        await act(async () => answer.resolve(7));
        expect(labelled('Save to photo library')).toHaveLength(0);
        expect(mockCreateAsset).not.toHaveBeenCalled(); expect(mockRelease).not.toHaveBeenCalled();
        await act(async () => root.unmount()); root = createRoot();
        const next = paid(); await open(next);
        await press('Save to photo library');
        expect(mockCreateAsset.mock.calls).toEqual([[artifact.uri]]);
        expect(next.onCommit).not.toHaveBeenCalled(); expect(next.onBeginDelivery).not.toHaveBeenCalled();
        expect(props.onCancel).not.toHaveBeenCalled(); expect(props.onFinalize).toHaveBeenCalledTimes(1);
        expect(mockExportMp4).toHaveBeenCalledTimes(1);
    });

    test('a failed authorization after leaving releases only after the refund is confirmed', async () => {
        const props = paid(), answer = deferred<number | null>(), refund = deferred<boolean>();
        props.onBeginDelivery.mockReturnValueOnce(answer.promise); props.onCancel.mockReturnValueOnce(refund.promise);
        await deliver(props, true, null);
        await act(async () => root.unmount()); root = createRoot();
        expect(props.onCancel).not.toHaveBeenCalled(); expect(mockRelease).not.toHaveBeenCalled();
        await act(async () => answer.resolve(null));
        expect(props.onCancel).toHaveBeenCalledTimes(1); expect(mockRelease).not.toHaveBeenCalled();
        await act(async () => refund.resolve(true));
        expect(mockRelease).toHaveBeenCalledTimes(1); expect(mockCreateAsset).not.toHaveBeenCalled();
    });

    test('a lost authorization response and refused refund recover only the original key on immediate reopen', async () => {
        const answer = deferred<number | null>(), props = { ...paid(), deliveryKey: () => 'original-key' };
        props.onBeginDelivery.mockReturnValueOnce(answer.promise); props.onCancel.mockResolvedValueOnce(false);
        await deliver(props, false, 'Share export');
        await act(async () => root.unmount()); root = createRoot();
        const next = paid(); await open(next);
        expect(labelled('Export on this device')).toHaveLength(0);
        expect(props.onCancel).not.toHaveBeenCalled();
        await act(async () => answer.resolve(null));
        expect(props.onCancel).toHaveBeenCalledWith('original-key');
        expect(mockRelease).not.toHaveBeenCalled(); expect(mockNativeShare).not.toHaveBeenCalled();
        await press('Try again');
        expect(next.onFinalize).toHaveBeenCalledWith('original-key');
        expect(next.onCommit).not.toHaveBeenCalled(); expect(next.onBeginDelivery).not.toHaveBeenCalled();
        expect(mockNativeShare.mock.calls).toEqual([[artifact.uri, 'video/mp4']]);
    });

    test('a finished file that was not handed over is dropped with its fee on Close', async () => {
        const props = paid(); await deliver(props, false, null);
        expect(labelled('Save to photo library')).toHaveLength(1);
        await press('Close'); expect(props.onCancel).toHaveBeenCalledTimes(1);
        await open(props, { visible: false }); await open(props);
        expect(labelled('Save to photo library')).toHaveLength(0); expect(labelled('Share export')).toHaveLength(0);
    });
});

describe('an export returns only its own fee', () => {
    const second = { ...artifact, artifactId: 'vx-mp4-second', uri: 'file:///second.mp4' };
    // One fee is open at a time, as on the server: a new one closes the old one, and only an open one can be settled or returned.
    const server = () => {
        const props = paid(), fees: ('open' | 'returned' | 'settled')[] = [];
        const move = (to: 'returned' | 'settled') => { const at = fees.lastIndexOf('open'); if (at < 0) return false; fees[at] = to; return true; };
        props.onCommit.mockImplementation(async () => { move('returned'); fees.push('open'); return 7; });
        props.onCancel.mockImplementation(async () => { move('returned'); return true; });
        props.onBeginDelivery.mockImplementation(async () => move('settled') ? 7 : null);
        return { props, fees, settled: () => fees.filter(fee => fee === 'settled').length };
    };
    const renders = () => { const runs = [deferred<unknown>(), deferred<unknown>()]; runs.forEach(run => mockExportMp4.mockReturnValueOnce(run.promise)); return runs; };
    const changed = { timeline: { ...(timeline as object), background: '#ffffff' } as never, revision: 8 };

    test.each([['automatic save', true], ['Share', false]] as const)('two presses with the second fee question answered late: one export, and %s only after its fee is settled', async (_name, auto) => {
        const { props, fees, settled } = server(), [first, late] = renders(), reserve = deferred<void>(), question = deferred<number>();
        const commit = props.onCommit.getMockImplementation()!;
        props.onCommit.mockImplementationOnce(async (...args: unknown[]) => { await reserve.promise; return commit(...args); });
        props.onPrepare.mockResolvedValueOnce(5).mockReturnValueOnce(question.promise);
        await open(props); if (!auto) await autoSaveOff();
        await startLocalExport(); await press('Export on this device');
        await act(async () => reserve.resolve()); await act(async () => question.resolve(5));
        await act(async () => first.resolve({ ok: true, artifact })); await act(async () => late.resolve({ ok: true, artifact: second }));
        if (!auto) await press('Share export');
        const handed = (auto ? mockCreateAsset : mockNativeShare).mock.calls.length + mockExpoShare.mock.calls.length;
        expect(handed).toBe(1); expect(settled()).toBe(1);
        expect(props.onPrepare).toHaveBeenCalledTimes(1); expect(fees).toEqual(['settled']);
    });

    test('a quick double press asks for one fee', async () => {
        const { props, fees } = server(); await open(props); await press('720P');
        await act(async () => { const button = labelled('Export on this device')[0].props, event = { nativeEvent: {}, currentTarget: 1, target: 1 }; button.onClick(event); button.onClick(event); });
        expect(props.onPrepare).toHaveBeenCalledTimes(1); expect(fees).toEqual(['settled']); expect(mockCreateAsset).toHaveBeenCalledTimes(1);
    });

    test.each([
        ['ends with a file', (run: ReturnType<typeof renders>[0]) => run.resolve({ ok: true, artifact })],
        ['fails', (run: ReturnType<typeof renders>[0]) => run.resolve(Promise.reject(new Error('encoder')))],
    ])('a project change, and the first export %s late: the second file leaves only after its own fee is settled', async (_name, end) => {
        const { props, fees, settled } = server(), [first, next] = renders();
        await open(props); await startLocalExport(); await open(props, changed); expect(fees).toEqual(['returned']);
        await press('Export on this device'); expect(fees).toEqual(['returned', 'open']);
        await act(async () => end(first)); expect(fees).toEqual(['returned', 'open']);
        expect(mockCreateAsset).not.toHaveBeenCalled();
        await act(async () => next.resolve({ ok: true, artifact: second }));
        expect(mockCreateAsset.mock.calls).toEqual([[second.uri]]); expect(settled()).toBe(1); expect(props.onCancel).toHaveBeenCalledTimes(1);
    });

    test('a new export that starts while a cancelled file is still being removed keeps its fee', async () => {
        const { props, fees, settled } = server(), [first, next] = renders(), removed = deferred<undefined>(); mockRelease.mockReturnValueOnce(removed.promise);
        await open(props); await startLocalExport(); await press('Cancel'); await act(async () => first.resolve({ ok: true, artifact }));
        await press('Export on this device'); await act(async () => removed.resolve(undefined));
        expect(fees).toEqual(['returned', 'open']);
        await act(async () => next.resolve({ ok: true, artifact: second }));
        expect(mockCreateAsset.mock.calls).toEqual([[second.uri]]); expect(settled()).toBe(1);
    });

    test.each([
        ['the fee question was closed', (props: ReturnType<typeof paid>) => props.onPrepare.mockResolvedValueOnce(null)],
        ['the fee could not be read', (props: ReturnType<typeof paid>) => props.onPrepare.mockResolvedValueOnce('failed')],
        ['the fee question broke', (props: ReturnType<typeof paid>) => props.onPrepare.mockRejectedValueOnce(new Error('network'))],
        ['the fee was refused', (props: ReturnType<typeof paid>) => props.onCommit.mockResolvedValueOnce(null)],
        ['the reservation broke', (props: ReturnType<typeof paid>) => props.onCommit.mockRejectedValueOnce(new Error('network'))],
    ])('Export works again after %s', async (_name, stop) => {
        const { props, settled } = server(); stop(props);
        await open(props); await startLocalExport(); expect(mockExportMp4).not.toHaveBeenCalled();
        await press('Export on this device'); expect(mockCreateAsset).toHaveBeenCalledTimes(1); expect(settled()).toBe(1);
    });
});

test.each([
    ['leaving the screen', async () => { await act(async () => root.unmount()); root = createRoot(); }],
    ['a project change', async (props: ReturnType<typeof paid>) => open(props, { timeline: { ...(timeline as object), background: '#ffffff' } as never, revision: 8 })],
] as const)('%s without a connection ends quietly', async (_name, leave) => {
    const lost = jest.fn(), props = paid(); props.onCancel.mockImplementation(() => Promise.reject(new Error('network')));
    process.on('unhandledRejection', lost);
    try {
        await open(props); await autoSaveOff(); await startLocalExport();
        await leave(props); await new Promise(resolve => setTimeout(resolve, 20));
        expect(props.onCancel).toHaveBeenCalledTimes(1); expect(lost).not.toHaveBeenCalled();
    } finally { process.off('unhandledRejection', lost); }
});

test.each([
    ['leaving the screen', async () => { await act(async () => root.unmount()); root = createRoot(); }],
    ['a project change', async (props: ReturnType<typeof paid>) => open(props, { timeline: { ...(timeline as object), background: '#ffffff' } as never, revision: 8 })],
] as const)('%s ends quietly when the file cannot be removed', async (_name, leave) => {
    const lost = jest.fn(), props = paid(); mockRelease.mockRejectedValueOnce(new Error('busy'));
    process.on('unhandledRejection', lost);
    try {
        await open(props); await autoSaveOff(); await startLocalExport();
        await leave(props); await new Promise(resolve => setTimeout(resolve, 20));
        expect(mockRelease).toHaveBeenCalledTimes(1); expect(props.onCancel).toHaveBeenCalledTimes(1); expect(lost).not.toHaveBeenCalled();
    } finally { process.off('unhandledRejection', lost); }
});

describe('the sheet stays open while an export starts', () => {
    const off = (label: string) => labelled(label)[0].props.accessibilityState?.disabled === true;
    const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
    const together = async (...labels: string[]) => act(async () => { const buttons = labels.map(label => labelled(label)[0].props); buttons.forEach(button => button.onClick(event)); });

    test.each([
        ['is refused', (run: ReturnType<typeof deferred<number | null>>) => run.resolve(null)],
        ['breaks', (run: ReturnType<typeof deferred<number | null>>) => run.resolve(Promise.reject(new Error('network')) as never)],
    ])('Close, Export and cloud export wait for the reservation, and work again when it %s', async (_name, end) => {
        const props = paid(), run = deferred<number | null>(); props.onCommit.mockReturnValue(run.promise);
        await open(props); await startLocalExport();
        expect(props.onCommit).toHaveBeenCalledTimes(1);
        expect([off('Close'), off('Export on this device'), off('Use cloud export instead')]).toEqual([true, true, true]);
        await press('Close'); expect(props.onClose).not.toHaveBeenCalled();
        await act(async () => end(run));
        expect([off('Close'), off('Export on this device'), off('Use cloud export instead')]).toEqual([false, false, false]);
        await press('Close'); expect(props.onClose).toHaveBeenCalledTimes(1); expect(mockExportMp4).not.toHaveBeenCalled();
    });
    test('Close works again after a reserved export ended', async () => {
        const props = paid(); await open(props); await startLocalExport();
        expect(mockCreateAsset).toHaveBeenCalledTimes(1); expect(off('Close')).toBe(false);
    });
    test.each(['Close', 'Use cloud export instead'])('Export and %s in the same moment: the sheet stays with its export', async other => {
        const props = paid(); await open(props); await press('720P');
        await together('Export on this device', other);
        expect(props.onClose).not.toHaveBeenCalled(); expect(props.onCloud).not.toHaveBeenCalled();
        expect(props.onFinalize).toHaveBeenCalledTimes(1); expect(mockCreateAsset).toHaveBeenCalledTimes(1);
    });
    test('Close and then Share in the same moment: the fee goes back and no file leaves', async () => {
        const props = paid(); await open(props); await autoSaveOff(); await startLocalExport();
        await together('Close', 'Share export');
        expect(props.onCancel).toHaveBeenCalledTimes(1); expect(props.onBeginDelivery).not.toHaveBeenCalled();
        expect(mockNativeShare).not.toHaveBeenCalled(); expect(mockExpoShare).not.toHaveBeenCalled();
    });
    test('Share and then Close in the same moment: the paid file is shared', async () => {
        const props = paid(); await open(props); await autoSaveOff(); await startLocalExport();
        await together('Share export', 'Close');
        expect(props.onCancel).not.toHaveBeenCalled(); expect(props.onFinalize).toHaveBeenCalledTimes(1); expect(mockNativeShare).toHaveBeenCalledTimes(1);
    });
});

describe('the export is made from the content that was reserved', () => {
    const changed = { timeline: { ...(timeline as object), background: '#ffffff' } as never, canvas: { aspect_ratio: '9:16', frame_rate: 30 } as never, revision: 8 };
    const made = () => mockExportMp4.mock.calls[0][0];

    test('a change during the fee question is in the export', async () => {
        const props = paid(), question = deferred<number>(); props.onPrepare.mockReturnValue(question.promise);
        await open(props); await startLocalExport(); await open(props, changed); await act(async () => question.resolve(5));
        expect(made()).toMatchObject({ timeline: { background: '#ffffff' }, width: 720, height: 1280 });
    });
    test('a change after the reservation was sent is not', async () => {
        const props = paid(), run = deferred<number>(); props.onCommit.mockReturnValue(run.promise);
        await open(props); await startLocalExport(); await open(props, changed); await act(async () => run.resolve(7));
        expect(made()).toMatchObject({ timeline: { background: '#000000' }, width: 1280, height: 720 });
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
