/**
 * Server-only catalog rows that customers never see (ADR-0351 amendment 21).
 *
 * `kling-o1-swap-crun` serves validated template swaps. Clients keep sending and receiving the offer they already
 * know, `kling-o1-reference`, so every response that carries a job's model id passes through `clientModelId`.
 * Not imported by client code: the private id must not enter a browser or app bundle.
 */
export const TEMPLATE_SWAP_CRUN_MODEL = 'kling-o1-swap-crun';
export const TEMPLATE_SWAP_CRUN_ENDPOINT = 'crun:kling/o1-r2v';
// The same swap at 1080p (amendment 22). Dispatched only while the `templateSwapCrun1080` runtime key is on.
export const TEMPLATE_SWAP_CRUN_1080_MODEL = 'kling-o1-swap-crun-1080';
export const TEMPLATE_SWAP_CRUN_1080_ENDPOINT = 'crun:kling/o1-r2v-1080';
// Kling v3 Omni for the same swap (amendment 24). Dispatched only when the caller sends the `v4` model key with the `templateSwapOptions` switch on (KLING-V4-DEFAULT-01).
export const TEMPLATE_SWAP_CRUN_V3_MODEL = 'kling-v3-omni-swap-crun';
export const TEMPLATE_SWAP_CRUN_V3_ENDPOINT = 'crun:kling/v3-omni-r2v';
// Kling 4.0 for the same swap (amendment 24), same setting. It costs us more, so it has its own price instead of the public offer's.
export const TEMPLATE_SWAP_CRUN_V4_MODEL = 'kling-v4-swap-crun';
export const TEMPLATE_SWAP_CRUN_V4_ENDPOINT = 'crun:kling/v4-r2v';
export const TEMPLATE_SWAP_CRUN_V4_CREDITS = 255;
export const CRUN_CATALOG_TEMPLATE_MODELS = Object.freeze([
    'crun-catalog-kling-template', 'crun-catalog-seedance-template', 'crun-catalog-vidu-template',
]);

// Own-voice cloning (ADR-0404) has its own page and saved-voice store, so no picker, app or developer list offers it.
export const OWN_VOICE_MODEL = 'qwen3-own-voice';

const CLIENT_MODEL = Object.freeze({ [TEMPLATE_SWAP_CRUN_MODEL]: 'kling-o1-reference', [TEMPLATE_SWAP_CRUN_1080_MODEL]: 'kling-o1-reference',
    [TEMPLATE_SWAP_CRUN_V3_MODEL]: 'kling-o1-reference', [TEMPLATE_SWAP_CRUN_V4_MODEL]: 'kling-o1-reference',
    [OWN_VOICE_MODEL]: OWN_VOICE_MODEL,
    ...Object.fromEntries(CRUN_CATALOG_TEMPLATE_MODELS.map(id => [id, 'catalog-template'])),
});

export const isPrivateModelId = id => typeof id === 'string' && Object.hasOwn(CLIENT_MODEL, id);
export const clientModelId = id => (isPrivateModelId(id) ? CLIENT_MODEL[id] : id);

/** The same rows with a private `model_id` replaced. Rows without one are returned as they are. */
export function withClientModelIds(rows) {
    return Array.isArray(rows)
        ? rows.map(row => (row && typeof row === 'object' && isPrivateModelId(row.model_id) ? { ...row, model_id: clientModelId(row.model_id) } : row))
        : rows;
}
