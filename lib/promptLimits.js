// User-authored generation prompts share one platform limit across the web,
// mobile catalog, gateway and provider adapters. Speech keeps its smaller,
// price-based limits in the individual model capability records.
export const GENERATION_PROMPT_MAX = 30_000;

// A full inputs object may contain the prompt plus bounded options and URLs.
// This is measured with JSON.stringify().length in the generation route.
// JSON escaping can expand one accepted prompt character to six bytes
// (for example a control character becomes \\u0001). Keep the aggregate
// request guard comfortably above that worst case plus the other bounded inputs.
export const GENERATION_INPUTS_MAX_CHARS = 256 * 1024;
