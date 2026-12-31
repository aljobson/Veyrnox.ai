import { accountReadLimit } from '../../../../lib/accountReadLimit.js';
import { referralsEnabled, normalizeReferralCode } from '../../../../lib/referrals.js';
import { isUuidLoose } from '../../../../lib/validate.js';
import { envConfig, rpc } from '../../../../packages/db/supabase-client.js';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const unavailable = () => reply({ error: 'affiliate_unavailable' }, 503);
const fields = (row, keys) => Object.fromEntries(keys.map(key => [key, row[key]]));
const summary = ['joined_at','rate_bps','referrals','orders','store_orders','net_cents','pending_cents','balance_cents','paid_cents','as_of','has_more'];
const sale = ['paid_at','available_at','channel','kind','state','rate_bps','gross_cents','net_cents','commission_cents'];

// The middleware replaces this identity header with the verified JWT subject.
// A request cannot select a creator, even if the caller is an administrator.
export async function GET(request) {
    const authId = request.headers.get('x-veyrnox-auth-id');
    if (!authId || !isUuidLoose(authId)) return reply({ error: 'not_authenticated' }, 401);
    const query = new URL(request.url).searchParams;
    const view = query.get('view') ?? 'sales';
    const page = query.get('page') ?? '0';
    if (![...query.keys()].every(key => ['view','page'].includes(key) && query.getAll(key).length === 1)
        || !['membership','sales','payments'].includes(view) || !/^(0|[1-9]\d{0,4})$/.test(page)
        || (view === 'membership' && query.has('page'))) return reply({ error: 'filters_invalid' }, 400);
    if (!referralsEnabled(process.env)) return reply({ enrolled: false });
    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return unavailable();
    const limited = await accountReadLimit(authId, cfg, { enrolled: false });
    if (limited) return limited;
    try {
        const report = await rpc('creator_affiliate_dashboard', { p_auth_id: authId, p_view: view, p_page: Number(page) }, cfg);
        if (typeof report?.enrolled !== 'boolean') return unavailable();
        if (!report.enrolled || view === 'membership') return reply({ enrolled: report.enrolled });
        // Keep a strict public projection even if the reporting function grows new fields.
        return reply({
            enrolled: true, code: normalizeReferralCode(report.code), ...fields(report, summary),
            months: report.months.map(month => fields(month, ['month','net_cents','commission_cents'])),
            rows: report.rows.map(row => fields(row, view === 'sales' ? sale : ['recorded_at','amount_cents'])),
        });
    } catch {
        console.error('[affiliate] creator report unavailable');
        return unavailable();
    }
}
