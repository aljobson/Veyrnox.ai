/**
 * Reads media bytes from a signed storage URL (R2) in the page.
 *
 * A <video>, <audio> or <img> without crossOrigin loads the same URL in no-cors mode, and the browser caches that
 * copy without the CORS headers. A later cors fetch() of the URL can then be served from that copy and fail as a
 * CORS error. cache: 'no-store' always asks the network, so the byte read gets a fresh response with CORS headers.
 */
export const MEDIA_FETCH_CACHE = 'no-store';

export function fetchMediaBytes(url, init = {}, fetcher = globalThis.fetch) {
  return fetcher(url, { ...init, cache: MEDIA_FETCH_CACHE });
}
