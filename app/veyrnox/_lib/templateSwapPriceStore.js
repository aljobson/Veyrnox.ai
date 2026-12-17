import { parseTemplateSwapPrices } from './templateSwapOffer.js';

export const TEMPLATE_SWAPS_UNAVAILABLE = 'unavailable';
const TTL_MS = 60_000;

// In-flight dedupe is separate from the last successful answer. An outage never means the switch is off.
export function createTemplateSwapPriceStore({ fetcher = (...args) => fetch(...args), now = Date.now } = {}) {
  let pending = null;
  let cached = null;
  let expiresAt = 0;
  let value = null;
  const listeners = new Set();
  const publish = next => { value = next; for (const listener of listeners) listener(next); };
  function load() {
    if (pending) return pending;
    if (cached && now() < expiresAt) { publish(cached); return Promise.resolve(cached); }
    publish(cached);
    pending = Promise.resolve().then(async () => {
      try {
        const response = await fetcher('/api/catalog?template_swaps=1&options=1', { signal: AbortSignal.timeout(4000) });
        if (!response.ok) throw new Error('template_swaps_unavailable');
        const body = await response.json();
        if (!Array.isArray(body?.items)) throw new Error('template_swaps_unavailable');
        cached = parseTemplateSwapPrices(body);
        expiresAt = now() + TTL_MS;
        publish(cached);
      } catch {
        publish(cached && now() < expiresAt ? cached : TEMPLATE_SWAPS_UNAVAILABLE);
      } finally {
        pending = null;
      }
      return value;
    });
    return pending;
  }
  return { load, snapshot: () => value, subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); } };
}
