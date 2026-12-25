// Seedance 2.6 Flash at Crun: text to video and photo to video, staged inactive by migration 0739.
// Contracts read 2026-12-24: docs.crun.ai/models/seedance/2-6-flash/text-to-video.json and /image-to-video.json.
// Crun lists 13 credits a second at 720p and 26 at 1080p with no video input. Lengths are multiples of our 5 s priced unit.
// `direct_byteplus` is never sent: Crun's default route is the one priced here, the BytePlus one costs more.
// Not sold here: 480p, a last frame, .mov output, and the reference model (its video input is billed by the second too).
export const SEEDANCE_26_FLASH_T2V = 'bytedance/seedance2-6-flash-t2v';
export const SEEDANCE_26_FLASH_I2V = 'bytedance/seedance2-6-flash-i2v';
export const SEEDANCE_26_FLASH_MODELS = Object.freeze([SEEDANCE_26_FLASH_T2V, SEEDANCE_26_FLASH_I2V]);

const DOCS = 'https://docs.crun.ai/models/seedance/2-6-flash';
const PROMPT_MAX = 30000;
const ASPECTS = Object.freeze(['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']);
const LENGTHS = Object.freeze([5, 10, 15, 20, 30]);
const RESOLUTIONS = Object.freeze(['720p', '1080p']);

const isHttps = (value) => {
    try { return typeof value === 'string' && new URL(value).protocol === 'https:'; } catch { return false; }
};

/** @returns {{ok:true, body:object}|{ok:false, error:string}} */
export function buildSeedance26FlashRequest(model, inputs) {
    if (!SEEDANCE_26_FLASH_MODELS.includes(model)) return { ok: false, error: 'provider_unsupported' };
    if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return { ok: false, error: 'inputs_invalid' };
    const fromPhoto = model === SEEDANCE_26_FLASH_I2V;
    const allowed = new Set(['prompt', 'duration_seconds', 'resolution', fromPhoto ? 'image_url' : 'aspect_ratio']);
    const extra = Object.keys(inputs).find(key => !allowed.has(key));
    if (extra) return { ok: false, error: `inputs_key_not_allowed:${extra.slice(0, 32)}` };
    const prompt = typeof inputs.prompt === 'string' ? inputs.prompt.trim() : '';
    if (!prompt || prompt.length > PROMPT_MAX) return { ok: false, error: 'inputs_invalid:prompt' };
    const duration = inputs.duration_seconds ?? 5;
    if (!LENGTHS.includes(duration)) return { ok: false, error: 'duration_not_supported' };
    const resolution = inputs.resolution ?? '720p';
    if (!RESOLUTIONS.includes(resolution)) return { ok: false, error: 'resolution_not_supported' };
    const common = { duration, resolution, audio: true };
    if (!fromPhoto) {
        const aspect = inputs.aspect_ratio ?? '16:9';
        if (!ASPECTS.includes(aspect)) return { ok: false, error: 'inputs_invalid:aspect_ratio' };
        return { ok: true, body: { model, input: { prompt, aspect_ratio: aspect, ...common } } };
    }
    const images = Array.isArray(inputs.image_url) ? inputs.image_url : [inputs.image_url];
    if (images.length > 1) return { ok: false, error: 'source_count_exceeded' };
    if (!isHttps(images[0])) return { ok: false, error: 'inputs_invalid:image_url' };
    // Crun accepts only 'auto' here: the clip takes the photo's shape.
    return { ok: true, body: { model, input: { prompt, img_urls: [images[0]], aspect_ratio: 'auto', ...common } } };
}

const capability = (model, verification, inputs, media) => Object.freeze({
    provider: 'crun', kind: 'video', verifiedAt: '2026-12-24', verification,
    inputs: { prompt: { type: 'string', max: PROMPT_MAX, required: true }, ...inputs },
    rename: {}, media,
    lengths: { field: 'duration', map: Object.fromEntries(LENGTHS.map(seconds => [seconds, seconds])) },
    // 98 credits is ceil(65 x 1.5) for 5 s at 720p; 195 is 130 x 1.5 for 5 s at 1080p.
    tiers: { base: '720p', options: { '1080p': { resolution: '1080p' } }, multipliers: { '1080p': 195 / 98 } },
    fixed: { model, resolution: '720p', audio: true }, assumes: { generate_audio: true },
});

export const CRUN_SEEDANCE_26_FLASH_TEXT = capability(SEEDANCE_26_FLASH_T2V, `${DOCS}/text-to-video.json`,
    { aspect_ratio: { type: 'enum', values: [...ASPECTS] } }, {});
export const CRUN_SEEDANCE_26_FLASH_PHOTO = capability(SEEDANCE_26_FLASH_I2V, `${DOCS}/image-to-video.json`, {}, {
    image: { field: 'img_urls', required: true, list: true, max: 1, verifiedAt: '2026-12-24', verification: `${DOCS}/image-to-video.json`,
        minSide: 300, maxSide: 6000, minAspect: 0.4, maxAspect: 2.5, maxBytesExclusive: 30000000 },
});
