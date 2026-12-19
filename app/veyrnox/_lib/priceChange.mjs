// What to say when a setting moves the price. Pure; PricedGenerateButton owns the timers.
export const PRICE_SETTLE_MS = 600;
export const PRICE_SHOWN_MS = 4000;
export const NO_PRICE = Object.freeze({ kind: null, base: null, amount: null, change: 0, said: 0 });

/** A new price on the button. Only two known prices of the same kind can be compared; anything else starts over. */
export function nextPrice(state, { amount, kind = null }) {
  if (!Number.isFinite(amount)) return NO_PRICE;
  if (state.base === null || state.kind !== kind) return { kind, base: amount, amount, change: 0, said: 0 };
  if (amount === state.amount) return state;
  return { ...state, amount, change: amount - state.base, said: 0 };
}
/** The price has rested: say the change once and measure the next one from here. */
export const settlePrice = state => state.amount === state.base && !state.change ? state
  : { ...state, base: state.amount, said: state.change };
/** The note has been up long enough. */
export const clearPriceChange = state => state.change || state.said ? { ...state, base: state.amount, change: 0, said: 0 } : state;
export const signedAmount = (value, format = String) => `${value > 0 ? '+' : '−'}${format(Math.abs(value))}`;
