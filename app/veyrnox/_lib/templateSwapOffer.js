// Dependency-free (the phone imports it): the swap offer's customer-facing model name and the live swap price list.
// tests/templateCardSwapOffer.test.mjs pins the name to MODELS in tokens.js so the two never drift.
export const SWAP_MODEL_NAMES = Object.freeze({ 'kling-o1-reference': 'Kling O1 · Reference' });

/** The swap model's name: the live catalog's, then the server offer's, then the bundled one. */
export function swapOfferName(modelId, catalog, offerName) {
  const rows = catalog instanceof Map ? [...catalog.values()] : Array.isArray(catalog) ? catalog : [];
  const row = rows.find(model => model?.id === modelId);
  return row?.name || offerName || SWAP_MODEL_NAMES[modelId] || modelId;
}

/** The server's option list (KLING-V4-DEFAULT-01): validated, exactly one default; null when malformed, so the caller fails closed. */
export function validSwapOptions(options) {
  if (!Array.isArray(options) || options.length === 0) return null;
  const valid = options.every(o => ['v4', 'o1'].includes(o?.key) && typeof o.name === 'string' && o.name.trim()
    && Number.isInteger(o.credits) && o.credits > 0 && typeof o.default === 'boolean');
  if (!valid || options.filter(o => o.default).length !== 1) return null;
  return options.map(o => ({ key: o.key, name: o.name, credits: o.credits, default: o.default }));
}

/** The option a new charge uses: the default one (Kling 4.0 when offered), else the first. */
export function selectedSwapOption(offer) {
  return offer?.options?.find(o => o.default) || offer?.options?.[0] || null;
}

/**
 * The template page's choice (KLING-V4-DEFAULT-01 D11). `picked` is `{ id, key }`: a pick counts only on the template it was made on,
 * so every template starts on its default option. Name, credits and the swap option move together; the offer's price is the chosen one.
 * @returns {{ offer: object|null, choice: { options: object[], value: string }|null }}
 */
export function swapChoiceFor({ id, base, picked, fallbackName }) {
  // Any option list sets the offer's option (one option included, so the request still names it); the picker shows only with two.
  const options = base?.options?.length ? base.options : null;
  const pickedKey = picked?.id === id ? picked.key : null;
  const chosen = options ? (options.find(option => option.key === pickedKey) ?? selectedSwapOption({ options })) : null;
  const offer = base ? { ...base, name: chosen?.name ?? fallbackName, ...(chosen ? { credits: chosen.credits, swapOption: chosen.key } : {}) } : null;
  return { offer, choice: options?.length > 1 ? { options, value: chosen.key } : null };
}

/** `{ items: [{ id, credits, model, options? }] }` from /api/catalog?template_swaps=1 as a Map of id -> { credits, model, name? }.
 * With an option list, credits and name are the selected option's, so the card shows the price and model its page charges. */
export function parseTemplateSwapPrices(body) {
  const items = Array.isArray(body?.items) ? body.items : [];
  return new Map(items
    .filter(item => typeof item?.id === 'string' && Number.isInteger(item.credits) && item.credits > 0 && typeof item.model === 'string')
    .map(item => {
      if (item.options === undefined) return [item.id, { credits: item.credits, model: item.model }];
      const options = validSwapOptions(item.options), selected = selectedSwapOption({ options });
      return options ? [item.id, { credits: selected.credits, model: item.model, name: selected.name }] : null;
    })
    .filter(Boolean));
}
