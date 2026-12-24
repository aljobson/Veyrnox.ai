// R3 (F-Q5, F-Q4): the footer states the renewal terms once, and Arabic isolates the English terms so the price reads in order.
import { act } from 'react';
import { Platform } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { OfferSummary } from '../src/components/paywall/OfferSummary';
import type { PaidPlan } from '../src/billing/paidOffer';
import { parseGenerationCatalog, renewalTerms } from '../src/lib/billing';
import { setLocaleFromDevice, t } from '../src/lib/i18n';

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useRouter: () => ({ push: jest.fn() }) }));

const plan = (interval: 'month' | 'year', priceString: string): PaidPlan => ({
    identifier: `starter-${interval}`, interval, generationPlan: 'starter', grant: 200, priceString, fingerprint: `starter-${interval}`,
    product: { identifier: `ai.veyrnox.generation.starter.${interval}`, priceString, price: 10, currencyCode: 'GBP' },
} as unknown as PaidPlan);

let root: Root;
const strings = (): string[] => root.container.queryAll(n => typeof n.props.children === 'string').map(n => n.props.children as string);

function render(chosen: PaidPlan, terms: string | null) {
    act(() => {
        root.render(<OfferSummary chosen={chosen} terms={terms} notice={null} status={null} canBuy showCta
            bottomInset={0} onBuy={jest.fn()} />);
    });
}


beforeEach(() => { root = createRoot(); setLocaleFromDevice(['en']); });
afterEach(() => { jest.restoreAllMocks(); act(() => root.unmount()); setLocaleFromDevice(['en']); });

test('monthly footer shows the renewal terms and no rollover line, and no repeated expiry line', () => {
    const terms = renewalTerms('month', '£10.00', 'ios');
    render(plan('month', '£10.00'), terms);
    expect(strings()).toContain(t('paywallOffer.noRollover'));
    expect(strings()).toContain(terms);
    expect(strings()).not.toContain(t('paywallOffer.summaryMonthly'));
});

test('yearly footer keeps the renewal terms and drops the yearly expiry line', () => {
    const terms = renewalTerms('year', '£100.00', 'android');
    render(plan('year', '£100.00'), terms);
    expect(strings()).toContain(terms);
    expect(strings()).toContain(t('paywallOffer.noRollover'));
    expect(strings()).not.toContain(t('paywallOffer.summaryYearly'));
});

test('in English the renewal terms are plain text, with no bidi isolate characters', () => {
    const terms = renewalTerms('month', '£10.00', 'ios');
    render(plan('month', '£10.00'), terms);
    expect(strings()).toContain(terms);
    expect(strings().some(s => s.includes('\u2066') || s.includes('\u2069'))).toBe(false);
});

test('in Arabic the English renewal terms and price sit in one isolated run, so the order reads correctly', () => {
    setLocaleFromDevice(['ar']);
    const terms = renewalTerms('month', '£10.00', 'ios');
    render(plan('month', '£10.00'), terms);
    expect(strings()).toContain(`\u2066${terms}\u2069`);
    expect(strings()).not.toContain(terms);
});

test.each([['ios', 'Apple', /google/i], ['android', 'Google Play', /apple/i]] as const)('on %s the payment line names %s and never the other store', (os, store, other) => {
    jest.replaceProperty(Platform, 'OS', os);
    for (const locale of ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
        setLocaleFromDevice([locale]);
        render(plan('month', '£10.00'), null);
        const label = root.container.queryAll(n => typeof n.props.accessibilityLabel === 'string').map(n => n.props.accessibilityLabel as string);
        expect(label).toContain(t('paywallOffer.secure', { store }));
        expect(label.join(' ')).toContain(store);
        expect(label.join(' ')).not.toMatch(other);
    }
});

test('a trial names its credits only when the server gives some', () => {
    const trial = (trialCredits: number) => ({ ...plan('month', '£10.00'), trialDays: 3, trialCredits }) as PaidPlan;
    render(trial(0), null);
    expect(strings()).toContain(t('credits.trial.grant'));
    render(trial(50), null);
    expect(strings()).toContain(`Includes 50 trial credits if you haven't had free credits before. They expire after 90 days. ${t('credits.trial.grant')}`);
});

test('the plan catalog reads trial credits as zero unless the server names a whole amount', () => {
    const read = (store_trial_credits: unknown) => parseGenerationCatalog({
        plans: [{ id: 'starter-monthly', credits: 2000, billing_interval: 'month' }], trial_days: 0, store_trial_credits,
    })[0].trialCredits;
    expect([read(50), read(0), read(undefined), read('50'), read(-5), read(1.5)]).toEqual([50, 0, 0, 0, 0, 0]);
});
