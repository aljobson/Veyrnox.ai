// The one paid press of a music video (ADR-0374, ADR-0381). One idempotency key belongs to one quote. It is saved
// before the request leaves, and forgotten only when the outcome is known. While it is unknown the press is looked up
// in the list by its key or repeated with the same key, never replaced.
const PREFIX = 'veyrnox_music_video_press_v1:';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._-]{8,128}$/;
// Answers given before the press rules ran: they say nothing about an earlier send of the same key.
const EDGE_CODES = new Set(['no_token', 'unauthenticated', 'account_changed', 'mfa_required', 'music_video_unavailable',
  'gateway_not_configured', 'rate_limited', 'limit_reached', 'user_not_provisioned']);
// Typed 503 refusals: nothing was bought.
const REFUSALS_503 = new Set(['music_video_paused', 'feature_paused', 'provider_admission_paused', 'provider_spend_limit', 'gateway_not_configured']);
// Refusals after which the same quote can never be bought.
const FINAL = new Set(['quote_expired', 'quote_used', 'idempotency_conflict', 'not_found']);
// A press saved by another tab, or by a page that was closed, may still be on its way for this long.
const STILL_SENDING_MS = 60_000;
const LOOKUP_MARGIN_MS = 24 * 60 * 60_000;
// Where the browser refuses storage, what it should hold lasts as long as the page.
const unsaved = new Map();
const removed = new Set();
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

/** The presses of one account whose outcome is not known yet. */
export function createPressStore(storage, owner, now = Date.now) {
  const name = `${PREFIX}${owner}`;
  const all = () => {
    let saved = [];
    try { const value = JSON.parse(storage.getItem(name) || '[]'); if (Array.isArray(value)) saved = value.filter(validPress); } catch { /* unreadable: nothing saved */ }
    const ids = new Set(saved.map((p) => p.quoteId));
    return [...saved, ...(unsaved.get(name) || []).filter((p) => !ids.has(p.quoteId))].filter((p) => !removed.has(p.key));
  };
  const write = (list) => {
    try { storage.setItem(name, JSON.stringify(list)); unsaved.delete(name); } catch { unsaved.set(name, list); }
    announce();
  };
  return {
    owner, all,
    remove: (press) => { removed.add(press.key); write(all()); },
    get: (quoteId) => all().find((p) => p.quoteId === quoteId) || null,
    put: (press) => write([...all().filter((p) => p.quoteId !== press.quoteId), press]),
    start: (quoteId) => ({ quoteId, key: `mvp-${crypto.randomUUID()}`, at: now(), state: 'sending' }),
    /** Not lost: this tab is sending it now, or another page saved it moments ago. */
    isSending: (press) => sending.has(lockName(owner, press.quoteId))
      || (press.state === 'sending' && Math.abs(now() - press.at) < STILL_SENDING_MS),
    settlesIn: (press) => Math.max(0, press.at + STILL_SENDING_MS - now()),
  };
}

/** Is there a request with this key? Newest first, so it stops at requests clearly older than the press. A failed read throws. */
export async function findPress(press, gateway) {
  let before = null;
  for (;;) {
    const body = await gateway(`/music/videos?limit=20${before ? `&before=${encodeURIComponent(before)}` : ''}`);
    if (!Array.isArray(body?.videos)) throw new Error('list_unreadable');
    const hit = body.videos.find((v) => v.idempotency_key === press.key);
    if (hit) return { known: true, requestId: hit.id };
    const oldest = Date.parse(body.videos.at(-1)?.created_at);
    if (!body.next_before || body.next_before === before || oldest < press.at - LOOKUP_MARGIN_MS) return { known: false };
    before = body.next_before;
  }
}

const isUnknown = (error) => {
  if (!Number.isInteger(error?.status)) return true;
  return error.status >= 500 && !(error.status === 503 && REFUSALS_503.has(error.code));
};

async function afterUnknown({ press, store, gateway, error }) {
  // A refusal that can pass says nothing about a send that may still be on its way: the key stays until the quote cannot be bought.
  if (EDGE_CODES.has(error.code) || !FINAL.has(error.code)) return { kind: 'unknown', error };
  let found;
  try { found = await findPress(press, gateway); } catch { return { kind: 'unknown', error }; }
  store.remove(press);
  return found.known ? { kind: 'accepted', requestId: found.requestId, quoteId: press.quoteId } : { kind: 'refused', error };
}

async function send({ press, earlier, store, gateway }) {
  try {
    const answer = await gateway('/music/videos/submit', {
      method: 'POST', body: JSON.stringify({ quote_id: press.quoteId, idempotency_key: press.key }),
    });
    if (!UUID.test(answer?.request_id || '')) throw new Error('submit_unreadable');
    store.remove(press);
    return { kind: 'accepted', requestId: answer.request_id, quoteId: press.quoteId };
  } catch (error) {
    // The session ended or changed after the request was sent: the answer was discarded, not a refusal.
    if (isUnknown(error) || error.code === 'account_changed') {
      store.put({ ...press, state: 'unknown' });
      return { kind: 'unknown', error };
    }
    if (earlier) return afterUnknown({ press, store, gateway, error });
    store.remove(press);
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
      const found = await resolvePress({ press: saved, store, gateway });
      return found.kind === 'missing' ? { kind: 'gone' } : found;
    }
    // A press that is already saved was sent before and never answered, in this page or in one that was closed.
    const press = earlier || store.start(quoteId);
    if (!earlier) store.put(press);
    return await send({ press, earlier, store, gateway });
  } finally { sending.delete(lock); announce(); }
}

/** Look a saved press up without sending it again. 'missing': the list does not have it, so repeating it is the next step. */
export async function resolvePress({ press, store, gateway }) {
  try {
    const found = await findPress(press, gateway);
    if (!found.known) return { kind: 'missing' };
    store.remove(press);
    return { kind: 'accepted', requestId: found.requestId, quoteId: press.quoteId };
  } catch (error) { return { kind: 'unknown', error }; }
}
