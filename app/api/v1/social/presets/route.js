import { NextResponse } from 'next/server';
import { accountReadLimit } from '../../../../../lib/accountReadLimit.js';
import { socialPostWriteLimit } from '../../../../../lib/socialPostWriteLimit.js';
import { socialContentPresetsEnabled } from '../../../../../lib/social/publishFeature.js';
import { resolveBrand } from '../../../../../lib/social/resolveBrand.js';
import { envConfig, rpc, SupabaseError } from '../../../../../packages/db/supabase-client.js';

import { isUuidLoose } from '../../../../../lib/validate.js';
import { readBody } from '../../../../../lib/social/readBody.js';

function setup(req) {
  const authId = req.headers.get('x-veyrnox-auth-id');
  if (!isUuidLoose(authId || '')) return { error: NextResponse.json({ error: 'not_authenticated' }, { status: 401 }) };
  if (!socialContentPresetsEnabled()) return { error: NextResponse.json({ error: 'presets_not_open' }, { status: 404 }) };
  const cfg = envConfig();
  if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return { error: NextResponse.json({ error: 'supabase_not_configured' }, { status: 503 }) };
  return { authId, cfg };
}

function mapResult(result) {
  if (result?.ok) return null;
  const code = result?.code;
  const status = code === 'PLAN_REQUIRED' ? 402
    : code === 'FORBIDDEN' ? 403
    : ['BRAND_NOT_FOUND', 'PRESET_NOT_FOUND'].includes(code) ? 404
    : ['PRESET_NAME_TAKEN', 'PRESET_LIMIT'].includes(code) ? 409
    : code?.startsWith('INVALID_') ? 400 : 502;
  return NextResponse.json({ error: code?.toLowerCase() || 'internal' }, { status });
}

export async function GET(req) {
  const { authId, cfg, error } = setup(req); if (error) return error;
  const limited = await accountReadLimit(authId, cfg, { presets: [] }); if (limited) return limited;
  const brand = await resolveBrand(authId, cfg, 'api/v1/social/presets:GET', { request: req, allowedRoles: ['owner', 'manager', 'editor', 'reviewer', 'analyst', 'viewer'] }); if (brand.error) return brand.error;
  try {
    const result = await rpc('list_social_content_presets', { p_auth_id: brand.rpcAuthId, p_brand_id: brand.brandId }, cfg);
    return mapResult(result) || NextResponse.json({ presets: result.presets || [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/v1/social/presets:GET] failed:', err instanceof SupabaseError ? err.status : 0);
    return NextResponse.json({ error: 'internal' }, { status: 502 });
  }
}

export async function PUT(req) {
  const { authId, cfg, error } = setup(req); if (error) return error;
  let body; try { body = await readBody(req); } catch { return NextResponse.json({ error: 'invalid_body' }, { status: 400 }); }
  const id = body?.id == null ? null : body.id;
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const caption = typeof body?.caption === 'string' ? body.caption : '';
  const accountIds = body?.accountIds;
  if ((id !== null && !isUuidLoose(id)) || !name || name.length > 80 || !caption || caption.length > 4000 ||
      !Array.isArray(accountIds) || accountIds.length > 20 || accountIds.some((value) => !isUuidLoose(value)) || new Set(accountIds).size !== accountIds.length) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  const limited = await socialPostWriteLimit(authId, cfg); if (limited) return limited;
  const brand = await resolveBrand(authId, cfg, 'api/v1/social/presets:PUT', { request: req, allowedRoles: ['owner', 'manager', 'editor'] }); if (brand.error) return brand.error;
  try {
    const result = await rpc('save_social_content_preset', { p_auth_id: authId, p_brand_id: brand.brandId, p_id: id,
      p_name: name, p_caption: caption, p_account_ids: accountIds }, cfg);
    return mapResult(result) || NextResponse.json({ preset_id: result.preset_id });
  } catch (err) {
    console.error('[api/v1/social/presets:PUT] failed:', err instanceof SupabaseError ? err.status : 0);
    return NextResponse.json({ error: 'internal' }, { status: 502 });
  }
}

export async function DELETE(req) {
  const { authId, cfg, error } = setup(req); if (error) return error;
  const id = new URL(req.url).searchParams.get('id');
  if (!isUuidLoose(id || '')) return NextResponse.json({ error: 'invalid_id' }, { status: 400 });
  const limited = await socialPostWriteLimit(authId, cfg); if (limited) return limited;
  const brand = await resolveBrand(authId, cfg, 'api/v1/social/presets:DELETE', { request: req, allowedRoles: ['owner', 'manager', 'editor'] }); if (brand.error) return brand.error;
  try {
    const result = await rpc('delete_social_content_preset', { p_auth_id: authId, p_brand_id: brand.brandId, p_id: id }, cfg);
    return mapResult(result) || NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[api/v1/social/presets:DELETE] failed:', err instanceof SupabaseError ? err.status : 0);
    return NextResponse.json({ error: 'internal' }, { status: 502 });
  }
}
