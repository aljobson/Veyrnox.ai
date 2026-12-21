// Crun twins of kie video offers (owner decision 2026-12-21; migration 0725): Seedance 2.0 photo to video. The record sells
// exactly what the kie record it replaces sells (lib/additionalModelCapabilities.js): the same lengths, shapes and picture
// limits; the prompt limit offered is the lower of the two routes (lib/promptRouteLimits.js). The builder refuses anything
// else before a paid call: Crun's provider check runs no checkInputs.
// Contract read 2026-12-21: docs.crun.ai/models/seedance/2-0/image-to-video.json.
export const SEEDANCE_I2V_MODEL = 'bytedance/seedance2-0-i2v';
export const CRUN_VIDEO_TWIN_MODELS = Object.freeze([SEEDANCE_I2V_MODEL]);

const SEEDANCE_DOCS = 'https://docs.crun.ai/models/seedance/2-0/image-to-video.json';

const SEEDANCE_PROMPT_MAX = 30000;
const SEEDANCE_PROMPT_MIN = 3; // The kie offer's own floor, kept so both routes admit the same prompts.
const SEEDANCE_ASPECTS = Object.freeze(['1:1', '4:3', '3:4', '16:9', '9:16', '21:9']);
const TWO_LENGTHS = new Set([5, 10]);

const isHttps = (value) => {
    try { return typeof value === 'string' && new URL(value).protocol === 'https:'; } catch { return false; }
};
const refuseOther = (inputs, allowed) => {
    const extra = Object.keys(inputs).find(key => !allowed.has(key));
    return extra ? { ok: false, error: `inputs_key_not_allowed:${extra.slice(0, 32)}` } : null;
};
const promptOf = (inputs, max, min = 1) => {
    const prompt = typeof inputs.prompt === 'string' ? inputs.prompt.trim() : '';
    return prompt.length >= min && prompt.length <= max ? prompt : null;
};

/** Seedance 2.0 photo to video: one start frame, 5 or 10 s, 720p, sound on, six shapes (16:9 when none is chosen). */
function buildSeedanceI2v(inputs) {
    const refused = refuseOther(inputs, new Set(['prompt', 'aspect_ratio', 'duration_seconds', 'image_url']));
    if (refused) return refused;
    const prompt = promptOf(inputs, SEEDANCE_PROMPT_MAX, SEEDANCE_PROMPT_MIN);
    if (prompt === null) return { ok: false, error: 'inputs_invalid:prompt' };
    const images = Array.isArray(inputs.image_url) ? inputs.image_url : inputs.image_url === undefined ? [] : [inputs.image_url];
    if (images.length > 1) return { ok: false, error: 'source_count_exceeded' };
    if (images.length !== 1 || !isHttps(images[0])) return { ok: false, error: 'inputs_invalid:image_url' };
    const seconds = inputs.duration_seconds ?? 5;
    if (!TWO_LENGTHS.has(seconds)) return { ok: false, error: 'duration_not_supported' };
    const aspect = inputs.aspect_ratio ?? '16:9';
    if (!SEEDANCE_ASPECTS.includes(aspect)) return { ok: false, error: 'inputs_invalid:aspect_ratio' };
    return { ok: true, body: { model: SEEDANCE_I2V_MODEL, input: {
        prompt, img_urls: [images[0]], duration: seconds, resolution: '720p', aspect_ratio: aspect, audio: true,
    } } };
}

const BUILDERS = Object.freeze({ [SEEDANCE_I2V_MODEL]: buildSeedanceI2v });

export function buildCrunVideoTwinRequest(model, inputs) {
    if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return { ok: false, error: 'inputs_invalid' };
    return Object.hasOwn(BUILDERS, model) ? BUILDERS[model](inputs) : { ok: false, error: 'provider_unsupported' };
}

const enumOf = values => ({ type: 'enum', values: [...values] });
const promptRule = max => ({ type: 'string', max, required: true });

export const CRUN_SEEDANCE_I2V_CAPABILITY = Object.freeze({
    provider: 'crun', kind: 'video', verifiedAt: '2026-12-21', verification: SEEDANCE_DOCS,
    inputs: { prompt: promptRule(SEEDANCE_PROMPT_MAX), aspect_ratio: enumOf(SEEDANCE_ASPECTS) },
    rename: {},
    media: {
        image: { field: 'img_urls', required: true, list: true, max: 1, label: 'Reference pictures', verifiedAt: '2026-12-21', verification: SEEDANCE_DOCS,
            minSide: 300, maxSide: 6000, minAspect: 0.4, maxAspect: 2.5, maxBytesExclusive: 30000000 },
    },
    lengths: { field: 'duration', map: { 5: 5, 10: 10 } },
    defaults: { aspect_ratio: '16:9' }, fixed: { model: SEEDANCE_I2V_MODEL, resolution: '720p', audio: true }, assumes: { generate_audio: true },
    validate: inputs => typeof inputs.prompt === 'string' && inputs.prompt.trim().length >= SEEDANCE_PROMPT_MIN
        ? { ok: true }
        : { ok: false, error: 'inputs_invalid:prompt' },
});
