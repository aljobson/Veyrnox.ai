import { fitCanvas } from '../src/components/editor/FittedCanvas';

const room = { width: 340, height: 227 };
test.each([['16:9', 16 / 9, 340, 191.25], ['1:1', 1, 227, 227], ['9:16', 9 / 16, 127.69, 227], ['21:9', 21 / 9, 340, 145.71]])(
    'a %s canvas is the largest one that fits, in its own shape', (_name, ratio, width, height) => {
        const fitted = fitCanvas(room, ratio);
        expect(fitted.width).toBeCloseTo(width, 1); expect(fitted.height).toBeCloseTo(height, 1);
    });
test('an upright canvas on a tall phone is narrowed, not stretched', () => {
    const fitted = fitCanvas({ width: 408, height: 671 }, 9 / 16);
    expect(fitted).toEqual({ width: 671 * 9 / 16, height: 671 });
});
