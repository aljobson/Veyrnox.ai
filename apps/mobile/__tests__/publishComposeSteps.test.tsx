import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import type { PublishUploadPanel } from '../src/components/PublishUploadPanel';
import Compose from '../src/app/(app)/publish/compose';
import { t } from '../src/lib/i18n';
import { brandStore } from '../src/lib/publishBrand';
import type { ApiClient } from '../src/lib/api';
import { buttons, input, press, textOf } from './publishDepthTestHelpers';

type Blocked = (event: { data: { action: { type: string } }; repeat: () => void }) => void;
let mockGuard: { on: boolean; blocked: Blocked };
let mockPanel: React.ComponentProps<typeof PublishUploadPanel>;
let mockParams: Record<string, string> = {};
let mockState: Record<string, unknown>;
const mockRequest = jest.fn(), mockReplace = jest.fn(), mockRelease = jest.fn();
const mockDocs = new Map<string, string>();
const mockApi = { request: mockRequest } as unknown as ApiClient;
const mockJobs = ['one', 'two'].map(name => ({ job_id: name, model_id: 'image', label: `Creation ${name}`, state: 'succeeded', has_asset: true, created_at: '2026-10-21' }));
jest.mock('../src/components/PublishUploadPanel', () => ({ PublishUploadPanel: (props: React.ComponentProps<typeof PublishUploadPanel>) => { mockPanel = props; return null; } }));
jest.mock('../src/components/InlineMedia', () => ({ InlineMedia: () => null }));
jest.mock('../src/lib/usePublishApi', () => ({ usePublishApi: () => mockApi }));
jest.mock('expo-router', () => ({
    Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams, useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
    usePreventRemove: (on: boolean, blocked: Blocked) => { mockGuard = { on, blocked }; return mockRelease; },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'test-key' }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {}, appStorage: { get: async () => null, set: async () => {}, remove: async () => {} },
    userDocStorage: { keys: async () => [...mockDocs.keys()], get: async (k: string) => mockDocs.get(k) ?? null, set: async (k: string, v: string) => void mockDocs.set(k, v), remove: async (k: string) => void mockDocs.delete(k) } }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: async () => [{ id: 'image', name: 'Image', modality: 'text-to-image' }, { id: 'video', name: 'Video', modality: 'text-to-video' }], mediaApi: () => ({ getAsset: async () => ({ url: 'https://example.test/a.png' }), listJobs: async () => ({ jobs: mockJobs }), getJob: async (id: string) => mockJobs.find(job => job.job_id === id) }) }));
void [RN.Pressable, RN.TextInput, RN.Text, RN.View, RN.ScrollView, RN.StyleSheet, RN.ActivityIndicator, RN.KeyboardAvoidingView];

let root: Root, alert: jest.SpyInstance;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; brandStore.set(null); jest.clearAllMocks(); root = createRoot(); mockParams = {}; mockDocs.clear();
    mockState = { brandRole: 'owner', plansEnabled: true, planTier: 'publish', accounts: [{ id: 'a', network: 'instagram', display_name: 'Studio a', status: 'active', publishingEnabled: true, supportedMedia: ['image'], carousel: { min: 2, max: 10, types: ['image'] } }] };
    mockRequest.mockImplementation(async (path: string) => path.endsWith('/accounts') ? mockState : {});
    alert = jest.spyOn(RN.Alert, 'alert').mockImplementation(() => {});
});
afterEach(async () => { await act(async () => root.unmount()); alert.mockRestore(); brandStore.set(null); });

const start = async () => { await act(async () => root.render(<Compose />)); };
const tap = async (label: string) => {
    const found = root.container.queryAll(node => node.props.accessibilityRole === 'button' && textOf(node).startsWith(label));
    expect(found).toHaveLength(1); await act(async () => found[0].props.onClick({ nativeEvent: {} }));
};
const pickerHidden = () => {
    const [picker] = root.container.queryAll(node => node.props.testID === 'compose-pick');
    return RN.StyleSheet.flatten(picker.props.style).display === 'none';
};
const setupShown = () => textOf(root.container).includes(t('publish.2Accounts'));
const goBack = async (type = 'GO_BACK') => {
    const repeat = jest.fn();
    await act(async () => mockGuard.blocked({ data: { action: { type } }, repeat }));
    return repeat;
};

test('the first screen shows only the content, with nothing about posting', async () => {
    await start();
    expect(pickerHidden()).toBe(false); expect(setupShown()).toBe(false);
    expect(buttons(root, t('publishCompose.next'))).toHaveLength(0);
    expect(mockGuard.on).toBe(false);
});
test('choosing one creation opens the posting screen and puts the library away', async () => {
    await start(); await tap('Creation one');
    expect(pickerHidden()).toBe(true); expect(setupShown()).toBe(true);
});
test('a finished device upload opens the posting screen, but removing another upload does not', async () => {
    await start();
    await act(async () => mockPanel.onSelect([{ uploadId: 'u', mediaType: 'image' }]));
    expect(setupShown()).toBe(true);
    await goBack();
    await act(async () => mockPanel.onSelect([{ uploadId: 'u', mediaType: 'image' }]));
    expect(setupShown()).toBe(false);
});
test('Back returns to the content and keeps the caption and the account', async () => {
    await start(); await tap('Creation one'); await tap('Studio a'); await input(root, t('publish.caption'), 'Kept');
    expect(mockGuard.on).toBe(true);
    const repeat = await goBack();
    expect(repeat).not.toHaveBeenCalled(); expect(pickerHidden()).toBe(false); expect(setupShown()).toBe(false);
    await press(root, t('publishCompose.next'));
    const caption = root.container.queryAll(node => node.props.accessibilityLabel === t('publish.caption'))[0];
    expect(caption.props.value).toBe('Kept');
    expect(root.container.queryAll(node => node.props.accessibilityRole === 'button' && textOf(node).startsWith('Studio a'))[0].props.accessibilityState.selected).toBe(true);
});
test('Change content returns to the library, and tapping the same creation keeps the account', async () => {
    await start(); await tap('Creation one'); await tap('Studio a');
    await press(root, t('publishCompose.changeContent')); expect(pickerHidden()).toBe(false);
    await tap('Creation one');
    expect(setupShown()).toBe(true);
    expect(root.container.queryAll(node => node.props.accessibilityRole === 'button' && textOf(node).startsWith('Studio a'))[0].props.accessibilityState.selected).toBe(true);
});
test('leaving the screen any other way is let through', async () => {
    await start(); await tap('Creation one');
    const repeat = await goBack('POP_TO_TOP');
    expect(repeat).toHaveBeenCalledTimes(1);
});
describe('leaving with a caption that is not saved', () => {
    const question = () => alert.mock.calls.at(-1)!;
    const answer = async (label: string) => { await act(async () => question()[2].find((b: { text: string }) => b.text === label).onPress?.()); };
    const write = async () => { await start(); await tap('Creation one'); await input(root, t('publish.caption'), 'Hours of work'); };
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    test('asks before the page closes, and Keep editing stays', async () => {
        await write(); await goBack();
        expect(mockGuard.on).toBe(true);
        const repeat = await goBack();
        expect(question().slice(0, 2)).toEqual([t('compose.leaveTitle'), t('compose.unsaved')]);
        await answer(t('projectDocument.keepEditing'));
        await act(async () => { jest.runAllTimers(); });
        expect(repeat).not.toHaveBeenCalled();
    });
    test('Discard leaves', async () => {
        await write(); await goBack();
        const repeat = await goBack(); await answer(t('editor.discard'));
        await act(async () => { jest.advanceTimersByTime(0); });
        expect(repeat).toHaveBeenCalledTimes(1); expect(mockDocs.size).toBe(0);
    });
    test('Save keeps the caption as a private draft and then leaves', async () => {
        await write(); await goBack();
        const repeat = await goBack(); await answer(t('compose.save'));
        await act(async () => { await jest.advanceTimersByTimeAsync(0); });
        expect([...mockDocs.values()].map(raw => JSON.parse(raw).text)).toEqual(['Hours of work']);
        expect(repeat).toHaveBeenCalledTimes(1);
    });
    test('a save that fails stays on the page with the caption', async () => {
        await write(); await goBack();
        const repeat = await goBack();
        const set = jest.spyOn(mockDocs, 'set').mockImplementation(() => { throw new Error('disk'); });
        await answer(t('compose.save'));
        await act(async () => { await jest.advanceTimersByTimeAsync(0); });
        set.mockRestore();
        expect(repeat).not.toHaveBeenCalled(); expect(question()[0]).toBe(t('compose.draftError')); expect(mockGuard.on).toBe(true);
    });
    test('another way out, such as a tab, asks too', async () => {
        await write();
        const repeat = await goBack('POP_TO_TOP');
        expect(repeat).not.toHaveBeenCalled(); expect(question()[0]).toBe(t('compose.leaveTitle'));
    });
    test('Publish this asks on its first Back, because that Back closes the page', async () => {
        mockParams = { jobId: 'one' }; await start(); await input(root, t('publish.caption'), 'Hours of work');
        const repeat = await goBack();
        expect(repeat).not.toHaveBeenCalled(); expect(question()[0]).toBe(t('compose.leaveTitle'));
    });
    test('a saved caption leaves without a question, and a later change asks again', async () => {
        await write(); await press(root, t('compose.save')); await goBack();
        expect(mockGuard.on).toBe(false);
        await press(root, t('publishCompose.next')); await input(root, t('publish.caption'), 'Changed'); await goBack();
        expect(mockGuard.on).toBe(true);
    });
    test('deleting the draft makes the caption on screen the only copy, so leaving asks again', async () => {
        await write(); await press(root, t('compose.save')); await goBack();
        expect(mockGuard.on).toBe(false);
        await press(root, t('compose.delete')); await answer(t('compose.delete'));
        expect(mockDocs.size).toBe(0); expect(mockGuard.on).toBe(true);
    });
    test('Save is not offered while a file is still uploading', async () => {
        await write(); await goBack();
        await act(async () => mockPanel.onBusyChange!(true));
        await goBack('POP_TO_TOP');
        expect(question()[2].map((b: { text: string }) => b.text)).toEqual([t('projectDocument.keepEditing'), t('editor.discard')]);
    });
    test('spaces alone are not work', async () => {
        await start(); await tap('Creation one'); await input(root, t('publish.caption'), '   '); await goBack();
        expect(mockGuard.on).toBe(false);
    });
});
test('Back is a step again when the page did not leave after all', async () => {
    await start(); await tap('Creation one');
    jest.useFakeTimers();
    try {
        await act(async () => mockGuard.blocked({ data: { action: { type: 'REPLACE' } }, repeat: () => {} }));
        expect(mockGuard.on).toBe(false);
        await act(async () => { jest.advanceTimersByTime(1000); });
        expect(mockGuard.on).toBe(true);
    } finally { jest.useRealTimers(); }
});
test('several items wait for Next, and removing the last one returns to the content', async () => {
    mockState.carouselEnabled = true; await start();
    await tap('Creation one'); expect(setupShown()).toBe(false);
    await tap('Creation two'); expect(setupShown()).toBe(false);
    await press(root, t('publishCompose.next')); expect(setupShown()).toBe(true);
    for (let left = 2; left > 0; left--) {
        const remove = buttons(root, t('app.publish.common.remove'));
        expect(remove).toHaveLength(left); await act(async () => remove[0].props.onClick({ nativeEvent: {} }));
    }
    expect(setupShown()).toBe(false); expect(pickerHidden()).toBe(false);
    await tap('Creation one'); expect(setupShown()).toBe(false);
});
test('Publish this opens the posting screen, and Back leaves instead of showing a library never seen', async () => {
    mockParams = { jobId: 'one' }; await start();
    expect(setupShown()).toBe(true); expect(mockGuard.on).toBe(false);
    await press(root, t('publishCompose.changeContent')); expect(pickerHidden()).toBe(false);
});
test('a sent post releases the Back guard before it moves on', async () => {
    await start(); await tap('Creation one'); await tap('Studio a');
    await press(root, t('publish.postnow2'));
    const send = buttons(root, t('publish.postnow2')).find(node => node.props.accessibilityState?.disabled !== undefined)!;
    await act(async () => send.props.onClick({ nativeEvent: {} }));
    await act(async () => alert.mock.calls[0][2].find((b: { onPress?: () => void }) => b.onPress).onPress());
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockRelease.mock.invocationCallOrder[0]).toBeLessThan(mockReplace.mock.invocationCallOrder[0]);
});
test('Back waits while a post is sending, so its progress and any error stay in view', async () => {
    let refuse!: (reason: Error) => void;
    await start(); await tap('Creation one'); await tap('Studio a');
    mockRequest.mockImplementation((path: string) => path.endsWith('/accounts') ? Promise.resolve(mockState) : new Promise((_, reject) => { refuse = reject; }));
    await press(root, t('publish.postnow2'));
    const send = buttons(root, t('publish.postnow2')).find(node => node.props.accessibilityState?.disabled !== undefined)!;
    await act(async () => send.props.onClick({ nativeEvent: {} }));
    await act(async () => alert.mock.calls[0][2].find((b: { onPress?: () => void }) => b.onPress).onPress());
    await goBack(); expect(setupShown()).toBe(true);
    await act(async () => refuse(new Error('offline')));
    expect(setupShown()).toBe(true); expect(mockReplace).not.toHaveBeenCalled();
    await goBack(); expect(setupShown()).toBe(false);
});
test('Publish this cannot be swiped away while the post is sending', async () => {
    mockParams = { jobId: 'one' }; await start(); await tap('Studio a');
    expect(mockGuard.on).toBe(false);
    mockRequest.mockImplementation((path: string) => path.endsWith('/accounts') ? Promise.resolve(mockState) : new Promise(() => {}));
    await press(root, t('publish.postnow2'));
    const send = buttons(root, t('publish.postnow2')).find(node => node.props.accessibilityState?.disabled !== undefined)!;
    await act(async () => send.props.onClick({ nativeEvent: {} }));
    await act(async () => alert.mock.calls[0][2].find((b: { onPress?: () => void }) => b.onPress).onPress());
    expect(mockGuard.on).toBe(true);
    await goBack(); expect(setupShown()).toBe(true);
});
test('a saved draft is listed with the content, and opening it goes to the posting screen with its caption', async () => {
    await start(); await tap('Creation one'); await input(root, t('publish.caption'), 'Launch day');
    await press(root, t('compose.save'));
    expect(alert).toHaveBeenLastCalledWith(t('compose.saved'), t('compose.draftHint'));
    expect(mockDocs.size).toBe(1);
    await act(async () => root.unmount()); root = createRoot();
    await start();
    expect(setupShown()).toBe(false); expect(textOf(root.container)).toContain('Launch day');
    await press(root, t('compose.open'));
    expect(setupShown()).toBe(true); expect(mockGuard.on).toBe(true);
    const caption = root.container.queryAll(node => node.props.accessibilityLabel === t('publish.caption'))[0];
    expect(caption.props.value).toBe('Launch day');
    await goBack(); expect(setupShown()).toBe(false);
});
test('an image-only account is shown as unavailable for a video, and another account can still post it', async () => {
    mockJobs.push({ ...mockJobs[0], job_id: 'clip', model_id: 'video', label: 'Creation clip' });
    try {
        mockState.accounts = [...mockState.accounts as object[], { id: 'b', network: 'tiktok', display_name: 'Studio b', status: 'active', publishingEnabled: true, supportedMedia: ['image', 'video'] }];
        await start(); await tap('Creation clip');
        const chip = (name: string) => root.container.queryAll(node => node.props.accessibilityRole === 'button' && textOf(node).startsWith(name))[0];
        expect(chip('Studio a').props.accessibilityState).toEqual({ selected: false, disabled: true });
        expect(textOf(chip('Studio a'))).toContain(t('app.publish.accountReason.noVideo'));
        await tap('Studio b');
        expect(chip('Studio b').props.accessibilityState).toEqual({ selected: true, disabled: false });
    } finally { mockJobs.pop(); }
});
test('a preset keeps an account that cannot take the video, and sending is refused with the reason', async () => {
    mockJobs.push({ ...mockJobs[0], job_id: 'clip', model_id: 'video', label: 'Creation clip' });
    const [photos, clips] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
    try {
        mockState = { ...mockState, planTier: 'publish', contentPresetsEnabled: true, accounts: [{ ...(mockState.accounts as object[])[0], id: photos }, { id: clips, network: 'tiktok', display_name: 'Studio b', status: 'active', publishingEnabled: true, supportedMedia: ['image', 'video'] }] };
        mockRequest.mockImplementation(async (path: string) => path.endsWith('/accounts') ? mockState
            : path.endsWith('/presets') ? { presets: [{ id: '33333333-3333-4333-8333-333333333333', name: 'Weekly', caption: 'Hello', account_ids: [photos, clips] }] } : {});
        await start(); await tap('Creation clip'); await tap('Weekly'); await press(root, t('publishDepth.presets.apply'));
        for (const name of ['Studio a', 'Studio b']) {
            const chip = root.container.queryAll(node => node.props.accessibilityRole === 'button' && textOf(node).startsWith(name))[0];
            expect(chip.props.accessibilityState).toEqual({ selected: true, disabled: false });
        }
        expect(textOf(root.container)).toContain(t('publishCompose.unsupportedMedia', { name: 'Instagram', kind: t('mediaKind.video') }));
        const sendNow = async () => {
            const send = buttons(root, t('publish.postnow2')).find(node => node.props.accessibilityState?.disabled !== undefined)!;
            await act(async () => send.props.onClick({ nativeEvent: {} }));
        };
        await press(root, t('publish.postnow2'));
        await sendNow(); expect(alert).not.toHaveBeenCalled();
        await tap('Studio a'); await sendNow(); expect(alert).toHaveBeenCalledTimes(1);
        await act(async () => alert.mock.calls[0][2].find((b: { onPress?: () => void }) => b.onPress).onPress());
        const posts = mockRequest.mock.calls.filter(([path, init]) => path === '/api/v1/social/posts' && init?.method === 'POST');
        expect(posts.map(([, init]) => JSON.parse(init.body).accountIds)).toEqual([[clips]]);
    } finally { mockJobs.pop(); }
});
