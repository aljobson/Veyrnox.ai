'use client';
import { createContext, useContext } from 'react';
import { useTemplateSwapAvailable } from '../_lib/useTemplateSwapAvailable.js';
import { useCatalog } from '../_lib/useCatalog.js';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { swapOfferName } from '../_lib/templateSwapOffer.js';
const SwapContext = createContext(null);
export function TemplateSwapBoundary({ id, children }) {
  const availability = useTemplateSwapAvailable(id);
  const { models, live } = useCatalog();
  // The reviewed swap route can stay live while its generic model row is intentionally unlisted.
  // The route remains authoritative for availability and price; the name is the one the template's card shows.
  const name = availability.offer ? swapOfferName(availability.offer.model, live ? models : null, availability.offer.name) : null;
  return <SwapContext.Provider value={{ ...availability, offer: availability.offer ? { ...availability.offer, name } : null }}>{children}</SwapContext.Provider>;
}
export function useResolvedSwap() { return useContext(SwapContext); }
export function TemplateSwapSummary({ children }) {
  const resolved = useResolvedSwap();
  const { t } = useI18n();
  if (!resolved?.offer) return children;
  return <div className="mt-4 space-y-4 text-vx-fg-body" data-template-swap-summary>
    <p>{t('presets.swap.model', { model: resolved.offer.name || t('presets.swap.loading') })}</p>
    <p>{t('presets.swap.onePhoto')}</p>
  </div>;
}
// Also used by the optional recreate CTA, which must never bypass an available swap.
export function TemplateSwapLegacy({ children }) { return useResolvedSwap()?.offer ? null : children; }
