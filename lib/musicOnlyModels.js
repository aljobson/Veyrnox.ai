import { internalModelId } from './publicModelIds.js';

// Models that only make songs. POST /api/v1/generations refuses them (409
// music_generation_required) and Create sends their links to Music.
export const MUSIC_ONLY_MODEL_IDS = new Set(['ace-step', 'ace-step-1.5']);
export const isMusicOnlyModel = (id) => MUSIC_ONLY_MODEL_IDS.has(id);

/** Where a Create link for a song model belongs, or null when Create owns it. */
export const musicArrivalHref = (modelParam) => (isMusicOnlyModel(internalModelId(modelParam)) ? '/app/music/create' : null);
