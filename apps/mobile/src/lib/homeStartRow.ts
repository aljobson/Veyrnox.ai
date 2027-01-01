import { BODY_MAX_FONT_SCALE } from './a11y';
import { ds } from '../theme';

const TILES = 3;
const TILE_WIDTH = 104, MAX_SCALED_WIDTH = 240;
// From iPad mini upright the tiles sit further apart.
const WIDE_FROM = 700;
// The average letter of the longest titles in the tile's text style (footnote, semibold): "Herramientas" and "инструменты".
const LETTER = 7.3, CYRILLIC_LETTER = 8.1;

const wordWidth = (word: string): number => word.length * (/[а-яё]/i.test(word) ? CYRILLIC_LETTER : LETTER);
// Japanese and Chinese break between any two characters, so their titles never need the room.
const widestWord = (titles: readonly string[]): number =>
    Math.max(0, ...titles.flatMap((title) => title.split(/[\s-]+/)).filter((word) => !/[\u3040-\u30ff\u4e00-\u9fff]/.test(word)).map(wordWidth));

/**
 * Home's row of destinations: tile width and the gap between tiles. The tiles share the row. When a word of a title is wider than
 * its share (a long language on a small phone, or larger text) the tiles grow and the row scrolls, so a title does not break inside a word.
 */
export function homeStartRow(windowWidth: number, fontScale: number, titles: readonly string[] = [], textScale = 1): { tile: number; gap: number } {
    const gap = windowWidth < WIDE_FROM ? ds.space.sm : ds.space.lg;
    const share = Math.floor((windowWidth - 2 * ds.space.gutter - (TILES - 1) * gap) / TILES);
    const enlarged = fontScale > 1 ? Math.min(TILE_WIDTH * fontScale, MAX_SCALED_WIDTH) : 0;
    // The title is drawn at both sizes: the one set in the app and the system one, up to its cap.
    const drawnScale = textScale * Math.min(Math.max(fontScale, 1), BODY_MAX_FONT_SCALE);
    const wordRoom = Math.ceil(widestWord(titles) * drawnScale) + 2 * ds.space.xs;
    return { tile: Math.max(enlarged, share, wordRoom), gap };
}
