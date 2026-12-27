import { NextResponse } from 'next/server';
import { isMissingRpc } from '../../../../../lib/accountHandle.js';
import { accountReadLimit } from '../../../../../lib/accountReadLimit.js';
import { publishPlansEnabled, socialInboxEnabled } from '../../../../../lib/social/publishFeature.js';
import { resolveBrand } from '../../../../../lib/social/resolveBrand.js';
import { envConfig, rpc, SupabaseError } from '../../../../../packages/db/supabase-client.js';

import { isUuidLoose } from '../../../../../lib/validate.js';
import { decodePageCursor, encodePageCursor } from './pageCursor.js';
import { cleanTag } from '../../../../../lib/social/tagRule.js';
import { storableText } from '../../../../../lib/social/readBody.js';
const STATES = new Set(['all', 'unread', 'unresolved', 'resolved']);
const KINDS = new Set(['message', 'comment', 'review']);
const PRIORITIES = new Set(['normal', 'high', 'urgent']);
const headers = { 'Cache-Control': 'no-store' };

export async function GET(req) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!isUuidLoose(authId || '')) return NextResponse.json({ error: 'not_authenticated' }, { status: 401, headers });
    if (!socialInboxEnabled()) return NextResponse.json({ error: 'publish_inbox_not_open' }, { status: 503, headers });
    if (!publishPlansEnabled()) return NextResponse.json({ error: 'publish_plans_not_open' }, { status: 503, headers });
    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 503, headers });
    const url = new URL(req.url);
    const accountId = url.searchParams.get('accountId') || null;
    const state = url.searchParams.get('state') || 'unresolved';
    const kind = url.searchParams.get('kind') || null;
    const search = url.searchParams.get('search')?.trim() || null;
    const assignee = url.searchParams.get('assignee') || null;
    const priority = url.searchParams.get('priority') || null;
    const tagParam = url.searchParams.get('tag')?.trim() || null, tag = tagParam && cleanTag(tagParam);
    const cursorParam = url.searchParams.get('cursor'), cursor = cursorParam ? decodePageCursor(cursorParam, 2) : null;
    if ((accountId && !isUuidLoose(accountId)) || !STATES.has(state) || (kind && !KINDS.has(kind)) || (search && (search.length > 100 || !storableText(search)))) {
        return NextResponse.json({ error: 'invalid_filter' }, { status: 400, headers });
    }
    if ((assignee && assignee !== 'unassigned' && !isUuidLoose(assignee)) || (priority && !PRIORITIES.has(priority))
        || (tagParam && !tag) || (cursorParam && !cursor)) {
        return NextResponse.json({ error: 'invalid_filter' }, { status: 400, headers });
    }
    const limited = await accountReadLimit(authId, cfg, { counts: { all: 0, unread: 0, unresolved: 0 }, threads: [] });
    if (limited) return limited;
    const brand = await resolveBrand(authId, cfg, 'api/v1/social/inbox:GET', {
        request: req, allowedRoles: ['owner', 'manager', 'editor', 'reviewer', 'analyst', 'viewer'],
    });
    if (brand.error) return brand.error;
    try {
        const args = { p_auth_id: authId, p_brand_id: brand.brandId,
            p_account_id: accountId, p_state: state, p_kind: kind, p_search: search,
            p_assignee: assignee, p_priority: priority, p_tag: tag };
        let result;
        try { result = await rpc('list_social_inbox_page', { ...args, p_before: cursor?.[0] ?? null, p_before_id: cursor?.[1] ?? null }, cfg); }
        catch (error) {
            // Deployed before migration 0762: the first page, as before.
            if (cursor || !isMissingRpc(error, 'list_social_inbox_page')) throw error;
            result = await rpc('list_social_inbox', args, cfg);
        }
        const last = result?.has_more === true ? result.threads?.at(-1) : null;
        if (result?.ok === true) return NextResponse.json({ brand_id: brand.brandId, counts: result.counts,
            members: result.members || [], tags: result.tags || [], threads: result.threads || [],
            next_cursor: last ? encodePageCursor([last.latest_message_at, last.id]) : null }, { headers });
        const status = result?.code === 'PLAN_REQUIRED' ? 402 : result?.code === 'ACCOUNT_NOT_FOUND' ? 404 : result?.code === 'INVALID_FILTER' ? 400 : 502;
        return NextResponse.json({ error: String(result?.code || 'internal').toLowerCase() }, { status, headers });
    } catch (error) {
        console.error('[api/v1/social/inbox:GET] read failed:', error instanceof SupabaseError ? error.status : 0);
        return NextResponse.json({ error: 'internal' }, { status: 502, headers });
    }
}
