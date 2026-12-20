import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { AttachFromDevice } from '../src/components/AttachFromDevice';
import { getUploadPreview, rememberUploadPreview } from '../src/components/SourcePicker';
import { t } from '../src/lib/i18n';
jest.mock('expo-image', () => ({ Image: 'Image' }));

jest.mock('../src/components/LibraryMultiPicker', () => ({ LibraryMultiPicker: 'LibraryMultiPicker' }));
const mockSetParams = jest.fn();
const noPictures = { id: 'seedance-fast', name: 'Seedance 2.0 (Fast)' };
const reference = { id: 'seedance-2.0-reference', name: 'Seedance 2.0 Reference' };
jest.mock('expo-router', () => ({ useRouter: () => ({ setParams: mockSetParams, push: jest.fn() }) }));
jest.mock('expo-image-picker', () => ({
    launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///me.jpg', mimeType: 'image/jpeg', fileSize: 1000 }] })),
    UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn(async () => []) }));
jest.mock('../src/lib/attachModel', () => ({ attachCapacity: () => ({}), planOpenForm: jest.fn(() => null), planAttachments: jest.fn() }));
jest.mock('../src/lib/sources', () => ({ ...jest.requireActual('../src/lib/sources'), checkPicked: () => ({ ok: true, contentType: 'image/jpeg' }) }));
jest.mock('../src/lib/uploads', () => ({ uploadSource: jest.fn(async () => 'upload-1'), uploadMessage: () => 'failed', isConsentDeclined: () => false }));
jest.mock('../src/lib/creativeSourceHandoff', () => ({ stageCreativeSourceHandoff: jest.fn(() => 'handoff-1') }));

let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockSetParams.mockReset();
    const { planAttachments } = require('../src/lib/attachModel');
    planAttachments.mockImplementation((_all: unknown, _cur: unknown, items: unknown[]) => ({ model: reference, assignments: items.map(item => ({ slot: 'image', item })), unused: [] }));
});
afterEach(async () => { await act(async () => root.unmount()); });

const buttons = () => root.container.queryAll((n) => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function');
const click = (node: { props: Record<string, any> }) => act(async () => { await node.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
const mount = () => act(async () => root.render(<AttachFromDevice api={{} as any} current={noPictures as any} onPlaced={jest.fn()} carry={{ prompt: 'template words', tid: 'epic-train' }} />));

test('the card no longer promises a silent move to another model', () => {
    expect(t('attachFromDevice.pickseveralpicturesvideosoraudiofiles')).not.toMatch(/we move you/i);
});

test('a model with no slot for the file names itself and the model that takes it, and does not switch on its own', async () => {
    await mount();
    await click(buttons()[0]!);
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.children.includes(t('attachFromDevice.nomodeltakesthosefilesrightnow')))).toHaveLength(0);
    const said = root.container.queryAll(n => n.children.includes(t('attachFromDevice.modelTakesNoFiles', { value1: noPictures.name, value2: reference.name })));
    expect(said.length).toBeGreaterThan(0);
    // Reference refuses real-person photos: its likeness notice is shown with the offer.
    expect(root.container.queryAll(n => n.children.includes(t('app.create.referenceLikenessNotice'))).length).toBeGreaterThan(0);
});

test('tapping Switch to <model> reopens Create on that model, keeping the template and prompt', async () => {
    await mount();
    await click(buttons()[0]!);
    const label = t('attachFromDevice.switchTo', { value1: reference.name });
    const sw = root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function' && JSON.stringify(n.children).includes(label));
    expect(sw.length).toBeGreaterThan(0);
    await click(sw[0]!);
    expect(mockSetParams).toHaveBeenCalledTimes(1);
    expect(mockSetParams.mock.calls[0][0]).toMatchObject({ modelId: reference.id, prompt: 'template words', tid: 'epic-train', switched: '1' });
    expect(getUploadPreview('upload-1')).toBe('file:///me.jpg');
    rememberUploadPreview('upload-1', null);
});

test('tapping Cancel on a model-switch offer dismisses it without switching models', async () => {
    await mount();
    await click(buttons()[0]!);
    const cancelLabel = t('cinema.creatorWorkspace.cancel');
    const cancelBtn = root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function' && JSON.stringify(n.children).includes(cancelLabel));
    expect(cancelBtn.length).toBeGreaterThan(0);
    await click(cancelBtn[0]!);
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => JSON.stringify(n.children).includes(t('attachFromDevice.switchTo', { value1: reference.name })))).toHaveLength(0);
});

test('with no model that takes the files, the plain refusal stays', async () => {
    require('../src/lib/attachModel').planAttachments.mockImplementation(() => null);
    await mount();
    await click(buttons()[0]!);
    expect(root.container.queryAll(n => n.children.includes(t('attachFromDevice.nomodeltakesthosefilesrightnow'))).length).toBeGreaterThan(0);
});

test('a model that has a picture slot which is full says files were left out, and offers no switch', async () => {
    const full = { id: 'one-slot', name: 'One slot', modality: 'image-to-video', capabilities: { media: { image: { maxFiles: 1 } } } };
    await act(async () => root.render(<AttachFromDevice api={{} as any} current={full as any} onPlaced={jest.fn()} />));
    await click(buttons()[0]!);
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => JSON.stringify(n.children).includes('Switch to'))).toHaveLength(0);
    expect(root.container.queryAll(n => JSON.stringify(n.children).includes('did not fit')).length).toBeGreaterThan(0);
});

test.each(['image', 'video'])('%s stays on the current form until the user accepts the named model', async kind => {
    const onOpen = jest.fn();
    const onPlaced = jest.fn();
    const picker = require('expo-image-picker').launchImageLibraryAsync;
    const mimeType = kind === 'video' ? 'video/mp4' : 'image/jpeg';
    const uri = kind === 'video' ? 'file:///clip.mp4' : 'file:///portrait.jpg';
    picker.mockResolvedValueOnce({ canceled: false, assets: [{ uri, mimeType, type: kind, fileSize: 1000 }] });
    const plan = require('../src/lib/attachModel').planAttachments;
    plan.mockImplementation((_models: unknown, _current: unknown, items: unknown[]) => ({
        model: reference, assignments: items.map(item => ({ slot: kind, item })), unused: [],
    }));
    await act(async () => root.render(<AttachFromDevice api={{} as any} current={{ ...noPictures, modality: 'text-to-' + kind } as any} onOpen={onOpen} onPlaced={onPlaced} />));
    await click(buttons()[0]!);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onPlaced).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => kind === 'video' ? n.props.testID === 'library-video-preview' : n.props.source?.uri === uri).length).toBeGreaterThan(0);
    const label = t('attachFromDevice.switchTo', { value1: reference.name });
    await click(buttons().find(n => JSON.stringify(n.children).includes(label))!);
    expect(plan.mock.calls.at(-1)[0]).toEqual([reference]);
    expect(onOpen.mock.calls[0][0].params.modelId).toBe(reference.id);
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(getUploadPreview('upload-1')).toBe(uri);
    rememberUploadPreview('upload-1', null);
});

test.each([[0, 48], [1, 36], [4, 0]])('image Switch totals four outputs with %i free', async (free, total) => {
    const model = { id: 'edit', name: 'Edit', credits: 12, modality: 'image-to-image', durations: [], gated: false };
    require('../src/lib/attachModel').planAttachments.mockReturnValue({ model, unused: [], assignments: [] });
    await act(async () => root.render(<AttachFromDevice api={{} as any} current={noPictures as any}
        settings={{ opts: { count: 4 } } as any} freeMap={{ edit: free }} onPlaced={jest.fn()} />));
    await click(buttons()[0]!);
    const cost = total ? t('attachFromDevice.batchTotal', { count: 4, total }) : t('attachFromDevice.batchFree', { count: 4 });
    expect(buttons().some(b => String(b.props.accessibilityLabel).includes(cost))).toBe(true);
    expect(root.container.queryAll(n => n.children.includes(cost)).length).toBeGreaterThan(0);
});

test('pending Switch distinguishes an unavailable Library preview from the attachment', async () => {
    await act(async () => root.render(<AttachFromDevice api={{ request: async () => { throw new Error('offline'); } } as any}
        current={noPictures as any} onPlaced={jest.fn()} />));
    await click(buttons().find(b => b.props.accessibilityLabel === t('libsrc.choose'))!);
    const picker = root.container.queryAll(n => typeof n.props.onConfirm === 'function')[0];
    await act(async () => { picker.props.onConfirm([{ jobId: 'held', kind: 'image', name: 'Photo' }]); });
    expect(root.container.queryAll(n => n.props.accessibilityLabel === t('crunTemplates.previewUnavailable')).length).toBeGreaterThan(0);
    expect(buttons().some(b => b.props.accessibilityLabel === t('attachFromDevice.switchTo', { value1: reference.name }))).toBe(true);
});
