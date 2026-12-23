import { offerColors } from '../src/components/paywall/offerPalette';
import { themedStyles } from '../src/components/ui';
import { accentPairs, tokensForScheme, DEFAULT_APPEARANCE } from '../src/theme';

declare const require: (id: string) => any;
declare const __dirname: string;

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const over = (top: string, base: string, opacity: number) => '#' + rgb(top).map((v, i) => Math.round(v * opacity + rgb(base)[i]! * (1 - opacity)).toString(16).padStart(2, '0')).join('');
const luminance = (hex: string) => {
    const [r, g, b] = rgb(hex).map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
};

test('an open paywall takes a new theme or accent at once', () => {
    const sheet = themedStyles(p => ({ cta: { backgroundColor: offerColors(p).accent }, page: { backgroundColor: offerColors(p).canvas } }));
    const mint = sheet({ ...DEFAULT_APPEARANCE, accent: 'mint' }, 'dark'), iris = sheet({ ...DEFAULT_APPEARANCE, accent: 'iris' }, 'dark');
    expect(mint.cta.backgroundColor).toBe(accentPairs.mint.dark[0]);
    expect(iris.cta.backgroundColor).toBe(accentPairs.iris.dark[0]);
    expect(sheet({ ...DEFAULT_APPEARANCE, theme: 'oled' }, 'dark').page.backgroundColor).toBe('#000000');
});

test.each(['HardPaywallGate.tsx', 'OnboardingOffer.tsx', 'paywall/OfferButton.tsx', 'paywall/OfferSummary.tsx', 'paywall/PaidPlanCards.tsx', 'paywall/SixPillarGuide.tsx'])('%s reads its colours when it renders, not when it loads', file => {
    const source: string = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'components', file), 'utf8');
    expect(source).toContain('useThemedStyles(sheets)');
    expect(source).not.toContain('StyleSheet.create');
});

test.each(['light', 'dark'] as const)('paywall text and outlines stay readable in the %s theme for every accent', scheme => {
    for (const accent of Object.keys(accentPairs) as (keyof typeof accentPairs)[]) {
        const p = tokensForScheme(scheme, { ...DEFAULT_APPEARANCE, accent });
        const selected = over(p.accent, p.bg, scheme === 'dark' ? 0.14 : 0.1);
        for (const fill of [p.bg, p.bgElevated1, selected])
            for (const ink of [p.textPrimary, p.textSecondary, p.accent]) expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.onAccent, p.accent)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.textSecondary, p.borderSubtle)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.borderStrong, p.bg)).toBeGreaterThanOrEqual(3);
    }
});
