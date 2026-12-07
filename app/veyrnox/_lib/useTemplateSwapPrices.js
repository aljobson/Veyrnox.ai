'use client';
import { useEffect, useState } from 'react';
import { parseTemplateSwapPrices } from './templateSwapOffer.js';

// One request per page for every card: the live swap templates and their prices.
let pending = null;

function load() {
  pending ??= fetch('/api/catalog?template_swaps=1', { signal: AbortSignal.timeout(4000) })
    .then(response => (response.ok ? response.json() : null))
    .then(parseTemplateSwapPrices)
    .catch(() => { pending = null; return new Map(); });
  return pending;
}

/** Map of live swap template id -> { credits, model }; null until the answer arrives (an error answers an empty map). */
export function useTemplateSwapPrices() {
  const [prices, setPrices] = useState(null);
  useEffect(() => {
    let live = true;
    load().then(map => { if (live) setPrices(map); });
    return () => { live = false; };
  }, []);
  return prices;
}
