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

// Account reads share one bucket per account: 120 a minute (migration 0117). Every page QA runner
// signs in as the same staging test account and sweeps at the same time, so each signed-in browser
// keeps to its shard's share of 100, leaving room for the session setup. Prefixes may over-match
// (that only slows the sweep); tests/pageQaAccountReads.test.mjs fails if a limited route is missed.
const ACCOUNT_READ_SHARE = 100;
export const ACCOUNT_READ_PREFIXES = [
  '/api/v1/account', '/api/v1/admin/cinema/', '/api/v1/appeals', '/api/v1/balance', '/api/v1/chat/', '/api/v1/checkin',
  '/api/v1/cinema/', '/api/v1/creators/', '/api/v1/developer/', '/api/v1/editor/ai-edit', '/api/v1/editor/speech-analyses',
  '/api/v1/help', '/api/v1/ledger', '/api/v1/mcp', '/api/v1/music/blocks', '/api/v1/music/comments', '/api/v1/music/explore/',
  '/api/v1/music/reference-links', '/api/v1/music/sources', '/api/v1/referrals', '/api/v1/reports', '/api/v1/social-cinema/',
  '/api/v1/social/', '/api/v1/subscriptions', '/api/v1/wins',
];

export const isAccountRead = (pathname) => ACCOUNT_READ_PREFIXES.some((prefix) => pathname === prefix
  || pathname.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`));

export function accountReadLimitPerBrowser(shard = process.env.QA_SHARD || '') {
  const count = Number(/^\d+\/(\d+)$/.exec(shard)?.[1] || 1);
  return Math.max(1, Math.floor(ACCOUNT_READ_SHARE / count));
}
