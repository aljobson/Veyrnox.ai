const JOURNEY_STEPS = [
  { id: 'brief' },
  { id: 'model' },
  { id: 'inputs' },
  { id: 'price' },
  { id: 'create' },
  { id: 'result' },
  { id: 'reuse' },
];

function activeJourneyStep({ model, missingPrompt, promptTooLong = false, inputBlockers = [], jobs = [], sending, generating }) {
  if (missingPrompt || promptTooLong) return 'brief';
  if (!model || model.gated) return 'model';
  if (inputBlockers.length > 0) return 'inputs';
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
