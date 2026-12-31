import { act } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { createRoot, type TestNode } from 'test-renderer';
import { platformFontFamily, editorTextOverlayStyles, editorTextPreviewStyle } from '../src/lib/editorTextPreview';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { TEXT_FONTS } from '../../../app/veyrnox/_lib/editorTextStyle.mjs';
import { TITLE_STYLES } from '../../../app/veyrnox/_lib/editorPresets.mjs';
import { webSequenceV3 } from './fixtures/webSequenceV3';
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));
jest.mock('../src/components/editor/EditorNativePreviewSurface', () => ({
    EditorNativePreviewSurface: (props: any) => require('react').createElement(require('react-native').View,
        { testID: 'mock-native-preview', enabled: props.enabled }),
}));
void [Text, View];
const fonts = [
    ['sans-serif', 'ui-sans-serif', 'sans-serif'], ['rounded', 'ui-rounded', 'sans-serif'], ['serif', 'ui-serif', 'serif'], ['monospace', 'ui-monospace', 'monospace'],
    ['Figtree', 'Figtree', 'sans-serif'], ['Montserrat', 'Montserrat', 'sans-serif'], ['Inter', 'Inter', 'sans-serif'], ['Nunito', 'Nunito', 'sans-serif'],
    ['Alan Sans', 'Alan Sans', 'sans-serif'], ['Quicksand', 'Quicksand', 'sans-serif'], ['Ubuntu', 'Ubuntu', 'sans-serif'],
    ['Merriweather', 'Merriweather', 'serif'], ['PT Serif', 'PT Serif', 'serif'], ['Bangers', 'Bangers', 'sans-serif'],
    ['Arial', 'Arial', 'sans-serif'], ['Helvetica', 'Helvetica', 'sans-serif'], ['Verdana', 'Verdana', 'sans-serif'],
    ['Georgia', 'Georgia', 'serif'], ['Times New Roman', 'Times New Roman', 'serif'], ['Courier New', 'Courier New', 'monospace'],
    ['Impact', 'Impact', 'sans-serif-condensed'],
];
test('font table covers every web font', () => expect(fonts.map(f => f[0])).toEqual(TEXT_FONTS));
test.each(fonts)('%s maps by platform', (font, ios, android) => {
    expect(platformFontFamily(font, 'ios')).toBe(ios); expect(platformFontFamily(font, 'android')).toBe(android);
});
test('a font without slanted letters stays upright and keeps its weight, as the export draws it', () => {
    for (const font of ['Alan Sans', 'rounded']) expect(editorTextPreviewStyle({ font, italic: true, weight: 'bold' }, 6, 'ios')).toMatchObject({ fontStyle: 'normal', fontWeight: '700' });
    expect(editorTextPreviewStyle({ font: 'Figtree', italic: true }, 6, 'ios').fontStyle).toBe('italic');
});
const customFamily = `VXFont_${'a'.repeat(64)}`;
test('a verified custom family is passed through on both native platforms', () => {
    expect(platformFontFamily(customFamily, 'ios')).toBe(customFamily); expect(platformFontFamily(customFamily, 'android')).toBe(customFamily);
    expect(editorTextPreviewStyle({ font: customFamily }, 6, 'ios', { customFontReady: true }).fontFamily).toBe(customFamily);
    expect(editorTextPreviewStyle({ font: customFamily }, 6, 'ios').fontFamily).toBeUndefined();
});
test.each(['missing', 'VXFont_short', `VXFont_${'A'.repeat(64)}`, `Other_${'a'.repeat(64)}`])('%s uses the system fallback', font => {
    expect(platformFontFamily(font, 'ios')).toBeUndefined(); expect(platformFontFamily(font, 'android')).toBeUndefined();
});
test('defaults override every legacy caption style', () => {
    expect(editorTextPreviewStyle(undefined, 6, 'ios')).toMatchObject({ color: '#ffffff', fontSize: 18, fontWeight: '700',
        textAlign: 'center', backgroundColor: 'transparent', textShadowColor: 'transparent', textShadowRadius: 0,
        textDecorationLine: 'none', fontStyle: 'normal', paddingHorizontal: 0 });
});
test.each(['Retro pop', 'Serif quote', 'Minimal subtitle', 'Neon heading'])('%s previews document units relative to 18pt', name => {
    const p = TITLE_STYLES.find(p => p.name === name)!, s = editorTextPreviewStyle(p.style, p.size, 'ios'), k = 18 / (7.2 * p.size);
    expect(s.color).toBe(p.style.color);
    if (name === 'Retro pop') expect(s).toMatchObject({ textShadowColor: 'rgba(50,214,197,1)', textShadowOffset: { width: 5 * k, height: 5 * k }, textShadowRadius: 0 });
    if (name === 'Serif quote') { expect(s.fontStyle).toBe('italic'); expect(s.lineHeight).toBeCloseTo(25.2); expect(s.textShadowColor).toBe('rgba(0,0,0,0.6)'); }
    if (name === 'Minimal subtitle') expect(s).toMatchObject({ backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 8 * k });
    if (name === 'Neon heading') expect(s).toMatchObject({ textShadowColor: 'rgba(50,214,197,1)', textShadowRadius: 12 * k });
});
test('underline and letter spacing are drawn', () => {
    expect(editorTextPreviewStyle({ underline: true, letterSpacing: 2 }, 5, 'ios')).toMatchObject({ textDecorationLine: 'underline', letterSpacing: 1 });
});
test('overlay geometry reflects canonical position and text size', () => {
    const small = editorTextOverlayStyles({ x: .1, y: .5, size: 6 }, 'ios');
    const large = editorTextOverlayStyles({ x: .9, y: .9, size: 12 }, 'ios');
    expect(small.wrapper).toMatchObject({ left: '-32%', top: '50%', width: '84%', marginTop: -9 });
    expect(large.wrapper).toMatchObject({ left: '48%', top: '90%', width: '84%', marginTop: -18 });
    expect(small.text.fontSize).toBe(18); expect(large.text.fontSize).toBe(36);
});
test('PlaybackPreview renders the active styled clip only inside its timeline range', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(), tl = webSequenceV3(), preset = TITLE_STYLES.find(p => p.name === 'Serif quote')!;
    tl.text[0] = { ...tl.text[0], style: preset.style, size: preset.size };
    const store = createFrameStore(10);
    try {
        await act(async () => root.render(<PlaybackPreview frameStore={store} timeline={tl} api={{ request: jest.fn() }} playing={false} localMediaUris={{}} fontReady={() => true} />));
        const host = root.container.queryAll(n => typeof n.props.onLayout === 'function')[0];
        await act(async () => host.props.onLayout({ nativeEvent: { layout: { width: 320, height: 300 } } }));
        const textContent = (node: TestNode): string => typeof node === 'string' ? node : node.children.map(textContent).join('');
        const caption = () => root.container.queryAll(n => textContent(n) === 'Hello world' && !!n.props.style,
            { matchDeepestOnly: true })[0];
        await act(async () => caption().props.onLayout({ nativeEvent: { layout: { width: 120 } } }));
        expect(StyleSheet.flatten(caption().props.style)).toMatchObject(editorTextOverlayStyles(tl.text[0], Platform.OS).text);
        await act(async () => store.set(1000)); expect(caption()).toBeUndefined();
    } finally { await act(async () => root.unmount()); }
});
test('PlaybackPreview applies a verified custom family to the text overlay', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(), tl = webSequenceV3(), store = createFrameStore(10);
    tl.text[0] = { ...tl.text[0], style: { ...tl.text[0].style, font: customFamily } };
    try {
        await act(async () => root.render(<PlaybackPreview frameStore={store} timeline={tl} api={{ request: jest.fn() }} playing={false} localMediaUris={{}} fontReady={() => true} />));
        const host = root.container.queryAll(n => typeof n.props.onLayout === 'function')[0];
        await act(async () => host.props.onLayout({ nativeEvent: { layout: { width: 320, height: 300 } } }));
        const textContent = (node: TestNode): string => typeof node === 'string' ? node : node.children.map(textContent).join('');
        const caption = root.container.queryAll(node => textContent(node) === 'Hello world' && !!node.props.style, { matchDeepestOnly: true })[0];
        await act(async () => caption.props.onLayout({ nativeEvent: { layout: { width: 120 } } }));
        expect(StyleSheet.flatten(caption.props.style).fontFamily).toBe(customFamily);
    } finally { await act(async () => root.unmount()); }
});
test('PlaybackPreview removes the compositor snapshot while live video is playing', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(), timeline = webSequenceV3(), store = createFrameStore(10);
    const render = (playing: boolean) => root.render(<PlaybackPreview frameStore={store} timeline={timeline}
        api={{ request: jest.fn() }} playing={playing} localMediaUris={{}} staticPreview
        nativeIdentity={{ account: 'account', project: 'project' }} />);
    try {
        await act(async () => render(false));
        expect(root.container.queryAll(node => node.props.testID === 'mock-native-preview')[0].props.enabled).toBe(true);
        await act(async () => render(true));
        expect(root.container.queryAll(node => node.props.testID === 'mock-native-preview')[0].props.enabled).toBe(false);
    } finally { await act(async () => root.unmount()); }
});
test('a title shadow grows with the canvas, as it does in the export', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(), tl = webSequenceV3(), height = 360;
    tl.text[0] = { ...tl.text[0], size: 20, style: { ...tl.text[0].style, strokeWidth: 0, shadowOpacity: 1, shadowX: 30, shadowY: 10, shadowBlur: 8 } };
    try {
        await act(async () => root.render(<PlaybackPreview frameStore={createFrameStore(10)} timeline={tl} api={{ request: jest.fn() }} playing={false} localMediaUris={{}} />));
        const host = root.container.queryAll(n => typeof n.props.onLayout === 'function')[0];
        await act(async () => host.props.onLayout({ nativeEvent: { layout: { width: 640, height } } }));
        const textContent = (node: TestNode): string => typeof node === 'string' ? node : node.children.map(textContent).join('');
        const title = root.container.queryAll(node => textContent(node) === 'Hello world' && !!node.props.style, { matchDeepestOnly: true })[0];
        const style = StyleSheet.flatten(title.props.style);
        // The export draws every shadow measure at the canvas height over 720.
        expect(style.textShadowOffset.width).toBeCloseTo(30 * height / 720);
        expect(style.textShadowOffset.height).toBeCloseTo(10 * height / 720);
        expect(style.textShadowRadius).toBeCloseTo(8 * height / 720);
    } finally { await act(async () => root.unmount()); }
});
