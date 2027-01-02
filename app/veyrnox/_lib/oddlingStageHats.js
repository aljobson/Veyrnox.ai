// How hair and ears meet a hat in the live Oddling preview (oddlingStage.js). Pure maths, in the units of the hair's or the head's own picture.
const FAR = 3000; // past the edge of every picture
const TUCKED = 10; // how far hair goes up under the edge of a hat
/** The heights at which each hairstyle says how wide it is (`sides`, written by scripts/oddling-stage/hair.mjs). */
export const HAIR_ROWS = Array.from({ length: 16 }, (_, i) => -140 + i * 30);
const PRESSED = { look: 40, slope: 1.6, least: 70, most: 200, past: 3 }; // a hat presses hair in, and below it the hair swells out again to its own width: how far below the hat that is read, how far down it takes for each unit that it swells, and how far past its own edge the cut ends
const TURNS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]; // the points of that curve

/** Where the ears that stand on top of a creature's head join it, left and right, each [x, y of its upper end, x, y of its lower end]. They are behind a hat with a brim, which goes round the head below them. */
export const STANDING_EARS = {
  cat: [[20, -280, -212, -42], [-34, -280, 206, -42]], moth: [[-62, -362, -193, -35], [62, -362, 215, -33]], rodent: [[-10, -230, -185, -12], [11, -230, 188, -8]],
};

/** A creature's own hair, in its head picture: the line over its ear from the outside in, which ends where that hair is widest. */
const OWN_HAIR = { elf: [[FAR, -130], [465, -118], [400, -98], [330, -78], [290, -60], [248, -38]] };

/** How far from the middle hair goes at some height on one side. */
function widthAt(widths, y) {
  const i = Math.min(widths.length - 1, Math.max(0, (y - HAIR_ROWS[0]) / (HAIR_ROWS[1] - HAIR_ROWS[0]))), k = Math.min(widths.length - 2, Math.floor(i));
  return widths[k] + (widths[k + 1] - widths[k]) * (i - k);
}
/** How far from the middle hair may be at some height: anywhere above `floor`, the line where it ends, and no further than that line below it. */
function reachAt(floor, y) {
  const next = floor.findIndex((point) => point[1] > y), [[x0, y0], [x1, y1]] = [floor.at(next < 0 ? -1 : next - 1), floor.at(next)];
  return next === 0 ? FAR : next < 0 ? x0 : x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
}
/** Hair under a hat: nothing above the line it comes out of (`tuck`), and beside that line it swells out to its own width, at `low` or higher. `hat` and `fit` put the two pictures on the head; the result is in the units of the hair. */
export function underHat(tuck, hat, { sides, low = -FAR }, fit, floor) {
  const line = tuck.map(([px, py]) => [(px * hat.x) / fit.x, (py * hat.y + hat.down - TUCKED - fit.down) / fit.y]);
  const side = ([px, py], to) => {
    const widths = sides[to < 0 ? 0 : 1], from = to * px, swell = (widthAt(widths, py + PRESSED.look) - from) * PRESSED.slope, down = Math.max(low - py, Math.min(PRESSED.most, Math.max(PRESSED.least, swell))), end = py + down;
    let out = from; // it never comes in again: below its widest place the hair ends by itself
    const curve = TURNS.map((t) => { const y = py + down * t; out = Math.max(out, from + (widthAt(widths, y) - from) * Math.sin((t * Math.PI) / 2) + PRESSED.past * t * t); return [to * Math.min(out, reachAt(floor, y)), y]; });
    return [...curve, [to * reachAt(floor, end), end], ...floor.filter(([, y]) => y > end).map(([x, y]) => [to * x, y])];
  };
  return { top: Math.min(...line.map(([, y]) => y)), clip: [...side(line[0], -1).reverse(), ...line, ...side(line.at(-1), 1)] };
}
/** The upper outline of a creature's head under a hat, from left to right: its own hair comes out of the hat and swells out as far as its ear. Nothing for a creature without hair, or where the hat comes down past that. */
export function ownHairUnder(creature, tuck, hat) {
  const over = OWN_HAIR[creature], ends = [tuck[0], tuck.at(-1)].map(([px, py]) => [Math.abs(px) * hat.x - TUCKED, py * hat.y + hat.down - TUCKED]);
  if (!over || ends[0][1] > over.at(-1)[1]) return undefined;
  const [wide, low] = over.at(-1), [left, right] = ends.map(([x, y]) => [...over, ...TURNS.map((t) => [x + (wide - x) * Math.sin((t * Math.PI) / 2), y + (low - y) * t]).reverse(), [x, -FAR]]);
  return [...left.map(([x, y]) => [-x, y]), ...right.reverse()];
}
