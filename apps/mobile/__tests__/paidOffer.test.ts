import { acceptOffer, confirmAccepted, matchesAccepted } from '../src/billing/acceptedOffer';
import { generationPackages, parseGenerationCatalog } from '../src/lib/billing';
import { verifiedProduct, subscriptionDays, chooseOnCadence, initialSelection, offerFingerprint, packageForPlan, paidOnlyTerms, paidPublishPackages, planEntitled, resolvePaidPlans, restoreVerdict, stayTermsOk } from '../src/billing/paidOffer';

const product = (identifier: string, extra: Record<string, unknown> = {}) => ({ identifier, title: identifier, price: 9.99, priceString: '£9.99', currencyCode: 'GBP', ...extra });
const pkg = (id: string, productId: string, extra: Record<string, unknown> = {}) => ({ identifier: id, product: product(productId, extra) });
const row = (id: string, credits: number, extra: Record<string, unknown> = {}) =>
    ({ id, credits, interval: id.endsWith('-yearly') ? 'year' as const : 'month' as const, trialDays: 0 as number | null, ...extra });
const catalog = [
    row('lite-monthly', 1050), row('starter-monthly', 2000), row('plus-monthly', 6200),
    row('lite-yearly', 1050), row('starter-yearly', 2000),
];
// A Google Play base plan as RevenueCat reports it: one endlessly renewing full-price phase.
const phase = (micros: number, extra: Record<string, unknown> = {}) => ({ billingPeriod: { unit: 'MONTH', value: 1, iso8601: 'P1M' }, recurrenceMode: 1,
    billingCycleCount: null, price: { formatted: '£9.99', amountMicros: micros, currencyCode: 'GBP' }, offerPaymentMode: null, ...extra });
const option = (extra: Record<string, unknown> = {}) => ({ id: 'monthly', storeProductId: 'ai.veyrnox.generation.starter.monthly:monthly', productId: 'ai.veyrnox.generation.starter.monthly',
    pricingPhases: [phase(9_990_000)], tags: [], isBasePlan: true, billingPeriod: null, isPrepaid: false, fullPricePhase: phase(9_990_000), freePhase: null, introPhase: null, ...extra });
const all = [
    pkg('plus-m', 'ai.veyrnox.generation.plus.monthly'), pkg('lite-m', 'ai.veyrnox.generation.lite.monthly'),
    pkg('starter-m', 'ai.veyrnox.generation.starter.monthly'), pkg('lite-y', 'ai.veyrnox.generation.lite.annual', { priceString: '£99.99', price: 99.99 }),
    pkg('starter-y', 'ai.veyrnox.generation.starter.annual', { priceString: '£199.99', price: 199.99 }),
];

describe('paidOnlyTerms', () => {
    test('a positive price with no introductory phase is an immediate full charge', () => {
        expect(paidOnlyTerms(product('x'))).toBe('ok');
        expect(paidOnlyTerms(product('x', { introPrice: null }))).toBe('ok');
    });
    test.each([
        ['free DAY trial', { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 7 }],
        ['free MONTH trial', { price: 0, periodUnit: 'MONTH', periodNumberOfUnits: 1 }],
        ['free YEAR trial', { price: 0, periodUnit: 'YEAR', periodNumberOfUnits: 1 }],
        ['paid intro', { price: 0.99, periodUnit: 'MONTH', periodNumberOfUnits: 1 }],
        ['negative intro', { price: -1, periodUnit: 'WEEK', periodNumberOfUnits: 1 }],
    ])('any introductory phase (%s) is withheld, never shown as a free trial', (_name, introPrice) => {
        expect(paidOnlyTerms(product('x', { introPrice }))).toBe('intro_offer');
    });
    test.each([
        ['string', 'free'], ['missing unit', { price: 0, periodNumberOfUnits: 1 }], ['NaN price', { price: Number.NaN, periodUnit: 'DAY', periodNumberOfUnits: 3 }],
        ['zero units', { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 0 }], ['array', []],
    ])('malformed intro data (%s) is withheld', (_name, introPrice) => {
        expect(paidOnlyTerms(product('x', { introPrice }))).toBe('malformed_intro');
    });
    test.each([[0], [-5], [Number.NaN], [null], [undefined], ['9.99']])('price %p is not an immediate positive charge', price => {
        expect(paidOnlyTerms(product('x', { price }))).toBe('no_price');
    });
    test('an empty store price string cannot be shown verbatim', () => {
        expect(paidOnlyTerms(product('x', { priceString: '  ' }))).toBe('no_price');
    });
    test.each([[undefined], [''], ['gbp'], [42]])('currency %p is not a named full charge', currencyCode => {
        expect(paidOnlyTerms(product('x', { currencyCode }))).toBe('no_currency');
    });
    test('a Google Play base plan with one full-price renewing phase is an immediate charge', () => {
        expect(paidOnlyTerms(product('ai.veyrnox.generation.starter.monthly:monthly', { defaultOption: option(), subscriptionOptions: [option()] }))).toBe('ok');
    });
    test.each([
        ['a free phase', { freePhase: phase(0), pricingPhases: [phase(0, { recurrenceMode: 2, billingCycleCount: 1 }), phase(9_990_000)] }],
        ['an intro phase', { introPhase: phase(990_000, { recurrenceMode: 2 }), pricingPhases: [phase(990_000, { recurrenceMode: 2 }), phase(9_990_000)] }],
        ['an offer instead of the base plan', { isBasePlan: false, id: 'monthly:launch' }],
        ['a prepaid plan', { isPrepaid: true }],
        ['a finite phase', { pricingPhases: [phase(9_990_000, { recurrenceMode: 2 })] }],
        ['a zero phase', { pricingPhases: [phase(0)] }],
        ['a phase in another currency', { pricingPhases: [phase(9_990_000, { price: { formatted: '$9.99', amountMicros: 9_990_000, currencyCode: 'USD' } })] }],
        ['an offer payment mode', { pricingPhases: [phase(9_990_000, { offerPaymentMode: 'FREE_TRIAL' })] }],
        ['another product', { storeProductId: 'ai.veyrnox.generation.plus.monthly:monthly' }],
    ])('a Google Play default option with %s is withheld', (_name, extra) => {
        expect(paidOnlyTerms(product('ai.veyrnox.generation.starter.monthly:monthly', { defaultOption: option(extra) }))).toBe('store_option');
    });
    test('subscription options with no default option are withheld', () => {
        expect(paidOnlyTerms(product('x', { defaultOption: null, subscriptionOptions: [option()] }))).toBe('store_option');
    });
    test('the offer fingerprint changes with product, price, currency, price text or grant', () => {
        const base = product('x');
        const print = offerFingerprint(base as any, 100);
        expect(offerFingerprint({ ...base } as any, 100)).toBe(print);
        for (const changed of [{ identifier: 'y' }, { price: 10.99 }, { currencyCode: 'EUR' }, { priceString: '£9.99 ' }]) {
            expect(offerFingerprint({ ...base, ...changed } as any, 100)).not.toBe(print);
        }
        expect(offerFingerprint(base as any, 101)).not.toBe(print);
    });
});

describe('resolvePaidPlans', () => {
    test('keeps only paid generation plans with an exact server grant, in tier then cadence order', () => {
        const { plans, withheld } = resolvePaidPlans(all, catalog);
        expect(plans.map(p => [p.id, p.grant])).toEqual([
            ['ai.veyrnox.generation.lite.monthly', 1050], ['ai.veyrnox.generation.lite.annual', 1050], ['ai.veyrnox.generation.starter.monthly', 2000], ['ai.veyrnox.generation.starter.annual', 2000], ['ai.veyrnox.generation.plus.monthly', 6200],
        ]);
        expect(withheld).toBe(0);
    });
    test('a plan with no server grant is withheld rather than shown with an invented allowance', () => {
        const { plans, withheld } = resolvePaidPlans(all, catalog.filter(row => row.id !== 'plus-monthly'));
        expect(plans.some(p => p.generationPlan === 'plus')).toBe(false);
        expect(withheld).toBe(1);
    });
    test('an ambiguous grant (two catalog rows disagree) is withheld', () => {
        const { plans } = resolvePaidPlans(all, [...catalog, row('starter-monthly', 9999)]);
        expect(plans.some(p => p.id === 'ai.veyrnox.generation.starter.monthly')).toBe(false);
    });
    test('intro offers, Publish, packs, retired and duplicate products never reach the generation cards', () => {
        const { plans, withheld } = resolvePaidPlans([
            pkg('lite-m', 'ai.veyrnox.generation.lite.monthly', { introPrice: { price: 0, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }),
            pkg('publish', 'ai.veyrnox.publish.monthly'), pkg('pack', 'ai.veyrnox.credits.392'),
            pkg('ultra', 'ai.veyrnox.generation.ultra.monthly'),
            pkg('starter-m', 'ai.veyrnox.generation.starter.monthly'), pkg('starter-m2', 'ai.veyrnox.generation.starter.monthly'),
            pkg('plus-m', 'ai.veyrnox.generation.plus.monthly'),
        ], catalog);
        expect(plans.map(p => p.id)).toEqual(['ai.veyrnox.generation.plus.monthly']);
        expect(withheld).toBe(4);
    });
    test.each([
        ['missing', { trialDays: null }], ['a trial', { trialDays: 7 }], ['the wrong period', { interval: 'year' }], ['no period', { interval: null }],
    ])('a plan whose server row has %s is withheld (numeric zero trial and matching period required)', (_name, extra) => {
        const { plans } = resolvePaidPlans(all, catalog.map(item => item.id === 'starter-monthly' ? row(item.id, item.credits, extra) : item));
        expect(plans.some(p => p.id === 'ai.veyrnox.generation.starter.monthly')).toBe(false);
        expect(plans.some(p => p.id === 'ai.veyrnox.generation.starter.annual')).toBe(true);
    });
    test('a Google Play plan whose default option is a free trial never becomes a card', () => {
        const { plans } = resolvePaidPlans([pkg('starter-m', 'ai.veyrnox.generation.starter.monthly:monthly', { defaultOption: option({ freePhase: phase(0) }) })], catalog);
        expect(plans).toEqual([]);
    });
    test('Publish packages must be known, unique and full price', () => {
        const kept = paidPublishPackages([
            pkg('w', 'ai.veyrnox.publish.weekly'), pkg('m', 'ai.veyrnox.publish.monthly', { introPrice: { price: 0, periodUnit: 'WEEK', periodNumberOfUnits: 1 } }),
            pkg('y', 'ai.veyrnox.publish.annual', { currencyCode: undefined }), pkg('g', 'ai.veyrnox.generation.starter.monthly'),
            pkg('d1', 'ai.veyrnox.publish.biweekly'),
        ] as any);
        expect(kept.map(item => item.identifier)).toEqual(['w']);
    });
    test('store price strings are kept verbatim', () => {
        const { plans } = resolvePaidPlans([pkg('lite-m', 'ai.veyrnox.generation.lite.monthly', { priceString: '9,99 €' })], catalog);
        expect(plans[0].priceString).toBe('9,99 €');
    });
});

describe('selection', () => {
    const { plans } = resolvePaidPlans(all, catalog);
    test('opens on yearly Starter', () => {
        expect(initialSelection(plans)).toEqual({ cadence: 'year', chosenId: 'ai.veyrnox.generation.starter.annual' });
    });
    test('falls back to monthly when no yearly plan is sold, then to the first eligible plan', () => {
        expect(initialSelection(plans.filter(p => p.interval === 'month'))).toEqual({ cadence: 'month', chosenId: 'ai.veyrnox.generation.starter.monthly' });
        expect(initialSelection(plans.filter(p => p.generationPlan === 'plus'))).toEqual({ cadence: 'month', chosenId: 'ai.veyrnox.generation.plus.monthly' });
        expect(initialSelection([])).toEqual({ cadence: 'year', chosenId: null });
    });
    test('a cadence change keeps the tier when it exists, otherwise clears the choice', () => {
        expect(chooseOnCadence(plans, 'ai.veyrnox.generation.starter.monthly', 'year')).toBe('ai.veyrnox.generation.starter.annual');
        expect(chooseOnCadence(plans, 'ai.veyrnox.generation.plus.monthly', 'year')).toBeNull();
        expect(chooseOnCadence(plans, null, 'year')).toBeNull();
    });
});

describe('entitlement verification', () => {
    const info = (active: Record<string, unknown>, subs: string[] = []) => ({ entitlements: { active }, activeSubscriptions: subs }) as any;
    test('a plan is confirmed only by its own active entitlement product', () => {
        expect(planEntitled(info({ generation: { productIdentifier: 'ai.veyrnox.generation.starter.monthly', isActive: true } }), 'ai.veyrnox.generation.starter.monthly')).toBe(true);
        expect(planEntitled(info({ generation: { productIdentifier: 'ai.veyrnox.generation.starter.annual', productPlanIdentifier: 'annual', isActive: true } }), 'ai.veyrnox.generation.starter.annual:annual')).toBe(true);
        // Exact base plan: no ':suffix' stripping in either direction.
        expect(planEntitled(info({ generation: { productIdentifier: 'ai.veyrnox.generation.starter.annual', productPlanIdentifier: 'promo', isActive: true } }), 'ai.veyrnox.generation.starter.annual:annual')).toBe(false);
        expect(planEntitled(info({ generation: { productIdentifier: 'ai.veyrnox.generation.starter.annual:annual', isActive: true } }), 'ai.veyrnox.generation.starter.annual')).toBe(false);
        expect(planEntitled(info({ generation: { productIdentifier: 'ai.veyrnox.generation.starter.annual', productPlanIdentifier: null, isActive: true } }), 'ai.veyrnox.generation.starter.annual:annual')).toBe(false);
        expect(planEntitled(info({ generation: { productIdentifier: 'ai.veyrnox.generation.lite.monthly', isActive: true } }), 'ai.veyrnox.generation.starter.monthly')).toBe(false);
        expect(planEntitled(info({ publish: { productIdentifier: 'ai.veyrnox.generation.starter.monthly', isActive: true } }), 'ai.veyrnox.generation.starter.monthly')).toBe(false);
        expect(planEntitled(info({ publish: { productIdentifier: 'ai.veyrnox.publish.weekly', isActive: true } }), 'ai.veyrnox.publish.weekly')).toBe(true);
        expect(planEntitled(info({}, ['ai.veyrnox.generation.starter.monthly']), 'ai.veyrnox.generation.starter.monthly')).toBe(false);
        expect(planEntitled(info({ generation: { productIdentifier: 'ai.veyrnox.generation.starter.monthly', isActive: false } }), 'ai.veyrnox.generation.starter.monthly')).toBe(false);
        expect(planEntitled(null as any, 'ai.veyrnox.generation.starter.monthly')).toBe(false);
        expect(planEntitled(info({ generation: {} }), 'ai.veyrnox.credits.392')).toBe(false);
    });
    test('restore reports success only on a verified plan entitlement and "none" only on definitive absence', () => {
        expect(restoreVerdict(info({ generation: { productIdentifier: 'ai.veyrnox.generation.plus.monthly', isActive: true } }))).toBe('restored');
        expect(restoreVerdict(info({ publish: { productIdentifier: 'ai.veyrnox.publish.annual', isActive: true } }))).toBe('restored');
        expect(restoreVerdict(info({}))).toBe('none');
        expect(restoreVerdict(info({ other: { isActive: true } }))).toBe('unverified');
        expect(restoreVerdict(info({}, ['ai.veyrnox.generation.plus.monthly']))).toBe('unverified');
        expect(restoreVerdict(info({ generation: { productIdentifier: 'ai.veyrnox.credits.392', isActive: true } }))).toBe('unverified');
        expect(restoreVerdict(null as any)).toBe('unverified');
        expect(restoreVerdict({ entitlements: {} } as any)).toBe('unverified');
    });
    test('a Publish restore is not a success when only Generation came back', () => {
        const generationOnly = info({ generation: { productIdentifier: 'ai.veyrnox.generation.plus.monthly', isActive: true } }, ['ai.veyrnox.generation.plus.monthly']);
        expect(restoreVerdict(generationOnly, 'publish')).toBe('none');
        expect(restoreVerdict(generationOnly, 'generation')).toBe('restored');
        expect(restoreVerdict(info({ publish: { productIdentifier: 'ai.veyrnox.publish.annual', isActive: true } }), 'publish')).toBe('restored');
        expect(restoreVerdict(info({ publish: { productIdentifier: 'ai.veyrnox.credits.1', isActive: true } }), 'publish')).toBe('unverified');
    });
});

describe('Pass 3: Android store option and stay terms', () => {
    const android = (extra: Record<string, unknown>) => paidOnlyTerms(product('ai.veyrnox.generation.starter.monthly:monthly', extra) as any, 'android');

    test('an Android subscription with no default option is refused', () => {
        expect(android({ defaultOption: null, subscriptionPeriod: 'P1M' })).toBe('store_option');
        expect(android({ productCategory: 'SUBSCRIPTION' })).toBe('store_option');
    });
    test('an Android base plan must charge the product price, in its currency, for its own period', () => {
        expect(android({ defaultOption: option(), subscriptionPeriod: 'P1M' })).toBe('ok');
        expect(android({ defaultOption: option({ pricingPhases: [phase(4_990_000)] }), subscriptionPeriod: 'P1M' })).toBe('store_option');
        expect(android({ defaultOption: option({ pricingPhases: [phase(9_990_000, { price: { formatted: '$9.99', amountMicros: 9_990_000, currencyCode: 'USD' } })] }), subscriptionPeriod: 'P1M' })).toBe('store_option');
        expect(android({ defaultOption: option({ pricingPhases: [phase(9_990_000, { billingPeriod: { unit: 'YEAR', value: 1, iso8601: 'P1Y' } })] }), subscriptionPeriod: 'P1M' })).toBe('store_option');
        expect(android({ defaultOption: option({ pricingPhases: [phase(9_990_000, { recurrenceMode: 2 })] }), subscriptionPeriod: 'P1M' })).toBe('store_option');
        expect(android({ defaultOption: option({ storeProductId: 'another:monthly' }), subscriptionPeriod: 'P1M' })).toBe('store_option');
    });
    test('a changed store option under the same product id is a different offer', () => {
        const base = product('ai.veyrnox.generation.starter.monthly:monthly', { defaultOption: option() }) as any;
        const changed = product('ai.veyrnox.generation.starter.monthly:monthly', { defaultOption: option({ id: 'other' }) }) as any;
        expect(offerFingerprint(base, 2000)).not.toBe(offerFingerprint(changed, 2000));
    });

    const stay = (discount: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => product('ai.veyrnox.generation.starter.monthly', {
        discounts: discount ? [{ identifier: 'stay15', price: 8.49, priceString: '£8.49', cycles: 1, period: 'P1M', ...discount }] : [], ...extra }) as any;
    test.each([
        ['verified terms', {}, true],
        ['no discount', null, false],
        ['no period', { period: '' }, false],
        ['no cycles', { cycles: 0 }, false],
        ['fractional cycles', { cycles: 1.5 }, false],
        ['free discount', { price: 0 }, false],
        ['discount above the base price', { price: 12 }, false],
        ['no price text', { priceString: ' ' }, false],
    ] as const)('stay terms with %s → %s', (_name, discount, ok) => {
        expect(stayTermsOk(stay(discount as any), 'ios')).toBe(ok);
    });
    test('a stay discount under the plan\'s own App Store code is accepted, another plan\'s is not', () => {
        expect(stayTermsOk(stay({ identifier: 'stay15_starter_monthly' }), 'ios')).toBe(true);
        expect(stayTermsOk(stay({ identifier: 'stay15_lite_monthly' }), 'ios')).toBe(false);
    });
    test('a stay discount is sold on an iPhone plan with the standard three-day trial, and on no other introductory offer', () => {
        const threeDays = { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1, period: 'P3D' };
        expect(stayTermsOk(stay({}, { introPrice: threeDays }), 'ios')).toBe(true);
        expect(stayTermsOk(stay({}, { introPrice: threeDays }), 'android')).toBe(false);
        expect(stayTermsOk(stay({}, { introPrice: { price: 0, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }), 'ios')).toBe(false);
        expect(stayTermsOk(stay({}, { introPrice: { ...threeDays, price: 1 } }), 'ios')).toBe(false);
    });
});


describe('three-day store terms', () => {
    const id = 'ai.veyrnox.generation.starter.monthly';
    const introPrice = { price: 0, period: 'P3D', periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1 };
    const original = product(id, { introPrice });
    const eligible = { identifier: 'starter', product: verifiedProduct(original, 2) };
    test.each([0, 3])('verified Apple trial survives catalog %i and rechecks the grant', async trial_days => {
        const plans = resolvePaidPlans([eligible], [row('starter-monthly', 200, { trialDays: trial_days })]).plans;
        expect(plans[0]?.trialDays).toBe(3);
        const accepted = acceptOffer(eligible, 'generation', 200)!;
        const api = (credits: number) => ({ request: jest.fn().mockResolvedValue({ trial_days, plans: [{ id: 'starter-monthly', credits, billing_interval: 'month' }] }) });
        expect(await confirmAccepted(eligible, accepted, api(200))).toBe(true);
        expect(await confirmAccepted(eligible, accepted, api(300))).toBe(false);
        expect(matchesAccepted({ ...eligible, product: verifiedProduct(original, 1) }, accepted)).toBe(false);
    });
    test('unknown eligibility cannot promise a trial, ineligible Apple accounts see paid terms', () => {
        expect(subscriptionDays(original, 'ios')).toBeNull();
        expect(subscriptionDays(verifiedProduct(original, 1), 'ios')).toBe(0);
        expect(subscriptionDays(verifiedProduct(product(id, { introPrice: { ...introPrice, cycles: 2 } }), 2), 'ios')).toBeNull();
        expect(paidPublishPackages([{ identifier: 'p', product: verifiedProduct(product('ai.veyrnox.publish.weekly', { introPrice }), 2) }])).toHaveLength(1);
    });
    test('Play requires one three-day free phase followed by the exact recurring price', () => {
        const free = phase(0, { billingPeriod: { iso8601: 'P3D' }, recurrenceMode: 2, billingCycleCount: 1, offerPaymentMode: 'FREE_TRIAL' });
        const play = (amount: number) => product(id + ':monthly', { subscriptionPeriod: 'P1M', defaultOption: option({
            isBasePlan: false, freePhase: free, pricingPhases: [free, phase(amount)],
        }) });
        expect(subscriptionDays(play(9990000), 'android')).toBe(3);
        expect(subscriptionDays(play(1000000), 'android')).toBeNull();
    });
});

describe('weekly Generation plans', () => {
    const weeklyPkg = pkg('$rc_weekly', 'ai.veyrnox.generation.starter.weekly', { price: 6.99, priceString: '£6.99' });
    const server = { trial_days: 0, plans: [{ id: 'starter-monthly', billing_interval: 'month', credits: 2000 }],
        store_plans: [{ id: 'starter-weekly', billing_interval: 'week', credits: 460 }] };
    const offerings = { all: { generation: { availablePackages: [all[2]] }, generation_weekly: { availablePackages: [weeklyPkg] } } };

    test('both store lists are sold together, weekly first, and monthly opens when no yearly plan is sold', () => {
        const { plans } = resolvePaidPlans(generationPackages(offerings), parseGenerationCatalog(server));
        expect(plans.map(p => [p.productId, p.interval, p.grant])).toEqual([
            ['ai.veyrnox.generation.starter.weekly', 'week', 460], ['ai.veyrnox.generation.starter.monthly', 'month', 2000]]);
        expect(initialSelection(plans)).toEqual({ cadence: 'month', chosenId: 'ai.veyrnox.generation.starter.monthly' });
        expect(chooseOnCadence(plans, 'ai.veyrnox.generation.starter.monthly', 'week')).toBe('ai.veyrnox.generation.starter.weekly');
    });
    test('without the server\'s weekly grant the weekly plan is withheld and monthly still sells', () => {
        const { plans, withheld } = resolvePaidPlans(generationPackages(offerings), parseGenerationCatalog({ ...server, store_plans: undefined }));
        expect(plans.map(p => p.interval)).toEqual(['month']);
        expect(withheld).toBe(1);
    });
    test('a package name used in both store lists still buys the plan that was chosen', () => {
        const sameName = { ...weeklyPkg, identifier: all[2].identifier };
        const packages = generationPackages({ all: { ...offerings.all, generation_weekly: { availablePackages: [sameName] } } });
        const { plans } = resolvePaidPlans(packages, parseGenerationCatalog(server));
        expect(plans.map(p => packageForPlan(packages, p)?.product.identifier)).toEqual(plans.map(p => p.productId));
        expect(new Set(plans.map(p => p.productId)).size).toBe(2);
        expect(new Set(plans.map(p => p.id)).size).toBe(2);
        const [weekly, monthly] = plans;
        expect(chooseOnCadence(plans, monthly.id, 'week')).toBe(weekly.id);
        expect(chooseOnCadence(plans, weekly.id, 'month')).toBe(monthly.id);
        expect(plans.find(p => p.id === initialSelection(plans).chosenId)?.interval).toBe('month');
        expect(packageForPlan(packages, null)).toBeUndefined();
    });
    test('without a weekly store list nothing changes', () => {
        expect(generationPackages({ all: { generation: offerings.all.generation } })).toEqual([all[2]]);
        expect(generationPackages(null)).toEqual([]);
    });
    test('the store handoff rechecks the weekly grant against a fresh server list', async () => {
        const accepted = acceptOffer(weeklyPkg, 'generation', 460)!;
        const api = (value: unknown) => ({ request: async <T,>() => value as T });
        expect(await confirmAccepted(weeklyPkg, accepted, api(server))).toBe(true);
        expect(await confirmAccepted(weeklyPkg, accepted, api({ ...server, store_plans: [{ id: 'starter-weekly', billing_interval: 'week', credits: 400 }] }))).toBe(false);
        expect(await confirmAccepted(weeklyPkg, accepted, api({ ...server, store_plans: [] }))).toBe(false);
    });
});
