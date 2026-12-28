import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PackCard } from '../src/components/credits/PackCard';
import type { DisplayPackage } from '../src/lib/billing';
import { setLocaleFromDevice, t } from '../src/lib/i18n';
import { AppearanceContext } from '../src/components/ui';
import { DEFAULT_APPEARANCE, tokensForScheme } from '../src/theme';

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

// The label is drawn on the card, so it has to be greyed here: nothing greys it for us as it would for a Button.
const buyColours = () => {
    const control = root.container.queryAll(n => n.props.testID === 'pack-buy-control')[0];
    const ink = control.queryAll(n => rawTextOf(n) === rawTextOf(control))[0];
    return { fill: RN.StyleSheet.flatten(control.props.style).backgroundColor, ink: RN.StyleSheet.flatten(ink.props.style).color };
};

const themed = (theme: 'light' | 'dark', disabled: boolean) => {
    const settings = { ...DEFAULT_APPEARANCE, theme };
    return { palette: tokensForScheme(theme, settings), card: <AppearanceContext.Provider value={settings}>
        <PackCard pack={pack} chosen disabled={disabled} onPress={() => undefined} />
    </AppearanceContext.Provider> };
};

test.each(['light', 'dark'] as const)('the buy control of a disabled pack card is grey in %s, and still says what it buys', async theme => {
    const { card, palette } = themed(theme, true);
    await act(async () => root.render(card));
    expect(buyColours()).toEqual({ fill: palette.surface, ink: palette.textTertiary });
    expect(rawTextOf(root.container.queryAll(n => n.props.testID === 'pack-buy-control')[0])).toContain('£10.00');
});

test('the buy control takes its colour back when the pack can be bought again', async () => {
    const { card, palette } = themed('dark', false);
    await act(async () => root.render(themed('dark', true).card));
    await act(async () => root.render(card));
    expect(buyColours()).toEqual({ fill: palette.accent, ink: palette.onAccent });
});

test('read-only pack cards (pricing list) show no buy control and no button', async () => {
    await act(async () => root.render(<PackCard pack={pack} readOnly />));
    expect(root.container.queryAll(n => n.props.testID === 'pack-buy-control')).toHaveLength(0);
    expect(buttons()).toHaveLength(0);
});

// Screen readers hear the accessible name, not the hidden visual label: a buy card must say it is a purchase.
const namesOf = () => root.container.queryAll(n => typeof n.props.accessibilityLabel === 'string').map(n => n.props.accessibilityLabel as string);

test('a buy card is named with the buy text, its credits and its price', async () => {
    await act(async () => root.render(<PackCard pack={pack} onPress={() => undefined} />));
    const name = buttons()[0].props.accessibilityLabel as string;
    expect(name.startsWith(`${t('pricing.packs.buy')}, `)).toBe(true);
    expect(name).toContain('156');
    expect(name).toContain('£10.00');
});

test('a radio pack card does not say buy in its name', async () => {
    await act(async () => root.render(<PackCard pack={pack} selectionMode="radio" selected onPress={() => undefined} />));
    expect(namesOf().some(name => name.includes(t('pricing.packs.buy')))).toBe(false);
    expect(namesOf().some(name => name.includes('£10.00'))).toBe(true);
});

test('a read-only pack card does not say buy in its name', async () => {
    await act(async () => root.render(<PackCard pack={pack} readOnly />));
    expect(namesOf().some(name => name.includes(t('pricing.packs.buy')))).toBe(false);
});
