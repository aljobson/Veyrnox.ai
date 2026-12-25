import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { handedRoute, oneCreateBox, wordsOver } from '../src/lib/oneCreateBox';
import { useHandedType } from '../src/components/create/useHandedType';
import { SONG_PROMPT_MAX } from '../src/lib/music/createHandoff';
import { MUSIC_VIDEO_MODELS } from '../src/lib/music/video/shared';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: (...args: unknown[]) => mockPush(...args) }) }));
void [RN.View, RN.Text];

let root: Root, hand: ReturnType<typeof useHandedType>;
const flush = jest.fn(async () => {});
const Probe = ({ words }: { words: string }) => { const handed = useHandedType(flush); hand = handed; return handed.notice(words); };
const draw = (words: string) => act(async () => root.render(<Probe words={words} />));
const find = (testID: string) => root.container.queryAll(n => n.props.testID === testID)[0];
const button = () => root.container.queryAll(n => n.props.accessibilityRole === 'button')[0];
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockPush.mockReset(); flush.mockClear(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('only the exact word true turns the one box on', () => {
    for (const off of [undefined, '', 'false', '1', 'TRUE', 'yes']) expect(oneCreateBox(off)).toBe(false);
    expect(oneCreateBox('true')).toBe(true);
});

test('Song and Music Video open their own screen with the words, and with nothing when there are none', () => {
    expect(handedRoute('song', ' a slow waltz ')).toEqual({ pathname: '/music/create', params: { templatePrompt: 'a slow waltz' } });
    expect(handedRoute('musicVideo', 'rain')).toEqual({ pathname: '/music/videos/new', params: { idea: 'rain' } });
    expect(handedRoute('song', '  ').params).toEqual({});
});

test('an emoji counts as one character, as in the screens the words go to', () => {
    expect(wordsOver('song', '🎵'.repeat(SONG_PROMPT_MAX))).toBe(0);
    expect(wordsOver('musicVideo', '🎵'.repeat(MUSIC_VIDEO_MODELS[0].promptMax + 3))).toBe(3);
});

test('the draft is saved before the other screen opens', async () => {
    await draw('rain'); await act(async () => { await hand.hand('song', 'rain'); });
    expect(flush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(handedRoute('song', 'rain'));
});

test('words too long are never cut: nothing opens, the message says so, and its button goes there without them', async () => {
    const long = 'a'.repeat(MUSIC_VIDEO_MODELS[0].promptMax + 1);
    await draw(long); await act(async () => { await hand.hand('musicVideo', long); });
    expect(mockPush).not.toHaveBeenCalled();
    expect(find('create-type-refused')).toBeDefined();
    await act(async () => { button().props.onClick({ nativeEvent: {} }); });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/music/videos/new', params: {} });
});

test('shortening the words takes the message away', async () => {
    const long = 'a'.repeat(MUSIC_VIDEO_MODELS[0].promptMax + 1);
    await draw(long); await act(async () => { await hand.hand('musicVideo', long); });
    await draw('short enough');
    expect(find('create-type-refused')).toBeUndefined();
});

test('a hidden template prompt is not handed on', async () => {
    await draw('private words'); await act(async () => { await hand.hand('song', null); });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/music/create', params: {} });
});
