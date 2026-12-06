// Supabase Auth refills token refreshes at 30 a minute per address with a burst of about 30
// (staging run 47662171993: each runner was refused after ~100 refreshes in ~2.5 minutes).
// Each page QA runner sweeps with two signed-in browsers in turn, so each keeps to 20 a minute:
// below the refill rate on its own, and within one minute's allowance when the two overlap.
export const REFRESH_WINDOW_MS = 60_000;
export const REFRESH_LIMIT_PER_BROWSER = 20;

export function createRefreshPacer({ limit = REFRESH_LIMIT_PER_BROWSER, windowMs = REFRESH_WINDOW_MS,
  now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const times = [];
  const recent = () => {
    while (times.length && times[0] <= now() - windowMs) times.shift();
    return times.length;
  };
  return {
    record() { times.push(now()); },
    async waitForRoom() {
      while (recent() >= limit) await sleep(times[0] + windowMs - now());
    },
  };
}
