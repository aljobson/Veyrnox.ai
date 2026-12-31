import { creditsFor, hasRetiredGenerationPackages, isRetiredGenerationProduct, generationCatalogId, generationPlanFor, intervalFor, isPaidSubscriptionProduct, isWebParityPack, parsePackCatalog, parseGenerationCatalog, renewalTerms, stayDiscountFor, toDisplayPackages, waitForBalanceChange, webParityPacks, type RcPackage } from '../src/lib/billing';

const catalog = [156, 392, 1177].map((id, i) => ({ store_product_id: `ai.veyrnox.credits.${id}`, credits: [1050, 2620, 7870][i] }));
const pkg = (id: string, product: string, price = '$1.00'): RcPackage => ({ identifier: id, product: { identifier: product, title: product, priceString: price } });

describe('billing helpers', () => {
    test('reads credit counts from the server and intervals from product ids', () => {
        expect(creditsFor('ai.veyrnox.credits.156', catalog)).toBe(1050);
        expect(creditsFor('ai.veyrnox.credits.156', [{ store_product_id: 'ai.veyrnox.credits.156', credits: 156 }])).toBe(156);
        expect(creditsFor('ai.veyrnox.credits.156')).toBeNull();
        expect(creditsFor('ai.veyrnox.credits.1200', catalog)).toBeNull();
        expect(parsePackCatalog({ packs: [...catalog, null, { store_product_id: 'bad', credits: -1 }] })).toEqual(catalog);
        expect(creditsFor('ai.veyrnox.credits.x')).toBeNull();
        expect(creditsFor('com.other.credits.100')).toBeNull();
        expect(intervalFor('ai.veyrnox.publish.annual')).toBe('year');
        expect(intervalFor('ai.veyrnox.generation.plus.monthly')).toBe('month');
        expect(generationPlanFor('ai.veyrnox.generation.plus.monthly')).toBe('plus');
        expect(isPaidSubscriptionProduct('ai.veyrnox.generation.ultra.annual')).toBe(true);
        expect(intervalFor('ai.veyrnox.publish.annual:annual')).toBe('year');
        expect(intervalFor('ai.veyrnox.generation.plus.monthly:monthly')).toBe('month');
        expect(generationPlanFor('ai.veyrnox.generation.plus.monthly:monthly')).toBe('plus');
        expect(generationCatalogId('ai.veyrnox.generation.plus.annual:annual')).toBe('plus-yearly');
        expect(intervalFor('ai.veyrnox.publish.monthly:annual')).toBeNull();
        expect(generationPlanFor('ai.veyrnox.generation.plus.monthly:annual')).toBeNull();
        expect(isPaidSubscriptionProduct('ai.veyrnox.publish.monthly:annual')).toBe(false);
        expect(intervalFor('ai.veyrnox.publish.daily')).toBeNull();
    });

    test('only exposes a correctly configured fifteen percent stay offer', () => {
        const product = { ...pkg('g', 'ai.veyrnox.generation.lite.monthly', '$10.00'), product: {
            ...pkg('g', 'ai.veyrnox.generation.lite.monthly', '$10.00').product,
            price: 10,
            discounts: [{ identifier: 'stay15', price: 8.5, priceString: '$8.50', cycles: 3 }],
        } };
        expect(stayDiscountFor(product)?.priceString).toBe('$8.50');
        expect(stayDiscountFor({ ...product, product: { ...product.product, discounts: [{ identifier: 'stay15', price: 8, priceString: '$8.00', cycles: 3 }] } })).toBeNull();
    });

    test.each([
        ['ai.veyrnox.generation.lite.weekly', 'stay15_lite_weekly'],
        ['ai.veyrnox.generation.starter.monthly', 'stay15_starter_monthly'],
        ['ai.veyrnox.generation.plus.annual', 'stay15_plus_annual'],
        ['ai.veyrnox.publish.annual', 'stay15_publish_annual'],
        ['ai.veyrnox.publish.weekly', 'stay15'],
    ])('finds the stay offer on %s under its App Store code %s', (productId, identifier) => {
        const base = pkg('g', productId, '$10.00');
        const withOffer = (code: string) => ({ ...base, product: { ...base.product, price: 10, discounts: [{ identifier: code, price: 8.5, priceString: '$8.50', cycles: 3 }] } });
        expect(stayDiscountFor(withOffer(identifier))?.identifier).toBe(identifier);
        expect(stayDiscountFor(withOffer('stay15_ultra_monthly'))).toBeNull();
        expect(stayDiscountFor(withOffer(`${identifier}_old`))).toBeNull();
    });

    test('lists known packs in order and drops anything else', () => {
        const list = toDisplayPackages([
            pkg('c4', 'ai.veyrnox.credits.1177'), pkg('c3', 'ai.veyrnox.credits.3000'), pkg('c1', 'ai.veyrnox.credits.156'), pkg('x', 'ai.wallet.sub'), pkg('c2', 'ai.veyrnox.credits.392'), pkg('old', 'ai.veyrnox.credits.100'),
        ], catalog);
        expect(list.map((p) => p.credits)).toEqual([1050, 2620, 7870]);
        expect(list.filter(isWebParityPack).map((p) => p.credits)).toEqual([1050, 2620, 7870]);
    });

    test('packs follow the active server catalog and hide retired products', () => {
        const sizes = (ids: number[]) => toDisplayPackages(ids.map((n) => pkg(`p${n}`, `ai.veyrnox.credits.${n}`)), catalog);
        expect(webParityPacks(sizes([209, 523, 1571]))).toEqual([]);
        expect(webParityPacks(sizes([156, 392, 1177])).map((p) => p.credits)).toEqual([1050, 2620, 7870]);
        expect(webParityPacks(sizes([209, 156, 523, 392, 1571, 1177])).map((p) => p.credits)).toEqual([1050, 2620, 7870]);
        expect(webParityPacks(sizes([156, 523])).map((p) => p.credits)).toEqual([1050]);
        expect(webParityPacks([])).toEqual([]);
        const subs = toDisplayPackages([pkg('a', 'ai.veyrnox.publish.annual'), pkg('w', 'ai.veyrnox.publish.weekly'), pkg('m', 'ai.veyrnox.publish.monthly')]);
        expect(subs.map((p) => p.interval)).toEqual(['week', 'month', 'year']);
    });

    test('maps and orders the website generation plan families', () => {
        const plans = toDisplayPackages([
            pkg('uy', 'ai.veyrnox.generation.ultra.annual'),
            pkg('lm', 'ai.veyrnox.generation.lite.monthly'),
            pkg('sm', 'ai.veyrnox.generation.starter.monthly'),
            pkg('sy', 'ai.veyrnox.generation.starter.annual'),
        ]);
        expect(plans.map((p) => `${p.generationPlan}:${p.interval}`)).toEqual(['lite:month', 'starter:month', 'starter:year']);
        expect(generationCatalogId('ai.veyrnox.generation.starter.annual')).toBe('starter-yearly');
        expect(parseGenerationCatalog({ plans: [{ id: 'starter-monthly', credits: 297 }, { id: '', credits: 0 }, null] })).toEqual([{ id: 'starter-monthly', credits: 297, interval: null, trialDays: null, trialCredits: 0 }]);
        expect(parseGenerationCatalog({ trial_days: 0, plans: [{ id: 'starter-yearly', credits: 297, billing_interval: 'year' }] }))
            .toEqual([{ id: 'starter-yearly', credits: 297, interval: 'year', trialDays: 0, trialCredits: 0 }]);
        expect(parseGenerationCatalog({ trial_days: '0', plans: [{ id: 'a', credits: 1, billing_interval: 'fortnight' }] }))
            .toEqual([{ id: 'a', credits: 1, interval: null, trialDays: null, trialCredits: 0 }]);
    });

    test('renewal terms name the price, period, auto-renewal and where to cancel', () => {
        const ios = renewalTerms('month', '$14.99', 'ios');
        expect(ios).toContain('$14.99 per month');
        expect(ios).toContain('Renews automatically');
        expect(ios).toContain('Apple ID');
        expect(renewalTerms('year', '$124.99', 'android')).toContain('Google Play');
    });
});

describe('waitForBalanceChange', () => {
    const fast = { sleep: async () => {}, intervalMs: 1, timeoutMs: 5 };
    test('returns as soon as the balance moves', async () => {
        const reads = [10, 10, 110];
        const r = await waitForBalanceChange(async () => reads.shift() ?? 110, 10, fast);
        expect(r).toEqual({ changed: true, balance: 110 });
    });
    test('gives up when it never moves', async () => {
        expect(await waitForBalanceChange(async () => 10, 10, fast)).toEqual({ changed: false, balance: 10 });
    });
    test('survives failed reads', async () => {
        let n = 0;
        const r = await waitForBalanceChange(async () => { if (n++ < 2) throw new Error('offline'); return 60; }, 10, fast);
        expect(r.changed).toBe(true);
    });
    test('does not mistake an unrelated debit or small credit for a purchased pack', async () => {
        const reads = [95, 110, 199, 200];
        const r = await waitForBalanceChange(async () => reads.shift() ?? 200, 100, { ...fast, minimumIncrease: 100 });
        expect(r).toEqual({ changed: true, balance: 200 });
    });
    test('leaves fulfilment pending when the expected pack increase never arrives', async () => {
        const reads = [95, 110, 150, 199];
        const r = await waitForBalanceChange(async () => reads.shift() ?? 199, 100, { ...fast, minimumIncrease: 100 });
        expect(r).toEqual({ changed: false, balance: 199 });
    });
});

describe('binding renewal copy uses English substitutions in every locale', () => {
    const { setLocaleFromDevice } = require('../src/lib/i18n');
    afterEach(() => setLocaleFromDevice(['en']));
    test.each(['de', 'ja', 'ar'])('%s preserves every period, store and the verbatim store price', locale => {
        setLocaleFromDevice([locale]);
        for (const interval of ['week', 'month', 'year'] as const) {
            for (const store of ['ios', 'android'] as const) {
                const price = '١٢٫٩٩ €';
                const where = store === 'ios' ? 'your Apple ID settings' : 'the Google Play subscriptions page';
                expect(renewalTerms(interval, price, store)).toBe(`${price} per ${interval}. Renews automatically each ${interval} until you cancel in ${where}. Cancel at least a day before renewal to avoid the next charge.`);
            }
        }
    });
});

test('test-store keys are restricted to development or the existing staging environment', () => {
    const { revenueCatKey } = require('../src/lib/billing');
    expect(revenueCatKey(false, 'production', 'test', 'ios')).toBe('ios');
    expect(revenueCatKey(false, 'production', 'test', 'android')).toBe('android');
    expect(revenueCatKey(false, 'production', 'test')).toBe('');
    expect(revenueCatKey(true, 'production', 'test', 'ios')).toBe('test');
    expect(revenueCatKey(false, 'staging', 'test', 'ios')).toBe('test');
    expect(revenueCatKey(true, 'staging', '', 'android')).toBe('android');
});

test('retired Ultra packages are hidden while their holders remain paid', () => {
    for (const interval of ['monthly', 'annual']) for (const suffix of ['', `:${interval}`]) {
        const id = `ai.veyrnox.generation.ultra.${interval}${suffix}`;
        expect(isRetiredGenerationProduct(id)).toBe(true);
        expect(generationPlanFor(id)).toBeNull();
        expect(isPaidSubscriptionProduct(id)).toBe(true);
        expect(toDisplayPackages([pkg('legacy', id)])).toEqual([]);
        expect(hasRetiredGenerationPackages([pkg('legacy', id)])).toBe(true);
    }
    expect(hasRetiredGenerationPackages([pkg('starter', 'ai.veyrnox.generation.starter.monthly')])).toBe(false);
    expect(hasRetiredGenerationPackages([pkg('legacy-unknown', 'ai.veyrnox.generation.ultra.weekly')])).toBe(true);
    expect(stayDiscountFor({ identifier: 'legacy', product: { identifier: 'ai.veyrnox.generation.ultra.monthly', title: 'Ultra', priceString: '$129', price: 129, discounts: [{ identifier: 'stay15', price: 109.65, priceString: '$109.65', cycles: 3 }] } })).toBeNull();
});
