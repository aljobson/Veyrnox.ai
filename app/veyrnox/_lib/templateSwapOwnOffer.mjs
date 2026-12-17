import { fetchSwapAvailability } from './templateSwapClient.mjs';

/**
 * The offer a template page shows: the public one (KLING-V4-DEFAULT-01). The per-account offer route and the
 * named-account setting are removed (S9, S10); the model choice comes from the options list on the public offer.
 */
export async function fetchSwapOffer(id, { fetcher = fetch, signal } = {}) {
  if (!id) return null;
  return fetchSwapAvailability(id, fetcher, signal);
}
