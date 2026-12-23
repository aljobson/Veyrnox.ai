// A win that is not a creation: a purchase, a published post. ReadyCelebration shows it with Vey and confetti.
export const WIN_EVENT = 'veyrnox:win';
let wins = 0;
/** `title` is already in the person's language. */
export function celebrateWin(title) {
  if (typeof window === 'undefined' || !title) return;
  window.dispatchEvent(new CustomEvent(WIN_EVENT, { detail: { job_id: `win:${Date.now()}:${++wins}`, title } }));
}
