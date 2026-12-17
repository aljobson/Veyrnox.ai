// Kling 4.0 reference-to-video at Crun for template swaps (ADR-0351 amendment 24). Contract: docs.crun.ai, operation
// `kling/v4-r2v`, read 2026-12-17. Unlike O1 and v3 Omni it has no edit mode: it makes a NEW clip that follows the template's
// clip and the person's pictures. The person is one named subject, and every @mention must name a material in the request.
// Billed seconds are the clip's length rounded up plus the output's 5, at 17 Crun credits each, so a clip over 5.00 s would
// cost more than the 170 Crun credits the row is priced on. The record refuses one until the rounding is proven.
const DOCS = 'https://docs.crun.ai/models/kling/v4-r2v.json';
export const KLING_V4_SWAP_MODEL = 'kling/v4-r2v';
const SUBJECT = 'subject', PROMPT_MAX = 8000, SECONDS = 5;
const ASPECTS = Object.freeze(['1:1', '16:9', '9:16']);
const ALLOWED = new Set(['prompt', 'duration_seconds', 'video_url', 'elements', 'aspect_ratio']);
const MENTIONS = new Set(['@video_1', `@${SUBJECT}`]);

export const KLING_V4_SWAP_CAPABILITY = Object.freeze({
    provider: 'crun', kind: 'video',
    aspectFromVideo: true,
    inputs: { prompt: { type: 'string', max: PROMPT_MAX }, aspect_ratio: { type: 'enum', values: [...ASPECTS], serverOnly: true } }, rename: {},
    media: {
        video: { field: 'video_urls', required: true, minSeconds: 3, maxSeconds: SECONDS, minSide: 700, maxSide: 2160, verifiedAt: '2026-12-17', verification: DOCS },
        image: { field: 'elements', required: true, list: true, max: 4, minSide: 300, label: 'Reference pictures', verifiedAt: '2026-12-17', verification: DOCS, priceVerification: DOCS },
    },
    lengths: { field: 'duration', map: { 5: 5 } },
    fixed: { model: KLING_V4_SWAP_MODEL, resolution: '720p', audio: false },
    assumes: {},
});

const isHttps = value => {
    try { return typeof value === 'string' && new URL(value).protocol === 'https:'; } catch { return false; }
};

/** Crun CreateTask body for a one-person v4 swap, or a typed refusal. Nothing is changed silently. */
export function buildKlingV4SwapRequest(inputs) {
    const extra = Object.keys(inputs).find(key => !ALLOWED.has(key));
    if (extra) return { ok: false, error: `inputs_key_not_allowed:${extra.slice(0, 32)}` };
    if (inputs.duration_seconds !== SECONDS) return { ok: false, error: 'duration_not_supported' };
    if (!isHttps(inputs.video_url)) return { ok: false, error: 'inputs_invalid:video_url' };
    // The shape comes from the clip's own size; none means that size could not be read.
    if (inputs.aspect_ratio === undefined) return { ok: false, error: 'source_size_unknown' };
    if (!ASPECTS.includes(inputs.aspect_ratio)) return { ok: false, error: 'inputs_invalid:aspect_ratio' };
    if (!Array.isArray(inputs.elements) || inputs.elements.length !== 1) return { ok: false, error: 'inputs_invalid:elements' };
    const { frontal_image_url: frontal, reference_image_urls: references, ...rest } = inputs.elements[0] ?? {};
    const images = Array.isArray(references) ? [frontal, ...references] : [];
    if (Object.keys(rest).length || images.length < 2 || images.length > 4 || !images.every(isHttps)) return { ok: false, error: 'inputs_invalid:elements' };
    const source = typeof inputs.prompt === 'string' ? inputs.prompt.trim() : '';
    if (!source) return { ok: false, error: 'prompt_required' };
    const prompt = source.replace(/@Video1\b/g, '@video_1').replace(/@Element1\b/g, `@${SUBJECT}`);
    if (prompt.length > PROMPT_MAX || (prompt.match(/@\w*/g) ?? []).some(mention => !MENTIONS.has(mention))) return { ok: false, error: 'inputs_invalid:prompt' };
    return { ok: true, body: { model: KLING_V4_SWAP_MODEL, input: {
        prompt, video_urls: [inputs.video_url], elements: [{ name: SUBJECT, image_urls: images, tag: 'character' }],
        duration: SECONDS, aspect_ratio: inputs.aspect_ratio, resolution: '720p', audio: false,
    } } };
}
