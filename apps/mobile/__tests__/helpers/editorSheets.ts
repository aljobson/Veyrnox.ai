import { StyleSheet } from 'react-native';
import { t } from '../../src/lib/i18n';

type Node = { type: unknown; props: Record<string, any>; parent: Node | null; children: (Node | string)[]; queryAll(match: (node: any) => boolean): any[] };
type Rgba = readonly [number, number, number, number];

const insideScroll = (node: Node): boolean => { for (let at = node.parent; at; at = at.parent) if (/ScrollView/.test(String(at.type))) return true; return false; };
/** The Close buttons of an open sheet: the X that stays on screen, and the ones that scroll with the content. */
export function closeButtons(container: unknown, label = t('editorServerExport.close')) {
    const all = (container as Node).queryAll(node => node.props.accessibilityLabel === label && typeof node.props.onClick === 'function') as Node[];
    return { fixed: all.filter(node => !insideScroll(node)), scrolling: all.filter(insideScroll) };
}
export const tapHeight = (node: unknown) => { const style = StyleSheet.flatten((node as Node).props.style) as any; return { width: style.width ?? style.minWidth, height: style.height ?? style.minHeight }; };

function rgba(value: any, scheme: 'light' | 'dark'): Rgba {
    if (value && typeof value === 'object') return rgba((value.dynamic ?? value)[scheme], scheme);
    if (value === 'transparent' || value === undefined) return [0, 0, 0, 0];
    const numbers = /^rgba?\(([^)]+)\)$/.exec(value);
    if (numbers) { const [r, g, b, a = 1] = numbers[1].split(',').map(Number); return [r, g, b, a]; }
    if (!/^#[0-9a-f]{3,8}$/i.test(value)) throw new Error(`Colour not understood: ${JSON.stringify(value)}`);
    const hex = value.length < 6 ? [...value.slice(1)].map(digit => digit + digit).join('') : value.slice(1);
    return [0, 2, 4, 6].map(at => at < hex.length ? parseInt(hex.slice(at, at + 2), 16) / (at === 6 ? 255 : 1) : 1) as unknown as Rgba;
}
const over = ([r, g, b, a]: Rgba, [r2, g2, b2]: Rgba): Rgba => [r * a + r2 * (1 - a), g * a + g2 * (1 - a), b * a + b2 * (1 - a), 1];
const light = ([r, g, b]: Rgba) => [r, g, b].map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
const ratio = (a: Rgba, b: Rgba) => (Math.max(light(a), light(b)) + .05) / (Math.min(light(a), light(b)) + .05);

/** Every piece of text on screen, typed text and hints in fields too, with its contrast against what is painted behind it. Switched-off controls are left out. */
export function textContrast(container: unknown, scheme: 'light' | 'dark') {
    const found: { text: string; ratio: number; chosen: boolean }[] = [];
    const visit = (node: Node | string, ink: Rgba, paper: Rgba, chosen: boolean) => {
        if (typeof node === 'string') { if (node.trim()) found.push({ text: node, ratio: ratio(over(ink, paper), paper), chosen }); return; }
        const style = (StyleSheet.flatten(typeof node.props.style === 'function' ? node.props.style({ pressed: false }) : node.props.style) ?? {}) as any, state = node.props.accessibilityState ?? {};
        if (state.disabled || node.props.accessibilityElementsHidden || node.props.accessible === false && node.props['aria-hidden']) return;
        const nextPaper = style.backgroundColor === undefined ? paper : over(rgba(style.backgroundColor, scheme), paper);
        const nextInk = style.color === undefined ? ink : rgba(style.color, scheme);
        if (/TextInput/.test(String(node.type))) {
            const typed = node.props.value ?? node.props.text ?? node.props.defaultValue, hint = node.props.placeholder;
            if (typed) found.push({ text: typed, ratio: ratio(over(nextInk, nextPaper), nextPaper), chosen });
            else if (hint) found.push({ text: hint, ratio: ratio(over(node.props.placeholderTextColor === undefined ? nextInk : rgba(node.props.placeholderTextColor, scheme), nextPaper), nextPaper), chosen });
        }
        for (const child of node.children) visit(child, nextInk, nextPaper, chosen || state.selected === true || state.checked === true);
    };
    // What iOS paints by itself: black words on white paper on a light phone, the other way round on a dark one.
    const ink: Rgba = scheme === 'light' ? [0, 0, 0, 1] : [255, 255, 255, 1], paper: Rgba = scheme === 'light' ? [255, 255, 255, 1] : [0, 0, 0, 1];
    for (const child of (container as Node).children) visit(child, ink, paper, false);
    return found;
}
