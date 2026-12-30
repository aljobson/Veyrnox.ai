import { act } from 'react';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { I18nManager } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { EditorCanvasSheet } from '../src/components/editor/EditorCanvasSheet';
import { EditorCleanVoiceSheet } from '../src/components/editor/EditorCleanVoiceSheet';
import { EditorClipAudioSheet } from '../src/components/editor/EditorClipAudioSheet';
import { EditorCoverSheet } from '../src/components/editor/EditorCoverSheet';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { EditorFiltersSheet } from '../src/components/editor/EditorFiltersSheet';
import { t } from '../src/lib/i18n';
import { Slider } from '../src/components/editor/tools/Slider';
import { useEffect, useState } from 'react';
import { editorFilterPreset } from '../src/lib/editorFilterPresets';
// Allow cold React Native module rendering on shared CI hosts.
jest.setTimeout(30000);

jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/components/editor/EditorPlayback', () => ({ PlaybackPreview: () => null }));
const clip = { id: 'clip', mediaId: 'media', start: 0, len: 180, from: 0, volume: 1, fadeIn: 0, fadeOut: 0 } as any;
const timeline = (background: object) => ({ background: '#000000', media: {}, video: [{ ...clip, background }], audio: [], text: [] }) as any;
const canvas = { aspect_ratio: '16:9' } as any;
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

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

const looks = { copyLook: jest.fn(() => ({ effect: { type: 'grain', intensity: .5 } })), pasteLook: jest.fn(() => true), lookToAll: jest.fn(() => false) } as any;
const sheets: Record<string, () => React.ReactElement> = {
    'clip sound': () => <EditorClipAudioSheet visible clip={clip} fps={30} focus="volume" onClose={jest.fn()} onPatch={jest.fn()} />,
    'canvas blur': () => <EditorCanvasSheet visible canvas={canvas} timeline={timeline({ type: 'blur', color: '#000000', blur: 24, mediaId: '' })} onClose={jest.fn()} onCanvas={jest.fn()} onTimeline={jest.fn()} />,
    'canvas gradient': () => <EditorCanvasSheet visible canvas={canvas} timeline={timeline({ type: 'gradient', color: '#000000', blur: 0, mediaId: '', angle: 135 })} onClose={jest.fn()} onCanvas={jest.fn()} onTimeline={jest.fn()} />,
    filters: () => <EditorFiltersSheet visible clip={{ ...clip, filter: editorFilterPreset('warm', 1) }} actions={looks} severalClips onClose={jest.fn()} onPatch={jest.fn()} />,
    'clean voice': () => <EditorCleanVoiceSheet visible available clip={{ ...clip, audioProcessing: { noiseReduction: .5 } }} actions={{ patch: jest.fn() } as any} onClose={jest.fn()} />,
};
test.each(Object.keys(sheets))('every slider in the %s sheet takes the touch when the finger goes down', async name => {
    await act(async () => root.render(sheets[name]()));
    expect(sliders().length).toBeGreaterThan(0);
    for (const node of sliders()) expect(node.props.onStartShouldSetResponder(at(100, 20))).toBe(true);
});

test('choosing a filter saves a visible picture and does not claim the preview cannot show it', async () => {
    const onPatch = jest.fn();
    await act(async () => root.render(<EditorFiltersSheet visible clip={clip} actions={looks} severalClips onClose={jest.fn()} onPatch={onPatch} />));
    const mono = root.container.queryAll(node => typeof node.props.onClick === 'function' && /mono/i.test(node.props.accessibilityLabel ?? ''))[0];
    await act(async () => mono.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(onPatch).toHaveBeenCalledWith({ filter: { brightness: 1, contrast: 1.16, saturate: 0, hue: 0, blur: 0 } });
    expect(root.container.queryAll(node => node.children.includes(t('editorLook.preview')))).toHaveLength(0);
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

describe.each([['a sheet', true], ['a panel', false]] as const)('a slider in %s', (_place, inModal) => {
    // The track is 200 wide, the knob starts in the middle and the finger moves by a quarter of the track.
    test.each([
        ['left to right', false, 150, 1.5], ['left to right', false, 50, .5],
        ['right to left', true, 50, 1.5], ['right to left', true, 150, .5],
    ] as const)('follows the finger when the language reads %s (right to left: %s, finger from 100 to %d)', async (_reading, isRTL, to, expected) => {
        jest.replaceProperty(I18nManager, 'isRTL', isRTL);
        const onChange = jest.fn(), node = () => slider('Volume');
        await act(async () => root.render(<Slider inModal={inModal} label="Volume" value={1} min={0} max={2} step={.05} format={String} onChange={onChange} />));
        await act(async () => node().props.onLayout({ nativeEvent: { layout: { width: 200 } } }));
        const down = at(100, 20, [100, 20], 0), first = at(to > 100 ? 110 : 90, 20, [100, 20], 16);
        if (inModal) {
            expect(node().props.onStartShouldSetResponder(down)).toBe(true);
            await act(async () => { node().props.onResponderGrant(down); }); await act(async () => { node().props.onResponderMove(first); });
        }
        else {
            node().props.onStartShouldSetResponderCapture(down); expect(node().props.onStartShouldSetResponder(down)).toBe(false);
            node().props.onMoveShouldSetResponderCapture(first); expect(node().props.onMoveShouldSetResponder(first)).toBe(true);
            await act(async () => { node().props.onResponderGrant(first); });
        }
        await act(async () => { node().props.onResponderMove(at(to, 20, [first.nativeEvent.locationX, 20], 32)); });
        expect(node().props.accessibilityValue.now).toBe(expected);
        await act(async () => { node().props.onResponderRelease(at(to, 20, [to, 20], 33)); });
        expect(onChange).toHaveBeenCalledTimes(1); expect(onChange).toHaveBeenCalledWith(expected);
    });
});

test.each([[false, 150, 75], [false, 50, 25], [true, 50, 75], [true, 150, 25]] as const)('the cover picture follows the finger (right to left: %s, finger from 100 to %d)', async (isRTL, to, frame) => {
    jest.replaceProperty(I18nManager, 'isRTL', isRTL);
    const onFrame = jest.fn();
    await act(async () => root.render(<EditorCoverSheet initial={{ frame: 50, text: '', text_color: '#FFFFFF' }} frameStore={createFrameStore()} total={101} timeline={{ ...timeline({}), fps: 30 }} aspectRatio={1} api={{} as any}
        localMediaUris={{}} onFrame={onFrame} onCancel={jest.fn()} onSave={jest.fn()} />));
    await drag(t('editorCover.scrub'), [[to, 20]]);
    expect(onFrame).toHaveBeenCalledTimes(1); expect(onFrame).toHaveBeenCalledWith(frame);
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

test('a look can be pasted only after copying one, and a refusal closes the sheet so its reason is visible', async () => {
    const onClose = jest.fn();
    await act(async () => root.render(<EditorFiltersSheet visible clip={clip} actions={looks} severalClips onClose={onClose} onPatch={jest.fn()} />));
    const press = async (label: string) => { const node = root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.accessibilityState)[0];
        if (!node.props.accessibilityState.disabled) await act(async () => node.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); };
    await press(t('editorLook.paste')); expect(looks.pasteLook).not.toHaveBeenCalled();
    await press(t('editorLook.copy')); await press(t('editorLook.paste'));
    expect(looks.pasteLook).toHaveBeenCalledWith({ effect: { type: 'grain', intensity: .5 } }); expect(onClose).not.toHaveBeenCalled();
    await press(t('editorLook.applyAll')); expect(onClose).toHaveBeenCalledTimes(1);
});

test('the highlighted filter is always the one on the clip: after a paste, an undo and at zero strength', async () => {
    let change: (filter: any) => void = () => {}, open: (id: string) => void = () => {};
    const Harness = () => { const [filter, setFilter] = useState<any>(undefined), [id, setId] = useState('clip'); useEffect(() => { change = setFilter; open = setId; }, []);
        return <EditorFiltersSheet visible clip={{ ...clip, id, filter }} actions={looks} severalClips onClose={jest.fn()} onPatch={patch => setFilter(patch.filter)} />; };
    await act(async () => root.render(<Harness />));
    const chosen = () => root.container.queryAll(n => n.props.accessibilityState?.selected === true).map(n => n.props.accessibilityLabel);
    const label = (key: 'none' | 'warm' | 'mono') => [t('editorParity.filterLabel', { name: t(`editorParity.${key}`) })];
    expect(chosen()).toEqual(label('none'));
    await act(async () => change(editorFilterPreset('mono', .5)));
    expect(chosen()).toEqual(label('mono')); expect(slider(t('editorParity.intensity')).props.accessibilityValue.now).toBe(.5);
    await act(async () => change(undefined)); expect(chosen()).toEqual(label('none'));
    const warm = root.container.queryAll(n => typeof n.props.onClick === 'function' && n.props.accessibilityLabel === label('warm')[0])[0];
    await act(async () => warm.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    for (let i = 0; i < 20; i++) await act(async () => slider(t('editorParity.intensity')).props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    expect(slider(t('editorParity.intensity')).props.accessibilityValue.now).toBe(0); expect(chosen()).toEqual(label('warm'));
    const tap = (name: string) => act(async () => root.container.queryAll(n => typeof n.props.onClick === 'function' && n.props.accessibilityLabel === name)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    const fadeOut = async () => { await tap(label('warm')[0]); for (let i = 0; i < 20; i++) await act(async () => slider(t('editorParity.intensity')).props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } })); expect(chosen()).toEqual(label('warm')); };
    await tap(t('editorLook.copy')); await tap(t('editorLook.paste')); expect(chosen()).toEqual(label('none'));
    await fadeOut(); await tap(t('editorParity.closeFilters')); expect(chosen()).toEqual(label('none')); await fadeOut();
    await act(async () => open('another')); expect(chosen()).toEqual(label('none')); expect(slider(t('editorParity.intensity')).props.accessibilityValue.now).toBe(1);
    await act(async () => open('clip'));
    const mono = root.container.queryAll(n => typeof n.props.onClick === 'function' && n.props.accessibilityLabel === label('mono')[0])[0];
    await act(async () => mono.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(slider(t('editorParity.intensity')).props.accessibilityValue.now).toBe(1); expect(chosen()).toEqual(label('mono'));
    await act(async () => change({ brightness: 1.3, contrast: 1, saturate: 1, hue: 0, blur: 0 })); expect(chosen()).toEqual([]);
});
