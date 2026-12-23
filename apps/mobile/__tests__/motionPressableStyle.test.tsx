import { act, type ReactElement } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { Checkbox } from '../src/components/ui/Checkbox';
import { Chip } from '../src/components/ui/Chip';
import { ListRow } from '../src/components/ui/ListRow';
import { MotionPressable } from '../src/components/ui/MotionPressable';
import { ds } from '../src/theme';

// The shared Reanimated mock hands Pressable straight back, so it hides what the real wrapper does
// to `style` (build 87: rows lost their direction, padding and background). These tests render
// through Reanimated's own installed wrapper. Only its native view lookup and the native side of
// its CSS transitions are replaced, because jest has no native view.
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/css/platform', () => ({
    CSSManager: class { update() {} unmountCleanup() {} },
}));
jest.mock('react-native-reanimated/src/platform-specific/findHostInstance', () => ({ findHostInstance: () => ({}) }));
jest.mock('react-native-reanimated/src/createAnimatedComponent/getViewInfo', () => ({ getViewInfo: () => ({ viewTag: 1 }) }));
jest.mock('react-native-reanimated/src/fabricUtils', () => ({ getShadowNodeWrapperFromRef: () => null }));
const mockStylesGiven: unknown[] = [];
jest.mock('react-native-reanimated', () => {
    const { createElement, forwardRef } = jest.requireActual('react');
    const real = jest.requireActual('react-native-reanimated/src/createAnimatedComponent');
    return {
        __esModule: true,
        cubicBezier: () => 'ease',
        default: {
            createAnimatedComponent: (component: unknown) => {
                const Wrapped = real.createAnimatedComponent(component);
                return forwardRef((props: { style?: unknown }, ref: unknown) => {
                    mockStylesGiven.push(props.style);
                    return createElement(Wrapped, { ...props, ref });
                });
            },
        },
    };
});
let mockReduced = false;
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => mockReduced, useReducedMotionResolved: () => mockReduced }));
jest.mock('../src/lib/haptics', () => ({ ...jest.requireActual('../src/lib/haptics'), playSelection: jest.fn() }));

let root: Root;
beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    mockReduced = false;
    mockStylesGiven.length = 0;
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });

const render = (node: ReactElement) => act(async () => root.render(node));
const host = () => {
    const found = root.container.queryAll((node) => node.props.testID === 'press');
    expect(found).toHaveLength(1);
    return found[0]!;
};
const drawn = () => RN.StyleSheet.flatten(host().props.style as RN.StyleProp<RN.ViewStyle>) ?? {};
const given = () => RN.StyleSheet.flatten(mockStylesGiven.at(-1) as RN.StyleProp<RN.ViewStyle>);
const touch = { persist() {}, nativeEvent: { pageX: 1, pageY: 1, touches: [], changedTouches: [] }, currentTarget: 1 };
const pressIn = () => act(async () => { (host().props.onResponderGrant as (event: unknown) => void)(touch); });

const noop = () => {};
const card = { backgroundColor: '#123456', borderRadius: 14, paddingHorizontal: 16 };

test('a menu row stays in one line with its padding and the card look of its caller', async () => {
    await render(<ListRow testID="press" title="Playlists" icon="audio" style={card} />);
    expect(drawn()).toMatchObject({ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingVertical: ds.space.sm, ...card });
    await render(<ListRow testID="press" title="Playlists" icon="audio" style={() => card} />);
    expect(drawn()).toMatchObject({ flexDirection: 'row', ...card });
});

test('a checkbox stays in one line and a chip keeps its touch size', async () => {
    await render(<Checkbox testID="press" checked={false} onChange={noop}>I agree</Checkbox>);
    expect(drawn()).toMatchObject({ flexDirection: 'row' });
    await render(<Chip testID="press" label="Rock" onPress={noop} />);
    expect(Number(drawn().minHeight)).toBeGreaterThanOrEqual(44);
});

test('the animated control is never given a style function', async () => {
    await render(<>
        <ListRow title="Account" />
        <Checkbox checked onChange={noop}>I agree</Checkbox>
        <Chip label="Rock" selected onPress={noop} style={() => card} />
        <MotionPressable style={() => card} />
        <MotionPressable style={card} />
        <MotionPressable />
    </>);
    expect(mockStylesGiven.length).toBeGreaterThanOrEqual(6);
    for (const style of mockStylesGiven) {
        expect(Array.isArray(style)).toBe(true);
        expect((style as unknown[]).flat(Infinity).some((part) => typeof part === 'function')).toBe(false);
    }
});

describe('press feedback', () => {
    const byState = ({ pressed }: { pressed: boolean }) => ({ borderWidth: pressed ? 2 : 1 });

    test('a pressed card fades, shrinks and tells its caller', async () => {
        await render(<MotionPressable testID="press" onPress={noop} style={byState} />);
        expect(drawn()).toMatchObject({ borderWidth: 1 });
        // The wrapper takes the transition out of the drawn style and runs it natively.
        expect(given()).toMatchObject({ transitionProperty: ['opacity', 'transform'] });
        expect(drawn()).not.toHaveProperty('opacity');
        await pressIn();
        expect(drawn()).toMatchObject({ borderWidth: 2, opacity: 0.82, transform: [{ scale: ds.motion.pressScale }] });
    });

    test('Reduce Motion fades without moving', async () => {
        mockReduced = true;
        await render(<MotionPressable testID="press" onPress={noop} style={byState} />);
        await pressIn();
        expect(drawn()).toMatchObject({ borderWidth: 2, opacity: 0.82 });
        expect(given()).toMatchObject({ transitionProperty: ['opacity'] });
        expect(drawn()).not.toHaveProperty('transform');
    });

    test('a disabled control does not react, also when it is disabled while held', async () => {
        await render(<MotionPressable testID="press" disabled onPress={noop} style={byState} />);
        expect(drawn()).toMatchObject({ borderWidth: 1 });
        await render(<MotionPressable key="held" testID="press" onPress={noop} style={byState} />);
        await pressIn();
        expect(drawn()).toMatchObject({ borderWidth: 2 });
        await render(<MotionPressable key="held" testID="press" disabled onPress={noop} style={byState} />);
        expect(drawn()).toMatchObject({ borderWidth: 1 });
        expect(drawn()).not.toHaveProperty('opacity');
    });
});
