/** Long enough for the plans to load on a slow phone; past it the page is left as it stands. */
export const HOLD_MS = 10_000;

const INPUTS = ['wheel', 'touchmove', 'keydown', 'pointerdown'];

/** History entries whose visitor has already moved on from the section: a Back or Forward returns them to their own place. */
const taken = new Set();

function isReturning(win) {
  const key = win.navigation?.currentEntry?.key;
  if (key && taken.has(key)) return true;
  // A reload or a Back from another site starts with an empty set, so the document's own arrival says it.
  const type = win.performance?.getEntriesByType?.('navigation')[0]?.type;
  if (type !== 'reload' && type !== 'back_forward') return false;
  // Without the Navigation API a later press looks the same: it keeps the router's own jump.
  return !key || win.navigation.activation?.entry?.key === key;
}

/**
 * Lands an arrival on the section its address names and keeps it there while
 * content above it loads, until the visitor scrolls, presses or types.
 * Only from the very top, or within a screen of the section, which is where the
 * router leaves a pressed link while the page is still settling. A Back, a
 * Forward or a reload is left where the browser put it.
 * @param {Window} win
 * @returns {() => void} lets go of the page
 */
export function holdSection(win) {
  const doc = win.document;
  let id = '';
  try { id = decodeURIComponent(win.location.hash.slice(1)); } catch { return () => {}; }
  const section = id ? doc.getElementById(id) : null;
  if (!section || isReturning(win)) return () => {};

  const landing = Number.parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop) || 0;
  const distance = () => Math.abs(section.getBoundingClientRect().top - landing);
  // 'instant', not the page's smooth scroll: a glide would chase a page that is still growing.
  const land = () => { if (distance() >= 2) section.scrollIntoView({ block: 'start', behavior: 'instant' }); };

  if (win.scrollY > 0 && distance() >= win.innerHeight) return () => {};
  land();
  if (typeof win.ResizeObserver !== 'function') return () => {};

  const observer = new win.ResizeObserver(land);
  const release = () => {
    observer.disconnect();
    win.clearTimeout(timer);
    for (const input of INPUTS) win.removeEventListener(input, takeOver);
  };
  const takeOver = () => {
    const key = win.navigation?.currentEntry?.key;
    if (key) taken.add(key);
    release();
  };
  const timer = win.setTimeout(takeOver, HOLD_MS);
  for (const input of INPUTS) win.addEventListener(input, takeOver, { passive: true });
  observer.observe(doc.body);
  return release;
}
