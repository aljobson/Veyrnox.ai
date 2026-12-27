// Estimate coverage is broader than delivery coverage. Catalogue and routing
// activation still require a separate stored proof and final billing review.
// Only the sizes and durations with matching estimates are included. Recheck actual bills before sale.
import { GENERATION_PROMPT_MAX } from './generationPromptLimits.js';

const ratios = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', 'auto'];
const wide = ['16:9', '9:16', '4:3', '3:4', '1:1', 'auto'];
const sizes = { '1080p': '1k', '1440p': '2k', '4k': '4k' };
const fields = (max, values) => ({
    prompt: { type: 'string', max, required: true }, aspect_ratio: { type: 'enum', values },
});
const common = { provider: 'crun', strictInputs: true, media: {}, rename: {}, assumes: {} };

function image(model, aspect) {
    return {
        ...common, kind: 'image', lengths: null, inputs: fields(20000, ratios),
        defaults: { aspect_ratio: aspect }, fixed: { model, model_variant: 'flare', resolution: '1K', n: 1 },
        tiers: { base: '1080p', options: { '1440p': { resolution: '2K' }, '4k': { resolution: '4K' } },
            multipliers: { '1440p': 11 / 3, '4k': 14 / 3 } },
    };
}

function video(model, max, aspects, lengths, pins) {
    return {
        ...common, kind: 'video', inputs: fields(Math.min(max, GENERATION_PROMPT_MAX), aspects),
        lengths: { field: 'duration', map: Object.fromEntries(lengths.map(seconds => [seconds, seconds])) },
        defaults: { aspect_ratio: 'auto' }, fixed: { model, ...pins },
        assumes: pins.audio === true ? { generate_audio: true } : {},
    };
}

// Preview prices cover these discrete lengths, not every five-second billing step.
const standardDurations = [5, 15, 30];
const extendedDurations = [...standardDurations, 45];
const candidates = [
    image('openai/gpt-image-2-5', '1:1'),
    image('openai/gpt-image-2-6', 'auto'),
    video('happywan-prime-t2v', 25000, [...wide, '21:9'], extendedDurations, { resolution: '720P', audio: true }),
    video('muse-video-2-t2v', GENERATION_PROMPT_MAX, wide, standardDurations, { resolution: '720p', generate_audio: true }),
    video('kling/4-5-preview-t2v', 52000, [...wide, '21:9'], extendedDurations, { resolution: '480p' }),
];
export const previewOffers = Object.freeze(Object.fromEntries(candidates.map(row => ['crun:' + row.fixed.model, row])));
// Publish and dispatch only the configuration used for the one-shot delivery
// check. Keep additional priced options available to offline contract tests.
function trialSettings(offer) {
    const isImage = offer.kind === 'image';
    const aspect = isImage ? '1:1' : '16:9';
    return {
        ...offer,
        inputs: fields(offer.inputs.prompt.max, [aspect]),
        defaults: { aspect_ratio: aspect },
        tiers: null,
        lengths: isImage ? null : { field: 'duration', map: { 5: 5 } },
    };
}
export const trialOffers = Object.freeze(Object.fromEntries(
    Object.entries(previewOffers).map(([endpoint, offer]) => [endpoint, trialSettings(offer)]),
));

const imageKeys = new Set(['prompt', 'aspect_ratio', 'resolution']);
const videoKeys = new Set(['prompt', 'aspect_ratio', 'duration_seconds']);

export function buildPreview(model, inputs) {
    return build(trialOffers['crun:' + model], inputs);
}

export function buildEstimateSample(model, inputs) {
    return build(previewOffers['crun:' + model], inputs);
}

function build(record, inputs) {
    if (!record) return { ok: false, error: 'provider_unsupported' };
    if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return { ok: false, error: 'inputs_invalid' };
    const isImage = record.kind === 'image';
    const allowed = isImage ? imageKeys : videoKeys;
    if (Object.keys(inputs).some(key => !allowed.has(key))) return { ok: false, error: 'inputs_key_not_allowed' };
    const prompt = typeof inputs.prompt === 'string' ? inputs.prompt.trim() : '';
    if (!prompt || prompt.length > record.inputs.prompt.max) return { ok: false, error: 'inputs_invalid:prompt' };
    const aspect = Object.hasOwn(inputs, 'aspect_ratio') ? inputs.aspect_ratio : record.defaults.aspect_ratio;
    if (!record.inputs.aspect_ratio.values.includes(aspect)) return { ok: false, error: 'inputs_invalid:aspect_ratio' };
    const { model: target, ...pins } = record.fixed;
    if (isImage) {
        if (!record.tiers && Object.hasOwn(inputs, 'resolution')) return { ok: false, error: 'resolution_not_supported' };
        const size = inputs.resolution ?? record.tiers?.base ?? '1080p';
        if (typeof size !== 'string' || !Object.hasOwn(sizes, size)) return { ok: false, error: 'resolution_not_supported' };
        pins.resolution = sizes[size];
    } else {
        const seconds = Object.hasOwn(inputs, 'duration_seconds') ? inputs.duration_seconds : 5;
        if (!Number.isInteger(seconds) || !Object.hasOwn(record.lengths.map, seconds)) return { ok: false, error: 'duration_not_supported' };
        pins.duration = seconds;
    }
    return { ok: true, body: { model: target, input: { prompt, aspect_ratio: aspect, ...pins } } };
}
