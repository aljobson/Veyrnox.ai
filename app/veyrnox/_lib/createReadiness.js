import { localeTag } from '../../../lib/i18n/locales.mjs';

// Refusals that only another file (or another model) can cure. None of them started a job.
export const REFUSED_FILE = new Set(['source_too_short', 'source_too_long', 'source_too_small', 'source_too_large', 'source_resolution_out_of_range',
  'source_aspect_out_of_range', 'source_type_unsupported', 'source_frame_rate_unknown', 'source_frame_rate_out_of_range', 'source_size_unknown',
  'source_length_unknown', 'source_not_found', 'sources_too_large', 'references_invalid', 'upload_type_not_allowed', 'upload_type_mismatch',
  'upload_too_large', 'upload_dimensions_too_large', 'upload_unreadable', 'lipsync_video_length_unknown', 'lipsync_audio_exceeds_video']);

/** True while the form still holds exactly the files, model and frame that the server refused. `error.sent` is what was sent. */
export function refusedSources(error, { sources, modelId, frame }) {
  return Boolean(error?.sent) && REFUSED_FILE.has(error.code)
    && error.sent.sources === sources && error.sent.modelId === modelId && error.sent.frame === frame;
}

/** True while the open model cannot run what is on the form. The restriction is shown with its own way on, so nothing may say the inputs are ready. */
export function inputsRefused({ templateBlocked, sourceBlocked, unsupportedSource, animationMismatch, sourceFit }) {
  return Boolean(templateBlocked || sourceBlocked || unsupportedSource || animationMismatch || sourceFit?.blocked);
}

function promptInputName(model) {
  if (model?.takesTopic) return 'topic';
  if (model?.isSpeech) return 'script';
  return 'brief';
}

export function createInputBlockers({ model, missingPrompt, promptTooLong = false, promptLimit, locale = 'en', missingVoice, missingSource = false, missingSourceSlots = [], filesLeftOut = false, sourceRefused = false, missingConsent }) {
  const blockers = [];

  if (missingPrompt) blockers.push({ id: 'prompt', key: 'app.create.readiness.prompt', vars: { inputKey: `app.create.readiness.${promptInputName(model)}` } });
  if (promptTooLong) blockers.push({ id: 'prompt-too-long', key: 'public.PromptCount.crossed', vars: { max: Number(promptLimit).toLocaleString(localeTag(locale)) } });
  if (missingVoice) blockers.push({ id: 'voice', key: 'app.create.readiness.voice' });
  for (const slot of missingSourceSlots) {
    blockers.push({ id: `source-${slot}`, key: 'app.create.readiness.sourceSlot', vars: { slot } });
  }
  if (filesLeftOut) blockers.push({ id: 'source-left-out', key: 'app.create.attach.leftOut' });
  else if (missingSource && missingSourceSlots.length === 0) blockers.push({ id: 'source', key: 'app.create.readiness.source' });
  if (sourceRefused && !missingSource && missingSourceSlots.length === 0) blockers.push({ id: 'source-refused', key: 'app.create.sources.refused' });
  if (missingConsent) blockers.push({ id: 'consent', key: 'app.create.readiness.consent' });

  return blockers;
}
