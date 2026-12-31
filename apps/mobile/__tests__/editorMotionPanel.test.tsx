import { act } from 'react';
import { createRoot, type TestInstance } from 'test-renderer';
import { AnimationPanel } from '../src/components/editor/tools/AnimationPanel';
import { motionGroups, motionLookName, motionLooks } from '../src/components/editor/tools/motionLooks';
import { motionLookEdit } from '../src/lib/editorTextEdit';
import type { Selection, Timeline } from '../src/lib/nativeEditorModel';
import { webSequenceV3 } from './fixtures/webSequenceV3';

let mockReduced: boolean | null = false;
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotionResolved: () => mockReduced, useReducedMotion: () => mockReduced !== false, lastKnownReducedMotion: () => mockReduced }));

let root: ReturnType<typeof createRoot>;
const title: Selection = { track: 'text', id: 't3' }, video: Selection = { track: 'video', id: 'v1' };
const actions = { motionLook: jest.fn(() => true), applyAnimation: jest.fn(() => true), resetAnimation: jest.fn(() => true) };
const labelled = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label && typeof node.props.onClick === 'function');
const byId = (id: string) => root.container.queryAll(node => node.props.testID === id)[0];
const words = (node: TestInstance): string => node.children.map(child => typeof child === 'string' ? child : words(child)).join('');
const press = async (label: string) => { expect(labelled(label).length).toBeGreaterThan(0); await act(async () => labelled(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); };
async function show(tl: Timeline, selection: Selection) {
    const selected = tl[selection.track as 'text' | 'video'].find(item => item.id === selection.id)!;
    await act(async () => root.render(<AnimationPanel timeline={tl} selection={selection} selected={selected} textActions={actions as never} />));
}
beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); mockReduced = false; root = createRoot({ textComponentTypes: ['Text'] }); });
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); jest.restoreAllMocks(); });

test('every look has its own name inside its group', () => {
    for (const group of motionGroups(true)) {
        const names = motionLooks[group].map(motionLookName);
        expect(names).not.toContain(null); expect(new Set(names).size).toBe(names.length);
    }
});
test('a title has six groups and a picture has no Words group', async () => {
    const tl = webSequenceV3();
    await show(tl, title); for (const name of ['In', 'Out', 'In and out', 'Loop', 'Camera', 'Words']) expect(labelled(name)).not.toHaveLength(0);
    await show(tl, video); expect(labelled('Words')).toHaveLength(0); expect(labelled('Camera')).not.toHaveLength(0);
});
test('one tap applies a look, and the chosen look is not applied twice', async () => {
    const tl = webSequenceV3(); await show(tl, title); await press('Words'); await press('Typewriter');
    expect(actions.motionLook).toHaveBeenCalledWith('text', 'text-letters');
    const next = motionLookEdit(tl, [title], 'text', 'text-letters'); if (!('timeline' in next)) throw new Error('refused');
    actions.motionLook.mockClear(); await show(next.timeline, title);
    expect(labelled('Typewriter')[0].props.accessibilityState).toMatchObject({ selected: true });
    await press('Typewriter'); expect(actions.motionLook).not.toHaveBeenCalled();
    await press('None'); expect(actions.motionLook).toHaveBeenCalledWith('text', 'none');
});
test('the cards move, uncover the title’s own words, and stop when the panel closes', async () => {
    const tl = webSequenceV3(); tl.text[0] = { ...tl.text[0], text: 'Hello big world of film' };
    await show(tl, title); await press('Words');
    const seen = new Set<string>();
    for (let step = 0; step < 12; step++) { seen.add(words(byId('motion-text-words'))); await act(async () => { jest.advanceTimersByTime(70); }); }
    expect(seen.has('Hello')).toBe(true); expect([...seen].some(text => text.startsWith('Hello big'))).toBe(true);
    const stop = jest.spyOn(global, 'clearInterval'); await act(async () => root.unmount()); expect(stop).toHaveBeenCalled();
    root = createRoot({ textComponentTypes: ['Text'] });
});
test('with reduced motion the cards hold still, settled and fully visible', async () => {
    mockReduced = true; await show(webSequenceV3(), title);
    await press('Words'); const shown = () => [words(byId('motion-text-words')), byId('motion-text-flicker').props.style.opacity];
    const before = shown(); expect(before[1]).toBe(1);
    await act(async () => { jest.advanceTimersByTime(1500); }); expect(shown()).toEqual(before);
});
test('one look goes to every title together, or to none when a track is locked', () => {
    const tl = webSequenceV3(), first = tl.text[0], both: Timeline = { ...tl, seq: tl.seq + 1, text: [first, { ...first, id: `t${tl.seq + 1}`, start: first.start + first.len }] };
    const targets = both.text.map(item => ({ track: 'text' as const, id: item.id })), done = motionLookEdit(both, targets, 'both', 'both-stomp');
    if (!('timeline' in done)) throw new Error('refused');
    expect(done.timeline.text.map(item => [item.animation?.in, item.animation?.out])).toEqual([['stomp', 'fade'], ['stomp', 'fade']]);
    const locked = { ...both, tracks: both.tracks.map(track => track.id === first.trackId ? { ...track, locked: true } : track) };
    expect(motionLookEdit(locked, targets, 'both', 'both-stomp')).toEqual({ refused: 'locked' });
    expect(motionLookEdit(both, [], 'both', 'both-stomp')).toEqual({ refused: 'select' });
});
test('strength changes only the loop that is running', async () => {
    const next = motionLookEdit(webSequenceV3(), [video], 'camera', 'loop-camera-in'); if (!('timeline' in next)) throw new Error('refused');
    await show(next.timeline, video); await press('Camera');
    const slider = root.container.queryAll(node => node.props.accessibilityRole === 'adjustable')[0];
    await act(async () => slider.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(actions.applyAnimation).toHaveBeenCalledWith('loop', 'camera-in', { period: 60, amount: .51 });
});
