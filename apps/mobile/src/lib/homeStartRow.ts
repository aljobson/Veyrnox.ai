import { ds } from '../theme';

const TILES = 3;
const TILE_WIDTH = 104, MAX_SCALED_WIDTH = 240;
// From iPad mini upright the tiles sit further apart.
const WIDE_FROM = 700;

/** Home's row of destinations: tile width and the gap between tiles. The tiles share the row. With larger text they keep growing and the row scrolls, so a title does not break inside a word. */
export function homeStartRow(windowWidth: number, fontScale: number): { tile: number; gap: number } {
    const gap = windowWidth < WIDE_FROM ? ds.space.sm : ds.space.lg;
    const share = Math.floor((windowWidth - 2 * ds.space.gutter - (TILES - 1) * gap) / TILES);
    const enlarged = fontScale > 1 ? Math.min(TILE_WIDTH * fontScale, MAX_SCALED_WIDTH) : 0;
    return { tile: Math.max(enlarged, share), gap };
}
