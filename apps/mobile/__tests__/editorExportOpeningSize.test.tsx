let mockLimits: unknown;
let mockExportMp4 = jest.fn();
const mockDocs = new Map<string, string>();

jest.mock('../src/lib/editorLocalExport', () => ({ ...jest.requireActual('../src/lib/editorLocalExport'), exportEditorMp4: (...args: unknown[]) => mockExportMp4(...args) }));
jest.mock('../src/lib/editorExportSources', () => ({
    withEditorExportSources: async (_request: unknown, run: (sources: Record<string, string>) => Promise<unknown>) => ({ ok: true, value: await run({}) }),
}));
jest.mock('../src/lib/editorCompositorNative', () => ({
    createNativeEditorLocalExportDependencies: () => ({}), createNativeEditorAudioExportDependencies: () => ({}), readEditorExportLimits: async () => mockLimits,
}));
jest.mock('../src/lib/appCache', () => ({
    ...jest.requireActual('../src/lib/appCache'), getCacheUser: () => 'owner',
    userDocStorage: { get: async (key: string) => mockDocs.get(key) ?? null, set: async (key: string, value: string) => { mockDocs.set(key, value); }, remove: async (key: string) => { mockDocs.delete(key); } },
}));
jest.mock('../src/lib/editorMedia/artifacts', () => ({ editorMediaArtifacts: { release: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('../src/lib/editorMedia/native', () => ({ optionalEditorMediaModule: () => null }));
jest.mock('../src/lib/editorFontFiles', () => ({ editorFontStore: { exportSources: () => ({}) } }));
jest.mock('../src/auth/sessionTask', () => ({ useSessionTask: () => () => ({ current: () => true }) }));
jest.mock('../src/components/editor/ExportFootagePreview', () => ({ ExportFootagePreview: () => null }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('expo-media-library', () => ({ Asset: { create: jest.fn().mockResolvedValue({}) }, requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }) }));

import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { LocalExportSheet } from '../src/components/editor/LocalExportSheet';
import { FIRST_EXPORT_LIMITS, LARGEST_EXPORT_LIMITS } from '../src/lib/editorMedia/exportLimits';
import { t } from '../src/lib/i18n';

const projectId = '11111111-1111-4111-8111-111111111111', LIBRARY = 'j-22222222-2222-4222-8222-222222222222';
const canvas = { aspect_ratio: '16:9', frame_rate: 30 } as const;
const UHD = { width: 3840, height: 2160 }, HD = { width: 1280, height: 720 };
const FULL_HD_PHONE = { ...LARGEST_EXPORT_LIMITS, side: 1920, pixels: 1920 * 1080 };
const film = (sizes: readonly ({ width: number; height: number } | null)[], seconds = 3) => ({ schemaVersion: 3, fps: 30, seq: 1, aspect: '16:9', background: '#000000',
    media: Object.fromEntries(sizes.map((size, index) => [size ? `m${index}` : LIBRARY, { id: size ? `m${index}` : LIBRARY, kind: 'video', frames: seconds * 30, ...size }])),
    video: sizes.map((size, index) => ({ id: `v${index}`, mediaId: size ? `m${index}` : LIBRARY, start: index * seconds * 30, in: 0, len: seconds * 30, trackId: 'video-0' })),
    audio: [], text: [], tracks: [], markers: [] }) as never;
let root: Root, request: jest.Mock, onCloud: jest.Mock;
const labelled = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label);
const press = async (label: string) => act(async () => labelled(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const chosen = () => ['720P', '1080P', '4K'].filter(label => labelled(label)[0]?.props.accessibilityState?.checked);
const NO_FILES = {};
const show = async (timeline: never, visible = true) => act(async () => root.render(<LocalExportSheet visible={visible} api={{ request } as never} account="owner" projectId={projectId}
    revision={7} timeline={timeline} canvas={canvas} localMediaUris={NO_FILES} onClose={jest.fn()} onCloud={onCloud} onPrepare={jest.fn().mockResolvedValue(0)}
    onCommit={jest.fn().mockResolvedValue(7)} onFinalize={jest.fn()} onCancel={jest.fn().mockResolvedValue(true)} />));
const reopen = async (timeline: never) => { await act(async () => root.unmount()); root = createRoot(); await show(timeline); };
const exportedSize = () => { const { width, height } = mockExportMp4.mock.calls.at(-1)![0]; return { width, height }; };

beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    mockLimits = LARGEST_EXPORT_LIMITS; mockDocs.clear();
    mockExportMp4 = jest.fn().mockResolvedValue({ ok: true, artifact: { artifactId: 'vx-mp4-1', uri: 'file:///a.mp4', kind: 'mp4', size: 1_500_000, ...UHD, fps: 30, frames: 90, durationUs: 3_000_000, videoCodec: 'avc1' } });
    request = jest.fn().mockRejectedValue(new Error('offline')); onCloud = jest.fn(); root = createRoot();
});
afterEach(async () => act(async () => root.unmount()));

test('a project with a 4K clip opens on 4K and exports that size on the phone', async () => {
    await show(film([HD, UHD]));
    expect(chosen()).toEqual(['4K']);
    await press(t('editorLocalExport.start'));
    expect(exportedSize()).toEqual(UHD);
    expect(onCloud).not.toHaveBeenCalled();
});

test('a project with only smaller clips opens on 1080P', async () => {
    await show(film([HD])); expect(chosen()).toEqual(['1080P']);
});

test('the size a person picks is there again the next time, in any project', async () => {
    await show(film([UHD])); await press('720P');
    await reopen(film([UHD])); expect(chosen()).toEqual(['720P']);
    await press('4K');
    await reopen(film([HD])); expect(chosen()).toEqual(['4K']);
});

test('a phone that cannot make 4K opens on its own largest size, never on paid cloud export', async () => {
    await show(film([HD])); await press('4K');
    mockLimits = FULL_HD_PHONE;
    await reopen(film([UHD])); expect(chosen()).toEqual(['1080P']);
    expect(labelled(t('editorLocalExport.start')).length).toBeGreaterThan(0);
    mockLimits = FIRST_EXPORT_LIMITS;
    await reopen(film([UHD])); expect(chosen()).toEqual(['720P']);
});

test('4K picked for cloud export is used now and not kept for the phone', async () => {
    mockLimits = FULL_HD_PHONE;
    await show(film([HD])); await press('4K'); expect(chosen()).toEqual(['4K']);
    expect(mockDocs.size).toBe(0);
});

test('a long project opens on 1080P, and 4K is still there to pick', async () => {
    await show(film([UHD], 240)); expect(chosen()).toEqual(['1080P']);
    await press('4K'); expect(chosen()).toEqual(['4K']);
});

test('a Library clip is measured once for both the size and the note', async () => {
    request.mockResolvedValue({ seconds: 3, ...UHD });
    await show(film([null])); expect(chosen()).toEqual(['4K']);
    expect(request).toHaveBeenCalledTimes(1);
});

test('closing and opening the screen in one visit keeps the size, and a new 4K clip counts when nothing was picked', async () => {
    await show(film([HD])); expect(chosen()).toEqual(['1080P']);
    await show(film([HD]), false); await show(film([HD, UHD])); expect(chosen()).toEqual(['4K']);
    await press('720P'); await show(film([HD, UHD]), false); await show(film([HD, UHD])); expect(chosen()).toEqual(['720P']);
});

test('cloud export gets the size on show, lowered to what it takes at this length unless the person picked it', async () => {
    const cloud = async (timeline: never, pick?: string) => { onCloud.mockClear(); mockDocs.clear(); await reopen(timeline); if (pick) await press(pick); await press(t('editorLocalExport.cloud')); return onCloud.mock.calls; };
    expect(await cloud(film([UHD], 10))).toEqual([['2160p']]);
    expect(await cloud(film([UHD], 45))).toEqual([['1080p']]);
    expect(await cloud(film([HD], 150))).toEqual([['720p']]);
    expect(await cloud(film([HD], 400))).toEqual([['720p']]);
    expect(await cloud(film([UHD], 45), '4K')).toEqual([['2160p']]);
});

test('a clip measured late never changes a size that the person picked or is exporting', async () => {
    let answer!: (value: unknown) => void;
    request.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    await show(film([null])); expect(chosen()).toEqual(['1080P']);
    await press('720P'); await act(async () => answer({ seconds: 3, ...UHD }));
    expect(chosen()).toEqual(['720P']);

    mockDocs.clear(); let finish!: (value: unknown) => void;
    mockExportMp4.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    await reopen(film([null])); await press(t('editorLocalExport.start'));
    await act(async () => answer({ seconds: 3, ...UHD }));
    expect(exportedSize()).toEqual({ width: 1920, height: 1080 });
    await act(async () => finish({ ok: false, code: 'cancelled' }));
    expect(chosen()).toEqual(['1080P']);
});
