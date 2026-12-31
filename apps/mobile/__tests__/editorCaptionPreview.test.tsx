import { act } from 'react';
import { createRoot } from 'test-renderer';
import { CaptionWords } from '../src/components/editor/CaptionWords';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { livePreviewDiffers } from '../src/lib/editorLivePreview';
import { editorPreviewPlan, LEGACY_EDITOR_PREVIEW_CAPABILITIES } from '../src/lib/editorPreviewPlan';
import { emptyTimeline, type Clip, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';
import { webSequenceV3 } from './fixtures/webSequenceV3';
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));
const item: TextClip = { id: 't1', caption: true, text: 'Hello world', start: 0, len: 60, x: .5, y: .85, size: 6,
    words: [{ text: 'Hello', start: 0, len: 30 }, { text: 'world', start: 30, len: 30 }] };
test.each(['highlight', 'karaoke', 'word', 'plain'] as const)('preview %s matches timed spans and custom colour', async mode => {
    const root = createRoot(); (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => root.render(<CaptionWords item={{ ...item, words: mode === 'plain' ? [] : item.words,
        wordStyle: { mode: mode === 'plain' ? 'highlight' : mode, color: '#00ffff' } }} frame={35} />));
    const spans = root.container.queryAll(n => n.props.style?.color === '#00ffff');
    const text = spans.map(n => n.children.join('')).filter(Boolean);
    expect(text).toEqual(mode === 'karaoke' ? ['Hello', 'world'] : mode === 'plain' ? [] : ['world']);
    await act(async () => root.unmount());
});
test('word mode between words renders nothing', async () => {
    const root = createRoot(); await act(async () => root.render(<CaptionWords item={{ ...item, wordStyle: { mode: 'word', color: '#ffffff' } }} frame={90} />));
    expect(root.container.children).toHaveLength(0); await act(async () => root.unmount());
});
test.each(['highlight', 'karaoke', 'word'] as const)('playback routes %s timing through the overlay and hides inactive text', async mode => {
    const root = createRoot(); (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const timeline = webSequenceV3(), store = createFrameStore(135);
    timeline.text = [{ ...item, start: 100, wordStyle: { mode, color: '#00ffff' } }];
    try {
        await act(async () => root.render(<PlaybackPreview frameStore={store} timeline={timeline}
            api={{ request: jest.fn() }} playing={false} localMediaUris={{}} />));
        const host = root.container.queryAll(n => typeof n.props.onLayout === 'function')[0];
        await act(async () => host.props.onLayout({ nativeEvent: { layout: { width: 320, height: 300 } } }));
        const rows = root.container.queryAll(n => n.props.numberOfLines === 1 && typeof n.props.onLayout === 'function');
        await act(async () => rows.forEach(row => row.props.onLayout({ nativeEvent: { layout: { width: 120 } } })));
        const highlighted = () => root.container.queryAll(n => n.props.style?.color === '#00ffff')
            .map(n => n.children.join('')).filter(Boolean);
        expect(highlighted()).toEqual(mode === 'karaoke' ? ['Hello', 'world'] : ['world']);
        await act(async () => store.set(100));
        expect(highlighted()).toEqual(['Hello']);
        for (const frame of [99, 160]) {
            await act(async () => store.set(frame));
            expect(highlighted()).toEqual([]);
            expect(root.container.queryAll(n => n.children.includes(item.text) && !!n.props.style)).toHaveLength(0);
        }
    } finally { await act(async () => root.unmount()); }
});

/** The label rule on a phone that colours video and uses the standard text size. */
const approximate = (timeline: Timeline, frame: number) =>
    livePreviewDiffers(editorPreviewPlan(timeline, frame, LEGACY_EDITOR_PREVIEW_CAPABILITIES), timeline, { coloursVideo: true, textScale: 1 });
const fidelityTimeline = (): Timeline => ({ ...emptyTimeline(), media: { visual: { id: 'visual', kind: 'image', frames: 90, hasAudio: false } },
    video: [{ id: 'v1', mediaId: 'visual', start: 0, in: 0, len: 90, trackId: 'video-0' } as Clip] });

test('plain single-layer frames stay exact and inactive or hidden edits do not raise the approximation indicator', () => {
    const timeline = fidelityTimeline();
    expect(approximate(timeline, 15)).toBe(false);
    timeline.video.push({ ...timeline.video[0], id: 'later', start: 100, effect: { type: 'tiles', intensity: 1 } });
    timeline.tracks.push({ id: 'video-hidden', kind: 'video', name: 'Hidden', locked: false, muted: false, hidden: true });
    timeline.video.push({ ...timeline.video[0], id: 'hidden', trackId: 'video-hidden', mask: 'circle' });
    expect(approximate(timeline, 15)).toBe(false);
});

test('the legacy preview supports overlapping visible layers', () => {
    const timeline = fidelityTimeline();
    timeline.tracks.push({ id: 'video-1', kind: 'video', name: 'Overlay', locked: false, muted: false, hidden: false });
    timeline.video.push({ ...timeline.video[0], id: 'overlay', trackId: 'video-1' });
    expect(approximate(timeline, 15)).toBe(false);
});

test.each([
    ['transition outside a canonical overlap', { transition: 20 }, false],
    ['effect', { effect: { type: 'tiles', intensity: 1 } }, true],
    ['mask', { mask: 'circle' }, false],
    ['blend', { blend: 'screen' }, true],
    ['crop', { crop: { x: .1, y: 0, width: .9, height: 1 } }, true],
    ['background', { background: { type: 'solid', color: '#123456', blur: 0, mediaId: '' } }, true],
    ['smart picture', { smartPicture: { denoise: .5, keyEnabled: false, keyColor: '#00ff00', keyTolerance: .12, keyFeather: .1, despill: .5,
        light: 0, lightX: .5, lightY: .5, lightRadius: .6 } }, true],
    ['filter', { filter: { brightness: 1.2 } }, true],
    ['animated parameters', { parameterKeyframes: [{ frame: 0, brightness: 1.2 }] }, true],
    ['transform-only animation', { animation: { in: 'fade', duration: 10 } }, false],
    ['wipe animation reveal', { animation: { in: 'wipe-left', duration: 10 } }, false],
] as const)('%s follows the canonical preview capability report', (_name, patch, expected) => {
    const timeline = fidelityTimeline(); Object.assign(timeline.video[0], patch);
    expect(approximate(timeline, 5)).toBe(expected);
});

test('a title and sound that the export changes surface the accessible approximation status', async () => {
    const timeline = fidelityTimeline(), store = createFrameStore(15);
    timeline.text = [{ ...item, id: 'visible', start: 0, trackId: 'text-0', style: { backgroundOpacity: .6 } as TextClip['style'] }];
    timeline.media.sound = { id: 'sound', kind: 'audio', frames: 60, hasAudio: true };
    timeline.audio = [{ id: 'a1', mediaId: 'sound', start: 0, in: 0, len: 60, trackId: 'audio-0', pan: 1 }];
    expect(approximate(timeline, 15)).toBe(true);
    const root = createRoot();
    try {
        await act(async () => root.render(<PlaybackPreview frameStore={store} timeline={timeline}
            api={{ request: jest.fn() }} playing={false} localMediaUris={{}} />));
        const status = root.container.queryAll(node => node.children.includes('Approximate preview'));
        expect(status).toHaveLength(1);
        expect(status[0].props).toMatchObject({ accessibilityLiveRegion: 'polite', allowFontScaling: true });
        expect(status[0].props.maxFontSizeMultiplier).toBeGreaterThanOrEqual(1.5);
    } finally { await act(async () => root.unmount()); }
});

test('hidden and soloed-away layers do not make an otherwise exact frame approximate', () => {
    const timeline = fidelityTimeline();
    timeline.tracks.find(track => track.id === 'video-0')!.solo = true;
    timeline.media.sound = { id: 'sound', kind: 'audio', frames: 60, hasAudio: true };
    timeline.audio = [{ id: 'a1', mediaId: 'sound', start: 0, in: 0, len: 60, trackId: 'audio-0', pan: 1 }];
    timeline.text = [{ ...item, start: 0, trackId: 'text-0', style: { backgroundOpacity: .6 } as TextClip['style'] }];
    timeline.tracks.find(track => track.id === 'text-0')!.hidden = true;
    expect(approximate(timeline, 15)).toBe(false);
});

test.each([[135,240],[288,162]])('playing multiline caption keeps both rows at %i by %i',async(width,height)=>{
    const root=createRoot(), timeline=webSequenceV3(), store=createFrameStore(3);
    timeline.text=[{...item,text:'First\nSecond',start:3,len:10,trackId:'text-0',wordStyle:{mode:'highlight',color:'#abcdef'},
        words:[{text:'First',start:0,len:4},{text:'Second',start:4,len:6}]}];
    try {
        await act(async()=>root.render(<PlaybackPreview frameStore={store} timeline={timeline}
            api={{request:jest.fn()}} playing localMediaUris={{}}/>));
        const canvas=root.container.queryAll(n=>typeof n.props.onLayout==='function')[0];
        await act(async()=>canvas.props.onLayout({nativeEvent:{layout:{width,height}}}));
        for(const frame of [3,7]) {
            await act(async()=>store.set(frame));
            const rows=root.container.queryAll(n=>n.props.numberOfLines===1 && typeof n.props.onLayout==='function');
            expect(rows).toHaveLength(2);
            expect(root.container.queryAll(n=>n.props.style?.color==='#abcdef').flatMap(n=>n.children))
                .toEqual([frame===3?'First':'Second']);
        }
    } finally {await act(async()=>root.unmount());}
});
