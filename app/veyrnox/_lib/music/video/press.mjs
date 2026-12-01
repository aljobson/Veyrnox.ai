// The one paid press of a music video (ADR-0374, ADR-0381). One idempotency key belongs to one quote. It is saved before
// the request leaves (a press that cannot be saved is not sent) and forgotten only when the outcome is known. While it is
// unknown the press is looked up in the list by its key or repeated with the same key, never replaced.
const PRESS = 'veyrnox_music_video_press_v1:';
// What became of a press, so that a form still open elsewhere knows it was bought.
const OUTCOME = 'veyrnox_music_video_outcome_v1:';
const OUTCOME_KEPT_MS = 30 * 24 * 60 * 60_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._-]{8,128}$/;
// Answers given before the press rules ran: they say nothing about an earlier send of the same key.
const EDGE_CODES = new Set(['no_token', 'unauthenticated', 'account_changed', 'mfa_required', 'music_video_unavailable',
  'gateway_not_configured', 'rate_limited', 'limit_reached', 'user_not_provisioned']);
// Typed 503 refusals: nothing was bought. These are the words the API sends (lib/musicVideoApi.js).
const REFUSALS_503 = new Set(['music_video_paused', 'feature_paused', 'provider_admission_paused', 'supplier_capacity_unavailable', 'gateway_not_configured']);
// Refusals after which the same quote can never be bought.
const FINAL = new Set(['quote_expired', 'quote_used', 'idempotency_conflict', 'not_found']);
// A press saved by another tab, or by a page that was closed, may still be on its way for this long.
const STILL_SENDING_MS = 60_000;
const SEND_TIMEOUT_MS = 45_000;
// A request is made after its quote, and quotes live five minutes: both times are the server's.
const LOOKUP_MARGIN_MS = 60 * 60_000;
const removed = new Set();
// Bought presses whose outcome this browser would not save: known here, and their saved press stays for the next page.
const boughtHere = new Map();
const sending = new Set();
const listeners = new Set();
const announce = () => { for (const listener of listeners) listener(); };

/** Called when a press of this tab is saved, sent or settled. Storage events cover the other tabs. */
export function onPressChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const validPress = (p) => p && typeof p === 'object' && UUID.test(p.quoteId || '') && KEY.test(p.key || '') && Number.isFinite(p.at);
const lockName = (owner, quoteId) => `${owner}:${quoteId}`;

/** The presses of one account whose outcome is not known yet, one saved record each, and the outcomes of the others. */
export function createPressStore(storage, owner, now = Date.now) {
  const read = (name) => { try { return JSON.parse(storage.getItem(name) || 'null'); } catch { return null; } };
  const names = (prefix) => {
    try { return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((name) => name?.startsWith(`${prefix}${owner}:`)); } catch { return []; }
  };
  const write = (name, value) => {
    const text = JSON.stringify(value);
    try { storage.setItem(name, text); return storage.getItem(name) === text; } catch { return false; }
  };
  const drop = (name) => { try { storage.removeItem(name); } catch { /* the tombstone holds for this page */ } };
  const all = () => names(PRESS).map(read).filter((p) => validPress(p) && !removed.has(p.key) && !boughtHere.has(lockName(owner, p.quoteId))).sort((a, b) => a.at - b.at);
  const outcome = (quoteId) => (quoteId ? read(`${OUTCOME}${owner}:${quoteId}`) : null);
  return {
    owner, all, outcome,
    get: (quoteId) => all().find((p) => p.quoteId === quoteId) || null,
    /** False when the browser did not keep it. */
    put: (press) => { const kept = write(`${PRESS}${owner}:${press.quoteId}`, press); announce(); return kept; },
    start: (quote) => ({ quoteId: quote.quote_id, expires: quote.expires_at ?? null, key: `mvp-${crypto.randomUUID()}`, at: now(), state: 'sending' }),
    /** The press is known to be bought (`requestId`) or not. The key of a bought one is forgotten only once its outcome is saved. */
    settle: (press, requestId) => {
      for (const name of names(OUTCOME)) if (!(now() - read(name)?.at < OUTCOME_KEPT_MS)) drop(name);
      const kept = write(`${OUTCOME}${owner}:${press.quoteId}`, { quoteId: press.quoteId, requestId: requestId ?? null, at: now() });
      if (requestId && !kept) {
        boughtHere.set(lockName(owner, press.quoteId), requestId);
        announce();
        return false;
      }
      removed.add(press.key);
      drop(`${PRESS}${owner}:${press.quoteId}`);
      announce();
      return kept;
    },
    bought: (quoteId) => outcome(quoteId)?.requestId || boughtHere.get(lockName(owner, quoteId)) || null,
    /** Not lost: this tab is sending it now, or another page saved it moments ago. */
    isSending: (press) => sending.has(lockName(owner, press.quoteId))
      || (press.state === 'sending' && Math.abs(now() - press.at) < STILL_SENDING_MS),
    settlesIn: (press) => Math.max(0, press.at + STILL_SENDING_MS - now()),
  };
}

/** Is there a request with this key? Newest first; it stops at requests older than the press's quote. A failed read throws. */
export async function findPress(press, gateway) {
  const oldestPossible = Date.parse(press.expires) - LOOKUP_MARGIN_MS;
  let before = null;
  for (;;) {
    const body = await gateway(`/music/videos?limit=20${before ? `&before=${encodeURIComponent(before)}` : ''}`);
    if (!Array.isArray(body?.videos)) throw new Error('list_unreadable');
    const hit = body.videos.find((v) => v.idempotency_key === press.key);
    if (hit) return { known: true, requestId: hit.id };
    const oldest = Date.parse(body.videos.at(-1)?.created_at);
    if (!body.next_before || body.next_before === before || oldest < oldestPossible) return { known: false };
    before = body.next_before;
  }
}

const isUnknown = (error) => {
  if (!Number.isInteger(error?.status) || error.code === 'gateway_error' || [408, 425].includes(error.status)) return true;
  return error.status >= 500 && !(error.status === 503 && REFUSALS_503.has(error.code));
};

async function afterUnknown({ press, store, gateway, error }) {
  // A refusal that can pass says nothing about a send that may still be on its way: the key stays until the quote cannot be bought.
  if (EDGE_CODES.has(error.code) || !FINAL.has(error.code)) return { kind: 'unknown', error };
  let found;
  try { found = await findPress(press, gateway); } catch { return { kind: 'unknown', error }; }
  store.settle(press, found.requestId);
  return found.known ? { kind: 'accepted', requestId: found.requestId, quoteId: press.quoteId } : { kind: 'refused', error };
}

async function send({ press, earlier, store, gateway }) {
  let left = false;
  try {
    const answer = await gateway('/music/videos/submit', {
      method: 'POST', body: JSON.stringify({ quote_id: press.quoteId, idempotency_key: press.key }),
      beforeSend: () => { left = true; }, signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    left = true;
    if (!UUID.test(answer?.request_id || '')) throw new Error('submit_unreadable');
    store.settle(press, answer.request_id);
    return { kind: 'accepted', requestId: answer.request_id, quoteId: press.quoteId };
  } catch (error) {
    // Stopped before the request left this browser (signed out, another account): a first press was not sent at all.
    if (!left && !earlier && ['no_token', 'account_changed'].includes(error?.code)) {
      store.settle(press);
      return { kind: 'refused', error };
    }
    // The session ended or changed after the request was sent: the answer was discarded, not a refusal.
    if (isUnknown(error) || error.code === 'account_changed') {
      store.put({ ...press, state: 'unknown' });
      return { kind: 'unknown', error };
    }
    if (earlier) return afterUnknown({ press, store, gateway, error });
    store.settle(press);
    return { kind: 'refused', error };
  }
}

/**
 * Press a quote, or repeat a saved press (`saved`) whose outcome is unknown. A repeat never makes a new key: when the
 * saved press is gone it was settled elsewhere, so it is looked up and nothing is sent.
 * @returns {Promise<{kind: 'accepted', requestId: string, quoteId: string} | {kind: 'refused'|'unknown', error?: Error} | {kind: 'busy'|'gone'}>}
 */
export async function pressVideo({ quote, saved = null, store, gateway }) {
  const quoteId = saved ? saved.quoteId : quote.quote_id;
  const lock = lockName(store.owner, quoteId);
  if (sending.has(lock)) return { kind: 'busy' };
  sending.add(lock);
  try {
    const earlier = store.get(quoteId);
    if (saved && earlier?.key !== saved.key) {
      const requestId = store.bought(quoteId);
      if (requestId) return { kind: 'accepted', requestId, quoteId };
      const found = await resolvePress({ press: saved, store, gateway });
      return found.kind === 'missing' ? { kind: 'gone' } : found;
    }
    const bought = store.bought(quoteId);
    if (!earlier && bought) return { kind: 'accepted', requestId: bought, quoteId };
    // A press that is already saved was sent before and never answered, in this page or in one that was closed.
    const press = earlier || store.start(quote);
    if (!earlier && !store.put(press)) return { kind: 'refused', error: Object.assign(new Error('storage_blocked'), { code: 'storage_blocked', status: 0 }) };
    return await send({ press, earlier, store, gateway });
  } finally { sending.delete(lock); announce(); }
}

/** Look a saved press up without sending it again. 'missing': the list does not have it, so repeating it is the next step. */
export async function resolvePress({ press, store, gateway }) {
  try {
    const found = await findPress(press, gateway);
    if (!found.known) return { kind: 'missing' };
    store.settle(press, found.requestId);
    return { kind: 'accepted', requestId: found.requestId, quoteId: press.quoteId };
  } catch (error) { return { kind: 'unknown', error }; }
}

/** A gateway that never sends, or believes an answer, as anyone but this account. */
export function gatewayFor(account, gateway, current) {
  const changed = () => Object.assign(new Error('account changed'), { status: 409, code: 'account_changed' });
  return async (path, init = {}) => {
    const guard = () => { if (current() !== account) throw changed(); };
    guard();
    const { beforeSend, ...rest } = init;
    try {
      const answer = await gateway(path, { ...rest, beforeSend: () => { guard(); beforeSend?.(); } });
      guard();
      return answer;
    } catch (error) {
      // A missing session is the person's own: anything else said to another account says nothing here.
      if (current() && current() !== account) throw changed();
      throw error;
    }
  };
}
