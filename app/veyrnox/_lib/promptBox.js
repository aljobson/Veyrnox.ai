import { helperEnglish, helperDiagnostic } from '../../../lib/helperMessages.mjs';
import { STARTER_PROMPT } from './starterPrompt.mjs';
import { CREATE_ARTWORK } from './createArtwork.mjs';
// Pure helpers for the create page's prompt box (unit-tested).

// A shot to try, shown until the user types. For pictures and clips only.
export { STARTER_PROMPT };

// Models that use the box as it stands: speech reads it aloud, music and
// sound effects make audio about it, an Auto Short is written about it.
// Every such capability record requires its prompt or topic.
const usesOwnWords = (model) => !!model?.isSpeech || model?.kind === 'audio' || !!model?.takesTopic;

/**
 * The text in the box. `typed` is null until the user types or a draft is
 * restored; from then on it is theirs and is never replaced. Until then an
 * audio model or an Auto Short gets an empty box: speech would read the
 * starter aloud, music and sound effects would make audio about a shot, a
 * short would be written about one, and all of them charge for it.
 * `exampleFor` is the translator, passed only on a first-run form (ADR-0380):
 * a kind with a picture then offers the sample that matches it.
 */
export function promptText(typed, model, exampleFor) {
  if (typeof typed === 'string') return typed;
  if (usesOwnWords(model)) return '';
  return exampleFor && Object.hasOwn(CREATE_ARTWORK, model?.kind) ? exampleFor(`app.create.firstGoal.example.${model.kind}`) : STARTER_PROMPT;
}

/**
 * True when a prompt-driven audio model or an Auto Short has nothing in the box, so
 * Generate can wait for it. The gateway refuses that request
 * (`inputs_invalid:prompt`, `inputs_invalid:topic`); picture and clip
 * models are left to it, as before.
 */
export function promptIsMissing(model, prompt) {
  return (model?.takesTopic || (model?.takesPrompt !== false && usesOwnWords(model))) && !String(prompt || '').trim();
}

export function promptPlaceholder(model) {
  if (model?.takesTopic) return helperEnglish('a_topic_for_a_32second_short_eg_3');
  if (model?.id === 'elevenlabs-dialogue') return helperEnglish('one_line_per_speaker_egana_did_you_hear');
  if (model?.isSpeech) return helperEnglish('type_the_words_to_say');
  return model?.kind === 'audio' ? 'Describe the sound or music…' : 'Describe the shot…';
}

/** Locale-neutral display diagnostic; the legacy string interface remains available. */
export const promptPlaceholderDiagnostic = (...args) => helperDiagnostic(promptPlaceholder(...args));
