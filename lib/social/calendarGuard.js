import { NextResponse } from 'next/server';
import { UUID_RE } from './calendar.js';
import { SupabaseError } from '../../packages/db/supabase-client.js';

export const CALENDAR_READ_ROLES = ['owner', 'manager', 'editor', 'reviewer', 'analyst', 'viewer'];
export const CALENDAR_WRITE_ROLES = ['owner', 'manager', 'editor'];
export const NO_STORE = { 'Cache-Control': 'no-store' };
const BUSY_HEADERS = { ...NO_STORE, 'Retry-After': '1' };

/** Sanitized no-store 503 for authority contention, unmet server deadline, or upstream SQLSTATE 57014 cancellation. */
export function calendarBusyResponse() {
    return NextResponse.json(
        { error: 'calendar_busy', retry_after_seconds: 1 },
        { status: 503, headers: BUSY_HEADERS },
    );
}

/**
 * Detect upstream PostgreSQL SQLSTATE 57014 (query_canceled) or pre-request PT503/DEADLINE_REQUIRED
 * carried in a structured upstream error body.
 * Never classifies client transport timeouts / aborts (status 0) as upstream cancellation.
 */
export function isUpstreamDeadlineOrCancel(err) {
    if (!err || typeof err !== 'object') return false;
    if (err instanceof SupabaseError) {
        if (typeof err.status !== 'number' || err.status < 400) return false;
    } else if (err.status === 0) {
        return false;
    }
    const body = err.body;
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return false;
    if (body.code === '57014') return true;
    if (body.code === 'PT503' && body.message === 'DEADLINE_REQUIRED') return true;
    return false;
}

/**
 * Map thrown Calendar v2 RPC exceptions without leaking upstream details.
 * Upstream SQLSTATE 57014 and pre-request PT503/DEADLINE_REQUIRED map to sanitized no-store 503;
 * transport uncertainty and unknown failures map to 502.
 */
export function mapCalendarRpcException(err) {
    if (isUpstreamDeadlineOrCancel(err)) return calendarBusyResponse();
    return NextResponse.json({ error: 'internal' }, { status: 502, headers: NO_STORE });
}

/** Validate any explicit x-publish-brand-id header before resolution. */
export function validateRequestedBrand(req) {
    const requested = req.headers.get('x-publish-brand-id');
    if (requested && !UUID_RE.test(requested)) {
        return { error: NextResponse.json({ error: 'invalid_brand_id' }, { status: 400, headers: NO_STORE }) };
    }
    return { requestedBrandId: requested || null };
}

/** Reject silent fallback when an explicit brand header was pinned or resolution returned malformed identities. */
export function assertPinnedBrand(requestedBrandId, brand) {
    if (!UUID_RE.test(brand?.brandId || '') || !UUID_RE.test(brand?.rpcAuthId || '')) {
        return NextResponse.json({ error: 'internal' }, { status: 502, headers: NO_STORE });
    }
    if (requestedBrandId && brand.brandId.toLowerCase() !== requestedBrandId.toLowerCase()) {
        return NextResponse.json({ error: 'brand_not_found' }, { status: 404, headers: NO_STORE });
    }
    return null;
}

/**
 * Consistent HTTP mapping for Calendar v2 RPC failure outcomes.
 * Never leaks raw database payloads or internal deadline diagnostics.
 */
export function mapCalendarRpcError(result, { feature, notFoundCodes = [], conflictCodes = [], validationCodes = [] } = {}) {
    if (result?.ok === true) return null;
    const code = typeof result?.code === 'string' ? result.code : '';
    if (code === 'USER_NOT_FOUND') {
        return NextResponse.json({ error: 'not_authenticated' }, { status: 401, headers: NO_STORE });
    }
    if (code === 'BRAND_NOT_FOUND') {
        return NextResponse.json({ error: 'brand_not_found' }, { status: 404, headers: NO_STORE });
    }
    if (code === 'FORBIDDEN') {
        return NextResponse.json({ error: 'brand_role_forbidden' }, { status: 403, headers: NO_STORE });
    }
    if (code === 'PLAN_REQUIRED') {
        return NextResponse.json(
            { error: 'publish_plan_required', ...(feature ? { feature } : {}) },
            { status: 402, headers: NO_STORE },
        );
    }
    if (code === 'AUTHORITY_BUSY' || code === 'DEADLINE_REQUIRED') {
        return calendarBusyResponse();
    }
    if (notFoundCodes.includes(code)) {
        return NextResponse.json({ error: code }, { status: 404, headers: NO_STORE });
    }
    if (conflictCodes.includes(code)) {
        return NextResponse.json({ error: code }, { status: 409, headers: NO_STORE });
    }
    if (validationCodes.includes(code)) {
        return NextResponse.json({ error: code === 'INVALID_RANGE' ? 'invalid_range' : code }, { status: 400, headers: NO_STORE });
    }
    // Unexpected RPC codes fail closed to 502 without leaking internals.
    return NextResponse.json({ error: 'internal' }, { status: 502, headers: NO_STORE });
}
