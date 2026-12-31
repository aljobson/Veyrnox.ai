import { act } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot, type TestInstance } from 'test-renderer';
import { CaptionWords } from '../src/components/editor/CaptionWords';
import type { TextClip } from '../src/lib/nativeEditorModel';

const item = { id: 't1', text: 'Hello\nthere', start: 0, len: 120, x: .5, y: .5, size: 8, animation: { in: 'letters', out: 'none', duration: 20 } } as TextClip;
const colour = (node: TestInstance) => StyleSheet.flatten(node.props.style)?.color;
const text = (node: TestInstance, covered: boolean): string => node.children.map(child => typeof child === 'string' ? child
    : colour(child) === 'transparent' ? (covered ? text(child, true) : '') : text(child, covered)).join('');
async function draw(frame: number) {
    const root = createRoot({ textComponentTypes: ['Text'] });
    await act(async () => root.render(<CaptionWords item={item} frame={frame} canvas={{ width: 320, height: 180 }} />));
    const lines = root.container.queryAll(node => node.type === 'Text' && node.props.numberOfLines === 1);
    const drawn = { seen: lines.map(line => text(line, false)), laidOut: lines.map(line => text(line, true)), tops: lines.map(line => StyleSheet.flatten(line.parent!.props.style).top) };
    await act(async () => root.unmount());
    return drawn;
}
test('typing uncovers letters without moving a line', async () => {
    const early = await draw(2), late = await draw(13), whole = await draw(60);
    expect(early.seen).toEqual(['He', '']); expect(late.seen).toEqual(['Hello', 'th']); expect(whole.seen).toEqual(['Hello', 'there']);
    for (const drawn of [early, late]) { expect(drawn.laidOut).toEqual(whole.laidOut); expect(drawn.tops).toEqual(whole.tops); }
});
