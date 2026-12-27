// Crun twins of three kie video offers (owner decision 2026-12-21): Seedance 2.0 photo to video (migration 0725),
// Hailuo 02 and Wan 2.5 (migration 0727). The original media limits remain.
// CRUN offers extra Wan sizes and ratios. Backup routes check their own controls. Prompt limits use the lower of the two routes
// (lib/promptRouteLimits.js). The builders refuse anything else before a paid call: Crun's provider check runs no checkInputs.
// Contracts read 2026-12-21: docs.crun.ai/models/seedance/2-0/image-to-video.json, /minimax/hailuo-02.json and
// /wan/2-5-preview-text-to-video.json.
export const SEEDANCE_I2V_MODEL = 'bytedance/seedance2-0-i2v';
export const HAILUO_02_MODEL = 'minimax/hailuo-02';
export const WAN_25_MODEL = 'wan/2-5-preview-t2v';
export const CRUN_VIDEO_TWIN_MODELS = Object.freeze([SEEDANCE_I2V_MODEL, HAILUO_02_MODEL, WAN_25_MODEL]);

const SEEDANCE_DOCS = 'https://docs.crun.ai/models/seedance/2-0/image-to-video.json';
const HAILUO_DOCS = 'https://docs.crun.ai/models/minimax/hailuo-02.json';
const WAN_DOCS = 'https://docs.crun.ai/models/wan/2-5-preview-text-to-video.json';

const SEEDANCE_PROMPT_MAX = 30000;
const SEEDANCE_PROMPT_MIN = 3; // The kie offer's own floor, kept so both routes admit the same prompts.
const SEEDANCE_ASPECTS = Object.freeze(['1:1', '4:3', '3:4', '16:9', '9:16', '21:9']);
const HAILUO_PROMPT_MAX = 1500;
const WAN_PROMPT_MAX = 1500;
const WAN_NEGATIVE_MAX = 500; // Crun's documented maxLength, measured on the copy exactly as it is sent.
const WAN_ASPECTS = Object.freeze(['16:9', '9:16', '1:1', '4:3', '3:4']);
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
// Preserve nonblank prompts verbatim. Reject invalid values before dispatch.
const wanNegativeOf = (value) => {
    if (value === undefined) return '';
    if (typeof value !== 'string' || value.length > WAN_NEGATIVE_MAX) return null;
    return value.trim() ? value : '';
};
/** A backup cannot preserve this optional Wan input. */
export const pinsCrunNegative = (record, inputs) => record?.provider === 'crun' && record.fixed?.model === WAN_25_MODEL
    && wanNegativeOf(inputs?.negative_prompt) !== '';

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

/** Hailuo 02: one unit buys 6 s and two buy 10 s at 768P, text only, no shape control (it makes 16:9). */
function buildHailuo02(inputs) {
    const refused = refuseOther(inputs, new Set(['prompt', 'duration_seconds', 'prompt_optimizer']));
    if (refused) return refused;
    if (inputs.prompt_optimizer !== undefined && typeof inputs.prompt_optimizer !== 'boolean') return { ok: false, error: 'inputs_invalid:prompt_optimizer' };
    const prompt = promptOf(inputs, HAILUO_PROMPT_MAX);
    if (prompt === null) return { ok: false, error: 'inputs_invalid:prompt' };
    const seconds = inputs.duration_seconds === undefined ? 5 : inputs.duration_seconds;
    if (!TWO_LENGTHS.has(seconds)) return { ok: false, error: 'duration_not_supported' };
    return { ok: true, body: { model: HAILUO_02_MODEL, input: { prompt, duration: seconds === 10 ? 10 : 6, resolution: '768P', prompt_optimizer: inputs.prompt_optimizer ?? false } } };
}

/** Wan 2.5: text only, 5 or 10 s across three resolutions and five shapes. Multiple shots require prompt expansion. */
const wanSizes = { '480p': '480P', '720p': '720P', '1080p': '1080P' };
function buildWan25(inputs) {
    const refused = refuseOther(inputs, new Set(['prompt', 'negative_prompt', 'aspect_ratio', 'duration_seconds', 'resolution', 'shot_type', 'prompt_extend']));
    if (refused) return refused;
    if (inputs.shot_type !== undefined && !['single', 'multi'].includes(inputs.shot_type)) return { ok: false, error: 'inputs_invalid:shot_type' };
    if (inputs.prompt_extend !== undefined && typeof inputs.prompt_extend !== 'boolean') return { ok: false, error: 'inputs_invalid:prompt_extend' };
    const multi = inputs.shot_type === 'multi';
    if (multi && inputs.prompt_extend === false) return { ok: false, error: 'inputs_invalid:prompt_extend' };
    const prompt = promptOf(inputs, WAN_PROMPT_MAX);
    if (prompt === null) return { ok: false, error: 'inputs_invalid:prompt' };
    const seconds = inputs.duration_seconds ?? 5;
    if (!TWO_LENGTHS.has(seconds)) return { ok: false, error: 'duration_not_supported' };
    const aspect = inputs.aspect_ratio ?? '16:9';
    if (!WAN_ASPECTS.includes(aspect)) return { ok: false, error: 'inputs_invalid:aspect_ratio' };
    const negative = wanNegativeOf(inputs.negative_prompt);
    if (negative === null) return { ok: false, error: 'inputs_invalid:negative_prompt' };
    const size = inputs.resolution ?? '720p';
    if (!Object.hasOwn(wanSizes, size)) return { ok: false, error: 'resolution_not_supported' };
    return { ok: true, body: { model: WAN_25_MODEL, input: {
        prompt, ...(negative ? { negative_prompt: negative } : {}), duration: seconds, resolution: wanSizes[size], aspect_ratio: aspect, prompt_extend: inputs.prompt_extend ?? multi, shot_type: inputs.shot_type ?? 'single',
    } } };
}

const BUILDERS = Object.freeze({ [SEEDANCE_I2V_MODEL]: buildSeedanceI2v, [HAILUO_02_MODEL]: buildHailuo02, [WAN_25_MODEL]: buildWan25 });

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

export const CRUN_HAILUO_02_CAPABILITY = Object.freeze({
    provider: 'crun', kind: 'video', verifiedAt: '2026-12-21', verification: HAILUO_DOCS,
    inputs: { prompt: promptRule(HAILUO_PROMPT_MAX), prompt_optimizer: { type: 'bool' } },
    rename: {}, media: {},
    lengths: { field: 'duration', map: { 5: 6, 10: 10 } },
    // Both durations use the same 768P tier.
    defaults: { prompt_optimizer: false }, fixed: { model: HAILUO_02_MODEL }, assumes: {},
});

export const CRUN_WAN_25_CAPABILITY = Object.freeze({
    provider: 'crun', kind: 'video', verifiedAt: '2026-12-27', verification: WAN_DOCS,
    inputs: { shot_type: enumOf(['single', 'multi']), prompt_extend: { type: 'bool' }, prompt: promptRule(WAN_PROMPT_MAX), negative_prompt: { type: 'string', max: WAN_NEGATIVE_MAX }, aspect_ratio: enumOf(WAN_ASPECTS) },
    rename: {}, media: {},
    lengths: { field: 'duration', map: { 5: 5, 10: 10 } },
    tiers: { base: '720p', options: { '480p': { resolution: '480P' }, '1080p': { resolution: '1080P' } },
        multipliers: { '480p': 1, '1080p': 1.5 } },
    defaults: { prompt_extend: false, shot_type: 'single' }, fixed: { model: WAN_25_MODEL, resolution: '720p' }, assumes: {},
    validate: inputs => wanNegativeOf(inputs.negative_prompt) === null
        ? { ok: false, error: 'inputs_invalid:negative_prompt' }
        : { ok: true },
});
