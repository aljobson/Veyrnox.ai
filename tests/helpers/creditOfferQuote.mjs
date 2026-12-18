// A real quote from the signed-in plans handler, so start tests send what the web page sends (PR-3275 Pass 2). Since
// Pass 3 a quote names the account and sign-in session it was shown to, so a start must come from both.
import { subscriptionHandler } from '../../lib/subscriptions/api.js';

export const QUOTE_SESSION = '5c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
export const signedIn = (auth, session = QUOTE_SESSION) => ({ 'x-veyrnox-auth-id': auth, 'x-veyrnox-auth-session-id': session });

export async function offerFor(row, { now = () => Date.now(), auth, session = QUOTE_SESSION } = {}) {
  if (!auth) throw new Error('offerFor needs the account the quote is shown to');
  const res = await subscriptionHandler({ action: 'plans', now,
    rpcCall: async (fn) => (fn === 'consume_account_read_request' ? { ok: true } : [row]) })(
    new Request('https://veyrnox.test/api/v1/subscriptions/plans', { headers: signedIn(auth, session) }));
  const body = await res.json();
  if (!body.quotes?.[row.id]) throw new Error(`no quote for ${row.id}: ${JSON.stringify(body)}`);
  return { quote: body.quotes[row.id], billing_interval: row.billing_interval, currency: 'usd',
    price_usd_cents: row.price_usd_cents, credits: row.credits, trial_days: body.trial_days };
}
