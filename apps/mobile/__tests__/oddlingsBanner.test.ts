/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories are hoisted, so they cannot use imports. */
import { act, createElement } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { OddlingsBanner } from '../src/components/home/OddlingsBanner';
import { t } from '../src/lib/i18n';

let mockScheme: 'light' | 'dark' = 'dark';
jest.mock('../src/components/ui/AppearanceContext', () => {
    const look = require('../src/theme');
    return {
        ...jest.requireActual('../src/components/ui/AppearanceContext'),
        themedStyles: (fn: Function) => fn,
        useThemedStyles: (fn: Function) => fn(look.tokensForScheme(mockScheme), look.text, mockScheme),
        useAppearance: () => ({ scheme: mockScheme }),
    };
});
jest.mock('expo-image', () => ({ Image: 'ExpoImage' }));
jest.mock('expo-router', () => ({ Link: ({ children }: any) => children }));

declare const __dirname: string;
const fs = require('fs') as { readFileSync: (p: string, e: 'utf8') => string; existsSync: (p: string) => boolean };
const path = require('path') as { join: (...p: string[]) => string };
const app = (...p: string[]) => path.join(__dirname, '..', 'src', 'app', '(app)', ...p);

// The Oddlings banner on Explore (the plan's N4 leftover): one tap from the home to the Oddlings area.
describe('the Oddlings banner on Explore', () => {
    const explore = fs.readFileSync(app('(tabs)', 'index.tsx'), 'utf8');

    test('opens the Oddlings screen, and that screen exists', () => {
        expect(explore).toContain('href="/oddlings"');
        expect(fs.existsSync(app('oddlings', 'index.tsx'))).toBe(true);
    });

    test('reads as a button with a name and a hint, not a bare image', () => {
        expect(explore).toContain("t('explore.oddlings.title')");
        expect(explore).toContain("accessibilityHint={t('explore.oddlings.hint')}");
        expect(explore).toContain("accessibilityLabel={t('explore.oddlings.title')}");
    });
});

describe('the Oddlings picture on the banner', () => {
    let root: Root;
    const flat = (n: TestInstance): any => RN.StyleSheet.flatten(n.props.style) ?? {};
    const find = (test: (n: TestInstance) => boolean) => root.container.queryAll(test)[0];
    const lum = (channels: number[]) => channels.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const hex = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
    const overWhite = (rgba: string) => {
        const [r, g, b, a] = rgba.match(/[\d.]+/g)!.map(Number);
        return [r, g, b].map((v) => v * a + 255 * (1 - a));
    };

    beforeEach(() => {
        (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
        root = createRoot();
    });
    afterEach(async () => {
        await act(async () => root.unmount());
    });
    const show = async (scheme: typeof mockScheme) => {
        mockScheme = scheme;
        await act(async () => root.render(createElement(OddlingsBanner, { href: '/oddlings', accessibilityLabel: 'Oddlings', accessibilityHint: 'Opens', imageUrl: 'https://veyrnox.ai/x.webp', title: 'Title', body: 'Body', action: 'Go' })));
        const picture = find((n) => n.type === 'ExpoImage');
        const label = find((n) => n.type === 'Text' && n.children.includes(t('appearance.fictionalCast')));
        return { picture, label };
    };

    test.each(['light', 'dark'] as const)('nothing is drawn over the picture except its small label in %s', async (scheme) => {
        const { picture, label } = await show(scheme);
        const layers = picture.parent!.children.map((n) => (n === picture ? 'picture' : n === label.parent ? 'label' : 'cover'));
        expect(layers).toEqual(['picture', 'label']);
    });

    test.each(['light', 'dark'] as const)('the label stays readable on the brightest picture in %s', async (scheme) => {
        const { label } = await show(scheme);
        const text = lum(hex(flat(label).color)), pill = lum(overWhite(flat(label.parent!).backgroundColor));
        expect((text + 0.05) / (pill + 0.05)).toBeGreaterThanOrEqual(4.5);
    });
});
