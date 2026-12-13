function promptInputName(model) {
  if (model?.takesTopic) return 'topic';
  if (model?.isSpeech) return 'script';
  return 'brief';
}

export function createInputBlockers({ model, missingPrompt, missingVoice, missingSource = false, missingSourceSlots = [], missingConsent }) {
  const blockers = [];

  if (missingPrompt) blockers.push({ id: 'prompt', key: 'app.create.readiness.prompt', vars: { inputKey: `app.create.readiness.${promptInputName(model)}` } });
  if (missingVoice) blockers.push({ id: 'voice', key: 'app.create.readiness.voice' });
  for (const slot of missingSourceSlots) {
    blockers.push({ id: `source-${slot}`, key: 'app.create.readiness.sourceSlot', vars: { slot } });
  }
  if (missingSource && missingSourceSlots.length === 0) blockers.push({ id: 'source', key: 'app.create.readiness.source' });
  if (missingConsent) blockers.push({ id: 'consent', key: 'app.create.readiness.consent' });

  return blockers;
}
