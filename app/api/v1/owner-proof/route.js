import { imageListings } from '../../../../lib/seedImageListings.mjs';
import { seedEstimate } from '../../../../lib/seedEstimate.mjs';
import { withLiteSize } from '../../../../lib/veoLite4k.js';
import { FRAME_OFFER, acceptsFramePair, withEndFrame } from '../../../../lib/klingFrames.js';
import { ownerProofReceipts } from '../../../../lib/ownerProofReceipts.js';
import { NextResponse } from 'next/server';
import { envConfig, select } from '../../../../packages/db/supabase-client.js';
import { OWNER_PROOF_OFFERS, ownerProofEligible, ownerProofCapability } from '../../../../lib/ownerProof.js';
import { lengthsFor, publicCapabilities } from '../../../../lib/modelCapabilities.js';
import { publicModelName } from '../../../../lib/publicCatalog.js';
import { publicModelId } from '../../../../lib/publicModelIds.js';
import { veoI2vOffer } from '../../../../lib/veoI2v.js';
import { veoI2vAvailable } from '../../../../lib/veoI2vAdmission.js';

const reply = (body, status = 200) => NextResponse.json(body, {
    status, headers: { 'cache-control': 'private, no-store', vary: 'Authorization, Cookie' },
});
export async function GET(req) {
    if (!req.headers.get('x-veyrnox-auth-id')) return reply({ error: 'not_authenticated' }, 401);
    const cfg = envConfig();
    if (req.url && new URL(req.url).searchParams.get('review') === 'receipts') {
        try {
            const result = await ownerProofReceipts(req, cfg, { includeTrials: true });
            return result ? reply(result) : reply({ error: 'model_not_found' }, 404);
        } catch { return reply({ error: 'receipt_lookup_failed' }, 502); }
    }
    if (!await ownerProofEligible(req, cfg)) return reply({ error: 'model_not_found' }, 404);
    const params = req.url && new URL(req.url).searchParams;
    const review = params && params.get('review');
    if (review === 'image-listings') {
        const listings = await imageListings();
        return listings ? reply({ listings }) : reply({ error: 'directory_unavailable' }, 502);
    }
    if (review === 'seed' || review === 'seed-direct') {
        const draft = params.get('settings');
        if (!draft || draft.length > 1024) return reply({ error: 'invalid_settings' }, 400);
        let plan;
        try { plan = JSON.parse(draft); } catch { return reply({ error: 'invalid_settings' }, 400); }
        const check = await seedEstimate(plan, { direct: review === 'seed-direct' });
        return check ? reply(check) : reply({ error: 'estimate_unavailable' }, 422);
    }
    try {
        const rows = await select('model_catalog', {
            columns: 'id,name,modality,credits_5s,provider,provider_endpoint,active,gated_flag',
            filter: `id=in.(${[...OWNER_PROOF_OFFERS, FRAME_OFFER].join(',')})`,
        }, cfg);
        const models = [];
        for (const row of rows) {
            const frames = acceptsFramePair(row);
            if (!frames && !OWNER_PROOF_OFFERS.includes(row.id)) continue;
            if (row.id.startsWith('seedance-2.5-') && (row.provider !== 'crun'
                || row.provider_endpoint !== `crun:bytedance/seedance2-5-r2v:${row.id.endsWith('-edit') ? 'edit' : 'extend'}`)) continue;
            const base = ownerProofCapability(row, true);
            const record = frames ? withEndFrame(base) : base;
            if (!record || record.provider !== row.provider) continue;
            if (veoI2vOffer(row.id) && !await veoI2vAvailable(row, cfg, { ownerProof: true })) continue;
            models.push({ id: publicModelId(row.id), name: publicModelName(row.name), modality: row.modality,
                credits: row.credits_5s, gated: false, bestValue: row.provider === 'crun',
                durations: lengthsFor(record), capabilities: withLiteSize(row, publicCapabilities(record)) });
        }
        return reply({ models });
    } catch { return reply({ error: 'catalog_lookup_failed' }, 502); }
}
