import { fetchSwapAvailability } from './templateSwapClient.mjs';

// This account's own price for a template: undefined = none, use the public offer; null = the template is not offered to it.
async function ownOffer(id, token, fetcher, signal) {
  try {
    const bearer = await token?.();
    if (!bearer) return undefined;
    const limit = AbortSignal.timeout(4000), joined = signal ? AbortSignal.any([signal, limit]) : limit;
    const response = await fetcher(`/api/v1/template-swaps/${encodeURIComponent(id)}/offer`, { cache: 'no-store', signal: joined, headers: { Authorization: `Bearer ${bearer}` } });
    if (response.status === 404) return null;
    if (response.status !== 200) return undefined;
    const { offer } = await response.json();
    // The one offer validator, over the offer already in hand.
    return (offer && await fetchSwapAvailability(id, async () => ({ status: 200, json: async () => offer }))) || undefined;
  } catch { return undefined; }
}

/**
 * The offer a template page shows: the public one, or this signed-in account's own price (ADR-0351 amendment 24).
 * When the own price cannot be read the public one shows; the server then refuses a different price before any charge.
 */
export async function fetchSwapOffer(id, { token, fetcher = fetch, signal } = {}) {
  if (!id) return null;
  const [shown, own] = await Promise.all([fetchSwapAvailability(id, fetcher, signal), ownOffer(id, token, fetcher, signal)]);
  return own === undefined ? shown : own;
}
