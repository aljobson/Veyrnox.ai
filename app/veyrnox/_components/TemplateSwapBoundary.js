'use client';
import { createContext, useContext, useState } from 'react';
import { useTemplateSwapAvailable } from '../_lib/useTemplateSwapAvailable.js';
import { useCatalog } from '../_lib/useCatalog.js';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { swapOfferName, swapChoiceFor } from '../_lib/templateSwapOffer.js';
const SwapContext = createContext(null);
export function TemplateSwapBoundary({ id, children }) {
  const availability = useTemplateSwapAvailable(id);
  const { models, live } = useCatalog();
  // The reviewed swap route can stay live while its generic model row is intentionally unlisted.
  // The route remains authoritative for availability and price; the name is the one the template's card shows.
  // With an option list the name is the selected option's (server-sent, never looked up from the O1 catalog row).
  const base = availability.offer;
  const name = base ? (base.options ? base.name : swapOfferName(base.model, live ? models : null, base.name)) : null;
  // KLING-V4-DEFAULT-01 (O1 choice, D11): with two options the person picks one. The name, price and request all follow the pick.
  // The pick is tagged with this template's id, and the call sites key the boundary by id, so each template starts on its default.
  const [picked, setPicked] = useState(null);
  const { offer, choice: pickable } = swapChoiceFor({ id, base, picked, fallbackName: name });
  const choice = pickable ? { ...pickable, choose: key => setPicked({ id, key }) } : null;
  return <SwapContext.Provider value={{ ...availability, offer, choice }}>{children}</SwapContext.Provider>;
}
export function useResolvedSwap() { return useContext(SwapContext); }
export function TemplateSwapSummary({ children }) {
  const resolved = useResolvedSwap();
  const { t } = useI18n();
  if (!resolved?.offer) return children;
  return <div className="mt-2 text-sm text-vx-fg-muted" data-template-swap-summary>
    {t('presets.swap.model', { model: resolved.offer.name || t('presets.swap.loading') })}
    {resolved.offer.people !== 2 && <p className="inline before:content-['·'] before:mx-1">{t('presets.swap.onePhoto')}</p>}
  </div>;
}
// Also used by the optional recreate CTA, which must never bypass an available swap.
export function TemplateSwapLegacy({ children }) { return useResolvedSwap()?.offer ? null : children; }
