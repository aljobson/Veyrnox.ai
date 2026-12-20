import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { AuthIntro, INTRO_BURST_MS, INTRO_GIVE_UP_MS, INTRO_HOLD_MS, INTRO_MARK_MS, INTRO_NAME_MS, INTRO_WIPE_MS, claimAuthIntro, resetAuthIntroForTests } from '../src/components/AuthIntro';
import { ds } from '../src/theme';

jest.mock('expo-image', () => ({ Image: 'ExpoImage' }));

const ARRIVE_MS = INTRO_MARK_MS + INTRO_NAME_MS + INTRO_HOLD_MS;
let root: Root;
let onReveal: jest.Mock, onDone: jest.Mock;
let readerListener: ((on: boolean) => void) | undefined;
const setUp = (options: { reduced?: boolean; reader?: boolean } = {}) => {
    jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(!!options.reduced);
    jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(!!options.reader);
    jest.spyOn(RN.AccessibilityInfo, 'addEventListener').mockImplementation(((event: string, listener: (on: boolean) => void) => {
        if (event === 'screenReaderChanged') readerListener = listener;
        return { remove: jest.fn() };
    }) as any);
};
const show = async (ready: boolean) => { await act(async () => root.render(<AuthIntro ready={ready} onReveal={onReveal} onDone={onDone} />)); };
const wait = async (ms: number) => { await act(async () => { jest.advanceTimersByTime(ms); }); };

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    onReveal = jest.fn();
    onDone = jest.fn();
    readerListener = undefined;
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); jest.restoreAllMocks(); });

test('the intro is claimed once per launch', () => {
    resetAuthIntroForTests();
    expect(claimAuthIntro()).toBe(true);
    expect(claimAuthIntro()).toBe(false);
});

test('the cover holds while the screen underneath is not ready', async () => {
    setUp();
    await show(false);
    await wait(ARRIVE_MS + INTRO_WIPE_MS + 500);
    expect(onReveal).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
});

test('a screen that never becomes ready does not keep the cover up for ever', async () => {
    setUp();
    await show(false);
    await wait(INTRO_GIVE_UP_MS + 50);
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
});

test('a screen that becomes ready late still plays the whole exit', async () => {
    setUp();
    await show(false);
    await wait(INTRO_GIVE_UP_MS - 300);
    await show(true);
    // Past the moment a clock started at mount would cut in, and still inside the hold however fast the test clock plays.
    await wait(INTRO_HOLD_MS - 100);
    expect(onReveal).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    await wait(ARRIVE_MS + INTRO_WIPE_MS + 100);
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
});

test('a screen reader switched on while the cover is leaving ends it once', async () => {
    setUp();
    await show(true);
    await wait(ARRIVE_MS + 200);
    await act(async () => readerListener?.(true));
    await wait(INTRO_GIVE_UP_MS);
    expect(onDone).toHaveBeenCalledTimes(1);
});

test('the logo arrives, then the cover starts to leave, then it is gone', async () => {
    setUp();
    await show(true);
    // The hold alone is longer than this, however quickly the test clock plays the two arrivals.
    await wait(INTRO_HOLD_MS - 100);
    expect(onReveal).not.toHaveBeenCalled();
    await wait(ARRIVE_MS);
    expect(onReveal).toHaveBeenCalledTimes(1);
    await wait(INTRO_WIPE_MS + 100);
    expect(onDone).toHaveBeenCalledTimes(1);
    // What is underneath is told to start before the cover has gone.
    expect(onReveal.mock.invocationCallOrder[0]).toBeLessThan(onDone.mock.invocationCallOrder[0]);
});

test('under Reduce Motion the logo shows still and the cover fades quickly', async () => {
    setUp({ reduced: true });
    await show(true);
    await wait(ARRIVE_MS + 50);
    expect(onReveal).toHaveBeenCalledTimes(1);
    await wait(ds.motion.state + 100);
    expect(onDone).toHaveBeenCalledTimes(1);
});

test('a screen reader skips the intro at once', async () => {
    setUp({ reader: true });
    await show(true);
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
});

test('a screen reader switched on mid-intro ends it', async () => {
    setUp();
    await show(true);
    await wait(200);
    await act(async () => readerListener?.(true));
    expect(onDone).toHaveBeenCalledTimes(1);
});

test('the intro is hidden from a screen reader', async () => {
    setUp();
    await show(true);
    const cover = root.container.queryAll(n => n.props.importantForAccessibility === 'no-hide-descendants')[0];
    expect(cover.props.accessibilityElementsHidden).toBe(true);
});

const burstRuns = (timing: jest.SpyInstance) => timing.mock.calls.filter(([, config]) => config.easing === RN.Easing.linear && config.duration === INTRO_BURST_MS);

test('a burst of rings and sparkles plays with the logo, on the native driver', async () => {
    setUp();
    const timing = jest.spyOn(RN.Animated, 'timing');
    await show(true);
    expect(burstRuns(timing)).toEqual([[expect.anything(), expect.objectContaining({ toValue: 1, useNativeDriver: true })]]);
    const burst = root.container.queryAll(n => n.props.testID === 'auth-intro-burst')[0];
    expect(burst.props.pointerEvents).toBe('none');
});

test('under Reduce Motion there is no burst', async () => {
    setUp({ reduced: true });
    const start = jest.fn();
    const real = RN.Animated.timing;
    jest.spyOn(RN.Animated, 'timing').mockImplementation(((value: any, config: any) => (
        config.easing === RN.Easing.linear ? { start, stop: jest.fn() } : real(value, config)
    )) as any);
    await show(true);
    expect(start).not.toHaveBeenCalled();
});
