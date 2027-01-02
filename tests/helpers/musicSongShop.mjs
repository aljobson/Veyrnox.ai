// A pretend server for the paid song windows. Like the real one it sells a price once, answers a repeated key with the first
// order, and refuses a used price under another key. A test lines up what happens to the next orders with `then`.
export const PRICE = 16;
export const SONG = { id: '11111111-1111-4111-8111-111111111111', version_id: '22222222-2222-4222-8222-222222222222', title: 'Night Train' };
export const OTHER = { id: '33333333-3333-4333-8333-333333333333', version_id: '44444444-4444-4444-8444-444444444444', title: 'Morning Sun' };

export const failure = (code, status) => Object.assign(new Error(code), { code, status });
export const replyLost = (order) => { order(); throw failure('network_error'); };
export const neverArrives = () => { throw failure('network_error'); };
export const refuse = (code, status) => () => { throw failure(code, status); };
export const acceptedBut = (code, status) => (order) => { order(); throw failure(code, status); };
export function held(step = (order) => order()) {
  let arrive;
  const arrived = new Promise((resolve) => { arrive = resolve; });
  return { step: async (order) => { await arrived; return step(order); }, arrive };
}

export function shop() {
  const quotes = new Map();
  const orders = new Map();
  const next = [];
  const state = { spent: 0, sent: [], statusFails: false, holding: null, priceFails: null, signedOut: false };
  const order = ({ quote_id: quote, idempotency_key: key }) => {
    const earlier = orders.get(key);
    if (earlier && earlier.quote !== quote) throw failure('idempotency_conflict', 409);
    if (earlier) return { ...earlier.answer, state: earlier.finished, idempotent: true };
    if (!quotes.has(quote)) throw failure('not_found', 404);
    if (quotes.get(quote).used) throw failure('quote_already_used', 409);
    quotes.get(quote).used = true;
    state.spent += PRICE;
    const id = crypto.randomUUID();
    const answer = { generation_id: id, request_id: id, job_id: id, state: 'queued', balance_after: 84, candidates: [{ ordinal: 1, label: 'A', job_id: id, state: 'queued' }] };
    orders.set(key, { quote, answer, finished: /^(stems|target-stem|track-add)/.test(key) ? 'ready' : 'succeeded' });
    return answer;
  };
  return Object.assign(state, {
    orders,
    then: (...steps) => next.push(...steps),
    holdPrice() { let release; state.holding = new Promise((resolve) => { release = resolve; }); return () => { state.holding = null; release(); }; },
    async fetch(path, init) {
      if (!init?.body) {
        if (path.startsWith('/music/songs?')) return { songs: [SONG, OTHER] };
        if (state.statusFails) throw failure('network_error');
        const id = path.split('/').pop();
        const { quote, finished } = [...orders.values()].find((made) => made.answer.request_id === id);
        const { instrument, mode } = quotes.get(quote).asked;
        return { id, instrument, mode, state: finished, candidates: [{ ordinal: 1, label: 'A', job_id: id, version_id: id, state: 'ready', audio_url: '/a' }] };
      }
      const body = JSON.parse(init.body);
      if (!body.idempotency_key) {
        await state.holding;
        if (state.priceFails) throw state.priceFails;
        const quote = { quote_id: crypto.randomUUID(), total_credits: PRICE, credits_per_candidate: 8, balance: 100, balance_after: 84, affordable: true, source_duration_seconds: 30, start_seconds: 1, end_seconds: 2, expires_at: new Date(Date.now() + 300_000).toISOString() };
        quotes.set(quote.quote_id, { used: false, asked: body });
        return quote;
      }
      if (state.signedOut) throw failure('no_token', 401);
      init.beforeSend?.();
      state.sent.push(body);
      const step = next.shift();
      return step ? step(() => order(body)) : order(body);
    },
  });
}
