// Fixed website-owner calibration orders. No uploads, arbitrary prompts,
// alternate settings or caller-chosen retry keys. Use the normal atomic debit.
function trial(id, name, model, size, credits, prompt) {
    const image = size === '1K';
    const inputs = image ? { prompt, aspect_ratio: '1:1' } : { prompt, aspect_ratio: '16:9', duration_seconds: 5 };
    const order = { model_id: id, idempotency_key: 'native-check-' + id + '-v1',
        confirmed_credits: credits, max_charge_credits: credits, inputs: Object.freeze(inputs) };
    return Object.freeze({ id, name, model, size, credits, image, order: Object.freeze(order) });
}
export const nativeTrials = Object.freeze([
    trial('happywan-prime', 'HappyWan Prime', 'happywan-prime-t2v', '720p', 173,
        'A green glass hummingbird ornament swings slowly on a fine thread above a terracotta table. Late sunlight, realistic moving caustics, single continuous shot. Soft wind only, no music or lettering.'),
    trial('kling-4.5-preview', 'Kling 4.5 Preview', 'kling/4-5-preview-t2v', '480p', 90,
        'A small orange paper boat glides across a shallow emerald pool. The camera tracks the boat from the side as ripples spread in golden sunlight. Natural movement, no text or music.'),
    trial('muse-video-2', 'Muse Video 2.0', 'muse-video-2-t2v', '720p', 23,
        'A polished copper spinning top rotates and slows on a green slate tile. Cinematic macro photograph in motion, warm side light, soft real spinning sounds. No music or text.'),
    trial('gpt-image-2.6', 'GPT Image 2.6', 'openai/gpt-image-2-6', '1K', 3,
        'An emerald ceramic teapot with an orange handle on pale travertine, soft morning light and a long delicate shadow. Photorealistic square editorial still life, no lettering.'),
    trial('gpt-image-2.5', 'GPT Image 2.5', 'openai/gpt-image-2-5', '1K', 3,
        'A tangerine and two green leaves on a folded linen cloth beside a small blown glass vase. Photorealistic square studio still life, natural sunlight, no lettering.'),
]);

function same(actual, expected) {
    return actual !== null && typeof actual === 'object' && !Array.isArray(actual)
        && Object.keys(actual).length === Object.keys(expected).length
        && Object.entries(expected).every(([key,value]) => key === 'inputs' ? same(actual[key],value) : actual[key] === value);
}
export function trialRequest(body) {
    return nativeTrials.find(item => item.id === body?.model_id && same(body, item.order)) || null;
}

export function trialMatchesRow(item, row) {
    return row?.id === item.id && row.provider === 'crun' && row.provider_endpoint === 'crun:' + item.model
        && row.active === false && row.gated_flag === true && row.credits_5s === item.credits
        && row.modality === (item.image ? 'text-to-image' : 'text-to-video');
}

// Called only after the receipts endpoint verified admin, assurance, feature flag and ownership.
export async function availableTrials(owner, read, cfg) {
    const ids = nativeTrials.map(item => item.id).join(',');
    const [catalog, submitted] = await Promise.all([
        read('model_catalog', { columns: 'id,provider,provider_endpoint,credits_5s,modality,active,gated_flag',
            filter: 'active=eq.false&gated_flag=eq.true&id=in.(' + ids + ')' }, cfg),
        read('jobs', { columns: 'idempotency_key', filter: 'user_id=eq.' + encodeURIComponent(owner) +
            '&idempotency_key=in.(' + nativeTrials.map(item => item.order.idempotency_key).join(',') + ')' }, cfg),
    ]);
    if (!Array.isArray(catalog) || !Array.isArray(submitted)) return [];
    return nativeTrials.filter(item => catalog.some(row => trialMatchesRow(item,row))
        && !submitted.some(job => job.idempotency_key === item.order.idempotency_key))
        .map(({ name, size, order }) => ({ name, size, order }));
}
