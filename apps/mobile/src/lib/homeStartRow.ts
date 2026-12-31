import { ds } from '../theme';

const TILES = 5;
const TILE_WIDTH = 104, MAX_SCALED_WIDTH = 240;
// From iPad mini upright: all five tiles fit, so they share the row instead of bunching at its start.
const WIDE_FROM = 700;

/** Home's row of destinations: tile width and the gap between tiles. Tiles grow with the reader's text size, so a title never breaks inside a word. */
export function homeStartRow(windowWidth: number, fontScale: number): { tile: number; gap: number } {
    const tile = Math.min(TILE_WIDTH * Math.max(1, fontScale), MAX_SCALED_WIDTH);
    if (windowWidth < WIDE_FROM) return { tile, gap: ds.space.sm };
    const gap = ds.space.lg;
    const share = Math.floor((windowWidth - 2 * ds.space.gutter - (TILES - 1) * gap) / TILES);
    return { tile: Math.max(tile, share), gap };
}
