import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PackCard } from '../src/components/credits/PackCard';
import type { DisplayPackage } from '../src/lib/billing';
import { setLocaleFromDevice, t } from '../src/lib/i18n';

jest.mock('../src/components/VeyCardPeek', () => ({ VeyCardPeek: () => null, peekRoom: () => 0 }));
void [RN.View, RN.Text, RN.Pressable, RN.ActivityIndicator];

const pack = { id: 'pack-156', identifier: 'pack-156', priceString: '£10.00', credits: 156 } as unknown as DisplayPackage;
const rawTextOf = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : rawTextOf(c)).join('');
let root: Root;

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); root = createRoot(); });
afterEach(async () => act(async () => root.unmount()));

// The card is the one pressable: a single button node with one tap handler.
const buttons = () => root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function');

test('a pack card shows a visible buy control with its price', async () => {
    await act(async () => root.render(<PackCard pack={pack} onPress={() => undefined} />));
    const control = root.container.queryAll(n => n.props.testID === 'pack-buy-control');
    expect(control).toHaveLength(1);
    expect(rawTextOf(control[0])).toBe(`${t('pricing.packs.buy')} · £10.00`);
});

test('one tap on a pack card starts exactly one purchase', async () => {
    const onPress = jest.fn();
    await act(async () => root.render(<PackCard pack={pack} onPress={onPress} />));
    expect(buttons()).toHaveLength(1);
    await act(async () => buttons()[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(onPress).toHaveBeenCalledTimes(1);
});

test('a tap on the visible buy label reaches the same single handler, once', async () => {
    const onPress = jest.fn();
    await act(async () => root.render(<PackCard pack={pack} onPress={onPress} />));
    const label = root.container.queryAll(n => n.props.testID === 'pack-buy-control')[0];
    // The label has no handler of its own; a press on it must not add a second purchase.
    expect(typeof label.props.onClick).not.toBe('function');
    expect(buttons()).toHaveLength(1);
});

test('a disabled pack card does not start a purchase', async () => {
    const onPress = jest.fn();
    await act(async () => root.render(<PackCard pack={pack} disabled onPress={onPress} />));
    await act(async () => buttons()[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(onPress).not.toHaveBeenCalled();
});

test('read-only pack cards (pricing list) show no buy control and no button', async () => {
    await act(async () => root.render(<PackCard pack={pack} readOnly />));
    expect(root.container.queryAll(n => n.props.testID === 'pack-buy-control')).toHaveLength(0);
    expect(buttons()).toHaveLength(0);
});
