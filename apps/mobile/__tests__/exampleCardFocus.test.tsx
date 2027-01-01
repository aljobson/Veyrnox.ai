import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { Example } from '../src/components/ExampleCard';
import { t } from '../src/lib/i18n';

const mockPlayer = {
    muted: false, loop: false, playing: false, status: 'readyToPlay',
    play: jest.fn(() => { mockPlayer.playing = true; }),
    pause: jest.fn(() => { mockPlayer.playing = false; }),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
};
let mockFocused = true;
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocused }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-video', () => ({
    VideoView: 'VideoView',
    useVideoPlayer: (_url: string, setup: (player: typeof mockPlayer) => void) => {
        const React = jest.requireActual('react');
        React.useState(() => setup(mockPlayer));
        React.useEffect(() => () => { mockPlayer.playing = false; }, []);
        return mockPlayer;
    },
}));

const feature = { title: 'Talking Avatar', example: { kind: 'video' as const, url: 'https://veyrnox.ai/examples/talking-avatar.mp4', posterUrl: 'https://veyrnox.ai/examples/talking-avatar.webp' } };
void [RN.View, RN.Text, RN.StyleSheet, RN.Pressable];
let root: Root;
const show = (focused: boolean) => { mockFocused = focused; return act(async () => root.render(<Example feature={feature as never} />)); };
const shown = (type: string) => root.container.queryAll((n) => n.type === type);
const playButton = () => root.container.queryAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === `${t('music.play')}, ${feature.title}` && typeof n.props.onClick === 'function');
const tapPlay = () => act(async () => playButton()[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
// The phone's own Reduce Motion switch: what it answers when asked, and what it tells every listener when it changes.
const reduceMotion = (on: boolean) => {
    jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(on);
    for (const [name, tell] of jest.mocked(RN.AccessibilityInfo.addEventListener).mock.calls as unknown as [string, (value: boolean) => void][]) if (name === 'reduceMotionChanged') tell(on);
};

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockPlayer.playing = false;
    mockPlayer.status = 'readyToPlay';
    reduceMotion(false);
    root = createRoot();
});
afterEach(() => act(async () => root.unmount()));

test('an example starts muted, stops when its page is covered and resumes on return', async () => {
    await show(true);
    expect(mockPlayer).toMatchObject({ muted: true, loop: true, playing: true });
    await show(false);
    expect(mockPlayer.playing).toBe(false);
    await show(true);
    expect(mockPlayer.playing).toBe(true);
});

test('an example the person paused stays paused on return', async () => {
    await show(true);
    mockPlayer.playing = false;
    await show(false);
    await show(true);
    expect(mockPlayer.playing).toBe(false);
});

test('an example left while it was still loading plays on return', async () => {
    await show(true);
    Object.assign(mockPlayer, { playing: false, status: 'loading' });
    await show(false);
    mockPlayer.status = 'readyToPlay';
    await show(true);
    expect(mockPlayer.playing).toBe(true);
});

test('with Reduce Motion on an example is its still until a tap plays it, each time its page is shown', async () => {
    reduceMotion(true);
    await show(true);
    expect(mockPlayer.playing).toBe(false); expect(shown('VideoView')).toEqual([]);
    expect(shown('Image')[0].props.source).toEqual({ uri: feature.example.posterUrl });
    await tapPlay();
    expect(mockPlayer).toMatchObject({ muted: true, loop: true, playing: true });
    expect(shown('VideoView')[0].props.nativeControls).toBe(true);
    await show(false); expect(mockPlayer.playing).toBe(false);
    await show(true); expect(mockPlayer.playing).toBe(false);
    await tapPlay(); expect(mockPlayer.playing).toBe(true);
});

test('turning Reduce Motion on stops an example, and turning it off starts it again', async () => {
    await show(true); expect(playButton()).toEqual([]);
    await act(async () => reduceMotion(true)); expect(mockPlayer.playing).toBe(false); expect(playButton()).toHaveLength(1);
    await act(async () => reduceMotion(false)); expect(mockPlayer.playing).toBe(true); expect(playButton()).toEqual([]);
});

test('an example neither starts nor offers a button before the phone has said which way the setting is', async () => {
    jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockReturnValue(new Promise(() => {}));
    await show(true);
    expect(mockPlayer.playing).toBe(false); expect(playButton()).toEqual([]);
});
