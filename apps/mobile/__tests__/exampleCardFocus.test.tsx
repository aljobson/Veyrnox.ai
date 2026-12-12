import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { Example } from '../src/components/ExampleCard';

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
        return mockPlayer;
    },
}));

const feature = { title: 'Talking Avatar', example: { kind: 'video' as const, url: 'https://veyrnox.ai/examples/talking-avatar.mp4' } };
let root: Root;
const show = (focused: boolean) => { mockFocused = focused; act(() => root.render(<Example feature={feature as never} />)); };

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockPlayer.playing = false;
    mockPlayer.status = 'readyToPlay';
    root = createRoot();
});
afterEach(() => act(() => root.unmount()));

test('an example starts muted, stops when its page is covered and resumes on return', () => {
    show(true);
    expect(mockPlayer).toMatchObject({ muted: true, loop: true, playing: true });
    show(false);
    expect(mockPlayer.playing).toBe(false);
    show(true);
    expect(mockPlayer.playing).toBe(true);
});

test('an example the person paused stays paused on return', () => {
    show(true);
    mockPlayer.playing = false;
    show(false);
    show(true);
    expect(mockPlayer.playing).toBe(false);
});

test('an example left while it was still loading plays on return', () => {
    show(true);
    Object.assign(mockPlayer, { playing: false, status: 'loading' });
    show(false);
    mockPlayer.status = 'readyToPlay';
    show(true);
    expect(mockPlayer.playing).toBe(true);
});
