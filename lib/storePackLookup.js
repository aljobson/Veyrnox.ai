/**
 * RevenueCat-only credit pack lookup (PR S, ADR-0108).
 *
 * Resolves a store product ID (e.g. ai.veyrnox.credits.156/392/1177) against
 * active store rows in public.credit_packs without any database migration.
 * Unknown, retired, or non-store product IDs return PACK_NOT_FOUND.
 */

const STORE_CHANNELS = Object.freeze(['ios', 'android']);
// Matches credit_store_purchase in 0344_store_purchases.sql:250.
const STORE_PRODUCT_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

/** Exactly one well-formed store productId query value, or null. */
export function parseStoreProductId(searchParams) {
    const values = searchParams.getAll('productId');
    if (values.length !== 1) return null;
    return STORE_PRODUCT_ID_RE.test(values[0]) ? values[0] : null;
}

/** Optional store channel ('ios' | 'android'). Absent -> { ok: true, channel: null }. */
export function parseStoreChannel(searchParams) {
    const values = searchParams.getAll('channel');
    if (values.length === 0) return { ok: true, channel: null };
    if (values.length !== 1 || !STORE_CHANNELS.includes(values[0])) {
        return { ok: false, error: 'invalid_channel' };
    }
    return { ok: true, channel: values[0] };
}

/**
 * Resolve an active store credit pack from public.credit_packs.
 * Never returns internal cost/variant columns; unknown IDs return PACK_NOT_FOUND.
 */
export async function lookupStorePack({ productId, channel = null, cfg, selectRows }) {
    if (!productId || !STORE_PRODUCT_ID_RE.test(productId)) {
        return { ok: false, code: 'PACK_NOT_FOUND' };
    }
    if (channel !== null && !STORE_CHANNELS.includes(channel)) {
        return { ok: false, code: 'INVALID_CHANNEL' };
    }
    const channelFilter = channel ? `sales_channel=eq.${channel}` : `sales_channel=in.(${STORE_CHANNELS.join(',')})`;
    const rows = await selectRows(
        'credit_packs',
        {
            columns: 'id,sales_channel,store_product_id,credits,price_usd_cents',
            filter: `active=eq.true&${channelFilter}&store_product_id=eq.${productId}&order=sales_channel.desc,id.asc`,
            limit: 2,
        },
        cfg,
    );
    const list = Array.isArray(rows) ? rows : [];
    const valid = list.filter((row) => row
        && STORE_CHANNELS.includes(row.sales_channel)
        && row.store_product_id === productId
        && Number.isSafeInteger(row.credits) && row.credits > 0
        && Number.isSafeInteger(row.price_usd_cents) && row.price_usd_cents > 0);
    valid.sort((a, b) => (STORE_CHANNELS.indexOf(a.sales_channel) - STORE_CHANNELS.indexOf(b.sales_channel))
        || String(a.id).localeCompare(String(b.id)));
    const match = valid[0];
    if (!match) return { ok: false, code: 'PACK_NOT_FOUND' };
    return {
        ok: true,
        pack: {
            id: match.id,
            sales_channel: match.sales_channel,
            store_product_id: match.store_product_id,
            credits: match.credits,
            price_usd_cents: match.price_usd_cents,
        },
    };
}
