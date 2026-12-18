import { act } from 'react';
import { AppState, AccessibilityInfo } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { GoalPreviewStage } from '../src/components/GoalPreviewStage';


function mockCreatePlayer(source: string) {
    const listeners = new Set<(event: { status: string }) => void>();
    return {
        source, status: 'loading', muted: false, loop: false,
        play: jest.fn(), pause: jest.fn(), release: jest.fn(),
        addListener: jest.fn((_event: string, listener: (event: { status: string }) => void) => {
            listeners.add(listener);
            return { remove: () => listeners.delete(listener) };
        }),
        emitStatus(status: string) {
            this.status = status;
            listeners.forEach(listener => listener({ status }));
        },
    };
}
const mockPlayers: ReturnType<typeof mockCreatePlayer>[] = [];
jest.mock('expo-video', () => ({
    useVideoPlayer: (source: string, setup?: (player: ReturnType<typeof mockCreatePlayer>) => void) => {
        const React = jest.requireActual('react');
        const [player] = React.useState(() => {
            const instance = mockCreatePlayer(source);
            setup?.(instance);
            mockPlayers.push(instance);
            return instance;
        });
        React.useEffect(() => () => player.release(), [player]);
        return player;
    },
    VideoView: 'VideoView',
}));
jest.mock('expo-image', () => ({ Image: 'Image' }));

jest.mock('../src/lib/useExampleCatalog', () => ({ useExampleCatalog: () => [] }));
let root: Root;
let reduceMotion = false;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    AppState.currentState = 'active';
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    mockPlayers.length = 0;
    reduceMotion = false;
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => reduceMotion);
    root = createRoot();
});
afterEach(() => { act(() => root.unmount()); jest.useRealTimers(); });

const nodes = (type: string) => root.container.queryAll(n => n.type === type);

test('approved Ellis clip loops silently, with poster through the first frame', async () => {
    await act(async () => root.render(<GoalPreviewStage firstRun />));
    const player = mockPlayers[0];
    expect(player.source).toMatch(/examples\/ellis-dance-trio\.mp4$/);
    expect(player.muted && player.loop).toBe(true);
    expect(player.play).toHaveBeenCalled();
    expect(nodes('Image')).toHaveLength(2);
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    expect(nodes('Image')).toHaveLength(1);
    act(() => player.emitStatus('error'));
    expect(nodes('Image')).toHaveLength(2);
});
test('reduced motion never starts playback automatically', async () => {
    reduceMotion = true;
    await act(async () => root.render(<GoalPreviewStage />));
    expect(mockPlayers).toHaveLength(0);
    expect(nodes('Image')).toHaveLength(1);
    expect(nodes('VideoView')).toHaveLength(0);
});

const toggle = () => act(() => { root.container.queryAll(n => !!n.props.onClick)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
test('VoiceOver waits for manual play and dismissal releases the player', async () => {
    jest.mocked(AccessibilityInfo.isScreenReaderEnabled).mockResolvedValue(true);
    await act(async () => root.render(<GoalPreviewStage />));
    expect(mockPlayers).toHaveLength(0);
    toggle();
    expect(mockPlayers[0].play).toHaveBeenCalled();
    act(() => root.render(<></>));
    expect(mockPlayers[0].pause).toHaveBeenCalled();
    expect(mockPlayers[0].release).toHaveBeenCalledTimes(1);
});
test('stalls release each player and stop after two explicit retries', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    for (let i = 0; i < 3; i++) {
        if (i) toggle();
        const frame = nodes('VideoView')[0].props.onFirstFrameRender;
        act(() => {
            jest.advanceTimersByTime(9000);
            mockPlayers[i].emitStatus('loading');
            jest.advanceTimersByTime(1000);
        });
        act(() => frame());
        expect(mockPlayers[i].release).toHaveBeenCalledTimes(1);
        expect(nodes('Image')).toHaveLength(1);
    }
    expect(root.container.queryAll(n => !!n.props.onClick)).toHaveLength(0);
});

test('paywall shows its poster before the native modal is presented, without starting a stream', async () => {
    await act(async () => root.render(<GoalPreviewStage presented={false} />));
    expect(mockPlayers).toHaveLength(0);
    await act(async () => root.render(<GoalPreviewStage presented />));
    expect(mockPlayers).toHaveLength(1);
});
