import { act } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { EditorTimeline } from '../src/components/editor/EditorTimeline';
import { emptyTimeline, type Selection, type Timeline } from '../src/lib/nativeEditorModel';
import { playSelection } from '../src/lib/haptics';
jest.mock('../src/lib/haptics', () => ({ playSelection: jest.fn() }));
jest.mock('../src/components/ui/Icon', () => ({ Icon: ({ name }: { name: string }) => require('react').createElement('Icon', { testID: `icon:${name}` }) }));
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true, useReducedMotionResolved: () => true }));

let root: Root, timeline: Timeline, offset: number;
const onSeek = jest.fn(), onSelect = jest.fn(), onApply = jest.fn(), onViewport = jest.fn(), scrolled = jest.fn(), onGestureActive = jest.fn();
const v1: Selection = { track: 'video', id: 'v1' };
const node = (id: string) => root.container.queryAll(n => n.props.testID === id)[0];
const event = (pageX = 0, pageY = 0, locationY = 10) => ({ nativeEvent: { pageX, pageY, locationX: 0, locationY } });
const call = (id: string, prop: string, value = event()) => act(async () => node(id).props[prop](value));
const rowsScroll = { y: () => offset, height: () => 150, to: (y: number, animated: boolean) => { offset = y; scrolled(y, animated); } };
const show = (value: Timeline, selections: readonly Selection[] = []) => act(async () => root.render(<EditorTimeline centred timeline={value} selections={selections} ppf={2} total={300} frame={0}
    playing={false} snap={false} onSeek={onSeek} onSelect={onSelect} onApply={onApply} onViewport={onViewport} onGestureActive={onGestureActive} rowsScroll={rowsScroll} />));
const moved = () => StyleSheet.flatten(node('clip-v1').props.style).transform;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); root = createRoot(); offset = 0;
    // Rows from the top: video, sound, text, and a second video row. Each is 56 high, under a 32 high ruler.
    timeline = { ...emptyTimeline(), media: { m: { id: 'm', kind: 'video', frames: 500, name: 'Shot' } }, video: [{ id: 'v1', start: 60, len: 90, in: 30, mediaId: 'm', trackId: 'video-0' }] };
    timeline = { ...timeline, tracks: [...timeline.tracks, { ...timeline.tracks[0], id: 'video-2', name: 'Video 2' }] };
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

// Reported on a real iPhone, 31 Dec 2026: a drag that did not start with a hold was ignored, with no sign why.
test('dragging a video down moves it to a row of its own without holding it first', async () => {
    await show(timeline); await call('clip-v1', 'onResponderGrant'); await call('clip-v1', 'onResponderMove', event(1, 12));
    expect(moved()).toEqual([{ translateX: 1 }, { translateY: 12 }]); expect(playSelection).toHaveBeenCalledTimes(1); expect(onSelect).toHaveBeenCalledWith(v1);
    expect(node('clip-v1').props.onResponderTerminationRequest()).toBe(false);
    await call('clip-v1', 'onResponderMove', event(2, 50)); await call('clip-v1', 'onResponderRelease', event(2, 50));
    const saved = onApply.mock.calls[0][0] as Timeline;
    expect(saved.tracks.map(track => track.kind)).toEqual(['video', 'video', 'audio', 'text', 'video']); expect(saved.video[0].trackId).toBe(saved.tracks[1].id);
    expect(onApply).toHaveBeenCalledTimes(1); await act(async () => jest.advanceTimersByTime(400)); expect(playSelection).toHaveBeenCalledTimes(1);
});
test('a sideways drag without holding still moves the footage, even when it drifts down later', async () => {
    await show(timeline); await call('clip-v1', 'onResponderGrant'); await call('clip-v1', 'onResponderMove', event(-12, 3)); await call('clip-v1', 'onResponderMove', event(-30, 60));
    await call('clip-v1', 'onResponderRelease', event(-30, 60)); expect(moved()).toBeUndefined(); expect(onApply).not.toHaveBeenCalled();
});
test('a locked video stays where it is when it is dragged down', async () => {
    await show({ ...timeline, tracks: timeline.tracks.map((track, k) => k ? track : { ...track, locked: true }) });
    await call('clip-v1', 'onResponderGrant'); await call('clip-v1', 'onResponderMove', event(0, 60)); await call('clip-v1', 'onResponderRelease', event(0, 60));
    expect(onApply).not.toHaveBeenCalled(); expect(playSelection).not.toHaveBeenCalled();
    // The rows are not held still for a clip that cannot move, so the same swipe scrolls them.
    expect(onGestureActive).not.toHaveBeenCalledWith(true);
});
test('the rows are held still from the moment a clip that can move is touched', async () => {
    await show(timeline); await call('clip-v1', 'onResponderGrant'); expect(onGestureActive).toHaveBeenLastCalledWith(true);
    await call('clip-v1', 'onResponderRelease'); expect(onGestureActive).toHaveBeenLastCalledWith(false);
});

test('holding a clip at the bottom edge scrolls the rows, and the clip stays under the finger', async () => {
    await show(timeline); await call('clip-v1', 'onResponderGrant'); await call('clip-v1', 'onResponderMove', event(0, 110));
    // Finger at 32 + 6 + 10 + 110 = 158 of 150: past the edge. Content is 32 + 4 * 56 = 256 high, so the rows can go 106 at first.
    // There a place opens below the last row, which makes room for 56 more.
    for (let tick = 0; tick < 60; tick++) await act(async () => jest.advanceTimersByTime(16));
    expect(offset).toBe(106 + 56); expect(moved()).toEqual([{ translateX: 0 }, { translateY: 110 + offset }]);
    await call('clip-v1', 'onResponderRelease', event(0, 110)); const saved = onApply.mock.calls[0][0] as Timeline;
    expect(saved.video[0].trackId).toBe(saved.tracks.at(-1)!.id);
    const last = offset; await act(async () => jest.advanceTimersByTime(500)); expect(offset).toBe(last);
});
test('the rows stop scrolling when the finger goes back to the middle or the touch is interrupted', async () => {
    await show(timeline); await call('clip-v1', 'onResponderGrant'); await call('clip-v1', 'onResponderMove', event(0, 100)); await act(async () => jest.advanceTimersByTime(48));
    const at = offset; expect(at).toBeGreaterThan(0); await call('clip-v1', 'onResponderMove', event(0, 30)); await act(async () => jest.advanceTimersByTime(500)); expect(offset).toBe(at);
    await call('clip-v1', 'onResponderMove', event(0, 100)); await call('clip-v1', 'onResponderTerminate'); const then = offset; await act(async () => jest.advanceTimersByTime(500));
    expect(offset).toBe(then); expect(onApply).not.toHaveBeenCalled();
});
test('a clip held beside the bottom edge by a trembling finger stays where it is', async () => {
    // The finger is 32 + 6 + 102 = 140 down of 150.
    await show(timeline); await call('clip-v1', 'onResponderGrant', event(0, 0, 102));
    await act(async () => jest.advanceTimersByTime(300)); await call('clip-v1', 'onResponderMove', event(1, 2)); await act(async () => jest.advanceTimersByTime(500));
    expect(offset).toBe(0); await call('clip-v1', 'onResponderRelease', event(1, 2)); expect(onApply).not.toHaveBeenCalled();
});
test('several clips held at once keep their rows, so the rows do not scroll away from them', async () => {
    const two: Timeline = { ...timeline, video: [...timeline.video, { ...timeline.video[0], id: 'v2', start: 200 }] };
    await show(two, [v1, { track: 'video', id: 'v2' }]); await call('clip-v1', 'onResponderGrant'); await call('clip-v1', 'onResponderMove', event(0, 110));
    await act(async () => jest.advanceTimersByTime(500)); expect(offset).toBe(0); expect(moved()).toEqual([{ translateX: 0 }, { translateY: 0 }]);
});

// QA on the phone: a new row was made below the ones that fit, so it looked as if nothing had been added.
test('a new row is scrolled into view, whether it is empty or holds the clip just added', async () => {
    await show(timeline); expect(scrolled).not.toHaveBeenCalled();
    const layer: Timeline = { ...timeline, tracks: [...timeline.tracks, { ...timeline.tracks[0], id: 'video-9' }] };
    await show(layer); expect(offset).toBe(32 + 5 * 56 - 150);
    offset = 0; const added: Timeline = { ...layer, video: [...layer.video, { ...layer.video[0], id: 'v2', trackId: 'video-9' }] };
    await show(added, [{ track: 'video', id: 'v2' }]); expect(offset).toBe(32 + 5 * 56 - 150);
});
test('playing or editing without a new row or another clip leaves the rows where the person put them', async () => {
    await show(timeline, [v1]); scrolled.mockClear(); offset = 100;
    await show({ ...timeline, video: timeline.video.map(clip => ({ ...clip, len: 60 })) }, [v1]); expect(scrolled).not.toHaveBeenCalled();
    // The screen hands over a new list of the same rows each time it draws.
    await show({ ...timeline, tracks: [...timeline.tracks] }, [v1]); expect(scrolled).not.toHaveBeenCalled();
    await show({ ...timeline, tracks: timeline.tracks.map(track => track.id === 'video-2' ? { ...track, muted: true } : track) }, [v1]); expect(scrolled).not.toHaveBeenCalled();
});
