import { edgeStep, revealOffset } from '../src/lib/editorRowsScroll';

describe('edgeStep: how far the rows scroll on one tick while a clip is held', () => {
    test('stays still in the middle, and faster the closer the finger is to the edge it moved towards', () => {
        expect(edgeStep(75, 150, 40)).toBe(0);
        const near = edgeStep(130, 150, 40), edge = edgeStep(150, 150, 40);
        expect(near).toBeGreaterThan(0); expect(edge).toBeGreaterThan(near);
        expect(edgeStep(20, 150, -40)).toBeLessThan(0); expect(edgeStep(0, 150, -40)).toBeLessThan(edgeStep(20, 150, -40));
    });
    test('never runs away when the finger is far outside the rows', () => {
        expect(edgeStep(900, 150, 800)).toBe(edgeStep(400, 150, 300)); expect(edgeStep(-900, 150, -800)).toBe(-edgeStep(900, 150, 800));
    });
    test('a clip picked up beside an edge does not scroll until it is moved towards that edge', () => {
        expect(edgeStep(145, 150, 0)).toBe(0); expect(edgeStep(145, 150, -10)).toBe(0); expect(edgeStep(5, 150, 10)).toBe(0);
    });
});

describe('revealOffset: where the rows scroll to so one row can be seen', () => {
    test('a row that can already be seen does not move the rows', () => { expect(revealOffset(40, 90, 0, 150)).toBeNull(); expect(revealOffset(150, 200, 100, 150)).toBeNull(); });
    test('a row below comes up by just enough, a row above comes down to its top', () => {
        expect(revealOffset(200, 288, 0, 150)).toBe(138); expect(revealOffset(32, 88, 100, 150)).toBe(32);
    });
    test('a row taller than the space shows its top', () => { expect(revealOffset(200, 400, 0, 150)).toBe(200); });
    test('nothing happens before the rows have been measured', () => { expect(revealOffset(200, 288, 0, 0)).toBeNull(); });
});
