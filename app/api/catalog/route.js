import { catalogOutput } from '../../../lib/veoLiteDuration.js';
import { VEO_I2V_CATALOG_TTL_SECONDS } from '../../../lib/veoI2vCatalog.js';
import { anyVeoI2vEnabled } from '../../../lib/veoI2v.js';
import { envConfig as r2EnvConfig } from '../../../packages/adapters/r2.js';
import { loadTemplateSwapClip, loadTemplateSwapRow, loadSwapOptionList } from '../../../lib/templateSwapClipGate.js';
import { TEMPLATE_SWAP_ROW } from '../../../app/veyrnox/_lib/templateSwapRow.js';
import { TEMPLATE_SWAP_CLIPS, TEMPLATE_SWAP_CLIP_MODEL } from '../../../app/veyrnox/_lib/templateSwapClips.js';
import { loadTemplateClip } from '../../../lib/templateClipGate.js';
/**
 * GET /api/catalog — public model catalog (active rows only).
 *
 * Unauthenticated by design: this is the price list the marketing tiles
 * and the studio model picker read. Lives outside /api/v1 so the auth
 * middleware doesn't gate it. Never exposes provider_cost_per_unit —
 * that's our margin, not the customer's business.
 *
 * Response: { models: [{ id, name, modality, credits, gated, durations, capabilities }] }
 * Cached for 5 minutes (lib/publicCatalog.js); catalog changes are
 * migrations, not per-request state.
 */

import { loadSwapScene } from '../../../lib/swapSceneGate.js';
import { NextResponse } from 'next/server';
import { envConfig } from '../../../packages/db/supabase-client.js';
import { readPublicCatalogWithStatus, CATALOG_TTL_SECONDS } from '../../../lib/publicCatalog.js';
import { withPublicModelIds } from '../../../lib/publicModelIds.js';

export async function GET(req) {
    const cfg = envConfig();
    // The curated swap row: the row's live cards ({ id, credits }), [] while the swap switch is off. Discovery only, so it may sit in the
    // edge cache briefly; opening a card still runs the uncached per-template check above.
    if (req?.url && new URL(req.url).searchParams.has('template_swap_row')) {
        const items = await loadTemplateSwapRow(TEMPLATE_SWAP_ROW.map(row => row.id), cfg, { r2cfg: r2EnvConfig() });
        return NextResponse.json({ items }, { headers: { 'cache-control': 'public, max-age=30, s-maxage=60' } });
    }
    // Every live swap template and its price ({ id, credits, model }), so a template card shows the offer its page charges.
    // Same gate and cache as the row; [] while the swap switch is off.
    if (req?.url && new URL(req.url).searchParams.has('template_swaps')) {
        try {
            // KLING-V4-DEFAULT-01 (D5): `options=1` asks for each item's option list (the website). Without it the answer is the base answer:
            // credits stay the O1 price the app is charged, and nothing else is added. Options add no price change to the item itself.
            const wantOptions = new URL(req.url).searchParams.get('options') === '1';
            const items = await loadTemplateSwapRow(TEMPLATE_SWAP_CLIPS, cfg, { r2cfg: r2EnvConfig(), strict: true, options: wantOptions });
            return NextResponse.json({ items: items.map(item => ({ ...item, model: TEMPLATE_SWAP_CLIP_MODEL })) }, { headers: { 'cache-control': 'public, max-age=30, s-maxage=60' } });
        } catch {
            console.error('[api/catalog] template_swaps_unavailable');
            return NextResponse.json({ error: 'template_swaps_unavailable' }, { status: 503, headers: { 'cache-control': 'no-store' } });
        }
    }
    const templateSwapId = req?.url ? new URL(req.url).searchParams.get('template_swap') : null;
    if (templateSwapId !== null) {
        const clip = await loadTemplateSwapClip(templateSwapId, cfg, { r2cfg: r2EnvConfig() });
        const headers = { 'cache-control': 'no-store' };
        // KLING-V4-DEFAULT-01 (D10): the option list is added only when asked with options=1 (the website). Without it the answer is the
        // base answer, byte for byte, with the switch on or off, so an app that does not know `options` keeps submitting.
        const wantOptions = new URL(req.url).searchParams.get('options') === '1';
        const options = clip && wantOptions ? await loadSwapOptionList(clip, cfg) : null;
        return clip ? NextResponse.json(options ? { ...clip.template, options } : clip.template, { headers })
            : NextResponse.json({ error: 'template_swap_not_found' }, { status: 404, headers });
    }
    // A scene lookup is public catalog data, never caller identity or source media.
    // Keep it uncached: a paused offer or removed manifest must disappear immediately.
    const templateId = req?.url ? new URL(req.url).searchParams.get('template_clip') : null;
    if (templateId !== null) {
        const clip = await loadTemplateClip(templateId, cfg);
        const headers = { 'cache-control': 'no-store' };
        return clip ? NextResponse.json(clip.template, { headers })
            : NextResponse.json({ error: 'template_clip_not_found' }, { status: 404, headers });
    }
    const swapId = req?.url ? new URL(req.url).searchParams.get('swap') : null;
    if (swapId !== null) {
        const swap = await loadSwapScene(swapId, cfg);
        const headers = { 'cache-control': 'no-store' };
        return swap ? NextResponse.json(swap.scene, { headers })
            : NextResponse.json({ error: 'swap_scene_not_found' }, { status: 404, headers });
    }
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) {
        return NextResponse.json({ error: 'not_configured' }, { status: 503 });
    }

    let models;
    let stale = false;
    try {
        // Ids leave here supplier-neutral (lib/publicModelIds.js); the gateway accepts both forms.
        const catalog = await readPublicCatalogWithStatus({ cfg });
        models = withPublicModelIds(catalog.models).map(catalogOutput);
        stale = catalog.stale === true;
    } catch (err) {
        console.error('[api/catalog] select failed:', err);
        return NextResponse.json({ error: 'internal' }, { status: 502 });
    }

    return NextResponse.json(
        stale ? { models, stale: true } : { models },
        {
            headers: {
                'Cache-Control': stale
                    ? 'no-store'
                    : anyVeoI2vEnabled()
                        ? `public, max-age=${VEO_I2V_CATALOG_TTL_SECONDS}, s-maxage=${VEO_I2V_CATALOG_TTL_SECONDS}`
                        : `public, max-age=60, s-maxage=${CATALOG_TTL_SECONDS}, stale-while-revalidate=60`,
            },
        },
    );
}
