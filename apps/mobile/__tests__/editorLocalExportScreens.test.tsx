let mockExportMp4 = jest.fn();
let mockExportWav = jest.fn();
let mockCreateAsset = jest.fn().mockResolvedValue({});
let mockPlayer = { muted: false, loop: false, play: jest.fn(), pause: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) };
let mockVideoSource: unknown = null;

jest.mock('../src/lib/editorLocalExport', () => {
    const actual = jest.requireActual('../src/lib/editorLocalExport');
    return { ...actual, exportEditorMp4: (...args: unknown[]) => mockExportMp4(...args) };
});
jest.mock('../src/lib/editorAudioExport', () => {
    const actual = jest.requireActual('../src/lib/editorAudioExport');
    return { ...actual, exportEditorWav: (...args: unknown[]) => mockExportWav(...args), releaseWavArtifact: jest.fn() };
});
jest.mock('../src/lib/editorExportSources', () => ({
    withEditorExportSources: async (_request: unknown, run: (sources: Record<string, string>) => Promise<unknown>) => ({ ok: true, value: await run({}) }),
}));
jest.mock('../src/lib/editorCompositorNative', () => ({
    createNativeEditorLocalExportDependencies: () => ({}), createNativeEditorAudioExportDependencies: () => ({}),
    readEditorExportLimits: async () => jest.requireActual('../src/lib/editorMedia/exportLimits').FIRST_EXPORT_LIMITS,
}));
jest.mock('../src/lib/editorMedia/artifacts', () => ({ editorMediaArtifacts: { release: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('../src/lib/editorMedia/native', () => ({ optionalEditorMediaModule: () => null }));
jest.mock('../src/lib/editorFontFiles', () => ({ editorFontStore: { exportSources: () => ({}) } }));
jest.mock('../src/auth/sessionTask', () => ({ useSessionTask: () => () => ({ current: () => true }) }));
jest.mock('../src/components/editor/ExportFootagePreview', () => {
    const { createElement } = jest.requireActual('react');
    return { ExportFootagePreview: () => createElement('FootagePreview') };
});
jest.mock('expo-video', () => {
    const { createElement } = jest.requireActual('react');
    return {
        useVideoPlayer: (source: unknown, setup?: (player: unknown) => void) => { mockVideoSource = source; setup?.(mockPlayer); return mockPlayer; },
        VideoView: (props: object) => createElement('VideoView', props),
    };
});
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn().mockResolvedValue(true), shareAsync: jest.fn() }));
jest.mock('expo-media-library', () => ({ Asset: { create: (...args: unknown[]) => mockCreateAsset(...args) }, requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }) }));

import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { LocalExportSheet } from '../src/components/editor/LocalExportSheet';
import { exportStageSize, ringPath } from '../src/components/editor/LocalExportStage';
import { t } from '../src/lib/i18n';

const timeline = { schemaVersion: 3, fps: 30, seq: 1, aspect: '9:16', background: '#000000', media: {},
    video: [{ id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 900, trackId: 'video-0' }], audio: [], text: [], tracks: [], markers: [] } as never;
const canvas = { aspect_ratio: '9:16', frame_rate: 30 } as const;
const artifact = { artifactId: 'vx-mp4-1', uri: 'file:///finished.mp4', kind: 'mp4' as const, size: 12_000_000,
    width: 720, height: 1280, fps: 30, frames: 900, durationUs: 30_000_000, videoCodec: 'avc1' as const };
const accounts = (uploadsEnabled: boolean, brandRole = 'owner') => ({ enabled: true, uploadsEnabled, brandRole, accounts: [] });
let root: Root;
const nodes = (type: string) => root.container.queryAll(node => node.type === type);
const labelled = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label);
const words = () => root.container.queryAll(node => node.children.some(child => typeof child === 'string')).map(node => node.children.join('')).join('\n');
const press = async (label: string) => act(async () => labelled(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const autoSaveOff = async () => act(async () => labelled(t('editorLocalExport.autoSave'))[0].props.onChange({ nativeEvent: { value: false } }));

async function show({ uploads = false, fee = 0, request, projectId = '11111111-1111-4111-8111-111111111111', project = timeline }: { uploads?: boolean; fee?: number; request?: jest.Mock; projectId?: string; project?: never } = {}) {
    const handlers = { onClose: jest.fn(), onPublish: jest.fn(), onFinalize: jest.fn().mockResolvedValue(7) };
    const api = { request: request ?? jest.fn().mockResolvedValue(accounts(uploads)) };
    await act(async () => root.render(<LocalExportSheet visible api={api as never} account="owner" projectId={projectId}
        revision={7} timeline={project} canvas={canvas} localMediaUris={{}} onCloud={jest.fn()} onPrepare={jest.fn().mockResolvedValue(fee)}
        onCommit={jest.fn().mockResolvedValue(7)} onCancel={jest.fn().mockResolvedValue(true)} {...handlers} />));
    return { ...handlers, api };
}

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    mockVideoSource = null;
    mockExportMp4.mockResolvedValue({ ok: true, artifact });
    root = createRoot();
});
afterEach(async () => act(async () => root.unmount()));

describe('while the export runs', () => {
    beforeEach(() => mockExportMp4.mockImplementation((request: { onProgress(value: object): void }) => {
        request.onProgress({ stage: 'encoding', value: 0.42, frame: 378, frames: 900 });
        return new Promise(() => {});
    }));

    test('warns to keep the app open before anything goes wrong', async () => {
        await show(); expect(words()).not.toContain(t('editorLocalExport.keepOpen'));
        await press(t('editorLocalExport.start'));
        expect(words()).toContain('Keep the app open and don’t lock your phone until this finishes.');
    });

    test('shows one plain percentage around the video and no frame count', async () => {
        await show(); await press(t('editorLocalExport.start'));
        expect(words()).toContain('42%'); expect(words()).not.toMatch(/frame|378|900/i);
        expect(nodes('FootagePreview')).toHaveLength(1);
        const bars = root.container.queryAll(node => node.props.accessibilityRole === 'progressbar');
        expect(bars).toHaveLength(1); expect(bars[0].props.accessibilityLabel).toBe(t('editorLocalExport.encoding')); expect(bars[0].props.accessibilityValue).toEqual({ min: 0, max: 100, now: 42 });
        expect(nodes('SkPath').map(node => node.props.end)).toContain(0.42);
    });
});

describe('when the export is finished', () => {
    test('keeps the finished video on screen, muted, with the ways to share it', async () => {
        await show(); await autoSaveOff(); await press(t('editorLocalExport.start'));
        expect(nodes('VideoView')).toHaveLength(1); expect(mockVideoSource).toBe(artifact.uri); expect(mockPlayer.muted).toBe(true);
        expect(words()).toContain(t('editorServerExport.done')); expect(words()).toContain('MP4 ready · 12.0 MB');
        for (const label of ['editorLocalExport.save', 'editorServerExport.share', 'editorLocalExport.again'] as const) expect(labelled(t(label))).not.toHaveLength(0);
        expect(words()).not.toContain(t('editorLocalExport.help', { format: 'MP4' }));
    });

    test('offers Publish once the video is in Photos, then closes and opens Publish', async () => {
        const { onClose, onPublish } = await show({ uploads: true }); await autoSaveOff(); await press(t('editorLocalExport.start'));
        expect(labelled(t('tabs.publish'))).toHaveLength(0);
        await press(t('editorLocalExport.save'));
        expect(words()).toContain(t('editorLocalExport.publishHint'));
        await press(t('tabs.publish'));
        expect(onClose).toHaveBeenCalledTimes(1); expect(onPublish).toHaveBeenCalledTimes(1);
    });

    test.each([
        ['Publish takes no files from a phone', jest.fn().mockResolvedValue(accounts(false))],
        ['this person may only look at the brand', jest.fn().mockResolvedValue(accounts(true, 'viewer'))],
        ['the answer never came', jest.fn().mockRejectedValue(new Error('offline'))],
    ])('does not offer Publish when %s', async (_name, request) => {
        await show({ request }); await press(t('editorLocalExport.start'));
        expect(words()).toContain(t('editorLocalExport.saved'));
        expect(labelled(t('tabs.publish'))).toHaveLength(0); expect(words()).not.toContain(t('editorLocalExport.publishHint'));
    });

    test('a paid video plays only after it is paid for', async () => {
        await show({ fee: 5, projectId: '33333333-3333-4333-8333-333333333333' }); await autoSaveOff();
        await press(t('editorLocalExport.start'));
        expect(nodes('VideoView')).toHaveLength(0); expect(nodes('FootagePreview')).toHaveLength(1);
        await press(t('editorLocalExport.save'));
        expect(nodes('VideoView')).toHaveLength(1); expect(mockVideoSource).toBe(artifact.uri);
    });

    test('a paid video whose fee did not settle is not offered to Publish', async () => {
        const { onFinalize } = await show({ uploads: true, fee: 5, projectId: '22222222-2222-4222-8222-222222222222' }); await autoSaveOff();
        onFinalize.mockResolvedValue(null);
        await press(t('editorLocalExport.start')); await press(t('editorLocalExport.save'));
        expect(mockCreateAsset).not.toHaveBeenCalled(); expect(labelled(t('tabs.publish'))).toHaveLength(0);
    });

    test('asks about Publish and the Library once each, only after an export, not each time the sheet opens', async () => {
        const { api } = await show({ uploads: true }); expect(api.request).not.toHaveBeenCalled();
        await press(t('editorLocalExport.start'));
        const paths = api.request.mock.calls.map(([path]) => String(path));
        expect(paths.filter(path => !path.startsWith('/api/v1/library/'))).toHaveLength(1); expect(paths).toHaveLength(2);
    });
});

describe('before the export starts', () => {
    const inScroller = (label: string) => nodes('RCTScrollView').some(scroller => scroller.queryAll(node => node.props.accessibilityLabel === label).length > 0);

    test('the export button stays on screen below the options, so nobody has to find it by scrolling', async () => {
        await show();
        expect(nodes('RCTScrollView')).not.toHaveLength(0);
        expect(inScroller(t('editorLocalExport.quality'))).toBe(true);
        expect(labelled(t('editorLocalExport.start'))).not.toHaveLength(0); expect(inScroller(t('editorLocalExport.start'))).toBe(false);
        await press(t('editorParity.audioOnly'));
        expect(labelled(t('editorParity.exportAudio'))).not.toHaveLength(0); expect(inScroller(t('editorParity.exportAudio'))).toBe(false);
    });

    test('an empty project says what to do and cannot be exported', async () => {
        await show({ project: { ...(timeline as object), video: [] } as never });
        expect(words()).toContain(t('editor.previewEmpty')); expect(words()).not.toContain(t('editorParity.readyToExport'));
        const start = labelled(t('editorLocalExport.start'))[0];
        expect(start.props.accessibilityState).toMatchObject({ disabled: true });
        expect(labelled(t('editorLocalExport.cloud'))).toHaveLength(0);
        expect(mockExportMp4).not.toHaveBeenCalled();
    });

    test('Audio only speaks of a WAV and never of an MP4, before and after', async () => {
        mockExportWav.mockResolvedValue({ ok: true, artifact: { artifactId: 'vx-wav-1', uri: 'file:///finished.wav', kind: 'wav', size: 15_900_000 } });
        await show(); await press(t('editorParity.audioOnly'));
        expect(words()).toContain('WAV'); expect(words()).not.toContain('MP4');
        await press(t('editorParity.exportAudio'));
        expect(words()).toContain('WAV ready · 15.9 MB'); expect(words()).not.toContain('MP4');
    });
});

test('the picture keeps the shape of the canvas inside the space there is', () => {
    expect(exportStageSize({ aspect_ratio: '9:16', frame_rate: 30 }, 300, 320)).toEqual({ width: 180, height: 320 });
    expect(exportStageSize({ aspect_ratio: '16:9', frame_rate: 30 }, 320, 320)).toEqual({ width: 320, height: 180 });
});

test('the line starts at the top centre and closes on itself', () => {
    const path = ringPath(200, 300, 4, 20);
    expect(path.startsWith('M 100 2 ')).toBe(true); expect(path.endsWith('L 100 2')).toBe(true);
});
