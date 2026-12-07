import { helperEnglish, helperDiagnostic } from '../../../lib/helperMessages.mjs';
import { STARTER_PROMPT } from './starterPrompt.mjs';
import { CREATE_ARTWORK } from './createArtwork.mjs';
// Pure helpers for the create page's prompt box (unit-tested).

// The old starter shot. The Create box no longer holds it (paid QA 2026-12-06: typing appended to it) and shows its
// placeholder instead; tests use it as a sample of typed words.
export { STARTER_PROMPT };

// Models that use the box as it stands: speech reads it aloud, music and
// sound effects make audio about it, an Auto Short is written about it.
// Every such capability record requires its prompt or topic.
const usesOwnWords = (model) => !!model?.isSpeech || model?.kind === 'audio' || !!model?.takesTopic;

/**
 * The text in the box. `typed` is null until the user types or a draft is
 * restored; from then on it is theirs and is never replaced. Until then the
 * box is empty and shows its placeholder: text in the box would be sent, and
 * typing would be added to it.
 * `exampleFor` is the translator, passed only on a first-run form (ADR-0380):
 * a kind with a picture then offers the sample that matches it.
 */
export function promptText(typed, model, exampleFor) {
  if (typeof typed === 'string') return typed;
  if (usesOwnWords(model)) return '';
  return exampleFor && Object.hasOwn(CREATE_ARTWORK, model?.kind) ? exampleFor(`app.create.firstGoal.example.${model.kind}`) : '';
}

/**
 * True when a model that takes words has nothing in the box, so Generate can
 * wait for it and say why. The gateway refuses that request
 * (`inputs_invalid:prompt`, `inputs_invalid:topic`). Picture and clip models
 * count once the box starts empty; a model whose catalog record takes no
 * prompt never does.
 */
export function promptIsMissing(model, prompt) {
  const takesWords = model?.takesTopic || (model?.takesPrompt !== false && (usesOwnWords(model) || model?.kind === 'image' || model?.kind === 'video'));
  return !!takesWords && !String(prompt || '').trim();
}

export function promptPlaceholder(model) {
  if (model?.takesTopic) return helperEnglish('a_topic_for_a_32second_short_eg_3');
  if (model?.id === 'elevenlabs-dialogue') return helperEnglish('one_line_per_speaker_egana_did_you_hear');
  if (model?.isSpeech) return helperEnglish('type_the_words_to_say');
  return model?.kind === 'audio' ? 'Describe the sound or music…' : 'Describe the shot…';
}

/** Locale-neutral display diagnostic; the legacy string interface remains available. */
export const promptPlaceholderDiagnostic = (...args) => helperDiagnostic(promptPlaceholder(...args));
