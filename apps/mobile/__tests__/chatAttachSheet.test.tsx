import { setHardPaywallLocked } from '../src/lib/hardPaywall';
import * as chatPhotos from '../src/lib/chatPhotos';
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import Conversation from '../src/app/(app)/chat/[id]';
import { appCache, bindCacheUser, wipeCache } from '../src/lib/appCache';
import { createMemoryStorage } from '../src/lib/cache';
import { t } from '../src/lib/i18n';

// A Modal that behaves like the iPhone: hiding it only starts the closing animation, and onDismiss reports the end of it.
let mockModal: any = null;
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: (props: any) => { mockModal = props; return props.visible === false ? null : <View>{props.children}</View>; } };
});
const mockApi = { request: jest.fn() }, mockLibrary = jest.fn();
const mockChat = { getThread: jest.fn(), listModelsWithLimits: jest.fn() };
jest.mock('expo-crypto', () => ({ randomUUID: () => '12345678-1234-1234-1234-123456789abc' }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), useLocalSearchParams: () => ({ id: 'thread' }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, generation: 0 }) }));
jest.mock('../src/lib/chat', () => ({ ...jest.requireActual('../src/lib/chat'), chatApi: () => mockChat }));
jest.mock('../src/lib/chatLibrary', () => ({ ...jest.requireActual('../src/lib/chatLibrary'), fetchPersonas: async () => ({ personas: [] }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: async () => [] }));
jest.mock('../src/components/chat/MakePanel', () => ({ MakePanel: () => null }));
jest.mock('../src/components/chat/LibraryImagePicker', () => ({ LibraryImagePicker: (props: any) => { if (props.visible) mockLibrary(props.onPick); return null; } }));
jest.mock('../src/components/chat/ChatSettings', () => ({ ChatSettings: () => null }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable, RN.ScrollView, RN.FlatList, RN.ActivityIndicator];

const photos = ImagePicker.launchImageLibraryAsync as jest.Mock, files = DocumentPicker.getDocumentAsync as jest.Mock;
const model = { id: 'm1', name: 'Model', maker_label: 'Maker', credits_per_reply: 2, gated: false, options: { images: { extra_credits: 1 } } };
const storage = createMemoryStorage(), docs = createMemoryStorage();
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
const originalOS = RN.Platform.OS;
let root: Root;
const control = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function')[0];
const press = (label: string) => act(async () => control(label).props.onClick(event));
const open = () => press(t('chat.make.title'));
const closed = () => act(async () => { mockModal.onDismiss?.(); });
const present = (text: string) => root.container.queryAll(n => n.children.includes(text)).length > 0;

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); RN.Platform.OS = 'ios';
    await wipeCache(appCache, docs); await bindCacheUser('A', appCache, storage, docs); root = createRoot();
    mockApi.request.mockResolvedValue({ enabled: true, left: {} });
    mockChat.listModelsWithLimits.mockResolvedValue({ models: [model], max_attachments: 4 });
    mockChat.getThread.mockResolvedValue({ thread: { id: 'thread', title: 'Chat', model_id: 'm1', system_prompt: '', pinned: false }, messages: [] });
    photos.mockResolvedValue({ canceled: true, assets: null }); files.mockResolvedValue({ canceled: true, assets: null });
    await act(async () => root.render(<Conversation />));
});
afterEach(async () => { await act(async () => root.unmount()); RN.Platform.OS = originalOS; });

const BUTTONS = [
    ['Photos', t('chat.attach.photosLabel'), photos, t('chat.attach.photoFailed')],
    ['Files', t('chat.attach.filesLabel'), files, t('chat.attach.photoFailed')],
    ['Attach a video', t('chatDepth.videoLabel'), photos, t('chatDepth.videoFailed')],
] as const;

describe.each(BUTTONS)('%s', (_, label, picker, failure) => {
    test('iPhone: opens the picker once, after the sheet has closed, twice in a row', async () => {
        for (const time of [1, 2]) {
            await open();
            await press(label);
            expect(mockModal.visible).toBe(false);
            expect(picker).toHaveBeenCalledTimes(time - 1);
            await closed();
            expect(picker).toHaveBeenCalledTimes(time);
            await closed();
            expect(picker).toHaveBeenCalledTimes(time);
        }
    });
    test('Android: opens the picker on the press, since Android never reports the close', async () => {
        RN.Platform.OS = 'android';
        await open();
        await press(label);
        expect(mockModal.visible).toBe(false);
        expect(picker).toHaveBeenCalledTimes(1);
    });
    test('says so when the picker cannot open', async () => {
        picker.mockRejectedValueOnce(new Error('no view controller'));
        await open(); await press(label); await closed();
        expect(present(failure)).toBe(true);
    });
});

test('a double press opens one picker, the one pressed first', async () => {
    await open();
    const first = control(t('chat.attach.filesLabel')).props.onClick, second = control(t('chat.attach.photosLabel')).props.onClick;
    await act(async () => { first(event); first(event); second(event); });
    await closed();
    expect(files).toHaveBeenCalledTimes(1);
    expect(photos).not.toHaveBeenCalled();
});

test('closing the sheet by hand opens nothing, also after an earlier pick', async () => {
    await open(); await press(t('chat.attach.photosLabel')); await closed();
    photos.mockClear();
    await open();
    await act(async () => mockModal.onRequestClose());
    await closed();
    expect(photos).not.toHaveBeenCalled();
    expect(files).not.toHaveBeenCalled();
});

test('a press whose close was never reported does not open a picker the next time the sheet closes', async () => {
    await open(); await press(t('chat.attach.photosLabel'));
    await open();
    await act(async () => mockModal.onRequestClose());
    await closed();
    expect(photos).not.toHaveBeenCalled();
});

test('a cancelled Photos or Files picker shows no failure', async () => {
    for (const label of [t('chat.attach.photosLabel'), t('chat.attach.filesLabel')]) { await open(); await press(label); await closed(); }
    expect(present(t('chat.attach.photoFailed'))).toBe(false);
});

test('Library still opens on the press: it is part of the app, not a phone picker', async () => {
    await open(); await press(t('chat.attach.libraryLabel'));
    expect(mockLibrary).toHaveBeenCalled();
});

test('tools reserve the measured composer and never slide over the typed prompt', async () => {
    await open();
    expect(mockModal.animationType).toBe('fade');
    const panel = root.container.queryAll(n => n.props.testID === 'chat-tools')[0];
    expect(RN.StyleSheet.flatten(panel.props.style).maxHeight).toBeLessThan(RN.Dimensions.get('window').height);
});

test('a locked attachment stays in the composer without uploading or clearing the draft', async () => {
    const upload = jest.spyOn(chatPhotos, 'uploadChatImages').mockResolvedValue([]);
    try {
        await open(); await press(t('chat.attach.libraryLabel'));
        await act(async () => mockLibrary.mock.calls[0][0]({ id: 'local', uri: 'file://sample.jpg' }));
        const field = () => root.container.queryAll(n => n.props.accessibilityLabel === t('chat.composer.message'))[0].props;
        await act(async () => field().onChangeText('My draft'));
        const send = root.container.queryAll(n => /^Send, /.test(n.props.accessibilityLabel) && n.props.onClick)[0];
        expect(send.props.accessibilityState.disabled).toBe(false);
        setHardPaywallLocked(true);
        await act(async () => send.props.onClick(event));
        expect(upload).not.toHaveBeenCalled();
        expect(field().value).toBe('My draft');
    } finally {
        setHardPaywallLocked(false);
        upload.mockRestore();
    }
});
