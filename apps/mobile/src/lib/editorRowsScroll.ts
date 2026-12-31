/** A held clip this close to the top or bottom of the visible rows scrolls them. */
const EDGE = 28;
const FASTEST = 6;

/**
 * How far the rows scroll on one tick. `y` is where the finger is in the visible rows, `moved` how far it has gone up or
 * down since it picked the clip up: a clip picked up beside an edge waits until it is moved towards that edge.
 */
export function edgeStep(y: number, height: number, moved: number): number {
    if (moved > 0) return Math.min(FASTEST, Math.ceil(Math.max(0, y - (height - EDGE)) / EDGE * FASTEST));
    if (moved < 0) return -Math.min(FASTEST, Math.ceil(Math.max(0, EDGE - y) / EDGE * FASTEST)) || 0;
    return 0;
}

/** Where to scroll so the row from `top` to `bottom` can be seen, or null when it already can. */
export function revealOffset(top: number, bottom: number, y: number, height: number): number | null {
    if (height <= 0 || top >= y && bottom <= y + height) return null;
    return top < y || bottom - top > height ? top : bottom - height;
}
