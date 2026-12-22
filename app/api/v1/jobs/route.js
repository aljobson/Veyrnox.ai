/**
 * GET /api/v1/jobs — the caller's own jobs, newest first.
 *
 * The Library had no server-side list: its only source of job ids was a
 * 50-entry ring buffer in one browser (audit 2026-09-23, finding 11). This
 * is the account's list, so a second device, a cleared cache or a 51st
 * generation no longer hides work that exists.
 *
 * Ownership is enforced inside list_user_jobs (0102) against the verified
 * auth id from middleware — never a user id from the request.
 *
 * Query: ?limit=1..50 (default 24), and ?before=<ISO>&before_id=<uuid> from
 * the previous page's `next`. Response:
 *   { jobs: [{ job_id, state, refunded, credits, model_id, error_code,
 *              created_at, label, has_asset, asset_expires_at,
 *              output_kind?, model_name? }], next: {before, before_id}|null }
 */

import { publicShapeFields } from '../../../../lib/jobVideoShapes.js';
import { NextResponse } from 'next/server';
import { lookupJobByKey } from '../../../../lib/jobLookup.js';
import { jobReadLimitResponse } from '../../../../lib/jobReadLimit.js';
import { rpc, envConfig } from '../../../../packages/db/supabase-client.js';
import { jobCursorTimestamp } from '../../../../lib/jobListCursor.js';
import { clientModelId } from '../../../../lib/privateModelIds.js';
import { swapModelNameFor } from '../../../../lib/templateSwapOptions.js';

import { isUuidLoose } from '../../../../lib/validate.js';
import { outputFields, storedOutputKinds } from '../../../../lib/jobOutputKind.js';
import { failedJobResolutions } from '../../../../lib/jobRetryTier.js';
import { publicMusicVideoGroup } from '../../../../lib/musicVideoGroup.js';
const PUBLIC_ERROR_RE = /^[a-z0-9_]{1,64}$/;
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 50;

/** Same mapping as /jobs/:id, so one row means the same thing on both. */
function mapState(dbState) {
    switch (dbState) {
        case 'PRICED':
        case 'DEBITED':
        case 'FAILOVER':
            return 'queued';
        case 'SUBMITTED':
        case 'SUCCEEDED':
            return 'running';
        case 'STORED':
            return 'succeeded';
        case 'FAILED':
        case 'REFUNDED':
            return 'failed';
        default:
            return 'queued';
    }
}

function publicErrorCode(code) {
    if (!code) return undefined;
    const s = String(code).toLowerCase();
    return PUBLIC_ERROR_RE.test(s) ? s : 'provider_error';
}

export async function GET(req) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId) return NextResponse.json({ error: 'not_authenticated' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });

    const url = new URL(req.url);
    if (url.searchParams.has('idempotency_key')) return lookupJobByKey(authId, url.searchParams.get('idempotency_key'), envConfig());
    const rawLimit = url.searchParams.get('limit');
    const limit = rawLimit === null ? DEFAULT_LIMIT : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
        return NextResponse.json({ error: 'invalid_limit' }, { status: 400 });
    }

    // The cursor is ours, handed back from `next`; both halves or neither.
    let before = url.searchParams.get('before');
    const beforeId = url.searchParams.get('before_id');
    if ((before === null) !== (beforeId === null)) {
        return NextResponse.json({ error: 'invalid_cursor' }, { status: 400 });
    }
    try { if (before !== null) before = jobCursorTimestamp(before); } catch {
        return NextResponse.json({ error: 'invalid_cursor' }, { status: 400 });
    }
    if (before !== null && !isUuidLoose(beforeId)) {
        return NextResponse.json({ error: 'invalid_cursor' }, { status: 400 });
    }

    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) {
        return NextResponse.json({ error: 'not_configured' }, { status: 503 });
    }

    let row;
    try {
        row = await rpc('list_user_jobs', {
            p_auth_id: authId,
            p_limit: limit,
            p_before_created_at: before,
            p_before_id: beforeId,
        }, cfg);
    } catch (err) {
        console.error('[jobs/list] rpc failed:', err);
        return NextResponse.json({ error: 'internal' }, { status: 502 });
    }
    const limited = jobReadLimitResponse(row);
    if (limited) return limited;
    if (!row || row.ok !== true || !Array.isArray(row.jobs)) {
        return NextResponse.json({ error: 'internal' }, { status: 502 });
    }

    // What each file is, so an old creation keeps its type after its model left the catalog.
    // And the tier a failed job asked for, so its card can say when Try again runs at another one (UAT 22 Dec I-11).
    const [kinds, failedTiers] = await Promise.all([
        storedOutputKinds(row.jobs.filter((j) => j.has_asset).map((j) => j.job_id), cfg),
        failedJobResolutions(row.jobs.filter((j) => mapState(j.state) === 'failed' && !j.music_video).map((j) => j.job_id), cfg),
    ]);
    const jobs = row.jobs.map((j) => ({
        job_id: j.job_id,
        ...publicShapeFields(j),
        ...(j.output_type === 'editor-render' ? { output_type: j.output_type, render_id: j.render_id ?? null } : {}),
        ...publicMusicVideoGroup(j.music_video),
        state: mapState(j.state),
        // FAILED is not REFUNDED; the Library shows the difference.
        refunded: j.state === 'REFUNDED',
        credits: j.credits,
        model_id: clientModelId(j.model_id),
        ...(swapModelNameFor(j.model_id) ? { swap_model_name: swapModelNameFor(j.model_id) } : {}),
        ...outputFields(kinds.get(j.job_id), clientModelId(j.model_id)),
        ...(failedTiers.has(j.job_id) ? { requested_resolution: failedTiers.get(j.job_id) } : {}),
        error_code: publicErrorCode(j.error_code),
        created_at: j.created_at,
        label: j.label || undefined,
        has_asset: !!j.has_asset,
        held: j.held === true,
        asset_expires_at: j.asset_expires_at ?? null,
    }));
    // A full page means there may be more; the cursor is the last row's key.
    const last = jobs.length === limit ? row.jobs[row.jobs.length - 1] : null;

    return NextResponse.json({
        jobs,
        next: last ? { before: jobCursorTimestamp(last.created_at), before_id: last.job_id } : null,
    }, { headers: { 'Cache-Control': 'no-store' } });
}
