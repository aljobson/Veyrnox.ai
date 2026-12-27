import { NextResponse } from 'next/server';
import { isMissingRpc } from '../../../../../lib/accountHandle.js';
import { accountReadLimit } from '../../../../../lib/accountReadLimit.js';
import { limitRequestBody } from '../../../../../lib/requestBodyLimit.js';
import { socialPostWriteLimit } from '../../../../../lib/socialPostWriteLimit.js';
import { publishPlansEnabled, socialInboxEnabled } from '../../../../../lib/social/publishFeature.js';
import { resolveBrand } from '../../../../../lib/social/resolveBrand.js';
import { envConfig, rpc, SupabaseError } from '../../../../../packages/db/supabase-client.js';

import { isUuidLoose } from '../../../../../lib/validate.js';
import { decodePageCursor, encodePageCursor } from '../inbox/pageCursor.js';
import { cleanTag, cleanTags } from '../../../../../lib/social/tagRule.js';
import { readBody, storableText } from '../../../../../lib/social/readBody.js';
const NETWORKS = new Set(['instagram', 'facebook', 'twitter', 'linkedin', 'tiktok', 'youtube', 'threads', 'bluesky', 'twitch', 'gmb']);
const STATUSES = new Set(['unknown', 'subscribed', 'unsubscribed']);
const headers = { 'Cache-Control': 'no-store' };

function setup(req) {
  const authId = req.headers.get('x-veyrnox-auth-id');
  if (!isUuidLoose(authId || '')) return { error: NextResponse.json({ error: 'not_authenticated' }, { status: 401, headers }) };
  if (!socialInboxEnabled() || !publishPlansEnabled()) return { error: NextResponse.json({ error: 'publish_inbox_not_open' }, { status: 503, headers }) };
  const cfg = envConfig();
  if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return { error: NextResponse.json({ error: 'supabase_not_configured' }, { status: 503, headers }) };
  return { authId, cfg };
}

function mapped(result) {
  if (result?.ok) return null;
  const code = result?.code;
  const status = code === 'PLAN_REQUIRED' ? 402 : code === 'FORBIDDEN' ? 403
    : ['BRAND_NOT_FOUND', 'ACCOUNT_NOT_FOUND', 'CONTACT_NOT_FOUND'].includes(code) ? 404
      : code?.startsWith('INVALID_') ? 400 : 502;
  return NextResponse.json({ error: status === 502 ? 'internal' : code.toLowerCase() }, { status, headers });
}

export async function GET(req) {
  const { authId, cfg, error } = setup(req); if (error) return error;
  const url = new URL(req.url);
  const accountId = url.searchParams.get('accountId') || null;
  const network = url.searchParams.get('network') || null;
  const subscriptionStatus = url.searchParams.get('subscriptionStatus') || null;
  const search = url.searchParams.get('search')?.trim() || null;
  const tagParam = url.searchParams.get('tag')?.trim() || null, tag = tagParam && cleanTag(tagParam);
  const cursorParam = url.searchParams.get('cursor'), cursor = cursorParam ? decodePageCursor(cursorParam, 3) : null;
  if ((accountId && !isUuidLoose(accountId)) || (network && !NETWORKS.has(network))
    || (subscriptionStatus && !STATUSES.has(subscriptionStatus)) || (search && (search.length > 100 || !storableText(search)))
    || (tagParam && !tag) || (cursorParam && !cursor)) return NextResponse.json({ error: 'invalid_filter' }, { status: 400, headers });
  const limited = await accountReadLimit(authId, cfg, { contacts: [] }); if (limited) return limited;
  const brand = await resolveBrand(authId, cfg, 'api/v1/social/contacts:GET', {
    request: req, allowedRoles: ['owner', 'manager', 'editor', 'reviewer', 'analyst', 'viewer'],
  }); if (brand.error) return brand.error;
  try {
    const args = { p_auth_id: authId, p_brand_id: brand.brandId,
      p_account_id: accountId, p_network: network, p_subscription_status: subscriptionStatus,
      p_search: search, p_tag: tag };
    let result;
    try {
      result = await rpc('list_social_inbox_contacts_page', { ...args, p_before: cursor?.[0] ?? null,
        p_before_account_id: cursor?.[1] ?? null, p_before_external_id: cursor?.[2] ?? null }, cfg);
    } catch (err) {
      // Deployed before migration 0762: the first page, as before.
      if (cursor || !isMissingRpc(err, 'list_social_inbox_contacts_page')) throw err;
      result = await rpc('list_social_inbox_contacts', args, cfg);
    }
    const last = result?.has_more === true ? result.contacts?.at(-1) : null;
    return mapped(result) || NextResponse.json({ contacts: result.contacts || [], brandRole: brand.role,
      total: result.total ?? null, next_cursor: last ? encodePageCursor([last.last_active_at, last.account_id, last.external_id]) : null }, { headers });
  } catch (err) {
    console.error('[api/v1/social/contacts:GET] failed:', err instanceof SupabaseError ? err.status : 0);
    return NextResponse.json({ error: 'internal' }, { status: 502, headers });
  }
}

export async function PATCH(req) {
  const { authId, cfg, error } = setup(req); if (error) return error;
  let body; try { body = await readBody(req); } catch { return NextResponse.json({ error: 'invalid_body' }, { status: 400, headers }); }
  const accountId = body?.accountId;
  const externalId = typeof body?.externalId === 'string' ? body.externalId.trim() : '';
  const tags = cleanTags(body?.tags);
  const subscriptionStatus = body?.subscriptionStatus;
  const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';
  if (!isUuidLoose(accountId || '') || !externalId || externalId.length > 256 || !STATUSES.has(subscriptionStatus)
    || !tags || notes.length > 2000) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400, headers });
  }
  const limited = await socialPostWriteLimit(authId, cfg); if (limited) return limited;
  const brand = await resolveBrand(authId, cfg, 'api/v1/social/contacts:PATCH', {
    request: req, allowedRoles: ['owner', 'manager', 'editor', 'reviewer'],
  }); if (brand.error) return brand.error;
  try {
    const result = await rpc('update_social_inbox_contact', { p_auth_id: authId, p_brand_id: brand.brandId,
      p_account_id: accountId, p_external_id: externalId, p_tags: tags,
      p_subscription_status: subscriptionStatus, p_notes: notes || null }, cfg);
    return mapped(result) || NextResponse.json({ ok: true, tags: result.tags || [], subscriptionStatus: result.subscription_status }, { headers });
  } catch (err) {
    console.error('[api/v1/social/contacts:PATCH] failed:', err instanceof SupabaseError ? err.status : 0);
    return NextResponse.json({ error: 'internal' }, { status: 502, headers });
  }
}

export async function POST(req) {
  const { authId, cfg, error } = setup(req); if (error) return error;
  const limitedBody = await limitRequestBody(req); if (limitedBody.response) return limitedBody.response;
  let body; try { body = await readBody(limitedBody.request); } catch { return NextResponse.json({ error: 'invalid_body' }, { status: 400, headers }); }
  const accountId = body?.accountId;
  const source = body?.source;
  if (!isUuidLoose(accountId || '') || !['manual', 'csv'].includes(source) || !Array.isArray(body?.contacts)
    || body.contacts.length < 1 || body.contacts.length > 250) return NextResponse.json({ error: 'invalid_body' }, { status: 400, headers });
  // A field the request leaves out keeps the saved value; an empty one clears it.
  const contacts = body.contacts.map((item) => ({
    external_id: typeof item?.externalId === 'string' ? item.externalId.trim() : '',
    name: typeof item?.name === 'string' ? item.name.trim() : '',
    ...(item?.tags === undefined ? {} : { tags: cleanTags(item.tags) }),
    ...(item?.subscriptionStatus === undefined ? {} : { subscription_status: item.subscriptionStatus || 'unknown' }),
    ...(item?.notes === undefined ? {} : { notes: typeof item.notes === 'string' ? item.notes.trim() : '' }),
  }));
  if (contacts.some((item) => !item.external_id || item.external_id.length > 256 || !item.name || item.name.length > 120
    || item.tags === null || (item.subscription_status !== undefined && !STATUSES.has(item.subscription_status)) || item.notes?.length > 2000)
    || new Set(contacts.map((item) => item.external_id)).size !== contacts.length) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400, headers });
  }
  const limited = await socialPostWriteLimit(authId, cfg); if (limited) return limited;
  const brand = await resolveBrand(authId, cfg, 'api/v1/social/contacts:POST', {
    request: req, allowedRoles: ['owner', 'manager', 'editor'],
  }); if (brand.error) return brand.error;
  try {
    const result = await rpc('import_social_inbox_contacts', { p_auth_id: authId, p_brand_id: brand.brandId,
      p_account_id: accountId, p_source: source, p_contacts: contacts }, cfg);
    return mapped(result) || NextResponse.json({ imported: result.imported }, { status: 201, headers });
  } catch (err) {
    console.error('[api/v1/social/contacts:POST] failed:', err instanceof SupabaseError ? err.status : 0);
    return NextResponse.json({ error: 'internal' }, { status: 502, headers });
  }
}
