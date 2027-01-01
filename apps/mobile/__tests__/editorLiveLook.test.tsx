import { act } from 'react';
import { createRoot } from 'test-renderer';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { editorFilterPreset } from '../src/lib/editorFilterPresets';
import { liveLook } from '../src/lib/editorLiveLook';
import { emptyTimeline, type Clip, type Timeline } from '../src/lib/nativeEditorModel';

const mockSetLiveLook = jest.fn();
let mockNative: object | null = null;
jest.mock('expo-modules-core', () => ({ ...jest.requireActual('expo-modules-core'),
    requireOptionalNativeModule: (name: string) => name === 'VeyrnoxEditorCompositor' ? mockNative : null }));
jest.mock('expo-file-system', () => ({ File: class {}, Directory: class {}, Paths: {} }));
const mockListeners: Record<string, (() => void)[]> = {};
jest.mock('expo-video', () => ({
    useVideoPlayer: () => jest.requireActual('react').useState(() => ({ status: 'readyToPlay', currentTime: 0, playing: false, volume: 1, playbackRate: 1,
        play() {}, pause() {}, generateThumbnailsAsync: async () => [],
        addListener: (name: string, run: () => void) => { (mockListeners[name] ??= []).push(run); return { remove() { mockListeners[name] = mockListeners[name].filter(item => item !== run); } }; } }))[0],
    VideoView: () => null,
}));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/components/editor/EditorAudioPreview', () => ({ EditorAudioPreview: () => null }));

const plain: Clip = { id: 'clip-a', mediaId: 'a', start: 0, in: 0, len: 90, trackId: 'video-0' } as Clip;
const mono = { ...plain, filter: editorFilterPreset('mono', 1) } as Clip;
const timelineWith = (clip: Clip, kind: 'video' | 'image' = 'video'): Timeline => ({ ...emptyTimeline(), seq: 2,
    media: { a: { id: 'a', kind, frames: 3000, hasAudio: false, width: 720, height: 1280 } }, video: [clip] }) as Timeline;
let root: ReturnType<typeof createRoot>;
const store = () => createFrameStore();
const show = (timeline: Timeline, frames = store(), props: object = {}) => act(async () => root.render(<PlaybackPreview frameStore={frames} timeline={timeline}
    api={{ request: jest.fn() }} playing localMediaUris={{ a: 'file:///a.mp4' }} {...props} />));
const looks = () => mockSetLiveLook.mock.calls.map(([, look]) => look === null ? null : JSON.parse(look));
const badge = () => root.container.queryAll(node => node.children.includes('Approximate preview')).length > 0;

beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    mockSetLiveLook.mockReset(); mockNative = { setLiveLook: mockSetLiveLook };
    for (const name of Object.keys(mockListeners)) delete mockListeners[name];
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });

test('a clip without a look sends the player nothing', async () => {
    await show(timelineWith(plain));
    expect(mockSetLiveLook).not.toHaveBeenCalled();
});

test('a filter is drawn while the video plays, once and not on every frame', async () => {
    const frames = store();
    await show(timelineWith(mono), frames);
    for (let at = 1; at < 10; at += 1) await act(async () => frames.set(at));
    expect(looks()).toEqual([expect.objectContaining({ filter: expect.objectContaining({ saturate: 0 }) })]);
});

test('taking the filter off gives the video its own colours back', async () => {
    const frames = store();
    await show(timelineWith(mono), frames);
    await show(timelineWith(plain), frames);
    expect(looks().at(-1)).toBeNull();
});

test('a file that loads after the filter was chosen still gets it', async () => {
    await show(timelineWith(mono));
    mockSetLiveLook.mockClear();
    await act(async () => mockListeners.sourceLoad.forEach(run => run()));
    expect(looks()).toEqual([expect.objectContaining({ filter: expect.objectContaining({ saturate: 0 }) })]);
});

test('a look with keyframes follows the playhead', () => {
    const key = (frame: number, saturate: number) => ({ frame, brightness: 1, contrast: 1, saturate, hue: 0, blur: 0, exposure: 0, temperature: 0, tint: 0, easing: 'linear' });
    const clip = { ...plain, parameterKeyframes: [key(0, 1), key(30, 0)] } as Clip;
    expect(liveLook(clip, 0)).toBeNull();
    expect(JSON.parse(liveLook(clip, 30)!).filter.saturate).toBe(0);
});

test('the preview is called approximate only where the phone cannot draw the look', async () => {
    await show(timelineWith(mono));
    expect(badge()).toBe(false);
    await show(timelineWith(mono, 'image'));
    expect(badge()).toBe(true);
    await show(timelineWith({ ...mono, filter: { ...mono.filter!, blur: 6 } }));
    expect(badge()).toBe(true);
    mockNative = {};
    await show(timelineWith({ ...mono }));
    expect(badge()).toBe(true);
});
