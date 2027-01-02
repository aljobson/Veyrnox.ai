import { fasterFirst, speedRank } from './measuredModelSpeed.mjs';
import { DEFAULT_CREATE_EXCLUDED_IDS, PHOTO_EDIT_IDS } from './tools.js';

export const CREATE_GOALS = [
  { id: 'image', label: 'Create an image' },
  { id: 'video', label: 'Create a video' },
];

// With a photo attached the photo-edit models are choices as well: they are the image models that use it.
export function modelsForGoal(models, goal, { withPhoto = false } = {}) {
  const ownedByAnotherWorkflow = (model) => DEFAULT_CREATE_EXCLUDED_IDS.has(model.id) && !(withPhoto && PHOTO_EDIT_IDS.has(model.id));
  if (goal === 'all') return models.filter((model) => (model.kind === 'image' || model.kind === 'video') && !ownedByAnotherWorkflow(model));
  return models.filter((model) => model.kind === goal && !ownedByAnotherWorkflow(model));
}

function hasRequiredMedia(model) {
  return Object.values(model.media || {}).some((slot) => slot?.required);
}

export function canStartFromPrompt(model) {
  return !model.gated
    && !model.isEdit
    && !model.takesPlan
    && !model.takesTopic
    && model.takesPrompt !== false
    && !hasRequiredMedia(model)
    && Number.isFinite(model.credits)
    && model.credits >= 0;
}

// Every model of the goal that starts from a prompt, fastest measured first; equal speed goes to the lower price.
export function promptModels(models, goal = 'image') {
  const candidates = modelsForGoal(models, goal).filter(canStartFromPrompt);
  const rank = speedRank(candidates);
  return [...candidates].sort((a, b) => (
    (rank(a) === rank(b) ? 0 : rank(a) - rank(b))
    || a.credits - b.credits
    || String(a.name || a.id).localeCompare(String(b.name || b.id))
    || String(a.id).localeCompare(String(b.id))
  ));
}

// The fastest measured model that starts from a prompt; equal speed goes to the lower price.
export function starterModel(models, goal = 'image') {
  return promptModels(models, goal)[0] || null;
}

// The paid catalog's preferred starting row, falling back to the
// start model above. This deliberately has no free-balance threshold.
export function catalogStarterModel(models, preferredId) {
  const available = models.filter(canStartFromPrompt);
  return available.find((model) => model.id === preferredId)
    || starterModel(available, 'all');
}

export function affordableStarterModel(models, preferredId, maxCredits) {
  const affordable = models
    .filter(canStartFromPrompt)
    .filter((model) => model.credits <= maxCredits);
  const preferred = affordable.find((model) => model.id === preferredId);
  if (preferred) return preferred;
  return [...affordable].sort((a, b) => (
    a.credits - b.credits
    || String(a.name || a.id).localeCompare(String(b.name || b.id))
    || String(a.id).localeCompare(String(b.id))
  ))[0] || starterModel(models, 'all');
}

// What the slip charges before the visitor touches the length: 5 s when the
// model sells it, else its first length, doubled for 10 s (the slip's rule).
export function defaultLengthCredits(model) {
  if (model.kind !== 'video' || !model.durations?.length) return model.credits;
  const seconds = model.durations.includes(5) ? 5 : model.durations[0];
  return model.credits * (seconds === 10 ? 2 : 1);
}

// The cheapest prompt-only video the welcome balance pays for at its default
// length, or null when the live catalog has none.
export function affordableVideoModel(models, maxCredits) {
  return modelsForGoal(models, 'video')
    .filter(canStartFromPrompt)
    .filter((model) => defaultLengthCredits(model) <= maxCredits)
    .sort((a, b) => (
      defaultLengthCredits(a) - defaultLengthCredits(b)
      || String(a.name || a.id).localeCompare(String(b.name || b.id))
      || String(a.id).localeCompare(String(b.id))
    ))[0] || null;
}

export function starterVideoModel(models) {
  return modelsForGoal(models, 'video')
    .filter(canStartFromPrompt)
    .sort((a, b) => (
      defaultLengthCredits(a) - defaultLengthCredits(b)
      || fasterFirst(a, b)
      || String(a.name || a.id).localeCompare(String(b.name || b.id))
      || String(a.id).localeCompare(String(b.id))
    ))[0] || null;
}

// The slip's free-credit line: what the welcome balance has left after this
// price, or how much of the price it covers.
export function freeCreditLine(cost, grant) {
  return cost <= grant
    ? { fits: true, left: grant - cost }
    : { fits: false, covered: grant, cost };
}
