import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { AuthWaves, AuthWaveStatusBar, AuthWaveStrip, WAVE_ENTER_MS, WAVE_MORPH_MS } from '../src/components/AuthWaves';
import { WAVE_LAYERS } from '../src/lib/authWaves';
import { ds } from '../src/theme';

let mockFocused = true;
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocused }));
jest.mock('expo-status-bar', () => ({ StatusBar: 'ExpoStatusBar' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 54, right: 0, bottom: 21, left: 0 }) }));

let root: Root;
let timing: jest.SpyInstance;
const started = () => timing.mock.calls.map(([, config]) => config);
const show = async (shape: 'signIn' | 'signUp', start = true) => { await act(async () => root.render(<AuthWaves shape={shape} start={start} />)); };
const reduceMotion = (on: boolean) => jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(on);
const band = (): TestInstance => root.container.queryAll(n => n.props.importantForAccessibility === 'no-hide-descendants')[0];

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    timing = jest.spyOn(RN.Animated, 'timing').mockImplementation(() => ({ start: jest.fn(), stop: jest.fn() }) as any);
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('the waves are decoration: a screen reader skips them and touches pass through', async () => {
    reduceMotion(false);
    await show('signIn');
    expect(band().props.accessibilityElementsHidden).toBe(true);
    expect(band().props.pointerEvents).toBe('none');
});

test('one wave is drawn per layer, in its own colour', async () => {
    reduceMotion(false);
    await show('signIn');
    const waves = root.container.queryAll(n => (n.type as unknown) === 'SkPath');
    expect(waves).toHaveLength(WAVE_LAYERS.length);
    expect(new Set(waves.map(n => n.props.color)).size).toBe(WAVE_LAYERS.length);
});

test('the waves drop in once on arrival, on the native driver', async () => {
    reduceMotion(false);
    await show('signIn');
    expect(started()).toEqual([expect.objectContaining({ toValue: 1, duration: WAVE_ENTER_MS, useNativeDriver: true })]);
});

test('changing to sign-up slides the waves to the second shape, and back again', async () => {
    reduceMotion(false);
    await show('signIn');
    timing.mockClear();
    await show('signUp');
    expect(started()).toEqual([expect.objectContaining({ toValue: 1, duration: WAVE_MORPH_MS, useNativeDriver: true })]);
    timing.mockClear();
    await show('signIn');
    expect(started()).toEqual([expect.objectContaining({ toValue: 0, duration: WAVE_MORPH_MS })]);
});

test('a screen opened on sign-up starts on that shape without travelling', async () => {
    reduceMotion(false);
    await show('signUp');
    expect(started().filter(config => config.duration === WAVE_MORPH_MS)).toEqual([]);
});

test('under Reduce Motion the waves fade in and change shape without travel', async () => {
    reduceMotion(true);
    await show('signIn');
    expect(started()).toEqual([expect.objectContaining({ toValue: 1, duration: ds.motion.state })]);
    timing.mockClear();
    await show('signUp');
    expect(started()).toEqual([]);
});

// White words sit on the waves, so the back wave must be behind them from the first frame, before any entrance has run.
const layerStyle = (name: string) => RN.StyleSheet.flatten(root.container.queryAll(n => n.props.testID === `auth-wave-${name}`)[0].props.style);
const now = (value: unknown): number => (typeof value === 'number' ? value : (value as { __getValue(): number }).__getValue());
const dropOf = (name: string) => now(layerStyle(name).transform[1].translateY);

test('the back wave is in place before the entrance runs, and the waves in front drop in over it', async () => {
    reduceMotion(false);
    await show('signIn');
    expect(now(RN.StyleSheet.flatten(band().props.style).opacity ?? 1)).toBe(1);
    expect(dropOf('back')).toBe(0);
    expect(now(layerStyle('back').opacity ?? 1)).toBe(1);
    for (const layer of WAVE_LAYERS.slice(1)) expect(dropOf(layer.name)).toBeLessThan(0);
});

test('under Reduce Motion the back wave is there at once and only the waves in front fade in', async () => {
    reduceMotion(true);
    await show('signIn');
    expect(now(RN.StyleSheet.flatten(band().props.style).opacity ?? 1)).toBe(1);
    expect(now(layerStyle('back').opacity ?? 1)).toBe(1);
    for (const layer of WAVE_LAYERS.slice(1)) {
        expect(dropOf(layer.name)).toBe(0);
        expect(now(layerStyle(layer.name).opacity)).toBe(0);
    }
});

test('behind a splash the waves wait, then drop in when it starts to leave', async () => {
    reduceMotion(false);
    await show('signIn', false);
    expect(started()).toEqual([]);
    await show('signIn', true);
    expect(started()).toEqual([expect.objectContaining({ toValue: 1, duration: WAVE_ENTER_MS })]);
});

test('the band grows by as much as the screen asks for', async () => {
    reduceMotion(false);
    const drawn = () => RN.StyleSheet.flatten(band().props.style).height;
    await act(async () => root.render(<AuthWaves shape="signIn" height={300} />));
    const before = drawn();
    await act(async () => root.render(<AuthWaves shape="signIn" height={420} />));
    expect(drawn() - before).toBe(120);
});

test('the status strip is as tall as the safe area and lets touches through', async () => {
    await act(async () => root.render(<AuthWaveStrip />));
    const strip = root.container.queryAll(n => RN.StyleSheet.flatten(n.props.style)?.height === 54)[0];
    expect(strip.props.pointerEvents).toBe('none');
});

test('the clock is white only while the screen is in front, not under a screen opened on top of it', async () => {
    const bars = () => root.container.queryAll(n => (n.type as unknown) === 'ExpoStatusBar');
    mockFocused = true;
    await act(async () => root.render(<AuthWaveStatusBar />));
    expect(bars().map(n => n.props.style)).toEqual(['light']);
    mockFocused = false;
    await act(async () => root.render(<AuthWaveStatusBar />));
    expect(bars()).toEqual([]);
    mockFocused = true;
});
