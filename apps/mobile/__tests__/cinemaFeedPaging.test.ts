import { pageIndex } from '../src/lib/cinemaFeedPaging';

test('next and previous move one title and stop at the first and last', () => {
    expect(pageIndex(0, 1, 3)).toBe(1);
    expect(pageIndex(1, -1, 3)).toBe(0);
    expect(pageIndex(0, -1, 3)).toBe(0);
    expect(pageIndex(2, 1, 3)).toBe(2);
});

test('an empty feed stays on index zero', () => {
    expect(pageIndex(0, 1, 0)).toBe(0);
    expect(pageIndex(0, -1, 0)).toBe(0);
});
