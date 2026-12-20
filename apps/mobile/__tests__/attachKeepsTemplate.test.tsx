import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { AttachFromDevice } from '../src/components/AttachFromDevice';
import { t } from '../src/lib/i18n';

const mockSetParams = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ setParams: mockSetParams, push: jest.fn() }) }));
jest.mock('expo-image-picker', () => ({
    launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///ref.jpg', mimeType: 'image/jpeg', fileName: 'ref.jpg', fileSize: 1000, width: 800, height: 800 }] })),
    MediaTypeOptions: { All: 'All' },
    UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn(async () => []) }));
jest.mock('../src/lib/attachModel', () => ({ planOpenForm: (m: unknown, items: unknown[]) => ({ model: m, assignments: items.map(item => ({ slot: 'image', item })), unused: [] }), planAttachments: jest.fn((_all: unknown, current: { id: string }, picked: { kind: string }[]) => ({ model: current, assignments: picked.map((item) => ({ slot: 'image', item })), unused: [] })) }));
jest.mock('../src/lib/sources', () => ({ ...jest.requireActual('../src/lib/sources'), checkPicked: () => ({ ok: true, contentType: 'image/jpeg' }) }));
jest.mock('../src/lib/uploads', () => ({ uploadSource: jest.fn(async () => 'upload-1'), uploadMessage: () => 'failed', isConsentDeclined: (err: { code?: string }) => err?.code === 'consent_declined' }));
jest.mock('../src/lib/creativeSourceHandoff', () => ({ stageCreativeSourceHandoff: jest.fn(() => 'handoff-1') }));

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockSetParams.mockReset(); });
afterEach(async () => { await act(async () => root.unmount()); });

const press = async () => {
    const buttons = root.container.queryAll((n) => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function');
    await act(async () => buttons[0]!.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
};

test('attaching a picture keeps the template prompt and template details in the reopened form', async () => {
    const carry = { prompt: 'Exact community prompt with [reference]', tid: 'genjutsu-1', tneeds: 'image', duration: '5', aspect: '9:16' };
    await act(async () => root.render(<AttachFromDevice api={{} as any} current={{ id: 'model-a' } as any} carry={carry} />));
    await press();
    expect(mockSetParams).toHaveBeenCalledTimes(1);
    const params = mockSetParams.mock.calls[0][0];
    expect(params).toMatchObject({ ...carry, modelId: 'model-a', recipe: 'attach', sourceHandoff: 'handoff-1' });
});

test('without anything to carry the reopened form gets only the model and files, as before', async () => {
    await act(async () => root.render(<AttachFromDevice api={{} as any} current={{ id: 'model-a' } as any} />));
    await press();
    expect(mockSetParams.mock.calls[0][0]).toEqual({ modelId: 'model-a', recipe: 'attach', sourceHandoff: 'handoff-1' });
    expect(t('attachFromDevice.attachfromdevice')).toBeTruthy();
});

test.each([false, true])('P2: device attachment merges prior references and carries settings when model changes=%s', async changed => {
    const { planAttachments } = require('../src/lib/attachModel');
    const { stageCreativeSourceHandoff } = require('../src/lib/creativeSourceHandoff');
    const { DEFAULT_CINEMA } = require('../src/lib/cinemaCamera');
    const current = { id: 'model-a', modality: 'text-to-image', capabilities: { inputs: { prompt: { max: 2000 }, seed: {}, negative_prompt: { max: 100 }, aspect_ratio: { values: ['9:16'] } }, media: { image: { maxFiles: 3 } } } };
    const target = { ...current, id: changed ? 'model-b' : current.id };
    planAttachments.mockImplementationOnce((_all: unknown, _model: unknown, items: unknown[]) => ({ model: target, assignments: items.map(item => ({ slot: 'image', item })), unused: [] }));
    const carry = { prompt: 'Current scene', recipe: 'faceless-reel', followup: 'generated-sound', startOddling: 'fox', duration: '5', aspect: '9:16', tid: 'paper' };
    const settings = { opts: { aspect: '9:16', count: 3, seed: '41', negative: 'rain', voice: '', audioSeconds: '' }, cameraOn: true, cinema: DEFAULT_CINEMA, characterOn: true, character: { character_type: 'Human' } };
    await act(async () => root.render(<AttachFromDevice api={{} as any} current={current as any} carry={carry} settings={settings}
        references={[{ slot: 'image', origin: 'asset', asset_id: 'old' }, { slot: 'image', origin: 'asset', asset_id: 'old' }]} />));
    await press();
    if (changed) {
        expect(mockSetParams).not.toHaveBeenCalled();
        planAttachments.mockImplementationOnce((_all: unknown, _model: unknown, items: unknown[]) => ({ model: target, assignments: items.map(item => ({ slot: 'image', item })), unused: [] }));
        const buttons = root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function');
        await act(async () => buttons[3]!.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    }
    expect(mockSetParams.mock.calls[0][0]).toMatchObject({ ...carry, modelId: target.id });
    expect(stageCreativeSourceHandoff.mock.calls.at(-1)[0]).toMatchObject({ recipe: 'faceless-reel', followup: 'generated-sound',
        settings: { cameraOn: true, characterOn: true, opts: { count: 3, seed: '41', negative: 'rain' } },
        references: [{ slot: 'image', origin: 'asset', asset_id: 'old' }, { slot: 'image', origin: 'upload', key: 'upload-1' }] });
});

test('attaching with onPlaced stays on the open model: no navigation, references handed back', async () => {
    const onPlaced = jest.fn();
    const current = { id: 'model-a', modality: 'text-to-image', capabilities: { media: { image: { maxFiles: 3 } } } };
    await act(async () => root.render(<AttachFromDevice api={{} as any} current={current as any} onPlaced={onPlaced} />));
    await press();
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(onPlaced).toHaveBeenCalledWith([expect.objectContaining({ slot: 'image', origin: 'upload' })]);
});

test('QA-002: declining the AI-sharing question shows no upload error and leaves attaching usable', async () => {
    const { uploadSource } = require('../src/lib/uploads');
    uploadSource.mockRejectedValueOnce({ code: 'consent_declined' });
    await act(async () => root.render(<AttachFromDevice api={{} as any} current={{ id: 'model-a' } as any} />));
    await press();
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.children.includes('failed'))).toHaveLength(0);
    const buttons = root.container.queryAll((n) => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function');
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.every(b => b.props.accessibilityState?.disabled !== true)).toBe(true);
});

test('a real upload failure still shows the error', async () => {
    const { uploadSource } = require('../src/lib/uploads');
    uploadSource.mockRejectedValueOnce({ code: 'upload_failed' });
    await act(async () => root.render(<AttachFromDevice api={{} as any} current={{ id: 'model-a' } as any} />));
    await press();
    expect(root.container.queryAll(n => n.children.includes('failed')).length).toBeGreaterThan(0);
});
