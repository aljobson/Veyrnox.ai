// How much of a video a tile may load before anyone plays it (UAT 22 Dec I-9, review L-7).
// With a real poster image the tile already shows a picture, so it loads nothing until it is woken
// (hovered, focused or played). Without one, the first frame is the only picture, so the tile loads its
// metadata at once, as before: otherwise it stays a clapperboard until hover, and on touch for good.
export function hasPoster(poster) {
  return typeof poster === 'string' && poster.trim() !== '';
}

export function videoPreload({ poster, woken = false } = {}) {
  return hasPoster(poster) && !woken ? 'none' : 'metadata';
}
