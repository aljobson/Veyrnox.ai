import { GENERATION_PROMPT_MAX } from '../../../lib/generationPromptLimits.js';

/**
 * What to tell a person before they move a linked template to another Create model. It is a note, never a lock: every
 * model can be chosen, and a run on another model is sent without the template. A prompt over the new model's limit is
 * still held at Create, where it can be shortened.
 */
export function templateModelSwapIssue({ template, templateModel, targetModel, prompt }) {
  if (!template || !templateModel || !targetModel || templateModel.id === targetModel.id) return null;

  const max = targetModel.takesTopic ? 200 : targetModel.promptMax || GENERATION_PROMPT_MAX;
  const count = String(prompt || '').trim().length;
  if (count > max) return { code: 'prompt-too-long', count, max };

  if (templateModel.kind === 'audio' && targetModel.kind === 'audio'
    && Boolean(templateModel.isSpeech) !== Boolean(targetModel.isSpeech)) {
    return { code: 'audio-purpose' };
  }

  return null;
}
