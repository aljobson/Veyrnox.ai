import { liteProof } from './veoLiteProof.mjs';
import { select } from '../packages/db/supabase-client.js';
import { appRuntimeFlag } from './appRuntime.js';
import { capabilityFor } from './modelCapabilities.js';
import { veoI2vOffer, VEO_IMAGE_SLOT } from './veoI2v.js';

export const OWNER_PROOF_OFFERS = Object.freeze([
    'seedance-2.5-edit', 'seedance-2.5-extend',
    'veo-3.1-lite-kie',
]);
// Veo 3.1 and Veo 3.1 Fast are off sale (0724, UAT C-3): owner proof no longer opens them either.

// Identity and assurance are set by middleware after stripping incoming headers.
// Never cache the database role: revocation takes effect on the next request.
export function ownerProofCandidate(req, { modelId, env = process.env } = {}) {
    // OAuth clients must never inherit the website owner's private proof access.
    // Middleware forwards an empty string for first-party sessions.
    return !req.headers.get('x-veyrnox-auth-client-id') && appRuntimeFlag('ownerProof', env)
        && (modelId === undefined || OWNER_PROOF_OFFERS.includes(modelId))
        && !!req.headers.get('x-veyrnox-auth-id') && req.headers.get('x-veyrnox-auth-aal') === 'aal2';
}

export async function ownerProofEligible(req, cfg, options = {}) {
    if (!ownerProofCandidate(req, options)) return false;
    const { read = select } = options;
    const authId = req.headers.get('x-veyrnox-auth-id');
    try {
        const rows = await read('users', { columns: 'is_admin', filter: `auth_id=eq.${encodeURIComponent(authId)}`, limit: 1 }, cfg);
        return Array.isArray(rows) && rows.length === 1 && rows[0]?.is_admin === true;
    } catch { return false; }
}

// This capability is scoped to the authenticated request. Never return it from
// ownerProofCapability, which is also used for model discovery on other devices.
export function liteProofCapability(row, eligible) {
    if (!eligible || row.id !== 'veo-3.1-lite-kie' || row.provider !== 'crun'
        || row.provider_endpoint !== 'crun:google/veo3-1-lite-t2v' || row.modality !== 'text-to-video'
        || row.credits_5s !== 23 || row.active !== true || row.gated_flag !== false) return null;
    const record = capabilityFor(row.provider_endpoint);
    if (!record?.tiers || record.tiers.base !== '720p') return null;
    return { ...record, liteProof: true, tiers: { ...record.tiers,
        options: { ...record.tiers.options, '4k': { resolution: '4k' } },
        multipliers: { ...record.tiers.multipliers, '4k': liteProof.confirmed_credits / row.credits_5s },
    } };
}

export function ownerProofCapability(row, eligible) {
    const record = capabilityFor(row.provider_endpoint);
    const variant = veoI2vOffer(row.id);
    if (!eligible || !record || !variant || row.provider !== 'crun'
        || row.provider_endpoint !== `crun:${variant.model.replace(/-i2v$/, '-t2v')}`) return record;
    return { ...record, media: { ...record.media, image: { ...VEO_IMAGE_SLOT } } };
}
