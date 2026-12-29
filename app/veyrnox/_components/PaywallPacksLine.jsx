'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { localizedHref } from '../../../lib/i18n/locales.mjs';
import { cheapestPackPrice } from '../_lib/creditValue.js';

const PRICE_TIMEOUT_MS = 5000;

/** The cheapest live pack's price, or null when it could not be read in time: the line then quotes no price. */
export async function readPackPrice(fetcher = fetch, timeoutMs = PRICE_TIMEOUT_MS) {
  try {
    const response = await fetcher('/api/credit-packs', { signal: AbortSignal.timeout(timeoutMs) });
    return response.ok ? cheapestPackPrice((await response.json())?.packs) : null;
  } catch {
    return null;
  }
}

/** Under the subscribe heading: a pack is enough, no plan needed (ADR-0314 amendment 2). To the public pricing page: the credits page asks a signed-out reader to sign in first. */
export function PaywallPacksLine({ onClose }) {
  const { t, locale } = useI18n();
  const [price, setPrice] = useState(undefined);
  useEffect(() => {
    let current = true;
    readPackPrice().then((value) => { if (current) setPrice(value); });
    return () => { current = false; };
  }, []);
  // The row keeps its height while the price loads, so the plans below do not jump.
  return <p className="mt-2 min-h-12">
    {price !== undefined && (
      <Link href={localizedHref(locale, '/pricing#credit-packs')} onClick={onClose} className="inline-flex min-h-12 items-center font-bold leading-snug text-[#FAFAFA] underline decoration-[#FFD184] decoration-2 underline-offset-[6px] focus-visible:outline-[#FFD184]">
        {price ? t('home.hero.packs', { price }) : t('pricing.packs.lead')}
      </Link>
    )}
  </p>;
}
