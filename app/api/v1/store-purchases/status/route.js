/**
 * GET /api/v1/store-purchases/status?transactionId=... — whether a store pack the caller paid for was credited (ADR-0108).
 *
 * Answers { status: 'credited' | 'pending' | 'unknown' } and nothing else. Read-only: it never writes, and it never
 * touches prices, charges, the webhook or the purchase flow. Only the caller's own top-up can answer credited or
 * pending; another account's transaction answers exactly like one we have never seen.
 *
 * Off (404) until store recording is switched on (lib/storeBilling.js). Identity is the middleware-verified header only.
 * 400 transaction_id_invalid, 401 not_authenticated, 429 rate_limited, 503 temporarily_unavailable.
 */
import { NextResponse } from 'next/server';
import { select, envConfig } from '../../../../../packages/db/supabase-client.js';
import { accountReadLimit } from '../../../../../lib/accountReadLimit.js';
import { storeBillingEnabled } from '../../../../../lib/storeBilling.js';
import { storeOrderIds, parseTransactionId, purchaseStatus } from '../../../../../lib/storePurchaseStatus.js';

import { isUuidLoose } from '../../../../../lib/validate.js';
const NO_STORE = { 'Cache-Control': 'no-store' };
const json = (body, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

export async function GET(req) {
    if (!storeBillingEnabled()) return json({ error: 'not_found' }, 404);
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId || !isUuidLoose(authId)) return json({ error: 'not_authenticated' }, 401);

    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return json({ error: 'gateway_not_configured' }, 503);

    // The account read bucket, before any lookup. A missing account answers unknown.
    const limited = await accountReadLimit(authId, cfg, { status: 'unknown' });
    if (limited) return limited;

    const transactionId = parseTransactionId(new URL(req.url).searchParams);
    if (!transactionId) return json({ error: 'transaction_id_invalid' }, 400);

    try {
        // Both values are validated above: authId is a UUID and transactionId has no filter syntax in it.
        const [user] = await select('users', { columns: 'id', filter: `auth_id=eq.${authId}`, limit: 1 }, cfg);
        if (!user) return json({ status: 'unknown' });
        const ids = storeOrderIds(transactionId);
        const rows = await select('top_ups', {
            columns: 'status',
            filter: `order_id=in.(${ids.ios},${ids.android})&user_id=eq.${user.id}`,
            limit: 2,
        }, cfg);
        return json({ status: purchaseStatus(rows) });
    } catch (err) {
        console.error('[store-purchases] status failed:', err && err.message);
        return json({ error: 'temporarily_unavailable' }, 503);
    }
}
