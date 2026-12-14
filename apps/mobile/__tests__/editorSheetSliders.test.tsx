import { act } from 'react';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { createRoot, type Root } from 'test-renderer';
import { EditorCanvasSheet } from '../src/components/editor/EditorCanvasSheet';
import { EditorCleanVoiceSheet } from '../src/components/editor/EditorCleanVoiceSheet';
import { EditorClipAudioSheet } from '../src/components/editor/EditorClipAudioSheet';
import { EditorFiltersSheet } from '../src/components/editor/EditorFiltersSheet';
import { Slider } from '../src/components/editor/tools/Slider';

const clip = { id: 'clip', mediaId: 'media', start: 0, len: 180, from: 0, volume: 1, fadeIn: 0, fadeOut: 0 } as any;
const timeline = (background: object) => ({ background: '#000000', media: {}, video: [{ ...clip, background }], audio: [], text: [] }) as any;
const canvas = { aspect_ratio: '16:9' } as any;
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

const sliders = () => root.container.queryAll(node => node.props.accessibilityRole === 'adjustable');
const slider = (label: string) => sliders().find(node => node.props.accessibilityLabel === label)!;
// React Native's own touch record: the gesture reader takes its distances from here.
const at = (x: number, y: number, [beforeX, beforeY] = [100, 20] as readonly [number, number], time = 1) => ({ nativeEvent: { locationX: x, touches: [{}], changedTouches: [{}] }, touchHistory: {
    numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: time,
    touchBank: [{ touchActive: true, startPageX: 100, startPageY: 20, startTimeStamp: 0, currentPageX: x, currentPageY: y, currentTimeStamp: time, previousPageX: beforeX, previousPageY: beforeY, previousTimeStamp: time - 1 }],
} });
/** A finger goes down at 100 and moves; the sheet only passes the touch on when the slider takes it at the start. */
async function drag(label: string, points: readonly (readonly [number, number])[], width = 200) {
    const node = slider(label);
    await act(async () => node.props.onLayout({ nativeEvent: { layout: { width } } }));
    const down = at(100, 20, [100, 20], 0);
    if (!node.props.onStartShouldSetResponder(down)) return;
    await act(async () => { node.props.onResponderGrant(down); });
    let time = 0, before: readonly [number, number] = [100, 20];
    for (const point of points) { time += 16; const event = at(...point, before, time); before = point; await act(async () => { node.props.onResponderMove(event); }); }
    await act(async () => { node.props.onResponderRelease(at(...before, before, time + 1)); });
}

const sheets: Record<string, () => React.ReactElement> = {
    'clip sound': () => <EditorClipAudioSheet visible clip={clip} fps={30} focus="volume" onClose={jest.fn()} onPatch={jest.fn()} />,
    'canvas blur': () => <EditorCanvasSheet visible canvas={canvas} timeline={timeline({ type: 'blur', color: '#000000', blur: 24, mediaId: '' })} onClose={jest.fn()} onCanvas={jest.fn()} onTimeline={jest.fn()} />,
    'canvas gradient': () => <EditorCanvasSheet visible canvas={canvas} timeline={timeline({ type: 'gradient', color: '#000000', blur: 0, mediaId: '', angle: 135 })} onClose={jest.fn()} onCanvas={jest.fn()} onTimeline={jest.fn()} />,
    filters: () => <EditorFiltersSheet visible clip={clip} onClose={jest.fn()} onPatch={jest.fn()} />,
    'clean voice': () => <EditorCleanVoiceSheet visible available clip={{ ...clip, audioProcessing: { noiseReduction: .5 } }} actions={{ patch: jest.fn() } as any} onClose={jest.fn()} />,
};
test.each(Object.keys(sheets))('every slider in the %s sheet takes the touch when the finger goes down', async name => {
    await act(async () => root.render(sheets[name]()));
    if (name === 'filters') {
        const warm = root.container.queryAll(node => typeof node.props.onClick === 'function' && /warm/i.test(node.props.accessibilityLabel ?? ''))[0];
        await act(async () => warm.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    }
    expect(sliders().length).toBeGreaterThan(0);
    for (const node of sliders()) expect(node.props.onStartShouldSetResponder(at(100, 20))).toBe(true);
});

test.each([['Volume', { volume: .5 }], ['Fade in', { fadeIn: 23 }], ['Fade out', { fadeOut: 23 }]] as const)(
    'dragging %s changes the clip once, when the finger lifts', async (label, patch) => {
        const onPatch = jest.fn();
        await act(async () => root.render(<EditorClipAudioSheet visible clip={{ ...clip, fadeIn: 60, fadeOut: 60 }} fps={30} focus="volume" onClose={jest.fn()} onPatch={onPatch} />));
        await drag(label, [[90, 20], [60, 21], [50, 22]]);
        expect(onPatch).toHaveBeenCalledTimes(1); expect(onPatch).toHaveBeenCalledWith(patch);
    });

test.each([['a tap', []], ['a trembling finger', [[101, 20], [99, 21]]], ['an up and down move', [[101, 40], [104, 70], [103, 120]]]] as const)(
    '%s on a slider in a sheet changes nothing', async (_name, points) => {
        const onChange = jest.fn();
        await act(async () => root.render(<Slider inModal label="Volume" value={1.4} min={0} max={2} step={.05} format={String} onChange={onChange} />));
        expect(slider('Volume').props.onStartShouldSetResponder(at(100, 20))).toBe(true);
        await drag('Volume', points);
        expect(onChange).not.toHaveBeenCalled(); expect(slider('Volume').props.accessibilityValue.now).toBe(1.4);
    });

test('a disabled slider in a sheet leaves the touch alone', async () => {
    await act(async () => root.render(<Slider inModal disabled label="Volume" value={1} min={0} max={2} step={.05} format={String} onChange={jest.fn()} />));
    expect(slider('Volume').props.onStartShouldSetResponder(at(100, 20))).toBe(false);
});

test('a slider outside a sheet still leaves the first touch to the scrolling panel', async () => {
    await act(async () => root.render(<Slider label="Speed" value={1} min={0} max={2} step={.1} format={String} onChange={jest.fn()} />));
    expect(slider('Speed').props.onStartShouldSetResponder(at(100, 20))).toBe(false);
});

test('every editor sheet that holds a slider says so to the slider', () => {
    const folder = join(__dirname, '../src/components/editor');
    const files = (path: string): string[] => readdirSync(path).flatMap(name => {
        const file = join(path, name); return statSync(file).isDirectory() ? files(file) : file.endsWith('.tsx') ? [file] : []; });
    const sheetsWithSliders = files(folder).map(file => [file, readFileSync(file, 'utf8')] as const).filter(([, text]) => /<Modal\b/.test(text) && /<Slider\b/.test(text));
    expect(sheetsWithSliders.length).toBeGreaterThanOrEqual(4);
    for (const [file, text] of sheetsWithSliders) expect({ file, missing: text.match(/<Slider\b(?! inModal\b)/g) ?? [] }).toEqual({ file, missing: [] });
});
