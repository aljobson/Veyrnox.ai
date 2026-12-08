'use client';
import { useEffect, useState } from 'react';
import { createTemplateSwapPriceStore } from './templateSwapPriceStore.js';

const store = createTemplateSwapPriceStore();

/** Live map, null while loading, or 'unavailable'. Only a successful empty map means swaps are off. */
export function useTemplateSwapPrices() {
  const [prices, setPrices] = useState(null);
  useEffect(() => {
    const unsubscribe = store.subscribe(setPrices);
    const refresh = () => { void store.load(); };
    queueMicrotask(refresh);
    window.addEventListener('focus', refresh);
    return () => { unsubscribe(); window.removeEventListener('focus', refresh); };
  }, []);
  return prices;
}
