import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { StorePrice } from '../src/components/paywall/PlanPrice';
import { ACTIVE_LOCALES, rawText, setLocaleFromDevice } from '../src/lib/i18n';

const PRICE = '$182.99';
let root: Root;
let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ width: 440, height: 956, scale: 3, fontScale: mockFontScale }) }));

type Node = { type: string; props: Record<string, unknown>; children: readonly (Node | string)[] };
const texts = () => root.container.queryAll(n => n.type === 'Text') as unknown as Node[];
const words = (node: Node): string => node.children.map(child => typeof child === 'string' ? child : words(child)).join('');
const render = (fontScale: number) => { mockFontScale = fontScale; return act(async () => root.render(<StorePrice price={PRICE} interval="year" />)); };

beforeEach(() => { (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); setLocaleFromDevice(['en']); });

// An iPhone gives a whole line the height of its first run, so a small first run cuts the top off the price.
test.each(ACTIVE_LOCALES)('the line starts with the big price, not with small text, in %s', async locale => {
    setLocaleFromDevice([locale]);
    await render(1);
    const [line] = texts();
    const first = line.children[0];
    expect(typeof first).toBe('string');
    expect(rawText(String(first))).toBe(PRICE);
});

test.each(ACTIVE_LOCALES)('at large text sizes every line has words on it in %s', async locale => {
    setLocaleFromDevice([locale]);
    await render(2);
    const lines = texts().map(node => rawText(words(node)).trim());
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(PRICE);
    expect(lines[1]).not.toBe('');
});
