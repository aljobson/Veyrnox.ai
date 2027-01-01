import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { createRowsOnScreen, useRowMoving, useRowNear, type RowsOnScreen } from '../src/lib/useRowsOnScreen';

const layout = (y: number, height: number) => ({ nativeEvent: { layout: { x: 0, y, width: 100, height } } }) as any;
const scrollTo = (rows: RowsOnScreen, y: number) => rows.scroll.onScroll({ nativeEvent: { contentOffset: { x: 0, y } } } as any);
function home(): RowsOnScreen {
    const rows = createRowsOnScreen();
    rows.setFocused(true); rows.setActive(true);
    rows.scroll.onLayout(layout(0, 800));
    rows.onRow('swap')(layout(200, 300));
    rows.onRow('grid')(layout(1000, 2000));
    rows.onRow('tile', 'grid')(layout(600, 250));
    return rows;
}

describe('rows on screen', () => {
    test('a row moves only while part of it is on screen', () => {
        const rows = home();
        expect(rows.isMoving('swap')).toBe(true);
        scrollTo(rows, 600);
        expect(rows.isMoving('swap')).toBe(false);
        scrollTo(rows, 400);
        expect(rows.isMoving('swap')).toBe(true);
    });
    test('a tile is measured from the grid that holds it, and follows the grid when content above it grows', () => {
        const rows = home();
        expect(rows.isMoving('tile')).toBe(false);
        scrollTo(rows, 1000);
        expect(rows.isMoving('tile')).toBe(true);
        rows.onRow('grid')(layout(3000, 2000));
        expect(rows.isMoving('tile')).toBe(false);
    });
    test('nothing moves behind another screen or in the background, but near rows stay near', () => {
        const rows = home();
        rows.setFocused(false);
        expect(rows.isMoving('swap')).toBe(false);
        expect(rows.isNear('swap', 1)).toBe(true);
        rows.setFocused(true); rows.setActive(false);
        expect(rows.isMoving('swap')).toBe(false);
        rows.setActive(true);
        expect(rows.isMoving('swap')).toBe(true);
    });
    test('near counts whole screens above and below, and a row not measured yet is not near', () => {
        const rows = home();
        expect(rows.isNear('tile', 1)).toBe(false);
        expect(rows.isNear('tile', 2)).toBe(true);
        expect(rows.isNear('unknown', 2)).toBe(false);
    });
});

describe('what redraws on a scroll', () => {
    let root: Root;
    beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
    afterEach(async () => { await act(async () => root.unmount()); });
    test('only the row that came on or went off screen', async () => {
        const rows = home(), drawn = { swap: 0, tile: 0 };
        function Row({ id }: { id: 'swap' | 'tile' }) { drawn[id]++; useRowMoving(rows, id); useRowNear(rows, id, 9); return null; }
        await act(async () => root.render(<><Row id="swap" /><Row id="tile" /></>));
        const before = { ...drawn };
        await act(async () => scrollTo(rows, 100));
        expect(drawn).toEqual(before);
        await act(async () => scrollTo(rows, 1000));
        expect(drawn).toEqual({ swap: before.swap + 1, tile: before.tile + 1 });
        await act(async () => scrollTo(rows, 1100));
        expect(drawn).toEqual({ swap: before.swap + 1, tile: before.tile + 1 });
    });
});
