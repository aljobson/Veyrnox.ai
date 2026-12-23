import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { CelebrationHost, Confetti, CELEBRATION_MS, CONFETTI_COUNT, BURST_END, BATCH_FALLBACK_MS } from '../src/components/CelebrationHost';
import { READY_MOTION_MS } from '../src/components/ReadyCard';
import { celebrateMoment, emitCelebration } from '../src/lib/veyMotion';
import { celebrationBusy } from '../src/lib/veyMotion';
import { celebrateOutput, resetCelebrations, settleMilestones } from '../src/lib/celebrate';
const mockSuccess = jest.fn();
let mockReduced = true;
let mockPath = '/';
// The host subscribes when its module loads, before this file's own consts exist, so the set lives on globalThis.
const mockCacheUsers: Set<() => void> = ((globalThis as { mockCacheUsers?: Set<() => void> }).mockCacheUsers ??= new Set());
jest.mock('../src/lib/haptics', () => ({ playSuccess: () => mockSuccess() }));
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => mockReduced, useReducedMotionResolved: () => mockReduced }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: (props: object) => require('react').createElement(require('react-native').View, { ...props, testID: 'vey' }) }));
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'a', subscribeCacheUser: (listener: () => void) => { const users: Set<() => void> = ((globalThis as { mockCacheUsers?: Set<() => void> }).mockCacheUsers ??= new Set()); users.add(listener); return () => users.delete(listener); } }));
void [RN.View, RN.Text, RN.Pressable, RN.Modal];
let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
    mockReduced = true;
    mockPath = '/';
    mockSuccess.mockClear();
    mockCacheUsers.clear();
    jest.useFakeTimers();
});
afterEach(async () => {
    await act(async () => root.unmount());
    jest.useRealTimers();
});
async function show() {
    await act(async () => root.render(<CelebrationHost />));
    const onShown = jest.fn(),
        onDone = jest.fn();
    await act(async () => {
        expect(emitCelebration({ kind: 'firstCreation', onShown, onDone })).toBe(true);
    });
    await act(async () => {
        root.container.queryAll((n) => typeof n.props.onShow === 'function')[0].props.onShow();
    });
    return { onShown, onDone };
}
test('reduced motion renders no confetti, acknowledges display and resolves dismissal', async () => {
    const event = await show();
    expect(root.container.queryAll((n) => n.props.testID === 'confetti-piece')).toHaveLength(0);
    expect(root.container.queryAll((n) => n.props.testID === 'vey')[0].props.mood).toBe('cheer');
    expect(event.onShown).toHaveBeenCalledTimes(1);
    expect(mockSuccess).toHaveBeenCalledTimes(1);
    await act(async () => {
        root.container.queryAll((n) => n.props.accessibilityLabel === 'Dismiss celebration')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 });
    });
    expect(event.onDone).toHaveBeenCalledTimes(1);
});
test.each([true, false])('routine success is visible, non-blocking and acknowledged once (reduced motion: %s)', async (reduced) => {
    mockReduced = reduced;
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility');
    announce.mockClear();
    const onShown = jest.fn(), onDone = jest.fn();
    try {
        await act(async () => root.render(<CelebrationHost />));
        await act(async () => { emitCelebration({ kind: 'success', ready: { jobId: 'routine', mime: 'image/png', credits: 9 }, onShown, onDone }); });
        expect(root.container.queryAll(n => n.children.includes('Ready')).length).toBeGreaterThan(0);
        expect(root.container.queryAll(n => n.props.pointerEvents === 'box-none').length).toBeGreaterThan(0);
        expect(root.container.queryAll(n => typeof n.props.onShow === 'function')).toHaveLength(0);
        // Before the card has a position there is nothing to burst from; once laid out, the burst fills the screen.
        expect(root.container.queryAll(n => n.props.testID === 'confetti-piece')).toHaveLength(0);
        const [card] = root.container.queryAll(n => n.props.pointerEvents === 'box-none' && typeof n.props.onLayout === 'function');
        await act(async () => card.props.onLayout({ nativeEvent: { layout: { x: 0, y: 600, width: 390, height: 150 } } }));
        const pieces = root.container.queryAll(n => n.props.testID === 'confetti-piece');
        expect(pieces).toHaveLength(reduced ? 0 : CONFETTI_COUNT);
        if (!reduced) {
            // The burst lives in a full-screen layer, not inside the card's own box, and starts at the mascot.
            const [layer] = root.container.queryAll(n => n.props.pointerEvents === 'none' && RN.StyleSheet.flatten(n.props.style)?.zIndex === 101);
            expect(RN.StyleSheet.flatten(layer.props.style)).toMatchObject({ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 });
            expect(RN.StyleSheet.flatten(pieces[0].props.style).top).toBe(644);
            expect(card.queryAll(n => n.props.testID === 'confetti-piece')).toHaveLength(0);
            // A later change in the card's height does not move a burst in flight.
            await act(async () => card.props.onLayout({ nativeEvent: { layout: { x: 0, y: 560, width: 390, height: 190 } } }));
            expect(RN.StyleSheet.flatten(root.container.queryAll(n => n.props.testID === 'confetti-piece')[0].props.style).top).toBe(644);
        }
        expect(onShown).toHaveBeenCalledTimes(1);
        expect(mockSuccess).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenCalledWith('Ready');
        await act(async () => root.render(<CelebrationHost />));
        await act(async () => jest.advanceTimersByTime(READY_MOTION_MS - 1));
        expect(onDone).not.toHaveBeenCalled();
        expect(mockSuccess).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTime(1));
        expect(onDone).not.toHaveBeenCalled();
        expect(root.container.queryAll(n => n.children.includes('Ready'))).toHaveLength(1);
        expect(root.container.queryAll(n => n.props.testID === 'confetti-piece')).toHaveLength(0);
        await act(async () => root.container.queryAll(n => n.props.accessibilityLabel === 'Close')[0].props.onClick());
        expect(onDone).toHaveBeenCalledTimes(1);
    } finally { announce.mockRestore(); }
});
test('a zero-credit result uses the existing free wording', async () => {
    await act(async () => root.render(<CelebrationHost />));
    await act(async () => { emitCelebration({ kind: 'success', ready: { jobId: 'free', mime: 'image/png', credits: 0 }, onShown: jest.fn(), onDone: jest.fn() }); });
    expect(root.container.queryAll(n => n.children.includes('Free'))).toHaveLength(1);
    expect(root.container.queryAll(n => n.children.includes('−0 credits'))).toHaveLength(0);
});
test('unrelated routine events serialize and advertise the waiting card', async () => {
    const first = { kind: 'success' as const, ready: { jobId: 'one', mime: 'image/png' }, onShown: jest.fn(), onDone: jest.fn() };
    const second = { kind: 'success' as const, ready: { jobId: 'two', mime: 'image/png' }, onShown: jest.fn(), onDone: jest.fn() };
    await act(async () => root.render(<CelebrationHost />));
    await act(async () => { emitCelebration(first); emitCelebration(second); });
    expect(first.onShown).toHaveBeenCalledTimes(1);
    expect(second.onShown).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.children.includes('+1 more ready'))).toHaveLength(1);
    await act(async () => root.container.queryAll(n => n.props.accessibilityLabel === 'Close')[0].props.onClick());
    expect(first.onDone).toHaveBeenCalledTimes(1);
    expect(second.onShown).toHaveBeenCalledTimes(1);
    expect(second.onDone).not.toHaveBeenCalled();
    expect(mockSuccess).toHaveBeenCalledTimes(2);
    await act(async () => root.container.queryAll(n => n.props.accessibilityLabel === 'Close')[0].props.onClick());
    expect(second.onDone).toHaveBeenCalledTimes(1);
});
test('a routine job through celebrateOutput shows one moment and plays one haptic across repeated settlements', async () => {
    resetCelebrations();
    settleMilestones({ creation: true, video: true });
    await act(async () => root.render(<CelebrationHost />));
    await act(async () => {
        celebrateOutput('routine-job', 'image/png', true);
        celebrateOutput('routine-job', 'image/png', true);
    });
    expect(root.container.queryAll(n => n.children.includes('Ready')).length).toBeGreaterThan(0);
    expect(mockSuccess).toHaveBeenCalledTimes(1);
    await act(async () => jest.advanceTimersByTime(2800));
    await act(async () => { celebrateOutput('routine-job', 'image/png', true); });
    expect(root.container.queryAll(n => n.children.includes('Ready'))).toHaveLength(1);
    expect(mockSuccess).toHaveBeenCalledTimes(1);
    await act(async () => root.container.queryAll(n => n.props.accessibilityLabel === 'Close')[0].props.onClick());
});
test('four routine batch jobs show one moment and one haptic, then dedupe across consumers', async () => {
    resetCelebrations(); settleMilestones({ creation: true, video: true });
    const ids = ['batch-1', 'batch-2', 'batch-3', 'batch-4'];
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility'); announce.mockClear();
    try {
        await act(async () => root.render(<CelebrationHost />));
        await act(async () => { ids.forEach((id, index) => celebrateOutput(id, 'image/png', true, undefined, { momentId: 'batch', count: 4, index })); });
        expect(root.container.queryAll(n => n.children.includes('4 results ready'))).toHaveLength(1);
        expect(mockSuccess).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenCalledTimes(1);
        await act(async () => jest.advanceTimersByTime(2800));
        await act(async () => { ids.forEach((id, index) => celebrateOutput(id, 'image/png', true, undefined, { momentId: 'batch', count: 4, index })); });
        expect(root.container.queryAll(n => n.children.includes('4 results ready'))).toHaveLength(1);
        expect(mockSuccess).toHaveBeenCalledTimes(1);
        await act(async () => root.container.queryAll(n => n.props.accessibilityLabel === 'Close')[0].props.onClick());
    } finally { announce.mockRestore(); }
});
test('a partially submitted batch presents its successful members after the bounded fallback', async () => {
    const only = { kind: 'success' as const, ready: { jobId: 'only', mime: 'image/png', momentId: 'partial', count: 3, index: 0 }, onShown: jest.fn(), onDone: jest.fn() };
    await act(async () => root.render(<CelebrationHost />));
    await act(async () => { emitCelebration(only); });
    expect(root.container.queryAll(n => n.children.includes('Ready'))).toHaveLength(0);
    await act(async () => jest.advanceTimersByTime(BATCH_FALLBACK_MS));
    expect(root.container.queryAll(n => n.children.includes('Ready'))).toHaveLength(1);
    expect(only.onShown).toHaveBeenCalledTimes(1);
});
test('an account change resolves every held batch member and returns the celebration bus to idle', async () => {
    const held = { kind: 'success' as const, ready: { jobId: 'held', mime: 'image/png', momentId: 'pending', count: 2, index: 0 }, onShown: jest.fn(), onDone: jest.fn() };
    await act(async () => root.render(<CelebrationHost />));
    await act(async () => { emitCelebration(held); });
    expect(celebrationBusy()).toBe(true);
    await act(async () => { mockCacheUsers.forEach(listener => listener()); });
    expect(held.onDone).toHaveBeenCalledTimes(1);
    expect(celebrationBusy()).toBe(false);
});
test.each([true, false])('a milestone takes precedence over the routine members of an explicit four-job batch (first: %s)', async milestoneFirst => {
    const milestone = { kind: 'firstVideo' as const, ready: { jobId: 'first', mime: 'video/mp4', momentId: 'batch', count: 4, index: 0 }, onShown: jest.fn(), onDone: jest.fn() };
    const routine = Array.from({ length: 3 }, (_, index) => ({ kind: 'success' as const, ready: { jobId: `routine-${index}`, mime: 'video/mp4', momentId: 'batch', count: 4, index: index + 1 }, onShown: jest.fn(), onDone: jest.fn() }));
    await act(async () => root.render(<CelebrationHost />));
    await act(async () => {
        (milestoneFirst ? [milestone, ...routine] : [...routine, milestone]).forEach(emitCelebration);
    });
    expect(root.container.queryAll(n => n.children.includes('Ready'))).toHaveLength(0);
    const modal = root.container.queryAll(n => typeof n.props.onShow === 'function');
    expect(modal).toHaveLength(1);
    await act(async () => modal[0].props.onShow());
    for (const event of [milestone, ...routine]) expect(event.onShown).toHaveBeenCalledTimes(1);
    expect(mockSuccess).toHaveBeenCalledTimes(1);
    await act(async () => jest.advanceTimersByTime(READY_MOTION_MS));
    for (const event of [milestone, ...routine]) expect(event.onDone).not.toHaveBeenCalled();
    await act(async () => root.container.queryAll(n => n.props.accessibilityLabel === 'Close')[0].props.onClick());
    for (const event of [milestone, ...routine]) expect(event.onDone).toHaveBeenCalledTimes(1);
    expect(mockSuccess).toHaveBeenCalledTimes(1);
});
test('full-screen first motion settles at 2.8 seconds while the card persists', async () => {
    mockReduced = false;
    const event = await show();
    expect(root.container.queryAll((n) => n.props.testID === 'confetti-piece')).toHaveLength(CONFETTI_COUNT);
    expect(root.container.queryAll((n) => n.props.testID === 'vey')[0].props.mood).toBe('clap');
    await act(async () => jest.advanceTimersByTime(READY_MOTION_MS - 1));
    expect(event.onDone).not.toHaveBeenCalled();
    expect(root.container.queryAll((n) => n.props.testID === 'vey')).toHaveLength(1);
    expect(root.container.queryAll((n) => n.props.testID === 'confetti-piece')).toHaveLength(CONFETTI_COUNT);
    await act(async () => jest.advanceTimersByTime(1));
    expect(event.onDone).not.toHaveBeenCalled();
    expect(root.container.queryAll((n) => n.props.testID === 'confetti-piece')).toHaveLength(0);
    expect(root.container.queryAll((n) => n.props.testID === 'vey')[0].props.still).toBe(true);
});
test('confetti explodes from the centre in every direction, then falls below the screen and fades only in the final 600ms', async () => {
    const timing = jest.spyOn(RN.Animated, 'timing');
    const interpolate = jest.spyOn(RN.Animated.Value.prototype, 'interpolate');
    try {
        await act(async () => root.render(<Confetti />));
        expect(timing).toHaveBeenCalledTimes(1);
        expect(timing.mock.calls[0][1]).toMatchObject({ duration: CELEBRATION_MS, useNativeDriver: true });
        const { width, height } = RN.Dimensions.get('window');
        const pieces = root.container.queryAll((n) => n.props.testID === 'confetti-piece').map((n) => RN.StyleSheet.flatten(n.props.style));
        expect(pieces).toHaveLength(CONFETTI_COUNT);
        // Every piece starts at the blast point, near the mascot.
        expect(pieces.every((s) => Math.abs(s.left + s.width / 2 - width / 2) < 1 && s.top === height * 0.42)).toBe(true);
        expect(new Set(pieces.map((s) => `${s.width}x${s.height}`)).size).toBeGreaterThan(5);
        const configs = interpolate.mock.calls.map(([config]) => config);
        const xs = configs.filter((c) => c.inputRange.length === 4 && c.outputRange.length === 4);
        const ys = configs.filter((c) => c.inputRange.length === 5);
        expect(xs).toHaveLength(CONFETTI_COUNT);
        expect(ys).toHaveLength(CONFETTI_COUNT);
        // The burst reaches out left and right, up and down, within the first BURST_END of the clock.
        const bursts = xs.map((c, i) => [Number(c.outputRange[2]), Number(ys[i].outputRange[2])]);
        expect(bursts.some(([x]) => x < -width / 4) && bursts.some(([x]) => x > width / 4)).toBe(true);
        expect(bursts.some(([, y]) => y < -height / 8) && bursts.some(([, y]) => y > height / 8)).toBe(true);
        expect(xs.every((c) => Math.abs(c.inputRange[2] - c.inputRange[0] - BURST_END) < 1e-9 && c.extrapolate === 'clamp')).toBe(true);
        // Then everything falls past the bottom edge.
        expect(ys.every((c) => c.outputRange[4] === height * 1.2 && c.inputRange[4] === 1)).toBe(true);
        const fades = configs.filter((c) => c.outputRange.join(',') === '1,1,0');
        expect(fades).toHaveLength(CONFETTI_COUNT);
        expect(fades.every((c) => Math.abs(c.inputRange[1] * CELEBRATION_MS - (CELEBRATION_MS - 600)) < 1e-6)).toBe(true);
        const animation = timing.mock.results[0].value;
        const stop = jest.spyOn(animation, 'stop');
        await act(async () => root.render(<></>));
        expect(stop).toHaveBeenCalled();
    } finally {
        timing.mockRestore();
        interpolate.mockRestore();
    }
});
test('navigation and unmount resolve pending celebrations and clear their timers', async () => {
    const event = await show();
    mockPath = '/account';
    await act(async () => root.render(<CelebrationHost />));
    expect(event.onDone).toHaveBeenCalledTimes(1);
    await act(async () => jest.advanceTimersByTime(CELEBRATION_MS));
    expect(event.onDone).toHaveBeenCalledTimes(1);
});
test('the app layout mounts one host beside AI consent', () => {
    const fs = require('fs');
    const source = fs.readFileSync(require('path').join(__dirname, '../src/app/(app)/_layout.tsx'), 'utf8');
    expect(source.match(/<CelebrationHost api=\{api\}\s*\/>/g)).toHaveLength(1);
    expect(source).toMatch(/<AiConsentHost\s*\/>\s*<CelebrationHost api=\{api\}/);
});
declare const __dirname: string;

test('a win that is not a creation gets Vey, confetti and its own words, then closes by itself', async () => {
    mockReduced = false;
    await act(async () => root.render(<CelebrationHost />));
    await act(async () => { celebrateMoment('Claimed today'); });
    const card = () => root.container.queryAll(n => n.props.testID === 'moment-card');
    expect(card()).toHaveLength(1);
    const holder = root.container.queryAll(n => typeof n.props.onLayout === 'function' && n.queryAll(x => x.props.testID === 'moment-card').length > 0)[0];
    await act(async () => { holder.props.onLayout({ nativeEvent: { layout: { x: 0, y: 600, width: 390, height: 90 } } }); });
    expect(root.container.queryAll(n => n.props.testID === 'confetti-piece').length).toBe(CONFETTI_COUNT);
    expect(root.container.queryAll(n => n.props.testID === 'vey')[0].props.mood).toBe('clap');
    expect(root.container.queryAll(n => n.children.includes('Claimed today')).length).toBeGreaterThan(0);
    expect(mockSuccess).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(CELEBRATION_MS + 50); });
    expect(card()).toHaveLength(0);
    expect(celebrationBusy()).toBe(false);
});

test('the card rides above an open keyboard and returns to its place when it closes', async () => {
    const listeners = new Map<string, (event: { endCoordinates: { height: number } }) => void>();
    const spy = jest.spyOn(RN.Keyboard, 'addListener').mockImplementation(((name: string, run: never) => {
        listeners.set(name, run);
        return { remove: () => listeners.delete(name) };
    }) as never);
    await act(async () => root.render(<CelebrationHost />));
    await act(async () => { celebrateMoment('Credits added'); });
    const bottom = () => {
        const holder = root.container.queryAll((n) => n.props.pointerEvents === 'box-none')[0];
        return Number(RN.StyleSheet.flatten(holder.props.style).bottom);
    };
    const resting = bottom();
    await act(async () => { listeners.get('keyboardWillShow')?.({ endCoordinates: { height: 300 } }); });
    expect(bottom()).toBeGreaterThan(300);
    await act(async () => { listeners.get('keyboardWillHide')?.({ endCoordinates: { height: 0 } }); });
    expect(bottom()).toBe(resting);
    spy.mockRestore();
});
