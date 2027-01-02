// When the server's answer ends a paid song order (ADR-0374 amendments 2 to 4). The website and the phone import this one rule, so
// they cannot differ about when a second order is safe.

// Typed 503 refusals: nothing was bought. Any other server failure may come after the charge.
const REFUSALS_503 = new Set(['plan_unavailable', 'model_unavailable', 'format_unavailable', 'provider_admission_paused', 'music_unavailable']);
// Refusals after which the same price can never be bought. An order sent twice may still be bought by its other request, so
// only these end it.
const DEAD_PRICE = new Set(['quote_expired', 'quote_stale', 'revision_conflict', 'source_changed', 'not_found']);
// Not the server's own refusal: another account's reply, or an answer without our error code (`unknown` on the phone).
const NOT_OURS = new Set(['account_changed', 'gateway_error', 'unknown']);

export function endsOrder(repeated, { status, code }) {
  if (repeated) return DEAD_PRICE.has(code);
  return status === 503 ? REFUSALS_503.has(code) : status >= 400 && status < 500 && !NOT_OURS.has(code);
}
