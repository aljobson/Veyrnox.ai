/** Long enough for the plans to load on a slow phone; past it the page is left as it stands. */
export const HOLD_MS = 10_000;

const INPUTS = ['wheel', 'touchmove', 'keydown', 'pointerdown'];

/**
 * Lands an arrival on the section its address names and keeps it there while
 * content above it loads, until the visitor scrolls, presses or types.
 * Only from the very top, or within a screen of the section, which is where the
 * router leaves a pressed link while the page is still settling: a Back that
 * restored another part of the page is left alone.
 * @param {Window} win
 * @returns {() => void} lets go of the page
 */
export function holdSection(win) {
  const doc = win.document;
  let id = '';
  try { id = decodeURIComponent(win.location.hash.slice(1)); } catch { return () => {}; }
  const section = id ? doc.getElementById(id) : null;
  if (!section) return () => {};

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
    for (const input of INPUTS) win.removeEventListener(input, release);
  };
  const timer = win.setTimeout(release, HOLD_MS);
  for (const input of INPUTS) win.addEventListener(input, release, { passive: true });
  observer.observe(doc.body);
  return release;
}
