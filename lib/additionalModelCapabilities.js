import { previewOffers } from './crunPreviewOffers.js';
import { happyWanLengths, klingStandardLengths, magiLengths } from './videoBillingLengths.js';
import { buildKieDialogue } from './kieDialogue.js';
import { normaliseNarration } from './montageNarration.js';
import { GENERATION_PROMPT_MAX, NANO_BANANA_PROMPT_MAX, VEO_3_1_PROMPT_MAX } from './generationPromptLimits.js';
import { CRUN_SEEDANCE_26_FLASH_PHOTO, CRUN_SEEDANCE_26_FLASH_TEXT } from './crunSeedance26Flash.js';
import { COSTUME_STYLES, costumePrompt } from './costumePrompts.js';

// Non-fal capabilities, and fal rows added since the registry reached its
// 500-line limit. Kept separate so the registry stays under 500 lines.
const PROMPT = { type: 'string', max: GENERATION_PROMPT_MAX, required: true };
// The create page calls the prompt of a photo-to-video model optional. These records require one, so an empty prompt is
// filled with this neutral motion line at the gateway (route.js) instead of being refused after the debit.
export const DEFAULT_MOTION_PROMPT = 'Animate the photo with natural, subtle motion.';
const prompt = (max) => ({ type: 'string', max, required: true });
// Third-party routes use Veyrnox's 30,000-character product envelope unless a
// provider-specific record below carries a documented narrower bound. This is
// an admission limit, not a claim that unusually long prompts improve output.
const PROVIDER_PROMPT = PROMPT;
const KIE_PROMPT = PROMPT;
const NANO_BANANA_PROMPT = prompt(NANO_BANANA_PROMPT_MAX);
const VEO_PROMPT = prompt(VEO_3_1_PROMPT_MAX);
const SPEECH_TEXT = { type: 'string', max: 1000, required: true };
const CRUN_VOICE_DESIGN_TEXT = { type: 'string', max: 600, required: true };
// A voice put into words (age, accent, pace, tone). Never a recording.
const VOICE_DESCRIPTION = { type: 'string', max: 500, required: true };
const SEED = { type: 'int', min: 0, max: 2147483647 };
const aspects = (...values) => ({ type: 'enum', values });
// Calculated 2026-12-27 for text and photo. Use the same image tier ids as the other Pro routes.
const proSizes = { base: '1440p', options: { '1080p': { resolution: '1K' }, '4k': { resolution: '4K' } },
    multipliers: { '1080p': 1, '4k': 15 / 12 } };
const NB_PRO_ASPECTS = aspects('auto', '21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16');

// kie and OpenRouter records describe what their adapters already build
// (packages/adapters/kie.js, openrouter.js). Step 2 moves the adapters onto them.
const VEO_KIE = {
    provider: 'kie', kind: 'video',
    inputs: { prompt: VEO_PROMPT, aspect_ratio: aspects('16:9', '9:16') },
    rename: {},
    media: { image: { field: 'imageUrls' } },
    lengths: null,
    fixed: { resolution: '720p', duration: 8, enableTranslation: false },
    assumes: {},
};

// BytePlus ModelArk Seedance rows (ADR-0058): one 5s 720p clip per priced
// unit, text or first-frame image in, no video input, no extension or edit.
// ModelArk bills by output token, so resolution and duration are the price:
// both are pinned here and the adapter turns prompt + image_url into the
// `content` array. `service_tier` default and audio-on for 2.x are the
// PAYG/pack prices the rows carry; the live-schema check watches them.
const BYTEPLUS_ASPECTS = aspects('16:9', '9:16', '1:1', '4:3', '3:4');
const byteplusVideo = (model, { audio = true } = {}) => ({
    provider: 'byteplus', kind: 'video',
    inputs: { prompt: PROVIDER_PROMPT, aspect_ratio: BYTEPLUS_ASPECTS },
    rename: { aspect_ratio: 'ratio' },
    // Optional first frame: 4K-ish cap keeps the upload within ModelArk's
    // image limits without forcing the client to downscale a phone photo.
    media: { image: { field: 'image_url', maxPixels: 4096 * 4096 } },
    lengths: { field: 'duration', map: { 5: 5 } },
    fixed: { model, resolution: '720p', watermark: false },
    assumes: audio ? { service_tier: 'default', generate_audio: true } : { service_tier: 'default' },
});

// Crun (ADR-0256 phase 5): one priced unit per request. Veo image slots are added at runtime by veoI2vCapability
// only for the enabled variant; admission and public discovery also require signed-source parity and a healthy first route. The adapter
// (packages/adapters/crun.js) pins the same duration and 720p; these records are what the gateway checks
// against and what a parity record compares. Reachable only when CRUN_ENABLED is "true" and a Crun route is active.
const crunVideo = (model, seconds, promptRule = PROVIDER_PROMPT) => ({
    provider: 'crun', kind: 'video',
    inputs: { prompt: promptRule, aspect_ratio: aspects('16:9', '9:16') },
    rename: {},
    media: {},
    lengths: null,
    fixed: { model, resolution: '720p', duration: seconds },
    assumes: {},
});

// Source length is measured before debit; edit has no customer duration control.
const crunSeedance25 = task => ({
    provider: 'crun', kind: 'video', strictInputs: true,
    inputs: { prompt: PROVIDER_PROMPT }, rename: {},
    media: { video: { field: 'reference_videos', required: true, list: true, max: 1,
        contentTypes: ['video/mp4'], minSide: 300, maxSide: 6000, minAspect: 0.4, maxAspect: 2.5,
        minPixels: 409_600, maxPixels: 8_295_044, minFrameRate: 24, maxFrameRate: 60,
        // Extend's 5.055s proof supports only the 4–6s launch range; a longer cap needs billed proof.
        minSeconds: 4, maxSeconds: task === 'extend' ? 6 : 10, verifiedAt: '2026-11-23',
        verification: 'https://docs.crun.ai/models/seedance/2-5/reference-to-video.json' } },
    lengths: task === 'extend' ? { field: 'duration', map: { 5: 5 } } : null,
    fixed: { model: 'bytedance/seedance2-5-r2v', task_type: task, resolution: '720p', aspect_ratio: 'auto', audio: true },
    assumes: {},
});

export const OTHERS = {
    ...previewOffers,
    'crun:bytedance/seedance2-5-r2v:edit': crunSeedance25('edit'),
    'crun:bytedance/seedance2-5-r2v:extend': crunSeedance25('extend'),
    // ADR-0333: one-photo offer, inactive until billed staging verification.
    'market:bytedance/seedance-2': {
        provider: 'kie', kind: 'video',
        verification: 'https://docs.kie.ai/market/bytedance/seedance-2',
        inputs: { prompt: prompt(20000), aspect_ratio: aspects('1:1', '4:3', '3:4', '16:9', '9:16', '21:9') },
        rename: {},
        media: {
            image: { field: 'reference_image_urls', required: true, list: true, max: 1, label: 'Reference pictures',
                minSide: 300, maxSide: 6000, minAspect: 0.4, maxAspect: 2.5, maxBytesExclusive: 30000000 },
            video: { field: 'reference_video_urls', required: false, list: true, max: 1, serverOnly: true,
                minSeconds: 2, maxSeconds: 5.05, minSide: 300, maxSide: 1280, minPixels: 409600, maxPixels: 927408,
                minAspect: 0.4, maxAspect: 2.5, minFrameRate: 24, maxFrameRate: 60, shortSides: [480, 720], maxBytesExclusive: 50000000 },
        },
        lengths: { field: 'duration', map: { 5: 5, 10: 10 } },
        defaults: { aspect_ratio: '16:9' }, fixed: { resolution: '720p', generate_audio: true }, assumes: {},
        validate: inputs => inputs.prompt?.trim().length >= 3 ? { ok: true } : { ok: false, error: 'inputs_invalid:prompt' },
    },
    // Inactive, separately priced Wan Animate offer; never a Recast fallback (ADR-0329).
    'crun:wan/2-2-animate-replace': {
        provider: 'crun', kind: 'video', inputs: {}, rename: {},
        verifiedAt: '2026-11-07', verification: 'https://docs.crun.ai/models/wan/2-2-animate-replace.json',
        media: {
            video: { field: 'video_urls', required: true, list: true, max: 1, label: 'Video to change', minSeconds: 2, maxSeconds: 10, minSide: 200, maxSide: 2048 },
            image: { field: 'img_urls', required: true, list: true, max: 1, label: 'Photo of the new person', minSide: 200, maxSide: 4096 },
        },
        lengths: null, fixed: { model: 'wan/2-2-animate-replace', resolution: '720P' }, assumes: {},
    },
    // Zonos2 on fal; schema and price read 2026-10-25. One short owned voice
    // sample and up to 1,000 characters produce a zero-shot cloned-voice WAV.
    // This uses Veyrnox's existing fal boundary and needs no separate voice
    // provider account, persistent provider voice id or authenticator flow.
    'fal-ai/zonos2': {
        provider: 'fal', kind: 'speech',
        inputs: { prompt: SPEECH_TEXT, seed: SEED },
        rename: { prompt: 'text' },
        media: { audio: { field: 'reference_audio_url', required: true, maxSeconds: 120 } },
        lengths: null,
        fixed: { language: 'en_us', accurate_mode: true, clean_speaker_background: true, enable_safety_checker: true },
        assumes: {},
    },
    // Owner-approved public-rate basis (ADR-0095): flat unit covers up to 120s.
    'fal-ai/demucs': {
        provider: 'fal', kind: 'audio', inputs: {}, rename: {},
        media: { audio: { field: 'audio_url', required: true, maxSeconds: 120, label: 'Mixed audio' } },
        lengths: null, fixed: { model: 'htdemucs_6s', stems: ['vocals','drums','bass','other','guitar','piano'], shifts: 1, overlap: .25, output_format: 'mp3' }, assumes: {},
        outputStems: ['vocals','drums','bass','other','guitar','piano'],
    },
    // Qwen 3 TTS Voice Design on fal; schema and price read 2026-10-09: $0.09
    // per 1000 characters, so the 1000-character cap bounds it at $0.09. Our
    // prompt is the words to say (fal's `text`); the described voice is fal's
    // `prompt`. No media slot: the AUP forbids cloning a voice from a
    // recording. fal's default of 200 codec tokens stops the audio at 16s
    // (12.5 tokens a second), so the model's own limit of 8192 is pinned.
    // Inactive (0235) until one live run confirms the length and the bill.
    'fal-ai/qwen-3-tts/voice-design/1.7b': {
        provider: 'fal', kind: 'speech',
        inputs: { prompt: SPEECH_TEXT, voice_description: VOICE_DESCRIPTION },
        rename: { prompt: 'text', voice_description: 'prompt' },
        media: {}, lengths: null,
        fixed: { language: 'Auto', max_new_tokens: 8192, enable_safety_checker: true },
        assumes: {},
    },
    // ADR-0342: inactive candidates; each request buys exactly one pinned unit.
    'market:kling-3.0/video-std': {
        provider: 'kie', kind: 'video', strictInputs: true, defaultPrompt: DEFAULT_MOTION_PROMPT,
        inputs: { prompt: { ...PROMPT, max: 2000 }, aspect_ratio: aspects('16:9', '9:16', '1:1') }, rename: {},
        media: { image: { field: 'image_urls', required: true, list: true } },
        lengths: { field: 'duration', map: { 5: '5' } },
        fixed: { mode: 'std', sound: false, multi_shots: false, multi_prompt: [] },
        assumes: { resolution: '720p' },
    },
    'market:bytedance/seedance-2-mini': {
        provider: 'kie', kind: 'video', strictInputs: true,
        inputs: { prompt: { ...PROMPT, min: 3, max: 2000 }, aspect_ratio: aspects('1:1', '4:3', '3:4', '16:9', '9:16', '21:9') }, rename: {},
        media: {}, lengths: { field: 'duration', map: { 5: 5 } },
        fixed: { resolution: '720p', generate_audio: false, nsfw_checker: true }, assumes: {},
        validate: inputs => inputs.prompt.trim().length >= 3 ? { ok: true } : { ok: false, error: 'inputs_invalid:prompt' },
    },
    'market:wan/2-6-flash-image-to-video': {
        provider: 'kie', kind: 'video', strictInputs: true,
        inputs: { prompt: { ...PROMPT, min: 2, max: 1500 } }, rename: {},
        media: { image: { field: 'image_urls', required: true, list: true, minSide: 256, maxBytesExclusive: 10000001 } },
        lengths: { field: 'duration', map: { 5: '5' } },
        fixed: { resolution: '720p', audio: false, multi_shots: false, nsfw_checker: true }, assumes: {},
        validate: inputs => inputs.prompt.trim().length >= 2 ? { ok: true } : { ok: false, error: 'inputs_invalid:prompt' },
    },
    'market:seedream/5-flash-text-to-image': {
        provider: 'kie', kind: 'image', strictInputs: true,
        inputs: { prompt: { ...PROMPT, min: 4, max: 2000 }, aspect_ratio: aspects('1:1', '4:3', '3:4', '16:9', '9:16', '21:9') }, rename: {},
        media: {}, lengths: null,
        fixed: { size: '1K', output_format: 'png', nsfw_checker: true }, assumes: {},
        validate: inputs => inputs.prompt.trim().length >= 4 ? { ok: true } : { ok: false, error: 'inputs_invalid:prompt' },
    },
    // Staged candidate, not a swap: kie does not document negative prompts.
    'market:kling-3.0/video': {
        provider: 'kie', kind: 'video', defaultPrompt: DEFAULT_MOTION_PROMPT,
        // Prompt limit: https://docs.kie.ai/market/kling/kling-3-0.md, read 2026-12-17.
        inputs: { prompt: prompt(2500) }, rename: {},
        media: { image: { field: 'image_urls', required: true, list: true, max: 1, verifiedAt: '2026-10-25', verification: 'https://docs.kie.ai/market/kling/kling-3-0', priceVerification: 'https://docs.kie.ai/market/kling/kling-3-0' } },
        lengths: { field: 'duration', map: { 5: '5', 10: '10' } },
        fixed: { mode: 'pro', sound: false, multi_shots: false, multi_prompt: [] },
        assumes: {},
    },

    // Crun text-to-image (2026-10-25): one image, prompt and aspect ratio in, no reference images. Same inputs as the
    // kie Nano Banana row and the fal Seedream row they would back (Seedream there is a fixed 2048 square).
    'crun:google/nano-banana': {
        provider: 'crun', kind: 'image',
        inputs: { prompt: NANO_BANANA_PROMPT, aspect_ratio: aspects('1:1', '9:16', '16:9', '3:4', '4:3', '3:2', '2:3', '5:4', '4:5', '21:9') },
        rename: {}, media: {}, lengths: null,
        fixed: { model: 'google/nano-banana', output_format: 'png' },
        assumes: {},
    },
    // CRUN Nano Banana Pro, staged in 0673. Both aliases call the same documented model; the edit alias requires
    // reference images so a text-only offer can never accidentally inherit an upload contract.
    'crun:google/nano-banana-pro': {
        provider: 'crun', kind: 'image', strictInputs: true,
        inputs: { prompt: NANO_BANANA_PROMPT, aspect_ratio: NB_PRO_ASPECTS },
        rename: {}, media: {}, lengths: null,
        tiers: proSizes,
        fixed: { model: 'google/nano-banana-pro', resolution: '2K', output_format: 'png' }, assumes: {},
    },
    'crun:google/nano-banana-pro-edit': {
        provider: 'crun', kind: 'image', strictInputs: true,
        inputs: { prompt: NANO_BANANA_PROMPT, aspect_ratio: NB_PRO_ASPECTS },
        rename: {},
        media: { image: { field: 'img_urls', required: true, list: true, max: 8,
            verifiedAt: '2026-12-10', verification: 'https://docs.crun.ai/models/google/nano-banana-pro',
            priceVerification: 'https://crun.ai/pricing' } },
        lengths: null,
        tiers: proSizes,
        fixed: { model: 'google/nano-banana-pro', resolution: '2K', output_format: 'png' }, assumes: {},
    },
    // CRUN Nano Banana 3, staged inactive in 0736: the same offer shape as Pro, without an output_format field.
    'crun:google/nano-banana-3': {
        provider: 'crun', kind: 'image', strictInputs: true,
        inputs: { prompt: NANO_BANANA_PROMPT, aspect_ratio: NB_PRO_ASPECTS },
        rename: {}, media: {}, lengths: null,
        fixed: { model: 'google/nano-banana-3', resolution: '2K' }, assumes: {},
    },
    'crun:google/nano-banana-3-edit': {
        provider: 'crun', kind: 'image', strictInputs: true,
        inputs: { prompt: NANO_BANANA_PROMPT, aspect_ratio: NB_PRO_ASPECTS },
        rename: {},
        media: { image: { field: 'img_urls', required: true, list: true, max: 8,
            verifiedAt: '2026-12-24', verification: 'https://docs.crun.ai/models/google/nano-banana-3',
            priceVerification: 'https://crun.ai/pricing' } },
        lengths: null,
        fixed: { model: 'google/nano-banana-3', resolution: '2K' }, assumes: {},
    },
    // CRUN Voice Design accepts 600 spoken characters and a textual voice description. It takes no recording.
    // The route stays standby and the catalog row inactive until a paid output and bill are verified.
    'crun:qwen3-tts/voice-design': {
        provider: 'crun', kind: 'speech', strictInputs: true,
        inputs: { prompt: CRUN_VOICE_DESIGN_TEXT, voice_description: VOICE_DESCRIPTION },
        rename: { prompt: 'text', voice_description: 'voice_prompt' }, media: {}, lengths: null,
        fixed: { model: 'qwen3-tts/voice-design', language_type: 'Auto' }, assumes: {},
    },
    'crun:bytedance/seedream-4': {
        provider: 'crun', kind: 'image',
        // Prompt limit: https://docs.crun.ai/models/seedream/seedream-4.0.json, read 2026-12-17.
        inputs: { prompt: prompt(5000) },
        rename: {}, media: {}, lengths: null,
        fixed: { model: 'bytedance/seedream-4', aspect_ratio: '1:1', resolution: '2K', num_outputs: 1 },
        assumes: {},
    },
    // Crun Kling (2026-11-03): the same inputs as the kie rows they would back. 3.0 is image-to-video with one required
    // start frame; 2.6 Pro is text-to-video with no image. Pro mode, audio off and single shot are pinned by the adapter.
    'crun:kling/v3': {
        provider: 'crun', kind: 'video', defaultPrompt: DEFAULT_MOTION_PROMPT,
        inputs: { prompt: prompt(2500) }, rename: {},
        media: { image: { field: 'img_urls', required: true, list: true, max: 1, verifiedAt: '2026-11-03', verification: 'https://docs.crun.ai/models/kling/v3-0.json' } },
        lengths: { field: 'duration', map: { 5: 5, 10: 10 } },
        fixed: { model: 'kling/v3', mode: 'pro', audio: false, multi_shots: false },
        assumes: {},
    },
    // Kling 3.0 Standard at Crun (0557): the same model and inputs as `crun:kling/v3`, in `std` mode (720p).
    'crun:kling/v3-std': {
        provider: 'crun', kind: 'video', defaultPrompt: DEFAULT_MOTION_PROMPT,
        inputs: { prompt: prompt(2500) }, rename: {},
        media: { image: { field: 'img_urls', required: true, list: true, max: 1, verifiedAt: '2026-11-17', verification: 'https://docs.crun.ai/models/kling/v3-0.json' } },
        lengths: { field: 'duration', map: Object.fromEntries(klingStandardLengths.map(seconds => [seconds, seconds])) },
        fixed: { model: 'kling/v3', mode: 'std', audio: false, multi_shots: false },
        assumes: {},
    },
    'crun:kling/v2-6': {
        provider: 'crun', kind: 'video',
        inputs: { prompt: prompt(2500), aspect_ratio: aspects('16:9', '9:16', '1:1') },
        rename: {}, media: {},
        lengths: { field: 'duration', map: { 5: 5, 10: 10 } },
        fixed: { model: 'kling/v2-6', mode: 'pro', audio: false },
        assumes: {},
    },
    // Higgsfield third routes: same Kling inputs, sound off, dark until verified.
    'higgsfield:kling-video/v3.0/pro/image-to-video': {
        provider: 'higgsfield', kind: 'video', defaultPrompt: DEFAULT_MOTION_PROMPT,
        inputs: { prompt: prompt(2500) }, rename: {},
        media: { image: { field: 'image_url', required: true, list: false, max: 1, verifiedAt: '2026-11-03', verification: 'https://docs.higgsfield.ai/docs/openapi.json' } },
        lengths: { field: 'duration', map: { 5: 5, 10: 10 } },
        fixed: { sound: 'off', multi_shots: false },
        assumes: {},
    },
    'higgsfield:kling-video/v2.6/pro/text-to-video': {
        provider: 'higgsfield', kind: 'video',
        inputs: { prompt: prompt(2500), aspect_ratio: aspects('16:9', '9:16', '1:1') },
        rename: {}, media: {},
        lengths: { field: 'duration', map: { 5: 5, 10: 10 } },
        fixed: { sound: 'off' },
        assumes: {},
    },
    // Lite at 1080p (owner-approved paid run, 21 Dec 2026): Crun bills 15 and 22.5 of its credits for 720p and 1080p.
    // The existing price rule (Crun credits x 1.5, rounded up) gives 23 and 34, so the multiplier is exact over the
    // 23-credit catalog price. Image-to-video stays 720p (refused before debit in the gateway).
    // 4K (113 credits) is paused by the owner (UAT 22 Dec, M-1: a 4K job never delivered). It comes back only after one
    // owner-approved paid 4K run completes end to end; until then a 4K request is refused before debit.
    'crun:google/veo3-1-lite-t2v': {
        ...crunVideo('google/veo3-1-lite-t2v', 8, VEO_PROMPT),
        inputs: { prompt: VEO_PROMPT, aspect_ratio: aspects('16:9', '9:16'), translate_prompt: { type: 'bool' } },
        lengths: { field: 'duration', map: { 4: 4, 5: 8, 6: 6 } },
        fixed: { model: 'google/veo3-1-lite-t2v', resolution: '720p' },
        tiers: { base: '720p', options: { '1080p': { resolution: '1080p' } }, multipliers: { '1080p': 34 / 23 } },
    },
    'crun:google/veo3-1-fast-t2v': crunVideo('google/veo3-1-fast-t2v', 8, VEO_PROMPT),
    'crun:google/veo3-1-t2v': crunVideo('google/veo3-1-t2v', 8, VEO_PROMPT),
    'crun:bytedance/seedance2-0-fast-t2v': crunVideo('bytedance/seedance2-0-fast-t2v', 5),
    'crun:bytedance/seedance2-6-flash-t2v': CRUN_SEEDANCE_26_FLASH_TEXT,
    'crun:bytedance/seedance2-6-flash-i2v': { ...CRUN_SEEDANCE_26_FLASH_PHOTO, defaultPrompt: DEFAULT_MOTION_PROMPT },
    // Audio on. Keep 720p as default. Both lower sizes use the existing minimum unit.
    'crun:happywan-t2v': {
        ...crunVideo('happywan-t2v', 5),
        lengths: { field: 'duration', map: Object.fromEntries(happyWanLengths.map(seconds => [seconds, seconds])) },
        fixed: { model: 'happywan-t2v', resolution: '720p' },
        tiers: { base: '720p', options: { '480p': { resolution: '480P' }, '1080p': { resolution: '1080P' } },
            multipliers: { '480p': 1, '1080p': 2 } },
        inputs: { prompt: PROVIDER_PROMPT, aspect_ratio: aspects('16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'auto') },
        assumes: { generate_audio: true },
    },
    // Both audio choices priced at the same rate for every offered MAGI-2 duration.
    'crun:sandai/magi-2-t2v': {
        ...crunVideo('sandai/magi-2-t2v', 5),
        lengths: { field: 'duration', map: Object.fromEntries(magiLengths.map(seconds => [seconds, seconds])) },
        fixed: { model: 'sandai/magi-2-t2v', resolution: '1080p' },
        // Prompt limit: https://docs.crun.ai/models/sandai/magi-2-text-to-video.json, read 2026-12-17.
        inputs: {
            audio_enabled: { type: 'enum', values: [true, false] },
            prompt: prompt(15000), aspect_ratio: aspects('16:9', '9:16', '1:1', '4:3', '3:4', '21:9'),
            seed: { type: 'int', min: 0, max: 2147483647 },
        },
        assumes: { generate_audio: true },
    },
    'byteplus:seedance-2.0-fast': byteplusVideo('dreamina-seedance-2-0-fast-260128'),
    'byteplus:seedance-2.0-mini': byteplusVideo('dreamina-seedance-2-0-mini-260615'),
    'byteplus:seedance-2.0': byteplusVideo('dreamina-seedance-2-0-260128'),
    'byteplus:seedance-2.5': byteplusVideo('dreamina-seedance-2-5-260628'),
    'byteplus:seedance-1.0-pro-fast': byteplusVideo('seedance-1-0-pro-fast-251015', { audio: false }),
    // Verified 2026-09-24: one 2K image, 1800 GrsAI credits. Polling only.
    'grsai:nano-banana-pro': {
        provider: 'grsai', kind: 'image',
        inputs: { prompt: PROVIDER_PROMPT, aspect_ratio: NB_PRO_ASPECTS },
        rename: { aspect_ratio: 'aspectRatio' },
        media: {}, lengths: null,
        fixed: { model: 'nano-banana-pro', imageSize: '2K', webHook: '-1', shutProgress: true },
        assumes: {},
    },
    // Separate one-reference edit; supplier playground verified 2026-09-29.
    'grsai:nano-banana-pro-edit': {
        provider: 'grsai', kind: 'image',
        inputs: { prompt: PROVIDER_PROMPT, aspect_ratio: NB_PRO_ASPECTS },
        rename: { aspect_ratio: 'aspectRatio' },
        media: { image: { field: 'urls', required: true, list: true } },
        lengths: null,
        fixed: { model: 'nano-banana-pro', imageSize: '2K', webHook: '-1', shutProgress: true },
        assumes: {},
    },
    // GrsAI's current replacement for the retired Gemini 2.5 Flash Image
    // model. One 1K image costs 440 credits. The old Nano Banana product ID
    // remains stable in the catalog while its provider endpoint moves here.
    'grsai:nano-banana-2-lite': {
        provider: 'grsai', kind: 'image',
        inputs: { prompt: KIE_PROMPT, aspect_ratio: aspects('1:1', '9:16', '16:9', '3:4', '4:3', '3:2', '2:3', '5:4', '4:5', '21:9') },
        rename: { aspect_ratio: 'aspectRatio' },
        media: {}, lengths: null,
        fixed: { model: 'nano-banana-2-lite', imageSize: '1K', webHook: '-1', shutProgress: true },
        assumes: {},
    },
    // Auto Short (ADR-0029): our own pipeline, one priced unit = one 32s video.
    // The orchestrator (lib/autoShort.js) makes the provider calls.
    // UAT 22 Dec INFO-7: the one 5 s priced unit is not the output length, so Create shows this label instead of a 5s chip.
    'auto-short:v1': {
        provider: 'veyrnox', kind: 'video',
        inputs: { topic: { type: 'string', max: 200, required: true } },
        rename: {},
        media: {}, lengths: null,
        fixed: {},
        assumes: {},
        presentation: { fixedDurationLabel: 'about 32s' },
    },
    // Celebrity Story (ADR-0029 amendment): the same pipeline for a labelled, drawn story that may show a public figure.
    // Off until its catalog row is active, the autoShortPublicFigures switch is on and a Crun key is set.
    'auto-short:story': {
        provider: 'veyrnox', kind: 'video', story: true,
        inputs: { topic: { type: 'string', max: 200, required: true } },
        rename: {},
        media: {}, lengths: null,
        fixed: {},
        assumes: {},
        presentation: { fixedDurationLabel: 'about 32s' },
    },
    // Clip Editor (docs/editor/PRD.md): trims, joins and scores the caller's
    // own videos. `clips`/`audio`/`captions` are structured; lib/clipEditSources.js
    // checks their shape, ownership and real lengths, and the price comes
    // from the edit's output length, not from these inputs.
    'clip-edit:v1': {
        provider: 'veyrnox', kind: 'video', edit: true,
        inputs: { clips: { type: 'edit' }, audio: { type: 'edit' }, captions: { type: 'edit' } },
        rename: {},
        media: {}, lengths: null,
        fixed: {},
        assumes: {},
    },
    // Video agent (ADR-0074, docs/montage/SPEC.md): an isolated OpenMontage
    // runner makes one video from a brief the user approved as a plan. One
    // priced unit = one finished video. `plan_id` names the approved plan;
    // the gateway checks it belongs to the caller and is unused and fresh.
    'video-agent:v1': {
        provider: 'veyrnox', kind: 'video', agent: true,
        inputs: {
            brief: { type: 'string', max: 500, required: true },
            plan_id: { type: 'string', max: 600, required: true },
            narration_text: { type: 'string', max: 300 },
            aspect_ratio: aspects('9:16', '16:9', '1:1'),
        },
        rename: {},
        media: {}, lengths: null,
        fixed: {},
        assumes: {},
        validate: inputs => normaliseNarration(inputs.narration_text).ok ? { ok: true } : { ok: false, error: 'inputs_invalid:narration_text' },
    },
    'veo:veo3_lite': VEO_KIE,
    'veo:veo3_fast': VEO_KIE,
    'veo:veo3': VEO_KIE,
    'market:google/nano-banana': {
        provider: 'kie', kind: 'image',
        inputs: { prompt: NANO_BANANA_PROMPT, aspect_ratio: aspects('1:1', '9:16', '16:9', '3:4', '4:3', '3:2', '2:3', '5:4', '4:5', '21:9') },
        rename: {},
        media: {}, lengths: null,
        fixed: { output_format: 'png' },
        assumes: {},
    },
    // kie twins of the fal rows (2026-09-24). These three endpoints retain
    // Kie's narrower provider caps. Validation happens before debit.
    'market:wan/2-5-text-to-video': {
        provider: 'kie', kind: 'video',
        // Prompt limit: https://docs.kie.ai/market/wan/2-5-text-to-video.md, read 2026-12-17.
        inputs: { prompt: prompt(800), aspect_ratio: aspects('16:9', '9:16', '1:1') },
        rename: {},
        media: {},
        lengths: { field: 'duration', map: { 5: '5', 10: '10' } },
        fixed: { resolution: '720p' },
        assumes: {},
    },
    'market:kling-2.6/text-to-video': {
        provider: 'kie', kind: 'video',
        // Prompt limit: https://docs.kie.ai/market/kling/text-to-video.md, read 2026-12-17.
        inputs: { prompt: prompt(2500), aspect_ratio: aspects('16:9', '9:16', '1:1') },
        rename: {},
        media: {},
        lengths: { field: 'duration', map: { 5: '5', 10: '10' } },
        fixed: { sound: false },
        assumes: {},
    },
    // Hailuo 02 Standard: kie's 6s 768p clip ($0.15). Only our 5s unit is sold.
    // kie documents no resolution field for this endpoint, so 768p is kie's
    // default and the $0.15 price relies on it: confirm the charge on the live run.
    'market:hailuo/02-text-to-video-standard': {
        provider: 'kie', kind: 'video',
        // Prompt limit: https://docs.kie.ai/market/hailuo/02-text-to-video-standard.md, read 2026-12-17.
        inputs: { prompt: prompt(1500) },
        rename: {},
        media: {},
        lengths: { field: 'duration', map: { 5: '6' } },
        fixed: { nsfw_checker: true },
        assumes: {},
    },
    // Seedream 4.5 at the basic (2K) tier; the 4K 'high' tier is never sent.
    'market:seedream/4.5-text-to-image': {
        provider: 'kie', kind: 'image',
        // Prompt limit: https://docs.kie.ai/market/seedream/4-5-text-to-image.md, read 2026-12-17.
        inputs: { prompt: prompt(3000), aspect_ratio: aspects('1:1', '4:3', '3:4', '16:9', '9:16', '2:3', '3:2', '21:9') },
        rename: {},
        media: {}, lengths: null,
        fixed: { quality: 'basic', nsfw_checker: true },
        assumes: {},
    },
    // $0.03 per 1000 characters: the 1000-character cap bounds it. Voice pinned
    // to fal's default so the provider swap is not audible.
    'market:elevenlabs/text-to-speech-turbo-2-5': {
        provider: 'kie', kind: 'speech',
        inputs: { prompt: SPEECH_TEXT },
        rename: { prompt: 'text' },
        media: {}, lengths: null,
        fixed: { voice: 'Rachel', timestamps: false },
        assumes: {},
    },
    'market:elevenlabs/text-to-dialogue-v3': {
        provider: 'kie', kind: 'speech',
        inputs: { prompt: SPEECH_TEXT }, rename: { prompt: null },
        media: {}, lengths: null, fixed: { stability: 0.5 }, assumes: {},
        validate: (inputs) => (buildKieDialogue(inputs.prompt).ok ? { ok: true } : { ok: false, error: 'dialogue_invalid' }),
        derive: (inputs) => ({ dialogue: buildKieDialogue(inputs.prompt).dialogue }),
        derives: ['dialogue'],
    },
    'market:flux-2/pro-text-to-image': {
        provider: 'kie', kind: 'image',
        // Prompt limit: https://docs.kie.ai/market/flux2/pro-text-to-image.md, read 2026-12-17.
        inputs: { prompt: prompt(5000), aspect_ratio: aspects('1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3') },
        rename: {}, media: {}, lengths: null,
        fixed: { resolution: '1K', nsfw_checker: true }, assumes: {},
        validate: (inputs) => (inputs.prompt.trim().length >= 3 ? { ok: true } : { ok: false, error: 'inputs_invalid:prompt' }),
    },
    'market:nano-banana-pro': {
        provider: 'kie', kind: 'image',
        inputs: { prompt: NANO_BANANA_PROMPT, aspect_ratio: NB_PRO_ASPECTS },
        rename: {},
        media: {}, lengths: null,
        fixed: { resolution: '2K', output_format: 'png' },
        assumes: {},
    },
    'bytedance/seedance-2.0-fast': {
        provider: 'openrouter', kind: 'video',
        inputs: { prompt: PROVIDER_PROMPT, seed: SEED, aspect_ratio: aspects('16:9', '9:16'),
            output_resolution: { type: 'enum', values: ['480p', '720p'] }, audio_enabled: { type: 'enum', values: [true, false] } },
        rename: { output_resolution: 'resolution', audio_enabled: 'generate_audio' },
        media: { image: { field: 'frame_images' } },
        lengths: { field: 'duration', map: { 5: 5, 10: 10 } },
        defaults: { resolution: '720p', generate_audio: true },
        fixed: {},
        assumes: {},
    },

    // Seedance 2.0 reference-to-video on fal (ADR-0309): up to 9 reference pictures, named @Image1.. in the
    // prompt, no start/end frame. fal also takes 3 videos and 3 audio files (12 files in all); only pictures are
    // admitted here. $0.3024 per output second at 720p without video input = $1.512 per 5-second unit.
    // Staged inactive in 0416 until a billed run proves the price.
    'bytedance/seedance-2.0/reference-to-video': {
        provider: 'fal', kind: 'video',
        inputs: { prompt: PROVIDER_PROMPT, aspect_ratio: aspects('auto', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9') },
        rename: {},
        media: { image: { field: 'image_urls', required: true, list: true, max: 9, label: 'Reference pictures', verifiedAt: '2026-10-31', verification: 'https://fal.ai/models/bytedance/seedance-2.0/reference-to-video/api', priceVerification: 'https://fal.ai/models/bytedance/seedance-2.0/reference-to-video' }, video: { field: 'video_urls', required: false, list: true, max: 1, minSeconds: 2, maxSeconds: 10, minSide: 300, maxSide: 2160, serverOnly: true } },
        lengths: { field: 'duration', map: { 5: '5', 10: '10' } },
        fixed: { resolution: '720p', generate_audio: true },
        // Billed per video token, so price follows pixels: 1080p is 2.25x the 720p pixels at the same rate. 4K has
        // 9x the pixels at about 0.57x the per-token rate ($0.008 vs $0.014 per 1,000), so roughly 5.15x.
        tiers: { base: '720p', options: { '1080p': { resolution: '1080p' }, '4k': { resolution: '4k' } }, multipliers: { '1080p': 2.25, '4k': 5.15 } },
        assumes: {},
    },

    // Face filters (docs/face-filters/PRD.md, A1-A5): each edits the caller's own
    // photo and returns the same person. Staged inactive in 0356; list prices read
    // from the fal pages on 2026-10-20, none yet checked against a billed run.
    // The provider's safety checker is pinned on where the endpoint has one.
    //
    // A1 retouch: $0.04 per image.
    'fal-ai/image-editing/retouch': {
        provider: 'fal', kind: 'image',
        inputs: { seed: SEED },
        rename: {},
        media: { image: { field: 'image_url', required: true } },
        lengths: null,
        fixed: { sync_mode: false, enable_safety_checker: true },
        assumes: {},
    },
    // A2 face enhancement: $0.04 per image.
    'fal-ai/image-editing/face-enhancement': {
        provider: 'fal', kind: 'image',
        inputs: { seed: SEED },
        rename: {},
        media: { image: { field: 'image_url', required: true } },
        lengths: null,
        fixed: { sync_mode: false, output_format: 'jpeg', safety_tolerance: '2' },
        assumes: {},
    },
    // A3 relight: billed per output megapixel ($0.10). The canvas is pinned at
    // 1000x1000 (exactly 1 MP, so no rounding tier is crossed) and one image.
    'fal-ai/iclight-v2': {
        provider: 'fal', kind: 'image',
        inputs: { prompt: PROMPT, seed: SEED },
        rename: {},
        media: { image: { field: 'image_url', required: true } },
        lengths: null,
        fixed: { image_size: { width: 1000, height: 1000 }, num_images: 1, output_format: 'jpeg', enable_safety_checker: true, sync_mode: false },
        assumes: {},
    },
    // A4 digital makeup: $0.04 per image. The 4K-ratio `aspect_ratio` object is
    // not sent; the live run must show what the default does to a portrait.
    'fal-ai/image-apps-v2/makeup-application': {
        provider: 'fal', kind: 'image',
        inputs: {
            makeup_style: aspects('natural', 'glamorous', 'smoky_eyes', 'bold_lips', 'no_makeup', 'remove_makeup', 'dramatic', 'bridal', 'professional', 'korean_style', 'artistic'),
            intensity: aspects('light', 'medium', 'heavy', 'dramatic'),
        },
        rename: {},
        media: { image: { field: 'image_url', required: true } },
        lengths: null,
        defaults: { makeup_style: 'natural', intensity: 'medium' },
        fixed: {},
        assumes: {},
    },
    // A5 age modify: $0.04 per image. The endpoint takes 6 to 100; the floor here
    // is 18 and the default 30, so a photo cannot be pushed to a child's age.
    // Identity preservation is pinned on.
    'fal-ai/image-apps-v2/age-modify': {
        provider: 'fal', kind: 'image',
        inputs: { target_age: { type: 'int', min: 18, max: 100 } },
        rename: {},
        media: { image: { field: 'image_url', required: true } },
        lengths: null,
        defaults: { target_age: 30 },
        fixed: { preserve_identity: true },
        assumes: {},
    },
    // A9 costumes: Nano Banana edit, one image. The customer sends only a style; the
    // prompt is ours (lib/costumePrompts.js), consumed by `derive`. Provider price is
    // not shown on fal's page: read it from the staging bill before activation.
    // safety_tolerance 1 is fal's strictest setting.
    'fal-ai/nano-banana/edit': {
        provider: 'fal', kind: 'image',
        inputs: { costume_style: aspects(...COSTUME_STYLES) },
        rename: { costume_style: null },
        media: { image: { field: 'image_urls', required: true, list: true } },
        lengths: null,
        derive: (inputs) => ({ prompt: costumePrompt(inputs.costume_style) }), // an omitted style is the default one
        derives: ['prompt'],
        validate: (inputs) => (inputs.costume_style === undefined || COSTUME_STYLES.includes(inputs.costume_style) ? { ok: true } : { ok: false, error: 'inputs_invalid:costume_style' }),
        fixed: { num_images: 1, output_format: 'jpeg', safety_tolerance: '1', sync_mode: false },
        assumes: { aspect_ratio: 'auto', limit_generations: true },
    },
};
