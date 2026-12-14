var mockExportMp4 = jest.fn();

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
jest.mock('../src/lib/editorMedia/artifacts', () => ({ editorMediaArtifacts: { release: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('../src/lib/editorMedia/native', () => ({ optionalEditorMediaModule: () => null }));
jest.mock('../src/lib/editorFontFiles', () => ({ editorFontStore: { exportSources: () => ({}) } }));
jest.mock('../src/auth/sessionTask', () => ({ useSessionTask: () => () => ({ current: () => true }) }));
jest.mock('../src/components/editor/ExportFootagePreview', () => ({ ExportFootagePreview: () => null }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn().mockResolvedValue(true), shareAsync: jest.fn() }));
jest.mock('expo-media-library', () => ({ Asset: { create: jest.fn().mockResolvedValue({}) }, requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }) }));

import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { LocalExportSheet, cloudExportRefusesStills } from '../src/components/editor/LocalExportSheet';
import { t } from '../src/lib/i18n';
import { closeButtons, tapHeight } from './helpers/editorSheets';

const projectId = '11111111-1111-4111-8111-111111111111';
const canvas = { aspect_ratio: '16:9', frame_rate: 30 } as const;
const withMedia = (kind: string) => ({ schemaVersion: 3, fps: 30, seq: 1, aspect: '16:9', background: '#000000',
    media: { m1: { id: 'm1', kind, frames: 90, name: 'Still' } },
    video: [{ id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 90, trackId: 'video-0' }], audio: [],
    text: [{ id: 't1', start: 0, len: 90, text: 'Hello', trackId: 'text-0' }], tracks: [], markers: [] }) as never;
let root: Root;
const labelled = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label);
const hasText = (needle: string) => root.container.queryAll(node => node.children.some(child => typeof child === 'string' && child.includes(needle))).length > 0;
const press = async (label: string) => act(async () => labelled(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const render = async (timeline: never, handlers: { onClose?: jest.Mock; onCloud?: jest.Mock; onPrepare?: jest.Mock } = {}) =>
    act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn() } as never} account="owner" projectId={projectId} revision={1}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={handlers.onClose ?? jest.fn()} onCloud={handlers.onCloud ?? jest.fn()}
        onPrepare={handlers.onPrepare ?? jest.fn().mockResolvedValue(null)} onCommit={jest.fn().mockResolvedValue(1)} onFinalize={jest.fn()} onCancel={jest.fn()} />));

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); root = createRoot(); });
afterEach(async () => act(async () => root.unmount()));

test('cloud export refuses pictures and graphics on the picture track, not videos', () => {
    expect(cloudExportRefusesStills(withMedia('image'))).toBe(true);
    expect(cloudExportRefusesStills(withMedia('graphic'))).toBe(true);
    expect(cloudExportRefusesStills(withMedia('video'))).toBe(false);
});

test('a project with a picture offers a working phone export instead of a dead cloud hand-off', async () => {
    const onCloud = jest.fn(), onPrepare = jest.fn().mockResolvedValue(null);
    await render(withMedia('image'), { onCloud, onPrepare });
    // The ready card names the size that will actually be written.
    expect(hasText('1280×720 · 30 FPS')).toBe(true);
    expect(hasText('1920×1080')).toBe(false);
    // No route to the cloud renderer, which refuses pictures and shows no price.
    expect(labelled(t('editorLocalExport.cloud'))).toHaveLength(0);
    expect(labelled('1080P')).toHaveLength(0);
    expect(labelled(t('editorParity.fourK'))).toHaveLength(0);
    expect(hasText(t('editorLocalExport.stillsPhoneOnly'))).toBe(true);
    const start = labelled(t('editorLocalExport.start'));
    expect(start).not.toHaveLength(0);
    await press(t('editorLocalExport.start'));
    expect(onCloud).not.toHaveBeenCalled();
    // The manual-edit price check runs before anything is rendered or charged.
    expect(onPrepare).toHaveBeenCalledTimes(1);
});

test('a video-only project keeps the cloud choices', async () => {
    await render(withMedia('video'));
    expect(labelled(t('editorLocalExport.cloud'))).not.toHaveLength(0);
    expect(labelled('1080P')).not.toHaveLength(0);
    expect(hasText(t('editorLocalExport.stillsPhoneOnly'))).toBe(false);
});

test('the title and an X stay on screen above the scrolling options, and X closes', async () => {
    const onClose = jest.fn();
    await render(withMedia('video'), { onClose });
    const { fixed, scrolling } = closeButtons(root.container);
    expect(fixed).toHaveLength(1); expect(scrolling).toHaveLength(1);
    expect(tapHeight(fixed[0]).width).toBeGreaterThanOrEqual(44); expect(tapHeight(fixed[0]).height).toBeGreaterThanOrEqual(44);
    await act(async () => fixed[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(onClose).toHaveBeenCalledTimes(1);
});

test('while an export runs X waits like Close does, and Cancel is there', async () => {
    mockExportMp4.mockReturnValue(new Promise(() => {}));
    const onClose = jest.fn();
    await render(withMedia('video'), { onClose, onPrepare: jest.fn().mockResolvedValue(0) });
    await press('720P'); await press(t('editorLocalExport.start'));
    expect(mockExportMp4).toHaveBeenCalledTimes(1);
    const { fixed, scrolling } = closeButtons(root.container);
    for (const button of [...fixed, ...scrolling]) expect(button.props.accessibilityState.disabled).toBe(true);
    expect(fixed).toHaveLength(1);
    await act(async () => fixed[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(onClose).not.toHaveBeenCalled(); expect(labelled(t('editorScenes.cancel'))).not.toHaveLength(0);
});

test('an empty project says what to add and offers no export', async () => {
    await render({ ...(withMedia('video') as object), video: [], text: [] } as never);
    expect(hasText(t('editor.previewEmpty'))).toBe(true);
    expect(hasText(t('editorParity.readyToExport'))).toBe(false);
    expect(labelled(t('editorLocalExport.start'))).toHaveLength(0);
    expect(labelled(t('editorLocalExport.cloud'))).toHaveLength(0);
});
