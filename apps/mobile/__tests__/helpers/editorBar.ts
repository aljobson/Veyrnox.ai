import { StyleSheet } from 'react-native';
import type { Root } from 'test-renderer';
import { studioColors } from '../../src/theme';

/** How the bar under the Editor's header says a message: a problem is red and an alert, a note is neither. */
export function barSays(root: Root, message: string) {
    const line = root.container.queryAll(node => node.children.includes(message))[0];
    if (!line) return undefined;
    const alert = line.props.accessibilityRole === 'alert', { color } = StyleSheet.flatten(line.props.style) as { color?: unknown };
    if (alert && color === studioColors.danger) return 'problem';
    return !alert && color === studioColors.text ? 'note' : { alert, color };
}
