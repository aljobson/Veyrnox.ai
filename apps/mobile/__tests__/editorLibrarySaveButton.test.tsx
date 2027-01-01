const mockExportMp4 = jest.fn(), mockExportWav = jest.fn(), mockCreateAsset = jest.fn().mockResolvedValue({}), mockRelease = jest.fn().mockResolvedValue(undefined);
const mockSaveToLibrary = jest.fn();

jest.mock('../src/lib/editorLibrarySave', () => ({ ...jest.requireActual('../src/lib/editorLibrarySave'), saveExportToLibrary: (...args: unknown[]) => mockSaveToLibrary(...args) }));
jest.mock('../src/lib/editorLocalExport', () => ({ ...jest.requireActual('../src/lib/editorLocalExport'), exportEditorMp4: (...args: unknown[]) => mockExportMp4(...args) }));
jest.mock('../src/lib/editorAudioExport', () => ({ ...jest.requireActual('../src/lib/editorAudioExport'), exportEditorWav: (...args: unknown[]) => mockExportWav(...args), releaseWavArtifact: jest.fn() }));
jest.mock('../src/lib/editorExportSources', () => ({
    withEditorExportSources: async (_request: unknown, run: (sources: Record<string, string>) => Promise<unknown>) => ({ ok: true, value: await run({}) }),
}));
jest.mock('../src/lib/editorCompositorNative', () => ({
    createNativeEditorLocalExportDependencies: () => ({}), createNativeEditorAudioExportDependencies: () => ({}),
    readEditorExportLimits: async () => jest.requireActual('../src/lib/editorMedia/exportLimits').FIRST_EXPORT_LIMITS,
}));
jest.mock('../src/lib/editorMedia/artifacts', () => ({ editorMediaArtifacts: { release: (...args: unknown[]) => mockRelease(...args) } }));
jest.mock('../src/lib/editorMedia/native', () => ({ optionalEditorMediaModule: () => null }));
jest.mock('../src/lib/editorFontFiles', () => ({ editorFontStore: { exportSources: () => ({}) } }));
jest.mock('../src/auth/sessionTask', () => ({ useSessionTask: () => () => ({ current: () => true }) }));
jest.mock('../src/components/editor/ExportFootagePreview', () => ({ ExportFootagePreview: () => null }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({ play: jest.fn() }), VideoView: () => null }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn().mockResolvedValue(true), shareAsync: jest.fn() }));
jest.mock('expo-media-library', () => ({ Asset: { create: (...args: unknown[]) => mockCreateAsset(...args) }, requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }) }));

import { act } from 'react';
import { AccessibilityInfo, Alert, type AlertButton } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { LocalExportSheet } from '../src/components/editor/LocalExportSheet';
import { t } from '../src/lib/i18n';

const timeline = { schemaVersion: 3, fps: 30, seq: 1, aspect: '9:16', background: '#000000', media: {},
    video: [{ id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 900, trackId: 'video-0' }], audio: [], text: [], tracks: [], markers: [] } as never;
const canvas = { aspect_ratio: '9:16', frame_rate: 30 } as const;
const artifact = { artifactId: 'vx-mp4-1', uri: 'file:///finished.mp4', kind: 'mp4' as const, size: 175_000_000,
    width: 1080, height: 1920, fps: 30, frames: 900, durationUs: 30_000_000, videoCodec: 'avc1' as const };
let root: Root, project = 0;
const labelled = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label);
const words = () => root.container.queryAll(node => node.children.some(child => typeof child === 'string')).map(node => node.children.join('')).join('\n');
const press = async (label: string) => act(async () => labelled(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const disabled = (label: string) => Boolean(labelled(label)[0]?.props.accessibilityState?.disabled);
const library = () => t('editorLibrarySave.save');
/** Answers the rights question the way a tap on that button would. */
const answer = async (style: 'agree' | 'cancel') => {
    const buttons = (Alert.alert as jest.Mock).mock.calls.at(-1)[2] as AlertButton[];
    await act(async () => buttons.find(button => (button.style === 'cancel') === (style === 'cancel'))?.onPress?.());
};

async function exported({ renders = { enabled: true, renders: [] } as unknown, fee = 0 } = {}) {
    const request = jest.fn(async (path: string) => { if (!path.startsWith('/api/v1/library/')) return { enabled: false }; if (renders instanceof Error) throw renders; return renders; });
    const handlers = { onClose: jest.fn(), onFinalize: jest.fn().mockResolvedValue(7), onBeginDelivery: jest.fn().mockResolvedValue(7) };
    const api = { request } as never, files = {}, onCloud = jest.fn(), onPrepare = jest.fn().mockResolvedValue(fee), onCommit = jest.fn().mockResolvedValue(7), onCancel = jest.fn().mockResolvedValue(true);
    const projectId = `11111111-1111-4111-8111-${String(++project).padStart(12, '0')}`;
    const show = (visible: boolean) => act(async () => root.render(<LocalExportSheet visible={visible} api={api} account="owner" projectId={projectId} name="Seven scenes"
        revision={7} timeline={timeline} canvas={canvas} localMediaUris={files} onCloud={onCloud} onPrepare={onPrepare}
        onCommit={onCommit} onCancel={onCancel} {...handlers} />));
    await show(true);
    await act(async () => labelled(t('editorLocalExport.autoSave'))[0].props.onChange({ nativeEvent: { value: false } }));
    await press(t('editorLocalExport.start'));
    return { ...handlers, show, request };
}

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockExportMp4.mockResolvedValue({ ok: true, artifact });
    mockSaveToLibrary.mockResolvedValue('saved');
    root = createRoot();
});
afterEach(async () => act(async () => root.unmount()));

test('a finished video can be saved to the Library after the person confirms their rights', async () => {
    await exported(); await press(library());
    expect((Alert.alert as jest.Mock).mock.calls[0][1]).toContain(t('form.sourceRights'));
    expect(mockSaveToLibrary).not.toHaveBeenCalled();

    await answer('agree');

    expect(mockSaveToLibrary.mock.calls[0][1]).toEqual({ id: artifact.artifactId, uri: artifact.uri, size: artifact.size, label: 'Seven scenes', rightsConfirmed: true });
    expect(words()).toContain(t('editorLibrarySave.saved')); expect(labelled(library())).toHaveLength(0);
    expect(labelled(t('editorLocalExport.save'))).not.toHaveLength(0);
});

test('saying no to the rights question sends nothing', async () => {
    await exported(); await press(library()); await answer('cancel');
    expect(mockSaveToLibrary).not.toHaveBeenCalled(); expect(labelled(library())).not.toHaveLength(0);
});

test.each([['the Library is switched off', { enabled: false }], ['the Library did not answer', new Error('offline')]])('the button is not there when %s', async (_name, renders) => {
    await exported({ renders });
    expect(words()).toContain(t('editorServerExport.done')); expect(labelled(library())).toHaveLength(0);
});

test('a lost answer does not hide the button for good: opening the sheet again asks again', async () => {
    const { show, request } = await exported({ renders: new Error('offline') });
    expect(labelled(library())).toHaveLength(0);
    request.mockImplementation(async () => ({ enabled: true, renders: [] }));
    await show(false); await show(true);
    expect(labelled(library())).not.toHaveLength(0);
});

test('while it is sent the share is shown, nothing else can take the file, and it can be stopped', async () => {
    let watch: { onProgress(share: number | null): void; signal: AbortSignal } | undefined, finish!: (result: string) => void;
    mockSaveToLibrary.mockImplementation((_api, _file, given) => { watch = given; return new Promise(resolve => { finish = resolve; }); });
    await exported(); await press(library()); await answer('agree');
    expect(words()).toContain(t('editorLibrarySave.checking'));
    await act(async () => watch!.onProgress(0.42));
    expect(words()).toContain(t('editorLibrarySave.saving', { percent: 42 })); expect(words()).toContain(t('editorLocalExport.keepOpen'));
    expect(disabled(t('editorServerExport.share'))).toBe(true); expect(labelled(t('editorLocalExport.again'))).toHaveLength(0);

    await press(t('editorScenes.cancel'));
    expect(watch!.signal.aborted).toBe(true);
    await act(async () => finish('cancelled'));
    expect(labelled(library())).not.toHaveLength(0); expect(disabled(t('editorServerExport.share'))).toBe(false);
});

test.each(['too-large', 'full', 'offline', 'failed'] as const)('%s is explained and the file stays', async result => {
    mockSaveToLibrary.mockResolvedValue(result);
    await exported(); await press(library()); await answer('agree');
    expect(words()).toContain(t(`editorLibrarySave.${result}`)); expect(labelled(library())).not.toHaveLength(0); expect(mockRelease).not.toHaveBeenCalled();
});

test('a paid video is settled before it is sent, and never sent when the fee did not settle', async () => {
    const { onFinalize } = await exported({ fee: 5 });
    onFinalize.mockResolvedValueOnce(null);
    await press(library()); await answer('agree');
    expect(mockSaveToLibrary).not.toHaveBeenCalled(); expect(words()).toContain(t('editorLocalExport.credit-failed'));

    await press(t('musicExport.retry'));
    expect(onFinalize).toHaveBeenCalledTimes(2); expect(mockSaveToLibrary).toHaveBeenCalledTimes(1);
    expect(labelled(t('editorLocalExport.again'))).not.toHaveLength(0);
});

test('a paid video that did not reach the Library cannot be thrown away for a new export', async () => {
    mockSaveToLibrary.mockResolvedValue('offline');
    await exported({ fee: 5 }); await press(library()); await answer('agree');
    expect(labelled(t('editorLocalExport.again'))).toHaveLength(0);
});

test('Audio only has no Library button, because the Library keeps videos', async () => {
    mockExportWav.mockResolvedValue({ ok: true, artifact: { artifactId: 'vx-wav-1', uri: 'file:///sound.wav', kind: 'wav', size: 9_000_000 } });
    await act(async () => root.render(<LocalExportSheet visible api={{ request: jest.fn().mockResolvedValue({ enabled: true, renders: [] }) } as never} account="owner" projectId="sound" revision={7}
        timeline={timeline} canvas={canvas} localMediaUris={{}} onClose={jest.fn()} onCloud={jest.fn()} onPrepare={jest.fn().mockResolvedValue(0)}
        onCommit={jest.fn().mockResolvedValue(7)} onFinalize={jest.fn()} onCancel={jest.fn()} />));
    await press(t('editorParity.audioOnly')); await press(t('editorParity.exportAudio'));
    expect(words()).toContain(t('editorServerExport.done')); expect(labelled(library())).toHaveLength(0);
});

test.each([['HEVC', { videoCodec: 'hvc1' }, 'codec'], ['over 500 MB', { size: 600 * 1024 * 1024 }, 'too-large']] as const)(
    'a paid video the Library cannot take (%s) is explained without a question, a charge or an upload', async (_name, over, key) => {
        mockExportMp4.mockResolvedValue({ ok: true, artifact: { ...artifact, ...over } });
        const { onFinalize } = await exported({ fee: 7 });
        if (labelled(t('editorLocalExport.confirm')).length) await press(t('editorLocalExport.confirm'));
        (Alert.alert as jest.Mock).mockClear(); const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
        await press(library());
        expect(words()).toContain(t(`editorLibrarySave.${key}`));
        expect(announce).toHaveBeenCalledWith(t(`editorLibrarySave.${key}`));
        expect(Alert.alert).not.toHaveBeenCalled(); expect(onFinalize).not.toHaveBeenCalled(); expect(mockSaveToLibrary).not.toHaveBeenCalled();
    });

test('the result is spoken, because nobody hears a line of text change on iPhone', async () => {
    await exported(); const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await press(library()); await answer('agree');
    expect(announce).toHaveBeenLastCalledWith(t('editorLibrarySave.saved'));
});
