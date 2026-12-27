/**
 * GET /api/v1/store-purchases/pack?productId=...[&channel=ios|android]
 *
 * Read-only RevenueCat store product lookup against existing public.credit_packs
 * (no new migration). Resolves active store product IDs (e.g.
 * ai.veyrnox.credits.156 / 392 / 1177) to their pack; unknown or inactive IDs
 * return 404 PACK_NOT_FOUND.
 *
 * Off (404) until store recording is switched on (lib/storeBilling.js). Identity is the
 * middleware-verified x-veyrnox-auth-id header only.
 */
import { NextResponse } from 'next/server';
import { select, envConfig } from '../../../../../packages/db/supabase-client.js';
import { accountReadLimit } from '../../../../../lib/accountReadLimit.js';
import { storeBillingEnabled } from '../../../../../lib/storeBilling.js';
import { lookupStorePack, parseStoreChannel, parseStoreProductId } from '../../../../../lib/storePackLookup.js';
import { isUuidLoose } from '../../../../../lib/validate.js';

const NO_STORE = { 'Cache-Control': 'no-store' };
const json = (body, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

export async function GET(req) {
    if (!storeBillingEnabled()) return json({ error: 'not_found' }, 404);
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId || !isUuidLoose(authId)) return json({ error: 'not_authenticated' }, 401);

    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return json({ error: 'gateway_not_configured' }, 503);

    let limited;
    try {
        limited = await accountReadLimit(authId, cfg, { error: 'account_unavailable' }, 404);
    } catch (err) {
        console.error('[store-purchases] pack rate limit failed:', err && err.message);
        return json({ error: 'temporarily_unavailable' }, 503);
    }
    if (limited) return limited;

    const searchParams = new URL(req.url).searchParams;
    const productId = parseStoreProductId(searchParams);
    if (!productId) return json({ error: 'product_id_invalid' }, 400);

    const parsedChannel = parseStoreChannel(searchParams);
    if (!parsedChannel.ok) return json({ error: parsedChannel.error }, 400);

    try {
        const result = await lookupStorePack({
            productId,
            channel: parsedChannel.channel,
            cfg,
            selectRows: select,
        });
        if (!result.ok) return json({ error: result.code }, 404);
        return json({ pack: result.pack });
    } catch (err) {
        console.error('[store-purchases] pack lookup failed:', err && err.message);
        return json({ error: 'temporarily_unavailable' }, 503);
    }
}
