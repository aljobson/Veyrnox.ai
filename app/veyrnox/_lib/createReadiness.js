function promptInputName(model) {
  if (model?.takesTopic) return 'topic';
  if (model?.isSpeech) return 'script';
  return 'creative brief';
}

export function createInputBlockers({ model, missingPrompt, missingVoice, missingSource = false, missingSourceSlots = [], missingConsent }) {
  const blockers = [];

  if (missingPrompt) blockers.push({ id: 'prompt', label: `Add a ${promptInputName(model)}` });
  if (missingVoice) blockers.push({ id: 'voice', label: 'Describe the voice' });
  for (const slot of missingSourceSlots) {
    blockers.push({ id: `source-${slot}`, label: `Add the required ${slot}` });
  }
  if (missingSource && missingSourceSlots.length === 0) blockers.push({ id: 'source', label: 'Add the required source file' });
  if (missingConsent) blockers.push({ id: 'consent', label: 'Confirm you have permission to use the source file' });

  return blockers;
}
