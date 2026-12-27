// RevenueCat errors that say the store charged nothing: cancelled, purchase not allowed, invalid, product unavailable.
// Any other failure may have charged, so its pending attempt stays until the store record settles it.
const NO_CHARGE_CODES = new Set(['1', '3', '4', '5']);

export const storeChargedNothing = (err: unknown): boolean => (err as { userCancelled?: unknown } | null)?.userCancelled === true
    || NO_CHARGE_CODES.has(String((err as { code?: unknown } | null)?.code ?? ''));

// The App Store ended the purchase with a failure but did not say whether it charged. Never a payment awaiting approval, and
// never a network or unknown error, which can follow a payment that went through.
const STORE_PROBLEM_CODE = '2';
export const storeReportedFailure = (err: unknown): boolean => String((err as { code?: unknown } | null)?.code ?? '') === STORE_PROBLEM_CODE;
