import { readBoundedBody } from '../../../../lib/boundedBody.js';
import { isUuidLoose } from '../../../../lib/validate.js';
import { readProducts, storeEndpoint } from '../../../veyrnox/_lib/motionProducts.mjs';

const limit = 1024 * 1024;
const reply = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(request) {
  // Root middleware verifies the bearer token and replaces client-supplied identity headers.
  if (!isUuidLoose(request.headers.get('x-veyrnox-auth-id'))) return reply({ error: 'not_authenticated' }, 401);
  if (Number(request.headers.get('content-length')) > 4096) return reply({ error: 'invalid_request' }, 400);
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(await readBoundedBody(request.body, 4096, request.signal)));
  } catch { return reply({ error: 'invalid_request' }, 400); }
  const endpoint = typeof body?.url === 'string' && body.url.length <= 1024
    && storeEndpoint(body.url, process.env.STOREFRONT_ALLOWED_HOSTS);
  if (!endpoint) return reply({ error: 'unsupported_store' }, 400);
  // Rebuild only an allowed public product endpoint. No store credentials,
  // arbitrary ports, private hosts, forwarded headers or redirects.
  try {
    const signal = AbortSignal.timeout(9000);
    const response = await fetch(endpoint, { redirect: 'manual', credentials: 'omit', signal,
      headers: { Accept: 'application/json' } });
    if (response.redirected || !response.ok || !response.body || Number(response.headers.get('content-length')) > limit) throw Error('product');
    const bytes = await readBoundedBody(response.body, limit, signal);
    return reply({ items: readProducts(JSON.parse(new TextDecoder().decode(bytes)), endpoint.slice(0, -3)) });
  } catch { return reply({ error: 'store_unavailable' }, 422); }
}
