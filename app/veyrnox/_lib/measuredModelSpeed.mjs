// Median seconds from pressing Create to the finished file being stored, for models with at least
// five finished creations on the service they use today. Source, counts and how to refresh:
// docs/product/create-default-model-speed.md. A model that moves to another service loses its row until re-measured.
// These rows decide which model opens first, so a photo, audio or multi-step model belongs in USUAL_SECONDS instead.
export const MEASURED_SECONDS = Object.freeze({
  'flux-2-pro': 33.1,
  'nano-banana-kie': 33.4,
  'nano-banana-pro-grsai': 34.3,
  'veo-3.1-lite-kie': 69.8,
  'muse-video-2': 118.8,
  'wan-2.5-kie': 119.9,
  'seedance-2.0-fast': 174.6,
  'magi-2': 176,
  'kling-2.6-pro-kie': 255.3,
});

// What a waiting screen may say: the rows above plus the models that never open first. Same measurement, same page.
export const USUAL_SECONDS = Object.freeze({
  ...MEASURED_SECONDS,
  'topaz-upscale': 19,
  'bria-expand': 21.3,
  'qwen3-tts': 31.6,
  'background-remove-fast': 32.2,
  'suno-sounds': 32.2,
  'upscale-2x-clean': 34.1,
  'nano-banana-pro-edit-grsai': 47.4,
  'nano-banana-3-edit': 61.3,
  'ace-step-1.5': 97.3,
  'kling-3.0-i2v-kie': 112.9,
  'kling-3.0-standard-i2v': 115.3,
  'seedance-2.6-flash-photo': 136.4,
  'kling-3.0-i2v': 137,
  'video-agent': 154.1,
  'kling-avatar-v2': 193.2,
  'editor-server-render': 214.8,
  'seedance-2.0-reference': 236.5,
  'latentsync': 313.6,
  'kling-o1-reference': 430.1,
});

// Medians this close are a tie: the gap is smaller than the week-to-week movement of one model.
export const SPEED_TIE_SECONDS = 2;

const seconds = model => Object.hasOwn(MEASURED_SECONDS, model.id) ? MEASURED_SECONDS[model.id] : Infinity;

/** Sort order for a start model: the fastest group first, then other measured models by speed, then the rest. */
export function speedRank(models) {
  const fastest = Math.min(...models.map(seconds));
  return model => seconds(model) <= fastest + SPEED_TIE_SECONDS ? fastest : seconds(model);
}

/** Comparator for models that cost the same: the faster measured one first, unmeasured models last. */
export function fasterFirst(a, b) {
  return seconds(a) === seconds(b) ? 0 : seconds(a) - seconds(b);
}
