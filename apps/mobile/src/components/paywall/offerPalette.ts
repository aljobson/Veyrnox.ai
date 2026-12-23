import { colors } from '../../theme';

// The paywall follows the app's own theme: light or dark, with the chosen accent. Text and outline contrast for every
// accent is checked in __tests__/offerPaletteTheme.test.ts.
export const OFFER = {
    canvas: colors.background,
    card: colors.surface,
    selected: colors.accentSoft,
    fg: colors.text,
    secondary: colors.body,
    accent: colors.accent,
    ink: colors.accentInk,
    outline: colors.borderStrong,
    disabledFill: colors.border,
    radius: 18,
    inset: 16,
    gap: 12,
    border: 2,
    cta: 52,
    target: 48,
} as const;
