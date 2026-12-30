import { peekWidth } from '../src/lib/peekWidth';

test.each([320, 367, 385, 394, 422, 432, 924])('a row that does not fit a %d wide screen shows half of its next button', available => {
    const width = peekWidth(available, 80, 4, 40), shown = available / (width + 4);
    expect(width).toBeGreaterThanOrEqual(80); expect(shown % 1).toBeCloseTo(.5);
});
test('a row that fits keeps its normal width', () => {
    expect(peekWidth(432, 80, 4, 5)).toBe(80); expect(peekWidth(0, 80, 4, 12)).toBe(80);
});
