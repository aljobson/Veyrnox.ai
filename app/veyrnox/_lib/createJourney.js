const JOURNEY_STEPS = [
  { id: 'brief', label: 'Brief', description: 'Write the direction' },
  { id: 'model', label: 'Model', description: 'Choose the engine' },
  { id: 'inputs', label: 'Inputs', description: 'Add required media' },
  { id: 'price', label: 'Price', description: 'Review exact credits' },
  { id: 'create', label: 'Create', description: 'Start and track' },
  { id: 'result', label: 'Result', description: 'Inspect the output' },
  { id: 'reuse', label: 'Next move', description: 'Download, post or continue' },
];

function activeJourneyStep({ model, missingPrompt, inputBlockers = [], jobs = [], sending, generating }) {
  if (missingPrompt) return 'brief';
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
