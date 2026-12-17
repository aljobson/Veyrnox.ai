// R3 (F-Q5, F-Q4): the footer states the renewal terms once, and Arabic isolates the English terms so the price reads in order.
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { OfferSummary } from '../src/components/paywall/OfferSummary';
import type { PaidPlan } from '../src/billing/paidOffer';
import { renewalTerms } from '../src/lib/billing';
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
        root.render(<OfferSummary chosen={chosen} terms={terms} notice={null} status={null} canBuy showCta canRestore
            bottomInset={0} onBuy={jest.fn()} onRestore={jest.fn()} onLink={jest.fn()} />);
    });
}


beforeEach(() => { root = createRoot(); setLocaleFromDevice(['en']); });
afterEach(() => { act(() => root.unmount()); setLocaleFromDevice(['en']); });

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
