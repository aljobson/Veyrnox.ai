import type { Tokens } from '../../theme';

// The paywall's fixed measures. Its colours are offerColors, read through themedStyles so a change of theme or accent
// reaches an open paywall.
export const OFFER = {
    radius: 18,
    inset: 16,
    gap: 12,
    border: 2,
    cta: 52,
    target: 48,
} as const;

/** The paywall's colour roles in the app's own theme. Contrast for every accent is checked in offerPaletteTheme.test.ts. */
export const offerColors = (p: Tokens) => ({
    canvas: p.bg,
    card: p.bgElevated1,
    selected: p.accentSubtle,
    fg: p.textPrimary,
    secondary: p.textSecondary,
    accent: p.accent,
    ink: p.onAccent,
    outline: p.borderStrong,
    disabledFill: p.borderSubtle,
});
