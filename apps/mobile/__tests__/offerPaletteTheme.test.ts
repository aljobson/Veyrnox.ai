import { OFFER } from '../src/components/paywall/offerPalette';
import { accentPairs, colors, tokensForScheme, DEFAULT_APPEARANCE } from '../src/theme';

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

test('the paywall uses the app theme colours, not a palette of its own', () => {
    expect(OFFER).toMatchObject({
        canvas: colors.background, card: colors.surface, selected: colors.accentSoft, fg: colors.text, secondary: colors.body,
        accent: colors.accent, ink: colors.accentInk, outline: colors.borderStrong, disabledFill: colors.border,
    });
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
