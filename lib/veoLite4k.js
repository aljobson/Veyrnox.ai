import { liteProof } from './veoLiteProof.mjs';

// Keep the validated variant separate from the unrestricted tiers so older
// clients cannot offer 4K with an image, in portrait or at another length.
const price = liteProof.confirmed_credits;
function available(row) {
    return row.id === 'veo-3.1-lite-kie' && row.provider === 'crun'
        && row.provider_endpoint === 'crun:google/veo3-1-lite-t2v' && row.modality === 'text-to-video'
        && row.credits_5s === 23 && row.active === true && row.gated_flag === false;
}

export function withLiteSize(row, capabilities) {
    if (!available(row) || capabilities?.resolutionTiers?.base !== '720p') return capabilities;
    const landscape4k = { id: '4k', label: '4K', multiplier: price / row.credits_5s, seconds: 4, aspect: '16:9' };
    return { ...capabilities, presentation: { ...capabilities.presentation, landscape4k } };
}

export function acceptsLiteSize(row, inputs, references, fromTemplate, ceiling) {
    return available(row) && inputs.resolution === '4k' && inputs.duration_seconds === 4
        && inputs.aspect_ratio === '16:9' && references === 0 && fromTemplate === false && ceiling === price;
}

// This is a request-local adapter capability, never a change to the base record.
export function withLite4k(row, record) {
    if (!available(row) || record?.tiers?.base !== '720p') return null;
    return { ...record, lite4k: true, tiers: { ...record.tiers,
        options: { ...record.tiers.options, '4k': { resolution: '4k' } },
        multipliers: { ...record.tiers.multipliers, '4k': price / row.credits_5s },
    } };
}
