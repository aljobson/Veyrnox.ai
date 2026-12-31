import { act } from 'react';
import { StyleSheet } from 'react-native';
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
const covered = (node: TestInstance) => StyleSheet.flatten(node.props.style)?.color === 'transparent';
/** The words a person sees: covered text keeps its place but is clear. */
const words = (node: TestInstance): string => node.children.map(child => typeof child === 'string' ? child : covered(child) ? '' : words(child)).join('');
const everything = (node: TestInstance): string => node.children.map(child => typeof child === 'string' ? child : everything(child)).join('');
const sliders = () => root.container.queryAll(node => node.props.accessibilityRole === 'adjustable').map(node => node.props.accessibilityLabel);
const edited = (result: ReturnType<typeof motionLookEdit>) => { if (!('timeline' in result)) throw new Error('refused'); return result.timeline; };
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
    const seen = new Set<string>(), whole = new Set<string>();
    for (let step = 0; step < 12; step++) { seen.add(words(byId('motion-text-words'))); whole.add(everything(byId('motion-text-words'))); await act(async () => { jest.advanceTimersByTime(70); }); }
    expect(seen.has('Hello')).toBe(true); expect([...seen].some(text => text.startsWith('Hello big'))).toBe(true);
    expect(whole.size).toBe(1);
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
test('every title gets the length that was set on this one', async () => {
    const tl = webSequenceV3(), first = tl.text[0], both: Timeline = { ...tl, seq: tl.seq + 1, text: [first, { ...first, id: `t${tl.seq + 1}`, start: first.start + first.len }] };
    const tuned = edited(motionLookEdit(both, [title], 'in', 'in-pop', { duration: 40 })); await show(tuned, title); await press('In'); await press(first.caption ? 'Apply to every caption' : 'Apply to every title');
    const [group, id, targets, timing] = actions.motionLook.mock.calls[0] as unknown as Parameters<typeof motionLookEdit> extends [unknown, unknown, ...unknown[]] ? [string, string, Selection[], { duration: number }] : never;
    expect(timing.duration).toBe(40);
    expect(edited(motionLookEdit(tuned, targets, group, id, timing)).text.map(item => item.animation?.duration)).toEqual([40, 40]);
});
test('a move across the whole clip offers strength but no period', async () => {
    await show(edited(motionLookEdit(webSequenceV3(), [video], 'loop', 'loop-glide-left')), video); await press('Loop'); expect(sliders()).toEqual(['Strength']);
    await show(edited(motionLookEdit(webSequenceV3(), [video], 'loop', 'loop-pulse')), video); expect(sliders()).toHaveLength(2);
});
test('a motion cut off by a split can be started again, and one that fits the clip cannot', async () => {
    const restart = 'Restart animation at this clip\'s start', tl = edited(motionLookEdit(webSequenceV3(), [video], 'out', 'out-fade')), clip = tl.video[0];
    const cut = (offset: number, span: number): Timeline => ({ ...tl, video: [{ ...clip, animation: { ...clip.animation!, offset, span } }, ...tl.video.slice(1)] });
    await show(cut(0, clip.len * 2), video); await press('Out'); expect(labelled(restart)).toHaveLength(1);
    await show(cut(20, clip.len + 20), video); expect(labelled(restart)).toHaveLength(0);
});
test('a wipe card uncovers from the same side in every language', async () => {
    await show(webSequenceV3(), title); const stage = byId('motion-in-wipe-left').parent!;
    expect(StyleSheet.flatten(stage.props.style).direction).toBe('ltr');
});
