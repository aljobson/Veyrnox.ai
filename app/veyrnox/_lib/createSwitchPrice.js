import { clipCredits } from './tokens.js';

/** What `model` costs at this clip length, or at its own first length when it does not sell this one. Display only: the server sets the charge. */
export function modelPriceAt(model, seconds) {
  if (model.kind !== 'video') return model.credits;
  return clipCredits(model.credits, model.durations?.includes(seconds) || !model.durations?.length ? seconds : model.durations[0]);
}

/** The template's own model when the one now picked costs something else; otherwise null and nothing is said. */
export function movedFromTemplate({ keptTemplate, templateModel, model, filesLeftOut, seconds, unitCost }) {
  if (!keptTemplate || !templateModel || !model || filesLeftOut || templateModel.id === model.id) return null;
  return modelPriceAt(templateModel, seconds) === unitCost ? null : templateModel;
}

/** The two prices shown after a model switch: beside the Switch button, and the template's model when the total moved. */
export function switchPrices({ switchOffer, duration, ...rest }) {
  const seconds = Number(duration.replace('s', ''));
  return { switchOfferCost: switchOffer ? modelPriceAt(switchOffer.model, seconds) : 0, templatePriceModel: movedFromTemplate({ ...rest, seconds }) };
}

/** A model with no file slot of any kind. */
export const isTextOnlyModel = model => !!model && !Object.keys(model.media || {}).length;

/**
 * The person switched a template to a words-only picture model by hand, so a photo template no longer waits for a photo.
 * The template's own model always needs it, even when the live catalog changes.
 */
export const choseTextOnly = (keptTemplate, live, model) => !!keptTemplate && live && model?.kind === 'image' && isTextOnlyModel(model);
