import { act, type ComponentType } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Smartlink from '../src/app/(app)/publish/smartlink';
import { BlueskyConnectForm } from '../src/components/publish/BlueskyConnectForm';
import { t } from '../src/lib/i18n';
import { brandStore } from '../src/lib/publishBrand';
import { ID, buttons, press, textOf } from './publishDepthTestHelpers';

const mockRequest = jest.fn(), mockApi = { request: mockRequest };
jest.mock('../src/lib/usePublishApi', () => ({ usePublishApi: () => mockApi }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: jest.fn() }), useFocusEffect: (fn: () => void) => require('react').useEffect(fn, [fn]) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'u', subscribeCacheUser: () => () => {} }));
void [RN.Pressable, RN.TextInput, RN.Text, RN.View, RN.ScrollView, RN.StyleSheet, RN.ActivityIndicator, RN.Switch];

let root: Root, page: unknown;
const saved = { smartlink: { slug: 'studio', title: 'Studio', published: true }, items: [{ id: ID, label: 'Site', url: 'https://example.com', enabled: true }] };
const field = (label: string) => root.container.queryAll(n => typeof n.props.onChangeText === 'function' && n.props.accessibilityLabel === label)[0];
const type = (label: string, value: string) => act(async () => field(label).props.onChangeText(value));
const render = (Screen: ComponentType) => act(async () => root.render(<Screen />));

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; brandStore.set(ID); root = createRoot(); page = saved;
    mockRequest.mockReset().mockImplementation(async (path: string) => path.endsWith('/accounts') ? { brandRole: 'owner', accounts: [] } : path.includes('/smartlink') ? page : {});
});
afterEach(async () => { await act(async () => root.unmount()); brandStore.set(null); });

test('a refused link does not leave "Saved" on the screen', async () => {
    await render(Smartlink);
    await press(root, t('smartlink.save'));
    expect(textOf(root.container)).toContain(t('smartlink.saved'));
    await type(t('smartlink.itemUrl'), 'http://example.com');
    await press(root, t('smartlink.save'));
    expect(textOf(root.container)).toContain(t('smartlink.err.url'));
    expect(textOf(root.container)).not.toContain(t('smartlink.saved'));
});

test('share is offered only for the page as it was last saved', async () => {
    page = { smartlink: null, items: [] };
    const share = jest.spyOn(RN.Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    await render(Smartlink);
    await type(t('smartlink.address'), 'ghost');
    await act(async () => root.container.queryAll(n => n.props.accessibilityLabel === t('smartlink.published') && typeof n.props.onValueChange === 'function')[0]?.props.onValueChange(true));
    expect(buttons(root, t('smartlink.share'))).toHaveLength(0);
    await type(t('smartlink.name'), 'Ghost'); page = saved;
    await press(root, t('smartlink.save'));
    await type(t('smartlink.address'), 'not-saved-yet');
    await press(root, t('smartlink.share'));
    expect(share.mock.calls[0][0]).toMatchObject({ message: expect.stringMatching(/\/s\/studio$/) });
    share.mockRestore();
});

test('a Bluesky handle typed with @ is sent without it', async () => {
    await act(async () => root.render(<BlueskyConnectForm api={mockApi as never} onCancel={() => {}} />));
    await type(t('publishDepth.bluesky.handle'), ' @studio.bsky.social ');
    await type(t('publishDepth.bluesky.password'), 'abcd-efgh-ijkl-mnop');
    await press(root, t('connect.button'));
    const body = mockRequest.mock.calls.find(([path]) => String(path).includes('bluesky'))?.[1]?.body;
    expect(JSON.parse(String(body)).identifier).toBe('studio.bsky.social');
});
