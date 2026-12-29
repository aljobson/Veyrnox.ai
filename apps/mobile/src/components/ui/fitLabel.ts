import type { TextProps } from 'react-native';

const SMALLEST_SCALE = 0.5;

/** Keeps a short label on the lines it was written with: a word too long for its space shrinks instead of splitting. */
export function fitLabel(label: string): Pick<TextProps, 'numberOfLines' | 'adjustsFontSizeToFit' | 'minimumFontScale'> {
    return { numberOfLines: label.split('\n').length, adjustsFontSizeToFit: true, minimumFontScale: SMALLEST_SCALE };
}
