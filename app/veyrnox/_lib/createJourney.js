import { inputsRefused } from './createReadiness.js';

const JOURNEY_STEPS = [
  { id: 'brief' },
  { id: 'model' },
  { id: 'inputs' },
  { id: 'price' },
  { id: 'create' },
  { id: 'result' },
  { id: 'reuse' },
];

function activeJourneyStep(state) {
  const { model, missingPrompt, promptTooLong = false, inputBlockers = [], jobs = [], sending, generating } = state;
  if (missingPrompt || promptTooLong) return 'brief';
  if (!model || model.gated) return 'model';
  // A file of the wrong length is an input to change. Every other refusal is about the model, and no media is missing.
  if (inputsRefused(state) && !state.sourceFit?.blocked) return 'model';
  if (inputBlockers.length > 0 || state.sourceFit?.blocked) return 'inputs';
  if (sending || generating || jobs.some((job) => ['queued', 'running'].includes(job.state))) return 'create';
  if (jobs.some((job) => job.state === 'failed')) return 'create';
  if (jobs.length > 0 && jobs.every((job) => job.state === 'succeeded')) return 'reuse';
  return 'price';
}

export function createJourneyStages(state) {
  const activeId = activeJourneyStep(state);
  const activeIndex = JOURNEY_STEPS.findIndex((step) => step.id === activeId);
  return JOURNEY_STEPS.map((step, index) => ({
    ...step,
    status: index < activeIndex ? 'complete' : index === activeIndex ? 'current' : 'upcoming',
  }));
}
