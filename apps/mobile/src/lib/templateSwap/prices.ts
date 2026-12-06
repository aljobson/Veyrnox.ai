import { useEffect, useState } from 'react';
import { API_BASE } from '../api';
import { TEMPLATE_SWAP_RUNTIME } from './runtimeFlag';
import { parseTemplateSwapPrices, swapOfferName } from '../../../../../app/veyrnox/_lib/templateSwapOffer.js';
import type { Preset } from '../presets';
import type { CatalogModel } from '../media';

export type SwapPrices = ReadonlyMap<string, { readonly credits: number; readonly model: string }>;
const EMPTY: SwapPrices = new Map();

/** Live swap templates and their prices, from the same server projection as the template screen. Empty while unknown or off. */
export async function fetchSwapPrices(fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<SwapPrices> {
    try {
        const response = await fetcher(`${API_BASE}/api/catalog?template_swaps=1`, { signal });
        return response.status === 200 ? parseTemplateSwapPrices(await response.json()) : EMPTY;
    } catch { return EMPTY; }
}

export function useSwapPrices(): SwapPrices {
    const [prices, setPrices] = useState<SwapPrices>(EMPTY);
    useEffect(() => {
        if (!TEMPLATE_SWAP_RUNTIME) return;
        const controller = new AbortController();
        void fetchSwapPrices(fetch, controller.signal).then(map => { if (!controller.signal.aborted) setPrices(map); });
        return () => controller.abort();
    }, []);
    return prices;
}

/**
 * A live person-swap template is charged the swap offer, so its card shows that price and model (QA 2026-12-06: Golden Gown
 * Walk showed 270 on the card and 203 on its screen). Anything else is returned unchanged with `price` null.
 */
export function withSwapOffer(preset: Preset, swaps: SwapPrices, models?: ReadonlyMap<string, CatalogModel>): { preset: Preset; credits: number | null } {
    const swap = swaps.get(preset.id);
    if (!swap) return { preset, credits: null };
    return { preset: { ...preset, modelId: swap.model, modelName: swapOfferName(swap.model, models, undefined), credits: swap.credits, durationSeconds: 5 }, credits: swap.credits };
}
