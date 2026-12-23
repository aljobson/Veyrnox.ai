// The title index one step away from the current one, held inside the feed. An empty feed has nothing to move to.
export function pageIndex(current: number, step: 1 | -1, count: number): number {
    if (count <= 0) return 0;
    return Math.min(count - 1, Math.max(0, current + step));
}
