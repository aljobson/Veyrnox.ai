import { MIN_TARGET } from './a11y';

// The step buttons float over the feed's right edge. The card keeps its text out of this strip.
export const PAGER_INSET = 8;
export const PAGER_STRIP = PAGER_INSET + MIN_TARGET + PAGER_INSET;

// The title index one step away from the current one, held inside the feed. An empty feed has nothing to move to.
export function pageIndex(current: number, step: 1 | -1, count: number): number {
    if (count <= 0) return 0;
    return Math.min(count - 1, Math.max(0, current + step));
}
