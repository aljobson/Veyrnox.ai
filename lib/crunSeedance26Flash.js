import { videoBillingLengths } from './videoBillingLengths.js';

// Seedance 2.6 Flash at Crun: text to video and photo to video, staged by migration 0739 and sold from 0740.
// Contracts read 2026-12-24: docs.crun.ai/models/seedance/2-6-flash/text-to-video.json and /image-to-video.json.
// Crun billed 65.73 credits for 5 s at 720p. Lengths are multiples of our 5 s priced unit.
// `direct_byteplus` is never sent: Crun's default route is the one priced here, the BytePlus one costs more.
// Not sold here: 1080p (Crun returns 10-bit HEVC, which some browsers cannot play), 480p, a last
// frame, .mov output, and the reference model (its video input is billed by the second too).
export const SEEDANCE_26_FLASH_T2V = 'bytedance/seedance2-6-flash-t2v';
export const SEEDANCE_26_FLASH_I2V = 'bytedance/seedance2-6-flash-i2v';
export const SEEDANCE_26_FLASH_MODELS = Object.freeze([SEEDANCE_26_FLASH_T2V, SEEDANCE_26_FLASH_I2V]);

const DOCS = 'https://docs.crun.ai/models/seedance/2-6-flash';
const PROMPT_MAX = 30000;
const ASPECTS = Object.freeze(['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'auto']);
const LENGTHS = Object.freeze(Object.fromEntries(videoBillingLengths.map(seconds => [seconds, seconds])));
const RESOLUTION = '720p';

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
    if (!Object.values(LENGTHS).includes(duration)) return { ok: false, error: 'duration_not_supported' };
    if (inputs.resolution !== undefined && inputs.resolution !== RESOLUTION) return { ok: false, error: 'resolution_not_supported' };
    const common = { duration, resolution: RESOLUTION, audio: true };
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
    // Hidden, not absent: an undeclared 1080p request would be dropped and quietly made at 720p instead of refused.
    inputs: { prompt: { type: 'string', max: PROMPT_MAX, required: true }, resolution: { type: 'enum', values: [RESOLUTION], hidden: true }, ...inputs },
    rename: {}, media,
    lengths: { field: 'duration', map: LENGTHS },
    fixed: { model, resolution: RESOLUTION, audio: true }, assumes: { generate_audio: true },
});

export const CRUN_SEEDANCE_26_FLASH_TEXT = capability(SEEDANCE_26_FLASH_T2V, `${DOCS}/text-to-video.json`,
    { aspect_ratio: { type: 'enum', values: [...ASPECTS] } }, {});
export const CRUN_SEEDANCE_26_FLASH_PHOTO = capability(SEEDANCE_26_FLASH_I2V, `${DOCS}/image-to-video.json`, {}, {
    image: { field: 'img_urls', required: true, list: true, max: 1, verifiedAt: '2026-12-24', verification: `${DOCS}/image-to-video.json`,
        minSide: 300, maxSide: 6000, minAspect: 0.4, maxAspect: 2.5, maxBytesExclusive: 30000000 },
});
