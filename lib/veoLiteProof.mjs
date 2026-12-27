// One fixed text-only validation. The normal atomic debit deduplicates this key
// for the account even across reloads, concurrent tabs and lost responses.
export const liteProof = Object.freeze({
    model_id: 'veo-3.1-lite-a1',
    idempotency_key: 'veo-lite-4k-delivery-v1',
    confirmed_credits: 113,
    max_charge_credits: 113,
    inputs: Object.freeze({
        duration_seconds: 4, aspect_ratio: '16:9', resolution: '4k',
    }),
});

function exact(value, spec) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        && Object.keys(value).length === Object.keys(spec).length
        && Object.entries(spec).every(([key, expected]) => typeof expected === 'object'
            ? exact(value[key], expected) : value[key] === expected);
}
export const matchesLiteProof = body => exact(body, liteProof);
