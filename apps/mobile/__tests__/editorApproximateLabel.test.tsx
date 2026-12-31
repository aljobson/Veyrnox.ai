import { act } from 'react';
import { Dimensions } from 'react-native';
import { createRoot } from 'test-renderer';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { emptyTimeline, type Clip, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';

jest.mock('../src/components/editor/EditorAudioPreview', () => ({ EditorAudioPreview: () => null }));
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));

const CUSTOM_FONT = `VXFont_${'a'.repeat(64)}`;
const window = Dimensions.get('window'), screen = Dimensions.get('screen');
const textSize = (fontScale: number) => Dimensions.set({ window: { ...window, fontScale }, screen });
const clip = (patch: Partial<Clip> = {}): Clip => ({ id: 'a', mediaId: 'library', start: 0, in: 0, len: 60, trackId: 'video-0', ...patch }) as Clip;
/** A video from the Library, with its own sound. */
function timelineOf(...video: Clip[]): Timeline {
    return { ...emptyTimeline(), video, media: { library: { id: 'library', kind: 'video', frames: 300, width: 1280, height: 720, hasAudio: true } } } as Timeline;
}
const joined = (transitionType: string) => timelineOf(clip(), clip({ id: 'b', start: 60, transition: 20, transitionType } as Partial<Clip>));
const titled = (patch: Partial<TextClip> = {}): Timeline => ({ ...timelineOf(clip()),
    text: [{ id: 't', start: 0, len: 60, text: 'Good morning', x: .5, y: .5, size: 8, trackId: 'text-0', ...patch } as TextClip] });
const withMusic = (patch: Partial<Clip> = {}): Timeline => ({ ...timelineOf(clip()),
    audio: [{ id: 'm', mediaId: 'library', start: 0, in: 0, len: 60, trackId: 'audio-0', ...patch } as Clip] });
const masked = (settings: object = {}) => timelineOf(clip({ mask: 'circle',
    maskSettings: { x: .5, y: .5, width: .6, height: .6, rotation: 0, feather: 0, inverted: false, ...settings } } as Partial<Clip>));

let root: ReturnType<typeof createRoot>;
async function labelled(timeline: Timeline, frame: number, props: object = {}) {
    await act(async () => root.render(<PlaybackPreview frameStore={createFrameStore(frame)} timeline={timeline}
        api={{ request: jest.fn() }} playing={false} localMediaUris={{}} {...props} />));
    return root.container.queryAll(node => node.children.includes('Approximate preview')).length > 0;
}
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    textSize(1); root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); Dimensions.set({ window, screen }); });

test.each<[string, Timeline, number]>([
    ['a Library video with its own sound', timelineOf(clip()), 5],
    ['music under a video', withMusic({ volume: .4, fadeIn: 10, fadeOut: 10 }), 5],
    ['a new title', titled(), 5],
    ['a title that types itself', titled({ animation: { in: 'typewriter', out: 'none', duration: 30 } } as Partial<TextClip>), 5],
    ['a title with a shadow', titled({ style: { shadowOpacity: 1, shadowX: 20 } } as Partial<TextClip>), 5],
    ['a slide between two clips', joined('slide-left'), 65],
    ['a wipe between two clips', joined('wipe-left'), 65],
    ['a circle mask', masked(), 5],
    ['a clip that wipes in', timelineOf(clip({ animation: { in: 'wipe-left', duration: 10 } } as Partial<Clip>)), 5],
])('%s plays as it exports, so it has no label', async (_name, timeline, frame) => {
    expect(await labelled(timeline, frame)).toBe(false);
});

test.each<[string, Timeline, number]>([
    ['a mask with a soft edge', masked({ feather: .1 }), 5],
    ['a turned mask', masked({ rotation: 30 }), 5],
    ['a mask that hides its inside', masked({ inverted: true }), 5],
    ['a blur between two clips', joined('blur'), 65],
    ['a light leak between two clips', joined('light-leak'), 65],
    ['blinds between two clips', joined('blinds'), 65],
    ['a cropped clip', timelineOf(clip({ crop: { x: .1, y: 0, width: .9, height: 1 } })), 5],
    ['a title with a thick outline', titled({ style: { strokeWidth: 6 } } as Partial<TextClip>), 5],
    ['a title on a box', titled({ style: { backgroundOpacity: .6 } } as Partial<TextClip>), 5],
    ['a title behind a person', titled({ behindSubject: 'person' } as Partial<TextClip>), 5],
    ['sound with an equaliser', withMusic({ eq: { low: 6, mid: 0, high: 0 } } as Partial<Clip>), 5],
    ['sound moved to one side', withMusic({ pan: -1 } as Partial<Clip>), 5],
    ['a robot voice', withMusic({ audioProcessing: { pitch: 0, voice: 'robot', noiseReduction: 0, noiseStart: 0, noiseLength: .3, gateDb: -96 } } as Partial<Clip>), 5],
    ['an echo', withMusic({ audioEffects: { width: 1, tremoloRate: 4, tremoloDepth: 0, echoDelay: .2, echoDecay: .45, echoRepeats: 3, echoMix: .5 } } as Partial<Clip>), 5],
    ['the sound of a hidden track, which is still exported', { ...timelineOf(clip()), tracks: emptyTimeline().tracks.map(track => track.id === 'video-0' ? { ...track, hidden: true } : track) }, 5],
    ['reversed sound', withMusic({ reverse: true }), 5],
    ['sound turned up past full', withMusic({ volume: 1.5 }), 5],
])('%s looks or sounds different in the export, so it keeps the label', async (_name, timeline, frame) => {
    expect(await labelled(timeline, frame)).toBe(true);
});

test('a title in an added font has the label only until the font has loaded', async () => {
    const timeline = { ...titled({ style: { font: CUSTOM_FONT } } as Partial<TextClip>), fonts: [{ family: CUSTOM_FONT, name: 'Mine' }] } as unknown as Timeline;
    expect(await labelled(timeline, 5)).toBe(true);
    expect(await labelled(timeline, 5, { fontReady: () => true })).toBe(false);
});

test('a title keeps the label when the phone is set to larger text, which only the preview follows', async () => {
    textSize(1.3);
    expect(await labelled(titled(), 5)).toBe(true);
    expect(await labelled(timelineOf(clip()), 5)).toBe(false);
});
