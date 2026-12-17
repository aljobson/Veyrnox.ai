import { setLocaleFromDevice, t } from '../src/lib/i18n';

beforeEach(() => setLocaleFromDevice(['en']));

// The app cannot prove arrival or a time: the copy says the payment was received and the credits are being confirmed.
const CONFIRMING = "Payment received. We're confirming your credits.";
const UNCONFIRMED = "We couldn't confirm this purchase yet. Please contact support before buying this pack again.";

test('the charged-pack notice names the payment and the confirmation, with no timing or arrival claim', () => {
    expect(t('paywallOffer.creditsOnTheWay')).toBe(CONFIRMING);
});

test('the paywall done line for credits uses the same confirming copy and no "few seconds" promise', () => {
    expect(t('billing.paywall.vey.done.credits')).toBe(CONFIRMING);
    expect(t('billing.paywall.vey.done.credits')).not.toMatch(/few seconds/i);
});

test('a RevenueCat-only pack says it is not confirmed and points to support', () => {
    expect(t('paywallOffer.notConfirmed')).toBe(UNCONFIRMED);
});

test('no charged-pack copy says credits are on their way or arriving', () => {
    for (const key of ['paywallOffer.creditsOnTheWay', 'billing.paywall.vey.done.credits', 'paywallOffer.notConfirmed'] as const) {
        expect(t(key)).not.toMatch(/on their way|arriv/i);
    }
});
