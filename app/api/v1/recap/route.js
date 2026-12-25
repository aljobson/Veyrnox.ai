/**
 * The caller's own recap of the newest finished month, or year in January (ADR-0407). Identity is the
 * x-veyrnox-auth-id the middleware set; no account id is ever read from the request.
 *
 * POST /api/v1/recap: body { time_zone }. 200 { ok, status: "ready", period: { start, end }, figures } or
 *   { ok, status: "not_enough", period }. The first call works the figures out and saves them; later ones return them.
 *
 * Errors: 400 body_invalid | invalid_time_zone, 401 not_authenticated, 403 account_unavailable,
 *   404 not_found (switched off, or not this account), 429 rate_limited, 502 recap_unavailable.
 */
import { NextResponse } from 'next/server';
import { rpc, envConfig } from '../../../../packages/db/supabase-client.js';
import { accountReadLimit } from '../../../../lib/accountReadLimit.js';
import { cleanTimeZone, finishedPeriod, recapAllowed, recapProjection, recapSwitchedOff } from '../../../../lib/recap.js';
import { isUuidLoose } from '../../../../lib/validate.js';

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId || !isUuidLoose(authId)) return json({ error: 'not_authenticated' }, 401);
    if (recapSwitchedOff()) return json({ error: 'not_found' }, 404);
    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return json({ error: 'recap_unavailable' }, 502);
    try {
        const rate = await accountReadLimit(authId, cfg, { error: 'account_unavailable' }, 403);
        if (rate) return rate;
        if (!await recapAllowed(authId, cfg)) return json({ error: 'not_found' }, 404);
        const body = await req.json().catch(() => null);
        if (!body || typeof body !== 'object') return json({ error: 'body_invalid' }, 400);
        const timeZone = cleanTimeZone(body.time_zone);
        if (!timeZone) return json({ error: 'invalid_time_zone' }, 400);
        const period = finishedPeriod(new Date(), timeZone);
        const result = await rpc('build_user_recap', { p_auth_id: authId, p_start: period.start, p_end: period.end, p_time_zone: timeZone }, cfg);
        if (result?.ok === true && result.status === 'not_enough') return json({ ok: true, status: 'not_enough', period });
        if (result?.ok === true && result.status === 'ready') return json({ ok: true, status: 'ready', period, figures: recapProjection(result.figures) });
        if (result?.code === 'ACCOUNT_UNAVAILABLE') return json({ error: 'account_unavailable' }, 403);
        if (result?.code === 'INVALID_TIME_ZONE') return json({ error: 'invalid_time_zone' }, 400);
    } catch { /* Never log upstream payloads. */ }
    console.error('[recap] request failed');
    return json({ error: 'recap_unavailable' }, 502);
}
