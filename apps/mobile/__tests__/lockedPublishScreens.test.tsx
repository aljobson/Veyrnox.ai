import { act, type ComponentType } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Ads from '../src/app/(app)/publish/ads';
import AdsEdit from '../src/app/(app)/publish/ads-edit';
import Calendar from '../src/app/(app)/publish/calendar';
import Commerce from '../src/app/(app)/publish/commerce';
import CommerceEdit from '../src/app/(app)/publish/commerce-edit';
import Inbox from '../src/app/(app)/publish/inbox';
import { ApiError } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { brandStore } from '../src/lib/publishBrand';
import { ID, textOf } from './publishDepthTestHelpers';

// The card is taller than a small phone, so every page that shows it has to scroll or its Buy button is unreachable.
const mockRequest = jest.fn(), mockApi = { request: mockRequest };
let mockBusy: ((busy: boolean) => void) | undefined;
jest.mock('../src/components/UnlockCard', () => ({ UnlockCard: ({ onBusy }: { onBusy?: (busy: boolean) => void }) => {
    mockBusy = onBusy;
    return require('react').createElement(require('react-native').Text, null, 'Locked');
} }));
jest.mock('../src/lib/usePublishApi', () => ({ usePublishApi: () => mockApi }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'u', subscribeCacheUser: () => () => {} }));
jest.mock('expo-router', () => ({
    Stack: { Screen: () => null }, useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    useLocalSearchParams: () => ({ id: '11111111-1111-4111-8111-111111111111' }),
    useFocusEffect: (fn: () => void) => require('react').useEffect(fn, [fn]),
}));
void [RN.Pressable, RN.TextInput, RN.Text, RN.View, RN.ScrollView, RN.FlatList, RN.StyleSheet, RN.ActivityIndicator, RN.RefreshControl, RN.KeyboardAvoidingView];

let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; brandStore.set(ID); jest.clearAllMocks(); root = createRoot();
    mockRequest.mockRejectedValue(new ApiError(402, 'plan_required'));
});
afterEach(async () => { await act(async () => root.unmount()); brandStore.set(null); });

const screens: [string, ComponentType][] = [
    ['Calendar', Calendar], ['Inbox', Inbox], ['Ads', Ads], ['the ad editor', AdsEdit], ['Commerce', Commerce], ['the product editor', CommerceEdit],
];
const scrollers = () => root.container.queryAll(n => !!n.props.refreshControl && !n.props.horizontal && textOf(n).includes('Locked'));

test.each(screens)('the locked card on %s sits in a page that scrolls', async (_name, Screen) => {
    await act(async () => root.render(<Screen />));
    expect(textOf(root.container)).toContain('Locked');
    expect(scrollers()).toHaveLength(1);
});

test.each(screens)('pulling down on a locked %s asks the server again', async (_name, Screen) => {
    await act(async () => root.render(<Screen />));
    const before = mockRequest.mock.calls.length;
    await act(async () => scrollers()[0].props.refreshControl.props.onRefresh());
    expect(mockRequest.mock.calls.length).toBeGreaterThan(before);
});

test.each(screens)('pulling down on a locked %s waits while the store is still answering', async (_name, Screen) => {
    await act(async () => root.render(<Screen />));
    const before = mockRequest.mock.calls.length;
    const pull = () => act(async () => scrollers()[0].props.refreshControl.props.onRefresh());
    await act(async () => mockBusy!(true));
    await pull();
    expect(mockRequest.mock.calls).toHaveLength(before);
    await act(async () => mockBusy!(false));
    await pull();
    expect(mockRequest.mock.calls.length).toBeGreaterThan(before);
});

test('a locked Calendar gives the card the whole page, not what its filters leave', async () => {
    await act(async () => root.render(<Calendar />));
    expect(textOf(root.container)).not.toContain(t('publishParity.calendar.allStatuses'));
});
