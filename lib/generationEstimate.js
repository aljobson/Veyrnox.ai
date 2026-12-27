import { billableSeconds } from './veoLiteDuration.js';
import { isCreditAmount, PRICE_UNAVAILABLE } from './creditAmount.js';

export function estimatedCredits(model, durationSeconds) {
    if (!isCreditAmount(model?.credits)) return null;
    const isVideo = typeof model.modality === 'string' && model.modality.endsWith('video');
    if (!isVideo) return model.credits;
    const seconds = durationSeconds || 5;
    if (Array.isArray(model.durations) && model.durations.length > 0 && !model.durations.includes(seconds)) return null;
    return model.credits * Math.ceil(billableSeconds(model.id, seconds) / 5);
}

/** The estimate, or the refusal that says why there is none: no valid catalog price, or a length the model does not offer. */
export function estimateOrRefusal(model, durationSeconds) {
    if (!isCreditAmount(model?.credits)) return { ok: false, status: 503, body: { error: PRICE_UNAVAILABLE } };
    const credits = estimatedCredits(model, durationSeconds);
    if (credits === null) return { ok: false, status: 400, body: { error: 'duration_not_supported', supported_durations: model.durations || [] } };
    // A valid unit price can still multiply into a total that is no longer an exact whole number.
    if (!isCreditAmount(credits)) return { ok: false, status: 503, body: { error: PRICE_UNAVAILABLE } };
    return { ok: true, credits };
}
