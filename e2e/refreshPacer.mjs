// Supabase Auth refuses more than 150 token refreshes per 5 minutes from one address, and each
// page QA runner sweeps with two signed-in browsers in turn. Each browser keeps to its own share.
export const REFRESH_WINDOW_MS = 5 * 60_000;
export const REFRESH_LIMIT_PER_BROWSER = 70;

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
