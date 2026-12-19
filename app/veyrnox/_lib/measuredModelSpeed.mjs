// Median seconds from pressing Create to the finished file being stored, for models with at least
// five finished creations on the service they use today. Source, counts and how to refresh:
// docs/product/create-default-model-speed.md. A model that moves to another service loses its row until re-measured.
export const MEASURED_SECONDS = Object.freeze({
  'flux-2-pro': 32.3,
  'nano-banana-kie': 33.6,
  'seedream-4': 167.2,
  'veo-3.1-lite-kie': 73.1,
  'hailuo-02-kie': 109.2,
  'wan-2.5-kie': 138.1,
  'seedance-2.0-fast': 155.6,
  'kling-2.6-pro-kie': 508.9,
});

// Medians this close are a tie: the gap is smaller than the week-to-week movement of one model.
export const SPEED_TIE_SECONDS = 2;

/** Sort order for a start model: the fastest group first, then other measured models by speed, then the rest. */
export function speedRank(models) {
  const seconds = model => Object.hasOwn(MEASURED_SECONDS, model.id) ? MEASURED_SECONDS[model.id] : Infinity;
  const fastest = Math.min(...models.map(seconds));
  return model => seconds(model) <= fastest + SPEED_TIE_SECONDS ? fastest : seconds(model);
}
