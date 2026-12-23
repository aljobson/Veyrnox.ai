import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { CinemaFeed } from '../src/components/cinema/CinemaFeed';
import { fetchFeedPage, parseTitle, type CinemaTitle } from '../src/lib/cinema';
import { t } from '../src/lib/i18n';

const mockScrollToIndex = jest.fn();

jest.mock('react-native', () => {
    const rn = jest.requireActual('react-native');
    const React = jest.requireActual('react');
    const FlatList = React.forwardRef(function MockFlatList(props: any, ref: unknown) {
        React.useImperativeHandle(ref, () => ({ scrollToIndex: mockScrollToIndex }));
        return React.createElement('FlatList', null, props.data.map((item: any, index: number) =>
            React.createElement(React.Fragment, { key: props.keyExtractor(item) }, props.renderItem({ item, index }))));
    });
    return Object.defineProperty(Object.create(rn), 'FlatList', { value: FlatList });
});
jest.mock('../src/components/cinema/TitleCard', () => ({ TitleCard: () => null }));
jest.mock('expo-router', () => {
    const React = jest.requireActual('react');
    return {
        useRouter: () => ({ push: jest.fn() }),
        useFocusEffect: (effect: () => void | (() => void)) => { React.useEffect(() => effect(), [effect]); },
    };
});
jest.mock('../src/lib/cinema', () => ({ ...jest.requireActual('../src/lib/cinema'), fetchFeedPage: jest.fn() }));
// Reduce Motion on: a step must jump, not animate.
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true, useReducedMotionResolved: () => true }));

const uuid = (n: number) => `${String(n).padStart(8, '0')}-2222-4222-8222-222222222222`;
const film = (n: number): CinemaTitle => parseTitle({ id: uuid(n), content_type: 'FILM', title: `Film ${n}`, duration_seconds: 600, creator: { display_name: 'Ada' } })!;

let root: Root;
const press_ = (n: any) => (n.props.onClick ?? n.props.onPress);
const buttons = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof press_(n) === 'function');
const press = async (label: string) => { await act(async () => press_(buttons(label)[0])({ nativeEvent: {} })); };

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    jest.mocked(fetchFeedPage).mockResolvedValue({ titles: [film(1), film(2), film(3)], next: null } as never);
    root = createRoot();
    await act(async () => root.render(<CinemaFeed />));
    const host = root.container.queryAll(n => typeof n.props.onLayout === 'function')[0];
    await act(async () => host.props.onLayout({ nativeEvent: { layout: { width: 390, height: 800, x: 0, y: 0 } } }));
    await act(async () => { await Promise.resolve(); });
});
afterEach(async () => { await act(async () => root.unmount()); });

test('the feed offers labelled previous and next title buttons', () => {
    expect(buttons(t('cinemaBrowse.previousTitle'))).toHaveLength(1);
    expect(buttons(t('cinemaBrowse.nextTitle'))).toHaveLength(1);
});

test('next moves one title forward and jumps under Reduce Motion', async () => {
    await press(t('cinemaBrowse.nextTitle'));
    expect(mockScrollToIndex).toHaveBeenLastCalledWith({ index: 1, animated: false });
});

test('previous does nothing on the first title', async () => {
    await press(t('cinemaBrowse.previousTitle'));
    expect(mockScrollToIndex).not.toHaveBeenCalled();
});
