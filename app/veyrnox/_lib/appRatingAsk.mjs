// When to ask for a rating: once after each Win, and only after everything about that Win has left the screen.
// The result card needs a moment to appear, so the first look is late; two quiet looks in a row mean nothing is open.
export const SETTLE_MS = 3000;
export const LOOK_MS = 700;
// Anything here on the screen means the person is still with the result, or with another question.
export const BUSY = '[data-ready-card], [data-auth-prompt], dialog[open], [role="dialog"], [aria-modal="true"]';

export function createRatingAsk({ owner, quiet, won, rated, show, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null, calm = 0, round = 0;
  const stop = () => { round++; clearTimer(timer); timer = null; calm = 0; };
  const look = (account, mine) => {
    timer = setTimer(async () => {
      if (mine !== round) return;
      if (owner() !== account) return stop();
      calm = quiet() ? calm + 1 : 0;
      if (calm < 2) return look(account, mine);
      const ask = await won(account) && !(await rated(account));
      // Something may have opened, or the account changed, while the answers were on their way.
      if (mine !== round || owner() !== account) return undefined;
      if (!ask) return stop();
      if (!quiet()) { calm = 0; return look(account, mine); }
      stop();
      return show(account);
    }, LOOK_MS);
  };
  return {
    win() {
      const account = owner();
      if (!account) return;
      stop();
      const mine = round;
      timer = setTimer(() => { if (mine === round) look(account, mine); }, SETTLE_MS);
    },
    stop,
  };
}
