import { clipCredits } from './tokens.js';
import { freeLeftFor } from './freeAllowance.js';
import { allocationSnapshot, imageCount } from './imageBatch.js';

/** The output tier in use: the one picked when this model sells it, otherwise the model's base tier. */
export function activeTierOf(model, resolution) {
  const options = model?.resolutionTiers?.options || [];
  return options.find(option => option.id === resolution) || options.find(option => option.id === model?.resolutionTiers?.base) || null;
}

/** One job's price at this tier and clip length. The gateway applies the same multiplier (lib/resolutionTiers.js). */
export function unitPrice(model, tier, seconds) {
  if (!model) return 0;
  const tierUnit = Math.max(model.credits, Math.ceil(model.credits * (tier?.multiplier ?? 1) - 1e-9));
  return model.kind === 'video' ? clipCredits(tierUnit, seconds) : tierUnit;
}

/** The length the form settles on once this model is open: the one picked, or the model's first when it does not sell that one. */
const settledSeconds = (model, seconds) => !model.durations?.length || model.durations.includes(seconds) ? seconds : model.durations[0];

/** What Create will show after a switch to `model`: the form keeps its count, tier and length wherever the model takes them. */
export function payableAfterSwitch(model, { seconds, resolution, count, freeMap }) {
  const unit = unitPrice(model, activeTierOf(model, resolution), settledSeconds(model, seconds));
  return allocationSnapshot({ accepted: Array(imageCount(model, count)).fill(null), unknown: new Set() }, unit, freeLeftFor(freeMap, model.id)).payable;
}

/** What `model` costs at this clip length, or at its own first length when it does not sell this one. Display only: the server sets the charge. */
export function modelPriceAt(model, seconds) {
  if (model.kind !== 'video') return model.credits;
  return clipCredits(model.credits, settledSeconds(model, seconds));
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
