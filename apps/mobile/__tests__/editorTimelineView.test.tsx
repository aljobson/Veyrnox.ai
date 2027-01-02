import { act, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { EditorTimeline, type ClipRangeBand } from '../src/components/editor/EditorTimeline';
import { emptyTimeline, type Timeline } from '../src/lib/nativeEditorModel';
import type { UnseenClips } from '../src/lib/editorUnseen';
import { playSelection } from '../src/lib/haptics';
import { HEADER_MAX_FONT_SCALE } from '../src/lib/a11y';
import { EDITOR_DECORATIVE_RULER_FONT_SIZE, EDITOR_MEANINGFUL_LABEL_MIN_SIZE } from '../src/components/editor/fullEditorStyles';
void [ScrollView, StyleSheet, Text, View];
jest.mock('../src/lib/haptics', () => ({ playSelection: jest.fn() }));
jest.mock('../src/components/ui/Icon', () => ({ Icon: ({ name }: { name: string }) => require('react').createElement('Icon', { testID: `icon:${name}` }) }));
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true, useReducedMotionResolved: () => true }));
let root: Root, timeline: Timeline;
const onSeek = jest.fn(), onSelect = jest.fn(), onApply = jest.fn(), onViewport = jest.fn();
const selected = { track: 'video' as const, id: 'v1' };
const event = (pageX = 0, pageY = 0, locationX = 0, locationY = 10) => ({ nativeEvent: { pageX, pageY, locationX, locationY } });
const node = (id: string) => root.container.queryAll(n => n.props.testID === id)[0];
async function render(selections = [selected], snap = false, ripple?: 'none' | 'lane' | 'all', analysisMarks?: readonly { frame: number; kind: 'hard' | 'possible'; selected: boolean }[],
    clipRanges?: readonly ClipRangeBand[], waveforms?: Readonly<Record<string, readonly number[]>>) {
    await act(async () => root.render(<EditorTimeline timeline={timeline} selections={selections} ppf={2} total={300} frame={0} playing={false} snap={snap} ripple={ripple} onSeek={onSeek}
        analysisMarks={analysisMarks} clipRanges={clipRanges} waveforms={waveforms} onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
}
async function call(id: string, prop: string, value = event()) { await act(async () => node(id).props[prop](value)); }
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); root = createRoot();
    timeline = { ...emptyTimeline(), media: { m: { id: 'm', kind: 'video', frames: 500, name: 'Shot' } }, video: [{ id: 'v1', start: 60, len: 90, in: 30, mediaId: 'm', trackId: 'video-0' }] };
    timeline.tracks.push({ ...timeline.tracks[0], id: 'video-2', name: 'Video 2' });
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });
test('meaningful editor labels keep a 12pt floor while decorative ruler marks expose time through the adjustable ruler', async () => {
    expect(EDITOR_DECORATIVE_RULER_FONT_SIZE).toBeLessThan(EDITOR_MEANINGFUL_LABEL_MIN_SIZE);
    await render([]);
    const mark = node('timeline-ruler-label-0');
    expect(mark.props.accessibilityElementsHidden).toBe(true);
    expect(mark.props.importantForAccessibility).toBe('no');
    expect(node('timeline-ruler').props).toMatchObject({ accessibilityRole: 'adjustable', accessibilityValue: { text: '00:00:00:00' } });
});
test('compact track headers keep long AX-scaled state text on one bounded line', async () => {
    timeline.tracks[0] = { ...timeline.tracks[0], name: 'A deliberately long video track name', locked: true, muted: true, hidden: true };
    await render([]);
    const state = node('track-state-video-0');
    expect(state.props.children).toBe('LOCK · MUTE · HIDE');
    expect(state.props.numberOfLines).toBe(1);
    expect(state.props.maxFontSizeMultiplier).toBe(HEADER_MAX_FONT_SCALE);
    expect(StyleSheet.flatten(state.props.style)).toMatchObject({ minWidth: 0, flexShrink: 1, fontSize: 12 });
    const label = node('track-header-video-0').queryAll(n => n.children.includes('A deliberately long video track name'))[0];
    expect(label.props).toMatchObject({ numberOfLines: 1, maxFontSizeMultiplier: HEADER_MAX_FONT_SCALE });
});
test('every fixed track header exposes a contextual add action like the ByeCut lanes', async () => {
    const onAddToTrack = jest.fn();
    await act(async () => root.render(<EditorTimeline timeline={timeline} selections={[]} ppf={2} total={300} frame={0} playing={false} snap={false} onSeek={onSeek}
        onSelect={onSelect} onApply={onApply} onViewport={onViewport} onAddToTrack={onAddToTrack} />));
    for (const [id, kind, label] of [['track-add-video-video-0', 'video', 'Add Video 1 to timeline'], ['track-add-audio-audio-0', 'audio', 'Add Audio 1 to timeline'],
        ['track-add-text-text-0', 'text', 'Add Text 1 to timeline']] as const) {
        const add = node(id);
        expect(add.props).toMatchObject({ accessibilityRole: 'button', accessibilityLabel: label });
        expect(StyleSheet.flatten(add.props.style)).toMatchObject({ width: 44, minHeight: 44 });
        await act(async () => add.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
        expect(onAddToTrack).toHaveBeenLastCalledWith(kind, id.replace(`track-add-${kind}-`, ''));
    }
});
test('positions clips and playhead in a single scroller and scrubs on grant and move', async () => {
    await render(); expect(StyleSheet.flatten(node('clip-v1').props.style)).toMatchObject({ left: 120, width: 178, height: 44 });
    expect(StyleSheet.flatten(node('timeline-playhead').props.style)).toMatchObject({ left: 0, width: 2, height: 256 });
    await call('timeline-ruler', 'onResponderGrant', event(100, 0, 120)); await call('timeline-ruler', 'onResponderMove', event(140));
    expect(onSeek.mock.calls).toEqual([[60], [80]]); expect(node('timeline-ruler').props.onResponderTerminationRequest()).toBe(false);
    await call('timeline-ruler', 'onResponderRelease'); expect(onApply).not.toHaveBeenCalled();
});
const film = () => ({ ...timeline, media: { m: { ...timeline.media.m, hasAudio: true } } });
const show = (value: Timeline, waveforms?: Readonly<Record<string, readonly number[]>>) => act(async () => root.render(<EditorTimeline timeline={value} selections={[]} ppf={2} total={300} frame={0}
    playing={false} snap={false} onSeek={onSeek} onSelect={onSelect} onApply={onApply} onViewport={onViewport} waveforms={waveforms} />));
test('a video shows its sound on a row of its own under it, without adding accessibility noise', async () => {
    await show(film(), { v1: [0, .25, 1] });
    expect(StyleSheet.flatten(node('sound-v1').props.style)).toMatchObject({ left: 120, width: 178, top: 53, height: 28 });
    expect(StyleSheet.flatten(node('lane-video-0').props.style).height).toBe(88);
    expect(StyleSheet.flatten(node('timeline-playhead').props.style).height).toBe(288);
    expect(node('sound-v1').props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
    const bars = node('waveform-v1').children.map((bar: any) => StyleSheet.flatten(bar.props.style));
    expect([...new Set(bars.map((bar: any) => bar.height))]).toEqual([2, 6, 22]);
    // The clip is 178 points wide: the sound runs to its end, not to wherever the bars happen to stop.
    expect(bars.at(-1).left).toBeGreaterThan(165);
    expect(node('clip-v1').queryAll(n => n.props.testID === 'waveform-v1')).toHaveLength(0);
});
test('the sound row is there before the sound has been read, and goes when the file has none', async () => {
    await show(film()); expect(node('sound-v1')).toBeDefined(); expect(node('waveform-v1')).toBeUndefined();
    await show(film(), { v1: [] }); expect(node('sound-v1')).toBeUndefined();
    expect(StyleSheet.flatten(node('lane-video-0').props.style).height).toBe(56);
});
test('tapping the sound row picks its video, and dragging it moves the two together', async () => {
    await show(film()); await call('sound-v1', 'onResponderGrant'); await call('sound-v1', 'onResponderRelease'); expect(onSelect).toHaveBeenCalledWith(selected);
    await call('sound-v1', 'onResponderGrant'); await act(async () => jest.advanceTimersByTime(300)); await call('sound-v1', 'onResponderMove', event(40));
    const at = (id: string) => StyleSheet.flatten(node(id).props.style).transform;
    expect(at('sound-v1')).toEqual([{ translateX: 40 }, { translateY: 0 }]); expect(at('clip-v1')).toEqual(at('sound-v1'));
    await call('sound-v1', 'onResponderRelease', event(40)); expect(onApply.mock.calls[0][0].video[0]).toMatchObject({ start: 80, trackId: 'video-0' });
});
test('a picture whose sound was moved out shows no sound of its own', async () => {
    await show({ ...film(), video: timeline.video.map(clip => ({ ...clip, volume: 0 })) }, { v1: [0, .25, 1] });
    expect(node('sound-v1')).toBeUndefined(); expect(node('waveform-v1')).toBeUndefined();
});
test('a sound turned all the way down keeps its waveform, so it can still be found and edited', async () => {
    const quiet: Timeline = { ...timeline, audio: [{ id: 'a1', start: 0, len: 90, in: 0, mediaId: 'm', trackId: 'audio-0', volume: 0 }] };
    await act(async () => root.render(<EditorTimeline timeline={quiet} selections={[]} ppf={2} total={300} frame={0} playing={false} snap={false} onSeek={onSeek}
        onSelect={onSelect} onApply={onApply} onViewport={onViewport} waveforms={{ a1: [0, .25, 1] }} />));
    expect(root.container.queryAll((item: any) => item.props.testID === 'waveform-a1')).toHaveLength(1);
});
test('scene suggestions render as transient non-document marks with an accessible ruler summary', async () => {
    await render([], false, undefined, [{ frame: 75, kind: 'hard', selected: true }, { frame: 90, kind: 'possible', selected: false }]);
    expect(StyleSheet.flatten(node('analysis-mark-75').props.style)).toMatchObject({ left: 150, width: 3 });
    expect(StyleSheet.flatten(node('analysis-mark-90').props.style)).toMatchObject({ left: 180, width: 7, opacity: 0.45 });
    expect(node('analysis-mark-75').props.accessibilityLabel).toBe('Hard cut suggestion at 00:00:02:15');
    expect(node('analysis-mark-90').props.accessibilityLabel).toBe('Possible dissolve suggestion at 00:00:03:00');
    expect(node('timeline-ruler').props.accessibilityHint).toContain('Hard cut suggestion');
    expect(timeline.markers).toEqual([]);
});
test('clip suggestions render as bounded, ranked ranges with non-colour selection cues and a distinct accessible summary', async () => {
    await render([], false, undefined, undefined, [
        { id: 'pick-1', startFrame: 75, endFrame: 135, rank: 1, selected: true },
        { id: 'pick-2', startFrame: 150, endFrame: 225, rank: 2, selected: false },
    ]);
    expect(StyleSheet.flatten(node('clip-range-pick-1').props.style)).toMatchObject({ left: 150, width: 120, height: 22, borderWidth: 2, borderStyle: 'solid' });
    expect(StyleSheet.flatten(node('clip-range-pick-2').props.style)).toMatchObject({ left: 300, width: 150, borderWidth: 1, borderStyle: 'dashed' });
    expect(node('clip-range-pick-1').props.accessibilityLabel).toBe('Suggestion 1, 00:00:02:15 to 00:00:04:15, selected');
    expect(node('clip-range-pick-1').props.accessibilityState).toEqual({ selected: true });
    expect(node('clip-range-pick-2').props.accessibilityState).toEqual({ selected: false });
    expect(node('clip-range-pick-1-rank').props.children).toBe('1');
    // The selected range (and only it) carries a check icon beside its rank, so selection is not shown by colour alone.
    expect(node('clip-range-pick-1').queryAll(n => n.props.testID === 'icon:check')).toHaveLength(1);
    expect(node('clip-range-pick-2').queryAll(n => n.props.testID === 'icon:check')).toHaveLength(0);
    expect(node('clip-range-pick-2-rank').props.children).toBe('2');
    expect(StyleSheet.flatten(node('clip-range-pick-1-start').props.style)).toMatchObject({ left: 0, width: 2 });
    expect(StyleSheet.flatten(node('clip-range-pick-1-end').props.style)).toMatchObject({ right: 0, width: 2 });
    expect(node('timeline-ruler').props.accessibilityHint).toContain('2 suggested clip ranges are shown on the timeline.');
    expect(node('timeline-ruler').props.accessibilityHint).toContain('Suggestion 2, 00:00:05:00 to 00:00:07:15, not selected');
    expect(node('timeline-ruler').props.accessibilityHint).not.toContain('scene suggestions');
    expect(timeline.markers).toEqual([]);
});
test('ruler accessibility summarizes scene points and clip ranges independently when both are visible', async () => {
    await render([], false, undefined, [{ frame: 75, kind: 'hard', selected: true }],
        [{ id: 'pick-1', startFrame: 75, endFrame: 135, rank: 1, selected: true }]);
    expect(node('timeline-ruler').props.accessibilityHint).toContain('1 scene suggestions');
    expect(node('timeline-ruler').props.accessibilityHint).toContain('1 suggested clip range is shown on the timeline.');
});
test('taps select while movement before hold yields to scrolling', async () => {
    await render([]); await call('clip-v1', 'onResponderGrant'); await call('clip-v1', 'onResponderRelease'); expect(onSelect).toHaveBeenCalledWith(selected);
    onSelect.mockClear(); await call('clip-v1', 'onResponderGrant'); await call('clip-v1', 'onResponderMove', event(9));
    expect(node('clip-v1').props.onResponderTerminationRequest()).toBe(true);
    await act(async () => jest.advanceTimersByTime(300)); await call('clip-v1', 'onResponderTerminate');
    expect(onApply).not.toHaveBeenCalled(); expect(playSelection).not.toHaveBeenCalled(); expect(onSelect).not.toHaveBeenCalled();
});
test.each([[6, 100], [7, 93]])('hold move snaps at distance %s and commits once', async (distance, expected) => {
    timeline.video.push({ ...timeline.video[0], id: 'v2', start: 100, len: 10, trackId: 'video-2' });
    await render([], true); await call('clip-v1', 'onResponderGrant'); await act(async () => jest.advanceTimersByTime(300));
    expect(onSelect).toHaveBeenCalledWith(selected); expect(node('clip-v1').props.onResponderTerminationRequest()).toBe(false);
    const move = event((40 - distance) * 2);
    await call('clip-v1', 'onResponderMove', move); await call('clip-v1', 'onResponderMove', move);
    expect(onApply).not.toHaveBeenCalled(); expect(playSelection).toHaveBeenCalledTimes(distance === 6 ? 2 : 1);
    await call('clip-v1', 'onResponderRelease', move);
    expect(onApply).toHaveBeenCalledTimes(1); expect(onApply.mock.calls[0][0].video[0].start).toBe(expected);
});
test.each([[168, false, 'video-2'], [168, true, 'video-0']])('resolves interleaved row at dy %s with target locked %s', async (dy, locked, expected) => {
    timeline.tracks[3].locked = locked; await render(); await call('clip-v1', 'onResponderGrant'); await act(async () => jest.advanceTimersByTime(300));
    await call('clip-v1', 'onResponderMove', event(20, dy)); await call('clip-v1', 'onResponderRelease', event(20, dy));
    expect(onApply.mock.calls[0][0].video[0]).toMatchObject({ start: 70, trackId: expected });
});
test('a held video follows the finger, shows where it will land, and opens a video row on the sound row', async () => {
    const at = () => StyleSheet.flatten(node('clip-v1').props.style);
    await render(); expect(at().transform).toBeUndefined();
    await call('clip-v1', 'onResponderGrant'); await act(async () => jest.advanceTimersByTime(300));
    await call('clip-v1', 'onResponderMove', event(20, 50));
    expect(at().transform).toEqual([{ translateX: 20 }, { translateY: 50 }]);
    expect(node('trim-v1-in')).toBeUndefined();
    const landing = () => StyleSheet.flatten((node('timeline-ghost').children[0] as any).props.style);
    expect(landing()).toMatchObject({ left: 140, top: 32 + 56 + 6 });
    await call('clip-v1', 'onResponderMove', event(24, 60)); expect(at().transform).toEqual([{ translateX: 24 }, { translateY: 60 }]);
    await call('clip-v1', 'onResponderRelease', event(24, 60));
    const saved = onApply.mock.calls[0][0] as Timeline;
    expect(saved.tracks.map(track => track.kind)).toEqual(['video', 'video', 'audio', 'text', 'video']);
    expect(saved.video[0]).toMatchObject({ start: 72, trackId: saved.tracks[1].id });
    expect(onApply).toHaveBeenCalledTimes(1); expect(at().transform).toBeUndefined();
});
test('rows are found under the finger when a sound row is above them', async () => {
    await show(film()); await call('clip-v1', 'onResponderGrant'); await act(async () => jest.advanceTimersByTime(300));
    // 60 down from the picture is still its own sound row; 90 down is the audio row.
    await call('clip-v1', 'onResponderMove', event(0, 60)); expect(StyleSheet.flatten((node('timeline-ghost').children[0] as any).props.style)).toMatchObject({ left: 120, top: 32 + 6 });
    await call('clip-v1', 'onResponderMove', event(0, 90)); expect(StyleSheet.flatten((node('timeline-ghost').children[0] as any).props.style)).toMatchObject({ top: 32 + 88 + 6 });
    await call('clip-v1', 'onResponderRelease', event(0, 90)); expect(onApply.mock.calls[0][0].tracks[1].kind).toBe('video');
});
test('holding a clip and letting go where it was saves nothing', async () => {
    await render(); await call('clip-v1', 'onResponderGrant'); await act(async () => jest.advanceTimersByTime(300));
    await call('clip-v1', 'onResponderRelease'); expect(onApply).not.toHaveBeenCalled();
});
test('below the last row the timeline opens a place for the clip while it is held there', async () => {
    const tall = () => StyleSheet.flatten(node('timeline-playhead').props.style).height;
    await render(); const before = tall(); await call('clip-v1', 'onResponderGrant'); await act(async () => jest.advanceTimersByTime(300));
    await call('clip-v1', 'onResponderMove', event(0, 400));
    expect(StyleSheet.flatten((node('timeline-ghost').children[0] as any).props.style)).toMatchObject({ top: 32 + 4 * 56 + 6 }); expect(tall()).toBe(before + 56);
    await call('clip-v1', 'onResponderTerminate'); expect(tall()).toBe(before); expect(onApply).not.toHaveBeenCalled();
});
test('a finger that only trembles while holding does not snap the clip somewhere else', async () => {
    timeline.video.push({ ...timeline.video[0], id: 'v2', start: 153, len: 10 });
    await render([], true); await call('clip-v1', 'onResponderGrant'); await act(async () => jest.advanceTimersByTime(300));
    await call('clip-v1', 'onResponderMove', event(2, 1)); await call('clip-v1', 'onResponderRelease', event(1, 1)); expect(onApply).not.toHaveBeenCalled();
});
test('Move later swaps with the next clip when there is no room between them', async () => {
    timeline.video = [{ ...timeline.video[0], start: 0 }, { ...timeline.video[0], id: 'v2', start: 90 }];
    await render(); await call('clip-v1', 'onAccessibilityAction', { nativeEvent: { actionName: 'moveLater' } } as any);
    expect(onApply.mock.calls[0][0].video.map((clip: any) => clip.start)).toEqual([90, 0]);
});
// QA 8.7: the 3 pt bar was centred in its 44 pt touch area, so it sat over the first letter of the caption.
test('each trim bar sits on its own edge of the clip, not 20 pt inside it', async () => {
    await render();
    expect(StyleSheet.flatten(node('trim-v1-in').props.style)).toMatchObject({ alignItems: 'flex-start' });
    expect(StyleSheet.flatten(node('trim-v1-out').props.style)).toMatchObject({ alignItems: 'flex-end' });
});
test('a trimmed clip changes size under the finger, is saved once, and goes back if the pull is interrupted', async () => {
    const width = () => StyleSheet.flatten(node('clip-v1').props.style).width;
    await render(); await call('trim-v1-in', 'onResponderGrant'); await call('trim-v1-in', 'onResponderMove', event(20));
    expect(width()).toBe(158); expect(node('timeline-ghost')).toBeUndefined();
    expect(onApply).not.toHaveBeenCalled(); await call('trim-v1-in', 'onResponderRelease', event(20));
    expect(onApply).toHaveBeenCalledTimes(1); expect(onApply.mock.calls[0][0].video[0]).toMatchObject({ start: 70, in: 40, len: 80 });
    onApply.mockClear(); await call('trim-v1-out', 'onResponderGrant'); await call('trim-v1-out', 'onResponderMove', event(20));
    expect(width()).toBe(198); await call('trim-v1-out', 'onResponderTerminate');
    expect(width()).toBe(178); expect(onApply).not.toHaveBeenCalled();
});
test('touching a trim handle without pulling it saves nothing and keeps the selection', async () => {
    await render(); await call('trim-v1-out', 'onResponderGrant'); await call('trim-v1-out', 'onResponderRelease');
    expect(onApply).not.toHaveBeenCalled(); expect(onSelect).not.toHaveBeenCalled();
});
test('in the simple view, pulling the start of a film clip closes the gap when the finger lifts', async () => {
    timeline.video = [{ ...timeline.video[0], start: 0 }, { ...timeline.video[0], id: 'v2', start: 90 }];
    await act(async () => root.render(<EditorTimeline centred ripple="lane" timeline={timeline} selections={[selected]} ppf={2} total={300} frame={0} playing={false} snap={false} onSeek={onSeek}
        onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
    await call('trim-v1-in', 'onResponderGrant'); await call('trim-v1-in', 'onResponderMove', event(20));
    expect(StyleSheet.flatten(node('clip-v1').props.style).left).toBe(20);
    await call('trim-v1-in', 'onResponderRelease', event(20));
    expect(onApply.mock.calls[0][0].video.map((c: any) => [c.start, c.in, c.len])).toEqual([[0, 40, 80], [80, 30, 90]]);
});
test('a video clip shows its pictures and length instead of its file name; without pictures the name stays', async () => {
    const strip = jest.fn((_media: string, _tiles: readonly unknown[], words: { plain: ReactNode; over: ReactNode }) => <>{words.over}</>);
    const show = (clipStrip?: typeof strip) => act(async () => root.render(<EditorTimeline timeline={timeline} selections={[]} ppf={2} total={300} frame={0} playing={false} snap={false} clipStrip={clipStrip}
        onSeek={onSeek} onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
    const says = (text: string) => node('clip-v1').queryAll(n => n.children.includes(text)).length > 0;
    await show(strip);
    expect(strip.mock.calls[0][0]).toBe('m'); expect(strip.mock.calls[0][1]).toHaveLength(5);
    expect(says('3.0s')).toBe(true); expect(says('Shot')).toBe(false);
    expect(node('clip-v1').props.accessibilityLabel).toContain('Shot');
    await show(); expect(says('Shot')).toBe(true);
});
test('scrolling a long clip asks for the pictures near the screen, never for all of them', async () => {
    timeline.media.m.frames = 9000; Object.assign(timeline.video[0], { start: 0, in: 0, len: 9000 });
    const strip = jest.fn((_media: string, _tiles: readonly { left: number }[]) => null);
    await act(async () => root.render(<EditorTimeline centred timeline={timeline} selections={[]} ppf={8} total={9000} frame={0} playing={false} snap={false} clipStrip={strip}
        onSeek={onSeek} onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
    await call('timeline-scroller', 'onLayout', { nativeEvent: { layout: { width: 300 } } } as any);
    await call('timeline-scroller', 'onScroll', { nativeEvent: { contentOffset: { x: 30000 } } } as any);
    const lefts = strip.mock.calls.at(-1)![1].map(tile => tile.left);
    expect(lefts.length).toBeLessThan(30);
    expect(Math.min(...lefts)).toBeLessThanOrEqual(30000); expect(Math.max(...lefts) + 44).toBeGreaterThanOrEqual(30300);
});
test('locked tracks can select but have no trim handles or hold move', async () => {
    timeline.tracks[0].locked = true; await render(); expect(node('trim-v1-in')).toBeUndefined();
    await call('clip-v1', 'onResponderGrant'); await act(async () => jest.advanceTimersByTime(300)); await call('clip-v1', 'onResponderRelease');
    expect(onSelect).toHaveBeenCalledWith(selected); expect(onApply).not.toHaveBeenCalled(); expect(playSelection).not.toHaveBeenCalled();
});
test('accessibility actions move one second and trim one frame, including freezes', async () => {
    await render(); await call('clip-v1', 'onAccessibilityAction', { nativeEvent: { actionName: 'moveLater' } } as any);
    expect(onApply.mock.calls[0][0].video[0].start).toBe(90);
    await call('trim-v1-out', 'onAccessibilityAction', { nativeEvent: { actionName: 'increment' } } as any);
    expect(onApply.mock.calls[1][0].video[0].len).toBe(91);
    Object.assign(timeline.video[0], { words: [] }); await render(); expect(node('trim-v1-out')).toBeDefined();
    Object.assign(timeline.video[0], { freezeFrame: 0 }); await render(); expect(node('trim-v1-out')).toBeDefined();
});
test('tapping the words on an empty track does what its + does', async () => {
    const onAddToTrack = jest.fn();
    const tap = async (lane: string, to = 10) => { await call(lane, 'onResponderGrant', event(10, 10, 120)); await call(lane, 'onResponderRelease', event(to, 10)); };
    const show = (value: typeof timeline) => act(async () => root.render(<EditorTimeline timeline={value} selections={[]} ppf={2} total={300} frame={0} playing={false} snap={false} onSeek={onSeek}
        onSelect={onSelect} onApply={onApply} onViewport={onViewport} onAddToTrack={onAddToTrack} />));
    const empty = { ...timeline, audio: [] };
    await show(empty); await tap('lane-audio-0');
    expect(onAddToTrack.mock.calls).toEqual([['audio', 'audio-0']]); expect(onSeek).not.toHaveBeenCalled();
    await tap('lane-audio-0', 60); expect(onAddToTrack).toHaveBeenCalledTimes(1); // a drag still only moves the timeline
    onSeek.mockClear(); await tap('lane-video-0'); expect(onAddToTrack).toHaveBeenCalledTimes(1); expect(onSeek).toHaveBeenCalledWith(60);
    await show({ ...empty, tracks: empty.tracks.map(track => ({ ...track, locked: true })) }); await tap('lane-audio-0');
    expect(onAddToTrack).toHaveBeenCalledTimes(1);
    // A text track would add a title straight away, so a tap there only moves the playhead.
    const text = empty.tracks.find(track => track.kind === 'text')!;
    await show({ ...empty, text: [] }); onSeek.mockClear(); await tap(`lane-${text.id}`);
    expect(onAddToTrack).toHaveBeenCalledTimes(1); expect(onSeek).toHaveBeenCalled();
});
test('tapping empty lane space seeks without an edit', async () => {
    await render(); await call('lane-audio-0', 'onResponderGrant', event(10, 10, 120)); await call('lane-audio-0', 'onResponderRelease', event(10, 10)); expect(onSeek).toHaveBeenCalledWith(60);
        expect(onApply).not.toHaveBeenCalled();
});

test('dragging the right trim handle left closes the gap for the next clip when ripple is on, and leaves it when off', async () => {
    timeline.video.push({ id: 'v2', start: 150, len: 90, in: 0, mediaId: 'm', trackId: 'video-0' });
    await render([selected], false, 'lane'); await call('trim-v1-out', 'onResponderGrant'); await call('trim-v1-out', 'onResponderRelease', event(-60));
    expect(onApply.mock.calls[0][0].video.map((c: any) => [c.id, c.start, c.len])).toEqual([['v1', 60, 60], ['v2', 120, 90]]);
    onApply.mockClear(); await render([selected], false, 'none'); await call('trim-v1-out', 'onResponderGrant'); await call('trim-v1-out', 'onResponderRelease', event(-60));
    expect(onApply.mock.calls[0][0].video.map((c: any) => [c.id, c.start, c.len])).toEqual([['v1', 60, 60], ['v2', 150, 90]]);
});
test('tapping a track name reports that track so an empty extra track can be removed', async () => {
    const onTrackPress = jest.fn();
    await act(async () => root.render(<EditorTimeline timeline={timeline} selections={[]} ppf={2} total={300} frame={0} playing={false} snap={false} onSeek={onSeek} onSelect={onSelect}
        onApply={onApply} onViewport={onViewport} onTrackPress={onTrackPress} />));
    await act(async () => node('track-header-video-2').props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(onTrackPress).toHaveBeenCalledWith('video-2');
});

test('centred playhead: a finger scroll seeks, a programmatic scroll does not', async () => {
    await act(async () => root.render(<EditorTimeline centred timeline={timeline} selections={[]} ppf={2} total={300} frame={0} playing={false} snap={false} onSeek={onSeek}
        onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
    await call('timeline-scroller', 'onLayout', { nativeEvent: { layout: { width: 300 } } } as any);
    const scrolled = { nativeEvent: { contentOffset: { x: 100 } } } as any;
    await call('timeline-scroller', 'onScroll', scrolled);
    expect(onSeek).not.toHaveBeenCalled();
    await call('timeline-scroller', 'onScrollBeginDrag');
    await call('timeline-scroller', 'onScroll', scrolled);
    expect(onSeek).toHaveBeenLastCalledWith(50);
    expect(StyleSheet.flatten(node('timeline-playhead').props.style).left).toBe(0);
});

test('centred playhead: clips that come back after the project was emptied line up with the time again', async () => {
    const scrollTo = jest.fn(), view = ScrollView.prototype as any, original = view.scrollTo; view.scrollTo = scrollTo;
    await act(async () => root.render(<EditorTimeline centred timeline={timeline} selections={[]} ppf={2} total={300} frame={30} playing={false} snap={false} onSeek={onSeek}
        onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
    await call('timeline-scroller', 'onLayout', { nativeEvent: { layout: { width: 300 } } } as any);
    scrollTo.mockClear();
    // iOS pulls the scroller back to the start while there is nothing to scroll. Nobody dragged it, so the time stays at 30.
    await call('timeline-scroller', 'onScroll', { nativeEvent: { contentOffset: { x: 0 } } } as any);
    await act(async () => node('timeline-scroller').props.onContentSizeChange(900, 200));
    view.scrollTo = original;
    expect(scrollTo).toHaveBeenLastCalledWith({ x: 60, animated: false });
    expect(onSeek).not.toHaveBeenCalled();
});

test('centred playhead: a drag ends exactly at the last frame, and the track buttons stay put', async () => {
    await act(async () => root.render(<EditorTimeline centred timeline={timeline} selections={[]} ppf={0.25} total={1200} frame={0} playing={false} snap={false} onSeek={onSeek}
        onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
    await call('timeline-scroller', 'onLayout', { nativeEvent: { layout: { width: 320 } } } as any);
    const content = node('timeline-scroller').props.contentContainerStyle.width;
    expect(content - 320).toBe(1199 * 0.25);
    const inScroller = node('timeline-scroller').queryAll(n => String(n.props.testID ?? '').startsWith('track-add-'));
    expect(inScroller).toHaveLength(0);
});

test('centred playhead: an empty text track can still be reached for removal', async () => {
    const onTrackPress = jest.fn();
    const text = timeline.tracks.find(track => track.kind === 'text')!;
    await act(async () => root.render(<EditorTimeline centred timeline={timeline} selections={[]} ppf={2} total={300} frame={0} playing={false} snap={false} onSeek={onSeek}
        onSelect={onSelect} onApply={onApply} onViewport={onViewport} onTrackPress={onTrackPress} />));
    const button = node(`track-header-${text.id}`);
    await act(async () => button.props.onClick({ stopPropagation() {} }));
    expect(onTrackPress).toHaveBeenCalledWith(text.id);
});

test('a playhead tick moves the playhead without drawing the clips again, and a drag still snaps to where it now is', async () => {
    const clipThumb = jest.fn(() => null), peaks = { v1: [0.2, 0.8] }, selections = [selected];
    const tick = (frame: number) => act(async () => root.render(<EditorTimeline timeline={timeline} selections={selections} ppf={2} total={300} frame={frame} playing snap
        clipThumb={clipThumb} waveforms={peaks} onSeek={onSeek} onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
    await tick(0);
    const drawn = clipThumb.mock.calls.length;
    expect(drawn).toBeGreaterThan(0);
    for (const frame of [1, 2, 3, 20]) await tick(frame);
    expect(clipThumb).toHaveBeenCalledTimes(drawn);
    expect(StyleSheet.flatten(node('timeline-playhead').props.style)).toMatchObject({ left: 40 });

    // Starts at 60. Dragged 38 frames left it is 2 frames from the playhead at 20.
    await call('clip-v1', 'onResponderGrant', event(200));
    await act(async () => { jest.advanceTimersByTime(300); });
    await call('clip-v1', 'onResponderMove', event(200 - 76));
    await call('clip-v1', 'onResponderRelease', event(200 - 76));
    expect(onApply.mock.calls.at(-1)![0].video[0].start).toBe(20);
});

describe('simple view: dragging the timeline without a native scroll, as iPhone Mirroring does', () => {
    const show = () => act(async () => root.render(<EditorTimeline centred timeline={timeline} selections={[]} ppf={2} total={300} frame={100} playing={false} snap={false} onSeek={onSeek}
        onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
    test.each(['timeline-ruler', 'clip-v1', 'lane-video-2'])('%s follows the pointer: left goes forward, right goes back', async id => {
        await show();
        await call(id, 'onResponderGrant', event(200));
        await call(id, 'onResponderMove', event(180));
        expect(onSeek).not.toHaveBeenCalled();
        await call(id, 'onResponderMove', event(140)); await call(id, 'onResponderMove', event(220));
        expect(onSeek.mock.calls).toEqual([[120], [80]]);
        await call(id, 'onResponderRelease', event(220));
        // Letting go stays where the drag ended: it is not a tap, so nothing jumps and nothing is selected.
        expect(onSeek).toHaveBeenLastCalledWith(80); expect(onSelect).not.toHaveBeenCalled(); expect(onApply).not.toHaveBeenCalled();
    });
    test('a finger scroll that iOS takes over is not also followed here', async () => {
        await show();
        await call('clip-v1', 'onResponderGrant', event(200));
        await act(async () => node('timeline-scroller').props.onScrollBeginDrag());
        await call('clip-v1', 'onResponderMove', event(150)); await call('clip-v1', 'onResponderMove', event(100));
        expect(onSeek).not.toHaveBeenCalled();
        expect(node('timeline-ruler').props.onResponderTerminationRequest()).toBe(true);
    });
    test('a tap on the ruler still jumps there, and a held clip still moves instead of scrolling', async () => {
        await show();
        await call('timeline-ruler', 'onResponderGrant', event(100, 0, 120)); await call('timeline-ruler', 'onResponderRelease', event(102));
        expect(onSeek.mock.calls).toEqual([[60]]);
        await call('clip-v1', 'onResponderGrant', event(200)); await act(async () => { jest.advanceTimersByTime(300); });
        await call('clip-v1', 'onResponderMove', event(240)); await call('clip-v1', 'onResponderRelease', event(240));
        expect(onSeek).toHaveBeenCalledTimes(1); expect(onApply.mock.calls.at(-1)![0].video[0].start).toBe(80);
    });
});
test('a stretch of a clip that cannot be seen is dimmed and named, on screen and aloud', async () => {
    const draw = (unseen?: UnseenClips) => act(async () => root.render(<EditorTimeline timeline={timeline} unseen={unseen} selections={[]} ppf={2} total={300} frame={0} playing={false} snap={false}
        onSeek={onSeek} onSelect={onSelect} onApply={onApply} onViewport={onViewport} />));
    const says = (text: string) => node('clip-v1').queryAll(n => n.children.includes(text)).length > 0;
    // iOS speaks the name of a block only when the block is an accessibility element itself.
    const aloud = () => { const { accessible, accessibilityLabel } = node('clip-v1').props; return accessible ? accessibilityLabel : 'never reached'; };
    await draw();
    expect([node('unseen-v1-60'), says('Covered'), aloud()]).toEqual([undefined, false, expect.stringMatching(/Shot[^.]*$/)]);
    await draw({ v1: [{ from: 60, to: 150 }] });
    expect(StyleSheet.flatten(node('unseen-v1-60').props.style)).toMatchObject({ position: 'absolute', left: 0, width: 178 });
    expect([says('Covered'), aloud()]).toEqual([true, expect.stringMatching(/Shot.*\. Covered by a layer in front$/)]);
    await draw({ v1: [{ from: 120, to: 150 }] });
    expect(StyleSheet.flatten(node('unseen-v1-120').props.style)).toMatchObject({ left: 120, width: 58 });
    expect([node('icon:eyeOff') !== undefined, says('Covered'), aloud()]).toEqual([true, false, expect.stringMatching(/\. Partly covered by a layer in front$/)]);
    timeline.tracks[0] = { ...timeline.tracks[0], hidden: true };
    await draw({ v1: [{ from: 60, to: 150 }] });
    expect([says('Hidden'), says('Covered'), aloud()]).toEqual([true, false, expect.stringMatching(/\. Hidden$/)]);
});
