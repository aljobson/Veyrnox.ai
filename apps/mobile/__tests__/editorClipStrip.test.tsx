import { act } from 'react';
import { Text, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { EditorClipStrip } from '../src/components/editor/EditorClipStrip';
import type { Media } from '../src/lib/nativeEditorModel';

void [View];
const mockWatch = jest.fn((_key: string, _uri: string, _listener: () => void) => () => {});
let mockFrames: any[] = [];
const mockSolid = jest.fn(async (_uri: string): Promise<{ width: number; height: number } | null> => null), onShape = jest.fn();
jest.mock('../src/lib/pictureShape', () => ({ solidShape: (uri: string) => mockSolid(uri) }));
jest.mock('../src/lib/appCache', () => ({ subscribeCacheUser: () => () => {} }));
jest.mock('expo-image', () => ({ Image: (props: any) => require('react').createElement('Image', props) }));
jest.mock('../src/lib/videoStrip', () => ({ ...jest.requireActual('../src/lib/videoStrip'), stripFrames: () => mockFrames, watchStrip: (key: string, uri: string, listener: () => void) => mockWatch(key, uri, listener) }));

let root: Root;
const tiles = [{ index: 0, left: 0, width: 44, seconds: 0 }, { index: 1, left: 44, width: 20, seconds: 5 }];
const media = (id: string, kind: Media['kind'] = 'video'): Media => ({ id, kind, frames: 300, name: 'Shot' });
const links = { request: jest.fn(async (job: string) => ({ kind: 'file', url: `https://files/${job}`, mime: 'video/mp4' })) } as any;
const show = (item: Media, uri?: string) => act(async () => root.render(<EditorClipStrip media={item} uri={uri} cacheKey="p" tiles={tiles} links={links} onShape={onShape} plain={<Text>name</Text>} over={<Text>length</Text>} />));
const says = (text: string) => root.container.queryAll(n => n.children.includes(text)).length > 0;
const pictures = () => root.container.queryAll(n => n.props.testID === 'strip-tile');
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; mockFrames = []; mockWatch.mockClear(); mockSolid.mockClear(); onShape.mockClear(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('the name stays until there is a picture, then the length sits over the pictures', async () => {
    await show(media('m'), 'file:///m.mp4');
    expect([says('name'), says('length'), pictures().length]).toEqual([true, false, 0]);
    mockFrames = [{ seconds: 0, image: { id: 'first' } }, { seconds: 5, image: { id: 'later' } }];
    await show(media('m2'), 'file:///m2.mp4');
    expect([says('name'), says('length')]).toEqual([false, true]);
    expect(pictures().map(tile => tile.props.source.id)).toEqual(['first', 'later']);
});
test('after Replace, the new video is never read from the old one\'s link', async () => {
    await show(media('j-old')); await show(media('j-new'));
    expect(mockWatch.mock.calls.map(([key, uri]) => [key, uri])).toEqual([['p:j-old', 'https://files/old'], ['p:j-new', 'https://files/new']]);
});
test('a photo fills its clip with itself', async () => {
    await show(media('pic', 'image'), 'file:///pic.jpg');
    expect(pictures().map(tile => tile.props.source.uri)).toEqual(['file:///pic.jpg', 'file:///pic.jpg']);
    expect(mockWatch).not.toHaveBeenCalled();
});
test('tells the screen the shape of a video from its first picture, and of a photo only when it cannot be seen through', async () => {
    await show(media('m'), 'file:///m.mp4');
    expect(onShape).not.toHaveBeenCalled();
    mockFrames = [{ seconds: 0, image: { id: 'first', width: 74, height: 132 } }];
    await show(media('m2'), 'file:///m2.mp4');
    expect(onShape.mock.calls).toEqual([['m2', { width: 74, height: 132 }]]);
    await show(media('logo', 'image'), 'file:///logo.png');
    expect([mockSolid.mock.calls, onShape.mock.calls.length]).toEqual([[['file:///logo.png']], 1]);
    mockSolid.mockResolvedValueOnce({ width: 320, height: 180 });
    await show(media('pic', 'image'), 'file:///pic.jpg');
    expect(onShape.mock.calls[1]).toEqual(['pic', { width: 320, height: 180 }]);
    mockSolid.mockRejectedValueOnce(new Error('gone'));
    await show(media('lost', 'image'), 'file:///lost.jpg');
    expect(onShape).toHaveBeenCalledTimes(2);
});
