import { act } from 'react';
import { File } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import JobScreen from '../src/app/(app)/job/[id]';
import { ApiError } from '../src/lib/api';
import { bindCacheUser, clearExportFiles, resetCacheUser } from '../src/lib/appCache';
import { t } from '../src/lib/i18n';

jest.setTimeout(30000);
const MINUTE_MS = 60_000, LINK_LASTS_MS = 15 * MINUTE_MS;
const mockClient = {}, mockApi = { getJob: jest.fn(), getAsset: jest.fn() };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockClient }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: () => null, useLocalSearchParams: () => ({ id: '8f1c2d3e-aaaa-4bbb-8ccc-123456789abc' }), useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));
jest.mock('expo-media-library', () => ({ requestPermissionsAsync: jest.fn(async () => ({ granted: true })), Asset: { create: jest.fn(async () => undefined) } }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => undefined) }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('../src/components/JobProvenance', () => ({ JobProvenance: () => null }));
jest.mock('../src/components/StemList', () => ({ StemList: () => null }));
jest.mock('../src/components/InlineMedia', () => ({ InlineMedia: 'InlineMedia' }));
jest.mock('../src/components/FacelessSoundCard', () => ({ FacelessSoundCard: () => null }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), mediaApi: () => mockApi }));
jest.mock('../src/lib/storeReview', () => ({ loadReviewAsk: async () => null }));
jest.mock('../src/lib/celebrate', () => ({ ...jest.requireActual('../src/lib/celebrate'), celebrateOutput: jest.fn(), afterCelebration: jest.fn() }));
void [RN.ActivityIndicator, RN.View, RN.Text, RN.StyleSheet, RN.ScrollView, RN.Pressable];

let root: Root;
const newLink = () => ({ url: `https://assets.example/file?asked=${Date.now()}`, mime_type: 'video/mp4' });
const slowLink = () => { let arrive!: () => void; mockApi.getAsset.mockReturnValueOnce(new Promise((resolve) => { arrive = () => resolve(newLink()); })); return arrive; };
const open = () => act(async () => root.render(<JobScreen />));
const press = (key: string) => act(async () => root.container.queryAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t(key) && typeof n.props.onClick === 'function')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const says = (key: string) => root.container.queryAll((n) => n.children.includes(t(key))).length > 0;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks();
    mockApi.getJob.mockReset().mockResolvedValue({ state: 'succeeded', model_id: 'm' });
    mockApi.getAsset.mockReset().mockImplementation(async () => newLink());
    // Storage as it really answers: a link opens its file for 15 minutes from when it was asked for.
    jest.spyOn(File, 'downloadFileAsync').mockImplementation(async (url, target) => {
        if (Date.now() - Number(new URL(url as string).searchParams.get('asked')) > LINK_LASTS_MS) throw new Error('403');
        const file = target as File; if (!file.exists) file.create(); file.write('bytes'); return file;
    });
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); clearExportFiles(); resetCacheUser(); jest.mocked(File.downloadFileAsync).mockRestore(); jest.useRealTimers(); });

describe.each([
    ['Save', 'job.savePhotos', 'social.saving', 'job.saveFailed', () => jest.mocked(Asset.create)],
    ['Share', 'cinema.share.share', 'cinema.share.preparing', 'job.shareFailed', () => jest.mocked(Sharing.shareAsync)],
] as const)('%s on a finished creation', (_name, button, busy, failed, handedOn) => {
    test('works on a page left open for an hour', async () => {
        await open();
        jest.setSystemTime(Date.now() + 60 * MINUTE_MS);
        await press(button);
        expect(handedOn().mock.calls.map(([uri]) => uri)).toEqual([expect.stringMatching(/veyrnox-8f1c2d3e\.mp4$/)]);
        expect(says(failed)).toBe(false);
    });

    test('says when it could not get the file, and works on the next tap', async () => {
        await open();
        mockApi.getAsset.mockRejectedValueOnce(new ApiError(502, 'upstream_error'));
        await press(button);
        expect(says(failed)).toBe(true); expect(handedOn()).not.toHaveBeenCalled();
        await press(button);
        expect(says(failed)).toBe(false); expect(handedOn()).toHaveBeenCalledTimes(1);
    });

    test('hands nothing on when the account changes while it is getting the file', async () => {
        await bindCacheUser('owner'); await open();
        const arrive = slowLink(); await press(button);
        await act(async () => { await bindCacheUser('someone-else'); arrive(); });
        expect(File.downloadFileAsync).not.toHaveBeenCalled(); expect(handedOn()).not.toHaveBeenCalled();
    });

    test('a second tap while it is getting the file does nothing more', async () => {
        await open();
        const arrive = slowLink(); await press(button); await press(busy);
        await act(async () => arrive());
        expect(handedOn()).toHaveBeenCalledTimes(1);
    });

    test('leaves the video on the page as it was', async () => {
        const player = () => root.container.queryAll((n) => n.type === 'InlineMedia').map((n) => n.props.url);
        await open(); const before = player();
        jest.setSystemTime(Date.now() + MINUTE_MS);
        await press(button);
        expect(handedOn()).toHaveBeenCalledTimes(1); expect(before).toHaveLength(1); expect(player()).toEqual(before);
    });
});

test.each([['allowed', true, 'job.savedPhotos', 1], ['refused', false, 'job.allowPhotos', 0]] as const)('Save says what happened with Photos access %s', async (_access, granted, message, saved) => {
    jest.mocked(requestPermissionsAsync).mockResolvedValueOnce({ granted } as Awaited<ReturnType<typeof requestPermissionsAsync>>);
    await open(); await press('job.savePhotos');
    expect(says(message)).toBe(true); expect(Asset.create).toHaveBeenCalledTimes(saved);
});
