// A real quote from the plans handler, so start tests send what the web page sends (PR-3275 Pass 2).
import { subscriptionHandler } from '../../lib/subscriptions/api.js';

export async function offerFor(row, { now = () => Date.now() } = {}) {
  const res = await subscriptionHandler({ action: 'plans', authed: false, now, rpcCall: async () => [row] })(
    new Request('https://veyrnox.test/api/credit-subscription-plans'));
  const body = await res.json();
  if (!body.quotes?.[row.id]) throw new Error(`no quote for ${row.id}: ${JSON.stringify(body)}`);
  return { quote: body.quotes[row.id], billing_interval: row.billing_interval, currency: 'usd',
    price_usd_cents: row.price_usd_cents, credits: row.credits, trial_days: 0 };
}
