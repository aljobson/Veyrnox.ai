import { clampPull, shouldCloseDrawer } from '../src/lib/drawerSwipe';

test('a drag away from the closing edge does not move the open drawer', () => {
    expect(clampPull(-12)).toBe(0);
    expect(clampPull(50)).toBe(50);
});

test('a pull past about a third of the drawer width closes it', () => {
    expect(shouldCloseDrawer(120, 0, 300)).toBe(true);
    expect(shouldCloseDrawer(60, 0, 300)).toBe(false);
});

test('a quick flick toward the edge closes it even when the pull is short', () => {
    expect(shouldCloseDrawer(20, 1, 300)).toBe(true);
    expect(shouldCloseDrawer(20, -1, 300)).toBe(false);
    expect(shouldCloseDrawer(0, 1, 300)).toBe(false);
});
