import { MODELS, presetCredits, templateModelId } from './tokens.js';
import { templateCatalogCredits } from './templateCatalogPrice.js';
import { TEMPLATE_SWAPS_UNAVAILABLE } from './templateSwapPriceStore.js';
import { swapOfferName } from './templateSwapOffer.js';

export { swapOfferName, parseTemplateSwapPrices } from './templateSwapOffer.js';
import { TEMPLATE_SWAP_CLIPS } from './templateSwapClips.js';

// One price and one model name per template, on its card and on its page. A template that is a live person swap is charged
// the swap offer (GET /api/catalog?template_swap=<id>, ADR-0351), not its base model, so the card shows that offer too.
// Prices come from the server's catalog projection; nothing here computes one.

/**
 * What a template card shows. `swaps` is the live swap price map, or null while it is still loading: a registered swap
 * template then shows no price rather than its base model's, which it would not be charged.
 */
function swapCardOffer(preset, catalog, swaps) {
  const swap = swaps instanceof Map ? swaps.get(preset.id) : null;
  if (swap) return { credits: swap.credits, model: swap.name || swapOfferName(swap.model, catalog), showDuration: false };
  if ((swaps == null || swaps === TEMPLATE_SWAPS_UNAVAILABLE) && preset.kind !== 'image' && TEMPLATE_SWAP_CLIPS.includes(preset.id)) {
    return { credits: null, model: null, pending: true, showDuration: false };
  }
  return null;
}

export function templateCardOffer(preset, catalog, swaps) {
  return swapCardOffer(preset, catalog, swaps)
    || { credits: presetCredits(preset, catalog), model: templateModelName(preset), showDuration: true };
}

export function templateReadyCardOffer(item, modelPrices, swaps, catalog) {
  return swapCardOffer(item, catalog, swaps) || {
    credits: templateCatalogCredits(item, modelPrices),
    model: MODELS.find(model => model.id === item.modelId)?.name || item.model,
    showDuration: true,
  };
}

/** The model a template runs on, by the name its page shows; the template's own label only when that model is unknown. */
export function templateModelName(preset) {
  const id = templateModelId(preset);
  return (id && MODELS.find(model => model.id === id)?.name) || preset.model;
}
