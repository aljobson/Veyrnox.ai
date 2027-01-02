/**
 * POST /api/webhook/crun/:token — Crun's task callback (ADR-0382 amendment 1).
 *
 * Crun signs nothing, so the address carries our own expiring token for one job (lib/crunCallback.js). The body is never
 * trusted: it can only say "still running", which saves a read. Anything else makes us ask Crun about that job with our
 * key, through the same sweep code, completeJob and idempotent RPCs as the minute sweep, which stays the backstop.
 */

import { NextResponse } from 'next/server';
import { envConfig, select } from '../../../../../packages/db/supabase-client.js';
import { isConfigured as r2IsConfigured, envConfig as r2EnvConfig } from '../../../../../packages/adapters/r2.js';
import { crunCallbackOn, resolveCrunCallback } from '../../../../../lib/crunCallback.js';
import { refreshPolledJob } from '../../../../../lib/refreshPolledJob.js';
import { requestWaitUntil } from '../../../../../lib/requestWaitUntil.js';
import { errorReason } from '../../../../../lib/logReasons.js';
import { withDeliveryLog } from '../../../../../lib/webhookDelivery.js';

const UNFINISHED = new Set(['pending', 'queued', 'running', 'processing']);

async function saysUnfinished(req) {
    try {
        const body = await req.json();
        return UNFINISHED.has(String(body?.data?.status ?? body?.status ?? '').toLowerCase());
    } catch { return false; }
}

async function handler(req, { params }) {
    const cfg = envConfig();
    if (process.env.CRUN_ENABLED !== 'true' || !process.env.CRUN_API_KEY
        || !cfg.supabaseUrl || !cfg.serviceRoleKey || !r2IsConfigured(r2EnvConfig())) {
        return NextResponse.json({ error: 'not_configured' }, { status: 503 });
    }
    const jobId = await resolveCrunCallback((await params).token);
    if (!jobId) {
        console.error('[crun-webhook] token rejected');
        return NextResponse.json({ error: 'invalid_signature' }, { status: 401 });
    }
    if (await saysUnfinished(req)) return NextResponse.json({ ok: true, pending: true });
    try {
        const rows = await select('jobs', { columns: 'id,provider,state,created_at', filter: `id=eq.${jobId}`, limit: 1 }, cfg);
        const job = Array.isArray(rows) ? rows[0] : null;
        // Not accepted yet, moved to another supplier, or already settled: nothing to look up.
        if (!job || job.provider !== 'crun' || job.state !== 'SUBMITTED') return NextResponse.json({ ok: true, duplicate: true });
        // Crun expects an answer within 3 s and copying the file can take longer.
        const settling = refreshPolledJob({ job, cfg, told: true });
        const later = requestWaitUntil();
        if (later) later(settling); else await settling;
        return NextResponse.json({ ok: true });
    } catch (err) {
        console.error('[crun-webhook] check failed', jobId, errorReason(err));
        return NextResponse.json({ error: 'internal' }, { status: 500 });
    }
}

// Every delivery and its answer is logged for /app/admin/webhooks (ADR-0083).
const deliver = withDeliveryLog('crun', handler);

export async function POST(req, context) {
    // Before the log: while the switch is off, a caller must not be able to add rows to it.
    if (!crunCallbackOn()) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return deliver(req, context);
}
