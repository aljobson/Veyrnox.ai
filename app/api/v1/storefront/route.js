import { isUuidLoose } from '../../../../lib/validate.js';
import { readProducts, storeEndpoint } from '../../../veyrnox/_lib/motionProducts.mjs';

const limit = 1024 * 1024;
const reply = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(request) {
  if (!isUuidLoose(request.headers.get('x-veyrnox-auth-id'))) return reply({ error: 'not_authenticated' }, 401);
  if (Number(request.headers.get('content-length')) > 4096) return reply({ error: 'invalid_request' }, 400);
  const body = await request.json().catch(() => null);
  const endpoint = typeof body?.url === 'string' && body.url.length <= 1024 && storeEndpoint(body.url);
  if (!endpoint) return reply({ error: 'unsupported_store' }, 400);
  // Rebuild only an allowed public product endpoint. No store credentials,
  // arbitrary ports, private hosts, forwarded headers or redirects.
  try {
    const response = await fetch(endpoint, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(9000),
      headers: { Accept: 'application/json' } });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) throw Error('product');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '', size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); throw Error('size'); }
      text += decoder.decode(value, { stream: true });
    }
    return reply({ items: readProducts(JSON.parse(text + decoder.decode()), endpoint.slice(0,-3)) });
  } catch { return reply({ error: 'store_unavailable' }, 422); }
}
