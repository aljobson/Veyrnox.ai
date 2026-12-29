import { StyleSheet } from 'react-native';
import { Text, type TextProps } from './Text';

const SMALLEST_SCALE = 0.5;

/** A short centred label, one text per line: a word too long for its space shrinks on its own instead of splitting,
 *  and cannot push the line below it out of sight. */
export function FittedLines({ label, style, ...props }: Omit<TextProps, 'children'> & { label: string }) {
    return <>{label.split('\n').map(line =>
        <Text key={line} {...props} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={SMALLEST_SCALE} style={[s.line, style]}>{line}</Text>)}</>;
}
const s = StyleSheet.create({ line: { alignSelf: 'stretch', textAlign: 'center' } });
