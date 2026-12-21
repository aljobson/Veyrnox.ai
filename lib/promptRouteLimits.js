/**
 * The prompt limit a customer is offered for a model that more than one route can serve: the lowest limit among those
 * routes, so a prompt accepted at admission still fits if the job moves to a standby supplier.
 *
 * Only models with two or more prompt-taking routes are listed; a model with one route already offers that route's own
 * limit. Order is the priority order in model_routes. packages/db/crun-image-audio-primary.acceptance.test.ts compares this
 * table with the migrated model_routes, so adding a route in a migration without adding it here fails in CI.
 */
import { capabilityFor } from './modelCapabilities.js';

export const PROMPT_ROUTES = Object.freeze({
    'ace-step': ['crun:suno/music-generate', 'fal-ai/ace-step'],
    'ace-step-1.5': ['crun:suno/music-generate', 'fal-ai/ace-step-1.5'],
    'flux-2-pro': ['crun:flux-2-pro', 'fal-ai/flux-2-pro'],
    'flux-2-pro-1k-kie': ['crun:flux-2-pro-no-seed', 'market:flux-2/pro-text-to-image'],
    'hailuo-02-kie': ['crun:minimax/hailuo-02', 'market:hailuo/02-text-to-video-standard'],
    'kling-2.6-pro-kie': ['crun:kling/v2-6', 'market:kling-2.6/text-to-video', 'higgsfield:kling-video/v2.6/pro/text-to-video'],
    'kling-3.0-i2v': ['crun:kling/v3', 'fal-ai/kling-video/v3/pro/image-to-video'],
    'kling-3.0-i2v-kie': ['crun:kling/v3', 'market:kling-3.0/video', 'higgsfield:kling-video/v3.0/pro/image-to-video'],
    'kling-3.0-standard-i2v': ['crun:kling/v3-std', 'fal-ai/kling-video/v3/standard/image-to-video'],
    'kling-avatar-v2': ['crun:kling/avatar', 'fal-ai/kling-video/ai-avatar/v2/standard'],
    'nano-banana-kie': ['crun:google/nano-banana', 'market:google/nano-banana'],
    'nano-banana-pro-edit-grsai': ['crun:google/nano-banana-pro-edit', 'grsai:nano-banana-pro-edit'],
    'nano-banana-pro-grsai': ['crun:google/nano-banana-pro', 'grsai:nano-banana-pro', 'market:nano-banana-pro'],
    'qwen-3-tts-voice-design': ['crun:qwen3-tts/voice-design', 'fal-ai/qwen-3-tts/voice-design/1.7b'],
    'seedance-2.0-fast': ['crun:bytedance/seedance2-0-fast-t2v', 'bytedance/seedance-2.0-fast'],
    'seedance-2.0-photo-kie': ['crun:bytedance/seedance2-0-i2v', 'market:bytedance/seedance-2'],
    'seedance-2.0-reference': ['crun:bytedance/seedance2-0-r2v', 'bytedance/seedance-2.0/reference-to-video'],
    'seedream-4': ['crun:bytedance/seedream-4', 'fal-ai/bytedance/seedream/v4/text-to-image'],
    'veo-3.1-fast-kie': ['crun:google/veo3-1-fast-t2v', 'veo:veo3_fast'],
    'veo-3.1-kie': ['crun:google/veo3-1-t2v', 'veo:veo3'],
    'veo-3.1-lite-kie': ['crun:google/veo3-1-lite-t2v', 'veo:veo3_lite'],
    'wan-2.5-kie': ['crun:wan/2-5-preview-t2v', 'market:wan/2-5-text-to-video'],
});

/** The lowest prompt limit among the model's routes, or null for a model that is not listed. */
export function routePromptMax(modelId) {
    if (typeof modelId !== 'string' || !Object.hasOwn(PROMPT_ROUTES, modelId)) return null;
    const limits = PROMPT_ROUTES[modelId].map(endpoint => capabilityFor(endpoint)?.inputs?.prompt?.max).filter(Number.isInteger);
    return limits.length ? Math.min(...limits) : null;
}

/** The record as offered for this model: itself, or a copy whose prompt limit is lowered to the lowest route's. */
export function withRoutePromptLimit(modelId, record) {
    const max = routePromptMax(modelId), own = record?.inputs?.prompt;
    if (max === null || !own || !(own.max > max)) return record;
    return { ...record, inputs: { ...record.inputs, prompt: { ...own, max } } };
}

/** True when the prompt, as it is sent (trimmed), is longer than the record's limit. */
export function promptOverLimit(record, inputs) {
    const max = record?.inputs?.prompt?.max;
    return Number.isInteger(max) && typeof inputs?.prompt === 'string' && inputs.prompt.trim().length > max;
}
