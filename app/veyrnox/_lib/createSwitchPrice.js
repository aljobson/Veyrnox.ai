import { clipCredits } from './tokens.js';
import { freeLeftFor } from './freeAllowance.js';
import { allocationSnapshot, imageCount, IMAGE_COUNTS } from './imageBatch.js';

// Video batches require an explicit selection. Never inherit an image count or a saved draft count.
export function takesVideoCount(model) {
  return model?.kind === 'video' && ['text-to-video', 'image-to-video'].includes(model.modality)
    && !!model.takesPrompt && !model.gated && !model.premium && !model.isEdit
    && !model.takesPlan && !model.takesTopic && !model.takesVoice && !model.swap && !model.isSpeech;
}

export function videoOutputs(model, value) {
  return takesVideoCount(model) && IMAGE_COUNTS.includes(value) ? value : 1;
}

// A restricted size must disappear from both the quote and the picker whenever its inputs change.
export function sizeForDraft(model, duration, aspect, restricted) {
  const option = model?.presentation?.landscape4k;
  if (!option || restricted || duration !== option.seconds + 's' || aspect !== option.aspect ||
      model.id !== 'veo-3.1-lite-kie' || model.credits !== 23 || model.gated || model.resolutionTiers?.base !== '720p') return model;
  const options = [...model.resolutionTiers.options, option];
  return { ...model, resolutionTiers: { ...model.resolutionTiers, options } };
}

/** The output tier in use: the one picked when this model sells it, otherwise the model's base tier. */
export function activeTierOf(model, resolution) {
  const options = model?.resolutionTiers?.options || [];
  return options.find(option => option.id === resolution) || options.find(option => option.id === model?.resolutionTiers?.base) || null;
}

/** One job's price at this tier and clip length. The gateway applies the same multiplier (lib/resolutionTiers.js). */
export function unitPrice(model, tier, seconds) {
  if (!model) return 0;
  const tierUnit = Math.max(model.credits, Math.ceil(model.credits * (tier?.multiplier ?? 1) - 1e-9));
  return model.kind === 'video' ? clipCredits(tierUnit, seconds, model.id) : tierUnit;
}

// Both restored links and model switches can use delivered seconds instead of the older option number.
export function settledSeconds(model, seconds) {
  const choices = model?.durations;
  if (!choices?.length) return 5;
  if (choices.includes(seconds)) return seconds;
  const mapped = choices.find(s => Number(model.presentation?.durationByOption?.[s]) === seconds);
  return mapped ?? (choices.includes(5) ? 5 : choices[0]);
}

/** What Create will show after a switch to `model`: the form keeps its count, tier and length wherever the model takes them. */
export function payableAfterSwitch(model, { seconds, resolution, count, freeMap, videoCount = 1 }) {
  const unit = unitPrice(model, activeTierOf(model, resolution), settledSeconds(model, seconds));
  const quantity = model.kind === 'video' ? videoOutputs(model, videoCount) : imageCount(model, count);
  return allocationSnapshot({ accepted: Array(quantity).fill(null), unknown: new Set() }, unit, freeLeftFor(freeMap, model.id)).payable;
}

/** What `model` costs at this clip length, or at its own first length when it does not sell this one. Display only: the server sets the charge. */
export function modelPriceAt(model, seconds) {
  if (model.kind !== 'video') return model.credits;
  return clipCredits(model.credits, settledSeconds(model, seconds), model.id);
}

/** The template's own model when the one now picked costs something else; otherwise null and nothing is said. */
export function movedFromTemplate({ keptTemplate, templateModel, model, filesLeftOut, seconds, unitCost }) {
  if (!keptTemplate || !templateModel || !model || filesLeftOut || templateModel.id === model.id) return null;
  return modelPriceAt(templateModel, seconds) === unitCost ? null : templateModel;
}

/** The two prices shown after a model switch: beside the Switch button, and the template's model when the total moved. */
export function switchPrices({ switchOffer, duration, resolution, count, freeMap, ...rest }) {
  const seconds = Number(duration.replace('s', ''));
  return { switchOfferCost: switchOffer ? payableAfterSwitch(switchOffer.model, { seconds, resolution, count, freeMap }) : 0, templatePriceModel: movedFromTemplate({ ...rest, seconds }) };
}

/** A model with no file slot of any kind. */
export const isTextOnlyModel = model => !!model && !Object.keys(model.media || {}).length;

/**
 * The person switched a template to a words-only picture model by hand, so a photo template no longer waits for a photo.
 * The template's own model always needs it, even when the live catalog changes.
 */
export const choseTextOnly = (keptTemplate, live, model) => !!keptTemplate && live && model?.kind === 'image' && isTextOnlyModel(model);
