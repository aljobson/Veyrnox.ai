// One product contract for positive media-generation prompts. Keep this
// separate from speech/dialogue text and negative prompts: those inputs have
// their own provider and pricing limits.
export const GENERATION_PROMPT_MAX = 30_000;
export const NEGATIVE_PROMPT_MAX = 2_000;
// Kling 3.0 image-to-video refuses long prompts. fal's published schema gives prompt maxLength 2500
// (https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/kling-video/v3/pro/image-to-video, read 2026-11-20),
// matching production history: jobs at or under 2,500 characters succeeded 21 of 21 and jobs over it failed 10 of 10.
// If fal changes the schema, raise or lower it here, in one place. Templates are exact-prompt-only, so over-cap ones are
// refused, never trimmed.
export const KLING_V3_PROMPT_MAX = 2_500;

// Published limits per model family (PROMPT-LIMIT-DYNAMIC-01). Each line names the vendor page it was read from on
// 2026-12-17. A route whose vendor publishes nothing keeps GENERATION_PROMPT_MAX; never guess one. When a model has
// several routes, lib/promptRouteLimits.js offers the lowest of them.
//
// Veo 3.1: Google reads 1,024 input tokens (https://ai.google.dev/gemini-api/docs/veo). English runs at about four
// characters a token, so 3,500 leaves room where 4,000 would not. Crun's spec says 5,000
// (https://docs.crun.ai/models/google/veo-3-1-lite-text-to-video.json) and fal's 20,000, but the model is Google's on
// every route. Scripts with more tokens per character (Chinese, Japanese, Korean, Hindi, Arabic) can reach 1,024 sooner.
export const VEO_3_1_PROMPT_MAX = 3_500;
// Nano Banana and Nano Banana Pro: https://docs.crun.ai/models/google/nano-banana.json, .../nano-banana-pro.json;
// https://docs.kie.ai/market/google/nano-banana.md, https://docs.kie.ai/market/google/pro-image-to-image.md
export const NANO_BANANA_PROMPT_MAX = 20_000;
