import { act } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { EditorTextOverlay } from '../src/components/editor/EditorTextOverlay';
import type { TextClip } from '../src/lib/nativeEditorModel';
import { evaluatedTransform, motionPreset } from '../../../app/veyrnox/_lib/editorAnimation.mjs';

void [Text, View];
const canvas = { width: 200, height: 100 };
const title = (change: object = {}) => ({ id: 't', text: 'Hello brave world', start: 30, len: 90, x: .5, y: .5, size: 10, trackId: 'text-0', ...change }) as TextClip;
let root: Root;
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
const show = (item: TextClip, frame: number) => act(async () => root.render(<EditorTextOverlay item={item} canvas={canvas} frame={frame} />));
const found = (id: string) => root.container.queryAll(n => n.props.testID === id);
const moved = () => Object.assign({}, ...(StyleSheet.flatten(found('editor-live-title')[0].props.style).transform as object[])) as { translateX: number; scale: number };
/** The line of the title, as [what can be read, what is still covered]. */
const line = () => {
    const row = root.container.queryAll(n => typeof n.props.onLayout === 'function' && n.props.numberOfLines === 1)[0];
    const covered = row.queryAll(n => StyleSheet.flatten(n.props.style)?.color === 'transparent' && n !== row)[0];
    return [row.children.filter(c => typeof c === 'string').join(''), covered ? covered.children.join('') : ''];
};

test('a motion path moves the title while it plays', async () => {
    const item = title(), moving = { ...item, keyframes: motionPreset(item as never, 'pan-right') } as TextClip;
    await show(moving, 30); const from = moved().translateX;
    await show(moving, 119); expect(moved().translateX).toBeGreaterThan(from);
    expect(moved().translateX).toBeCloseTo((evaluatedTransform(moving as never, 89).x - .5) * canvas.width);
});
test('In, Out and Loop change the title as they do in the export', async () => {
    const item = title({ animation: { in: 'fade', out: 'none', combo: 'pulse', duration: 30, period: 60, amount: .5 } });
    await show(item, 30); expect(StyleSheet.flatten(found('editor-live-title')[0].props.style).opacity).toBe(0);
    await show(item, 45); expect(moved().scale).toBeCloseTo(evaluatedTransform(item as never, 15).scale);
});
test('Typewriter uncovers letters without moving the rest of the line', async () => {
    const item = title({ animation: { in: 'letters', out: 'none', duration: 34 } });
    await show(item, 39); expect(line()).toEqual(['Hello', ' brave world']);
    await show(item, 70); expect(line()).toEqual(['Hello brave world', '']);
});
test('Word by word uncovers one whole word at a time', async () => {
    const item = title({ animation: { in: 'words', out: 'none', duration: 30 } });
    await show(item, 30); expect(line()).toEqual(['Hello', ' brave world']);
    await show(item, 45); expect(line()).toEqual(['Hello brave', ' world']);
});
test('a wipe uncovers the measured block of text, and keeps the same line mounted', async () => {
    const item = title({ animation: { in: 'wipe-left', out: 'none', duration: 30 } });
    await show(item, 45);
    const row = () => root.container.queryAll(n => typeof n.props.onLayout === 'function' && n.props.numberOfLines === 1)[0];
    await act(async () => row().props.onLayout({ nativeEvent: { layout: { width: 80 } } }));
    const half = StyleSheet.flatten(found('editor-live-title-cut')[0].props.style), before = row();
    expect(half.overflow).toBe('hidden'); expect(half.width as number).toBeGreaterThan(35); expect(half.width as number).toBeLessThan(60);
    await show(item, 100); expect(row()).toBe(before);
    expect(StyleSheet.flatten(found('editor-live-title-cut')[0].props.style).width as number).toBeGreaterThanOrEqual(80);
});
test('a still title is drawn exactly as before, with nothing around it', async () => {
    await show(title(), 45); expect(found('editor-live-title')).toHaveLength(0); expect(found('editor-live-title-cut')).toHaveLength(0);
});
