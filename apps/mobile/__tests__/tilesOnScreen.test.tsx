import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { tilesOnScreen } from '../src/lib/tilesOnScreen';

void [RN.View, RN.ScrollView, RN.FlatList, RN.VirtualizedList];
// React Native's own list, two tiles to a row, rows 100 high in a view 240 high.
const ROW = 100, VIEW = 240;
const tiles = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}` }));
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('a tile counts as half on screen from half of its height, and as showing from its first sliver until it is gone', async () => {
    const half = jest.fn(), any = jest.fn();
    const pairs = tilesOnScreen((tile: { id: string }) => tile.id, half, any);
    await act(async () => root.render(<RN.FlatList data={tiles} numColumns={2} keyExtractor={(tile) => tile.id} renderItem={() => null}
        getItemLayout={(_data, index) => ({ length: ROW, offset: ROW * index, index })} {...pairs} />));
    const list = root.container.queryAll((node) => typeof node.props.onContentSizeChange === 'function' || typeof node.props.onScroll === 'function')[0];
    const content = { width: 200, height: ROW * 5 }, view = { width: 200, height: VIEW };
    const scrollTo = (y: number) => act(async () => list.props.onScroll({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: content, layoutMeasurement: view, zoomScale: 1 }, timeStamp: y }));
    const last = (seen: jest.Mock) => [...seen.mock.lastCall![0]];
    const rows = (...numbers: number[]) => numbers.flatMap((row) => [`t${row * 2}`, `t${row * 2 + 1}`]);

    await act(async () => { list.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, ...view } } }); list.props.onContentSizeChange?.(content.width, content.height); });
    await scrollTo(0);
    expect(last(half)).toEqual(rows(0, 1)); expect(last(any)).toEqual(rows(0, 1, 2));
    await scrollTo(10);
    expect(last(half)).toEqual(rows(0, 1, 2)); expect(last(any)).toEqual(rows(0, 1, 2));
    await scrollTo(60);
    expect(last(half)).toEqual(rows(1, 2)); expect(last(any)).toEqual(rows(0, 1, 2));
    await scrollTo(100);
    expect(last(any)).toEqual(rows(1, 2, 3));
});
