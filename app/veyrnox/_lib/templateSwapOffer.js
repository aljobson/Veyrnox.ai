// Dependency-free (the phone imports it): the swap offer's customer-facing model name and the live swap price list.
// tests/templateCardSwapOffer.test.mjs pins the name to MODELS in tokens.js so the two never drift.
export const SWAP_MODEL_NAMES = Object.freeze({ 'kling-o1-reference': 'Kling O1 · Reference' });

/** The swap model's name: the live catalog's, then the server offer's, then the bundled one. */
export function swapOfferName(modelId, catalog, offerName) {
  const rows = catalog instanceof Map ? [...catalog.values()] : Array.isArray(catalog) ? catalog : [];
  const row = rows.find(model => model?.id === modelId);
  return row?.name || offerName || SWAP_MODEL_NAMES[modelId] || modelId;
}

/** `{ items: [{ id, credits, model }] }` from /api/catalog?template_swaps=1 as a Map of id -> { credits, model }. */
export function parseTemplateSwapPrices(body) {
  const items = Array.isArray(body?.items) ? body.items : [];
  return new Map(items
    .filter(item => typeof item?.id === 'string' && Number.isInteger(item.credits) && item.credits > 0 && typeof item.model === 'string')
    .map(item => [item.id, { credits: item.credits, model: item.model }]));
}
