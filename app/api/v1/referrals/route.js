import { NextResponse } from 'next/server';
import { rpc, envConfig } from '../../../../packages/db/supabase-client.js';
import { accountReadLimit } from '../../../../lib/accountReadLimit.js';
import { referralsEnabled } from '../../../../lib/referrals.js';
import { referralProgramOpen } from '../../../../lib/referralProgram.js';

// ADR-0071: the caller's own referral code (made on first use), how many people they have sent and the Credits that earned (ADR-0411). Never who.
import { isUuidLoose } from '../../../../lib/validate.js';
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
/** The live terms, or null while the programme is off or the database does not have it yet. */
const program = (value) => (Number.isInteger(value?.percent) && Number.isInteger(value?.months) ? { percent: value.percent, months: value.months } : null);
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId || !isUuidLoose(authId)) return json({ error: 'not_authenticated' }, 401);
    // Off means no database work at all, so a Worker ahead of migration 0217 never calls the functions.
    if (!referralsEnabled(process.env)) return json({ enabled: false });
    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return json({ error: 'not_configured' }, 503);
    const limited = await accountReadLimit(authId, cfg, { enabled: true, code: null, referred: 0 });
    if (limited) return limited;
    try {
        const made = await rpc('referral_code_for', { p_auth_id: authId }, cfg);
        if (!made || made.ok !== true) return json(made?.code === 'USER_NOT_FOUND' ? { error: 'user_not_provisioned' } : { error: 'referrals_unavailable' }, made?.code === 'USER_NOT_FOUND' ? 409 : 502);
        const summary = await rpc('referral_summary', { p_auth_id: authId }, cfg);
        if (summary?.ok !== true) {
            console.error('[referrals] summary refused');
            return json({ error: 'referrals_unavailable' }, 502);
        }
        return json({
            enabled: true, code: made.code, referred: count(summary.referred),
            pending: count(summary.pending_credits), earned: count(summary.earned_credits), program: program(summary.program),
            guide: referralProgramOpen(), // the public page has its own switch
        });
    } catch {
        console.error('[referrals] read failed');
        return json({ error: 'referrals_unavailable' }, 502);
    }
}
