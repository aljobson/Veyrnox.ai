import { MODELS, presetCredits, templateModelId } from './tokens.js';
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
export function templateCardOffer(preset, catalog, swaps) {
  const swap = swaps?.get(preset.id);
  if (swap) return { credits: swap.credits, model: swapOfferName(swap.model, catalog) };
  if (!swaps && preset.kind !== 'image' && TEMPLATE_SWAP_CLIPS.includes(preset.id)) return { credits: null, model: null };
  return { credits: presetCredits(preset, catalog), model: templateModelName(preset) };
}

/** The model a template runs on, by the name its page shows; the template's own label only when that model is unknown. */
export function templateModelName(preset) {
  const id = templateModelId(preset);
  return (id && MODELS.find(model => model.id === id)?.name) || preset.model;
}
