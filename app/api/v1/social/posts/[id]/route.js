import { NextResponse } from 'next/server';
import { calendarEnabled, publishPlansEnabled } from '../../../../../../lib/social/publishFeature.js';
import { readPublishEntitlement } from '../../../../../../lib/social/publishPlanApi.js';
import { accountReadLimit } from '../../../../../../lib/accountReadLimit.js';
import { socialPostWriteLimit } from '../../../../../../lib/socialPostWriteLimit.js';
import { instant, UUID_RE } from '../../../../../../lib/social/calendar.js';
import { schedulableInstant } from '../../../../../../lib/social/scheduleLimit.js';
import {
    assertPinnedBrand,
    CALENDAR_WRITE_ROLES,
    mapCalendarRpcError,
    mapCalendarRpcException,
    validateRequestedBrand,
} from '../../../../../../lib/social/calendarGuard.js';
import { resolveBrand } from '../../../../../../lib/social/resolveBrand.js';
import { rpc, envConfig, SupabaseError } from '../../../../../../packages/db/supabase-client.js';
import { readBody } from '../../../../../../lib/social/readBody.js';

const READ_ROLES = ['owner', 'manager', 'editor', 'reviewer', 'analyst', 'viewer'];
const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * GET /api/v1/social/posts/:id — one post, the same row the list returns:
 * { post: { id, status, scheduled_at, global_text, created_at, media, targets } }.
 * Any member of the post's brand may read it. A post of another brand answers
 * exactly like a missing one: 404 post_not_found.
 */
export async function GET(req, { params }) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId || !UUID_RE.test(authId)) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 });
    const { id } = await params;
    if (!UUID_RE.test(id || '')) return NextResponse.json({ error: 'invalid_post_id' }, { status: 400 });
    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 503 });
    const limited = await accountReadLimit(authId, cfg, { post: null });
    if (limited) return limited;
    const brand = await resolveBrand(authId, cfg, 'api/v1/social/posts/[id]:GET', { request: req, allowedRoles: READ_ROLES });
    if (brand.error) return brand.error;
    let result;
    try {
        result = await rpc('get_social_post', { p_auth_id: brand.rpcAuthId, p_brand_id: brand.brandId, p_post_id: id }, cfg);
    } catch (err) {
        console.error('[api/v1/social/posts/[id]:GET] read failed:', err instanceof SupabaseError ? err.status : 0);
        return NextResponse.json({ error: 'internal' }, { status: 502 });
    }
    if (result?.ok !== true) {
        if (result?.code === 'POST_NOT_FOUND') return NextResponse.json({ error: 'post_not_found' }, { status: 404, headers: NO_STORE });
        return NextResponse.json({ error: 'internal' }, { status: 502 });
    }
    return NextResponse.json({ brand_id: brand.brandId, brandRole: brand.role, post: result.post }, { headers: NO_STORE });
}

const CONFLICTS = ['POST_STARTED', 'POST_CHANGED', 'POST_BUSY', 'RESTORE_UNAVAILABLE'];

export async function PATCH(req, { params }) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId || !UUID_RE.test(authId)) return NextResponse.json({ error: 'not_authenticated' }, { status: 401, headers: NO_STORE });
    if (!calendarEnabled()) return NextResponse.json({ error: 'calendar_not_open' }, { status: 503, headers: NO_STORE });
    const { id } = await params;
    if (!UUID_RE.test(id || '')) return NextResponse.json({ error: 'invalid_post_id' }, { status: 400, headers: NO_STORE });
    let body;
    try { body = await readBody(req); } catch { return NextResponse.json({ error: 'invalid_body' }, { status: 400, headers: NO_STORE }); }
    if (!['cancel', 'restore'].includes(body?.action) || !instant(body?.expectedUpdatedAt)
        || (body.action === 'restore' && (!schedulableInstant(body?.scheduledAt) || Date.parse(body.scheduledAt) <= Date.now() + 60000))) {
        return NextResponse.json({ error: body?.action === 'restore' ? 'invalid_schedule' : 'invalid_body' }, { status: 400, headers: NO_STORE });
    }
    const pinned = validateRequestedBrand(req);
    if (pinned.error) return pinned.error;
    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 503, headers: NO_STORE });
    const brand = await resolveBrand(authId, cfg, 'api/v1/social/posts/[id]:PATCH', { request: req, allowedRoles: CALENDAR_WRITE_ROLES });
    if (brand.error) return brand.error;
    const brandMismatch = assertPinnedBrand(pinned.requestedBrandId, brand);
    if (brandMismatch) return brandMismatch;
    if (publishPlansEnabled()) {
        try {
            const entitlement = await readPublishEntitlement(brand.rpcAuthId, cfg);
            if (!entitlement) return NextResponse.json({ error: 'internal' }, { status: 502, headers: NO_STORE });
            if (entitlement.tier !== 'publish') return NextResponse.json({ error: 'publish_plan_required', feature: 'scheduling' }, { status: 402, headers: NO_STORE });
        } catch { return NextResponse.json({ error: 'internal' }, { status: 502, headers: NO_STORE }); }
    }
    const limited = await socialPostWriteLimit(authId, cfg); if (limited) return limited;
    try {
        const restoring = body.action === 'restore';
        const result = await rpc(restoring ? 'restore_social_post_v2' : 'cancel_social_post_v2', {
            p_auth_id: authId,
            p_brand_id: brand.brandId,
            p_expected_owner_auth_id: brand.rpcAuthId,
            p_post_id: id,
            p_expected_updated_at: body.expectedUpdatedAt,
            ...(restoring ? { p_scheduled_at: body.scheduledAt } : {}),
        }, cfg);
        const mapped = mapCalendarRpcError(result, {
            feature: 'scheduling',
            notFoundCodes: ['POST_NOT_FOUND'],
            conflictCodes: CONFLICTS,
            validationCodes: ['INVALID_POST_VERSION', 'INVALID_SCHEDULE'],
        });
        if (mapped) return mapped;
        if (typeof result.updated_at !== 'string' || typeof result.idempotent !== 'boolean'
            || (restoring && typeof result.scheduled_at !== 'string')) {
            return NextResponse.json({ error: 'internal' }, { status: 502, headers: NO_STORE });
        }
        return NextResponse.json(
            { updated_at: result.updated_at, ...(restoring ? { scheduled_at: result.scheduled_at } : {}), idempotent: result.idempotent },
            { headers: NO_STORE },
        );
    } catch (err) {
        console.error('[api/v1/social/posts/[id]:PATCH] update failed:', err instanceof SupabaseError ? err.status : 0);
        return mapCalendarRpcException(err);
    }
}
