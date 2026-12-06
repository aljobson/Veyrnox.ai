import { CRUN_MUSIC_OFFER_NAMES, CRUN_SUNO_MODEL_LABELS, MUSIC_CRUN_CONTRACT } from './musicCrunContract.js';

export const MCP_MUSIC_PLAYLIST_MAX_SONGS = 75;

export const MCP_MUSIC_MODEL_ID_NOTE = 'model_id is the Veyrnox catalog id, not the engine that makes the track; '
    + 'show model_name to the user, and engine_label when present.';

/** Customer-facing names for a Music result: model_name always, engine_label for a Crun quote that names its mode. */
export function musicModelLabels({ modelId, providerContract, sunoModel } = {}) {
    const modelName = CRUN_MUSIC_OFFER_NAMES[modelId];
    const engineLabel = providerContract === MUSIC_CRUN_CONTRACT ? CRUN_SUNO_MODEL_LABELS[sunoModel] : undefined;
    return {
        ...(modelName ? { model_name: modelName } : {}),
        ...(engineLabel ? { engine_label: engineLabel } : {}),
    };
}

const REQUEST_PENDING = new Set(['debited', 'running']);
const REQUEST_TERMINAL = new Set(['partial', 'succeeded', 'failed', 'refunded']);
const CANDIDATE_PENDING = new Set(['queued', 'running']);

/** True only while another owned generation read could still change this request. */
export function musicGenerationPending(generation) {
    if (REQUEST_TERMINAL.has(generation?.state)) return false;
    if (REQUEST_PENDING.has(generation?.state)) return true;
    return Array.isArray(generation?.candidates)
        && generation.candidates.some((candidate) => CANDIDATE_PENDING.has(candidate?.state));
}

export function musicAssetError(response, data) {
    const header = Number(response?.headers?.get?.('retry-after'));
    const body = Number(data?.retry_after_seconds);
    const retryAfter = Number.isInteger(body) && body > 0
        ? body : Number.isInteger(header) && header > 0 ? header : null;
    return {
        error: data?.error || `http_${response?.status || 500}`,
        status: response?.status || 500,
        ...(retryAfter ? { retry_after_seconds: retryAfter } : {}),
    };
}
