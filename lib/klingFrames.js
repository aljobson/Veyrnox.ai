import { appRuntimeFlag } from './appRuntime.js';

export const publicFramePairs = () => appRuntimeFlag('klingEndFrame');

// Standard single shot only. Keep the existing rate, route, account and upload checks.
export const FRAME_OFFER = 'kling-3.0-standard-i2v';
export function acceptsFramePair(row) {
    return row?.id === FRAME_OFFER && row.active === true && row.gated_flag === false
        && row.provider === 'crun' && row.provider_endpoint === 'crun:kling/v3-std' && row.credits_5s === 105;
}

// Both slots are signed independently. Only the adapter combines them in first/last order.
export function withEndFrame(record) {
    if (!record?.media?.image || record.fixed?.mode !== 'std' || record.fixed?.multi_shots !== false) return record;
    const endImage = { ...record.media.image, required: false, verifiedAt: '2026-12-27' };
    return { ...record, media: { ...record.media, endImage } };
}
