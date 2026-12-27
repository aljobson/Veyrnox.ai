import { socialCustomerApiEnabled } from './publishFeature.js';
import { envConfig, rpc, SupabaseError } from '../../packages/db/supabase-client.js';

const TOKEN = /^vxpub_[A-Za-z0-9_-]{43}$/;
const SCOPES = new Set(['accounts:read', 'posts:read', 'posts:write']);
export const customerApiHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function json(body, status, extra = {}) {
  return Response.json(body, { status, headers: { ...customerApiHeaders, ...extra } });
}

function bytesToBase64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function bytesToHex(bytes) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

export async function hashSocialCustomerApiKey(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export async function generateSocialCustomerApiKey() {
  const token = `vxpub_${bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)))}`;
  return { token, prefix: token.slice(0, 15), hash: await hashSocialCustomerApiKey(token) };
}

// The list RPCs authorize the owning identity, as in resolveBrand. The key check
// above already confirmed that its creator is still a manager of this brand.
async function brandOwnerAuthId(result, cfg) {
  if (result.role !== 'manager') return result.auth_id;
  const access = await rpc('get_social_brand_access', { p_auth_id: result.auth_id, p_brand_id: result.brand_id }, cfg);
  return access?.ok === true && access.role === 'manager' ? access.owner_auth_id || null : null;
}

export async function authenticateSocialCustomerApiRequest(req, scope, where, route) {
  if (!socialCustomerApiEnabled()) return { error: json({ error: 'not_found' }, 404) };
  if (!SCOPES.has(scope)) return { error: json({ error: 'internal' }, 500) };
  const cfg = envConfig();
  if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return { error: json({ error: 'service_unavailable' }, 503) };
  const match = /^Bearer ([^\s]+)$/.exec(req.headers.get('authorization') || '');
  if (!match || !TOKEN.test(match[1])) return { error: json({ error: 'invalid_api_key' }, 401) };
  try {
    const result = await rpc('authenticate_social_api_key', {
      p_key_hash: await hashSocialCustomerApiKey(match[1]), p_scope: scope, p_method: req.method, p_route: route,
    }, cfg);
    if (result?.ok === true) {
      const context = { cfg, authId: result.auth_id, brandId: result.brand_id, keyId: result.key_id, requestId: result.request_id };
      const ownerAuthId = await brandOwnerAuthId(result, cfg);
      if (!ownerAuthId) return { error: await socialCustomerApiResponse(context, { error: 'invalid_api_key' }, 401, 'invalid_api_key') };
      return { ...context, ownerAuthId };
    }
    if (result?.code === 'RATE_LIMITED') return { error: json({ error: 'rate_limited' }, 429, { 'Retry-After': String(result.retry_after_seconds || 60) }) };
    if (result?.code === 'PLAN_REQUIRED') return { error: json({ error: 'publish_plan_required' }, 402) };
    if (result?.code === 'INSUFFICIENT_SCOPE') return { error: json({ error: 'insufficient_scope' }, 403) };
    return { error: json({ error: 'invalid_api_key' }, 401) };
  } catch (error) {
    console.error(`[${where}] API key authentication failed:`, error instanceof SupabaseError ? error.status : 0);
    return { error: json({ error: 'service_unavailable' }, 503) };
  }
}

export async function socialCustomerApiResponse(context, body, status = 200, errorCode = null) {
  try {
    await rpc('complete_social_api_key_request', {
      p_request_id: context.requestId, p_api_key_id: context.keyId, p_status: status, p_error_code: errorCode,
    }, context.cfg);
  } catch (error) {
    console.error('[customer-api] request logging failed:', error instanceof SupabaseError ? error.status : 0);
  }
  return json(body, status);
}
