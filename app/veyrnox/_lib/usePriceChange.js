'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { NO_PRICE, PRICE_SETTLE_MS, PRICE_SHOWN_MS, clearPriceChange, nextPrice, settlePrice, signedAmount } from './priceChange.mjs';

/**
 * What a settings change did to the price on a Create button: `note` is the line under the button (the button
 * itself carries only the total),
 * `spoken` the one sentence said after the price rests. Both are empty when there is nothing to compare.
 * The change is worked out while rendering, so it appears with the new total and never after it.
 */
export function usePriceChange(amount, kind, priceText) {
  const { t, locale } = useI18n();
  const [kept, setKept] = useState(NO_PRICE);
  const price = nextPrice(kept, { amount, kind });
  if (price !== kept) setKept(price);
  const moving = price.amount !== price.base;
  useEffect(() => {
    if (!moving) return undefined;
    const timer = window.setTimeout(() => setKept(settlePrice), PRICE_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [moving, price.amount]);
  useEffect(() => {
    if (!price.said) return undefined;
    const timer = window.setTimeout(() => setKept(clearPriceChange), PRICE_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [price.said, price.amount]);
  const signed = value => signedAmount(value, count => new Intl.NumberFormat(locale).format(count));
  return {
    note: price.change ? t(price.change > 0 ? 'app.create.priceMore' : 'app.create.priceLess', { count: new Intl.NumberFormat(locale).format(Math.abs(price.change)) }) : '',
    spoken: price.said && priceText != null ? t('app.create.priceChanged', { change: signed(price.said), price: priceText }) : '',
  };
}
