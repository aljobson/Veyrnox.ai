// The one check for an amount of credits that may be shown or charged as a price. A price that fails it is refused, never read as zero.
export const PRICE_UNAVAILABLE = 'price_unavailable';

/** True only for a positive whole number: null, text, NaN, zero, fractions and unsafe integers are not prices. */
export const isCreditAmount = (value) => Number.isSafeInteger(value) && value > 0;

export const creditText = (credits) => `${credits} Veyrnox credit${credits === 1 ? '' : 's'}`;
