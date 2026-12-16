import { chooseOnCadence, initialSelection, paidOnlyTerms, planEntitled, resolvePaidPlans, restoreVerdict } from '../src/billing/paidOffer';

const product = (identifier: string, extra: Record<string, unknown> = {}) => ({ identifier, title: identifier, price: 9.99, priceString: '£9.99', currencyCode: 'GBP', ...extra });
const pkg = (id: string, productId: string, extra: Record<string, unknown> = {}) => ({ identifier: id, product: product(productId, extra) });
const catalog = [
    { id: 'lite-monthly', credits: 1050 }, { id: 'starter-monthly', credits: 2000 }, { id: 'plus-monthly', credits: 6200 },
    { id: 'lite-yearly', credits: 1050 }, { id: 'starter-yearly', credits: 2000 },
];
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
});

describe('resolvePaidPlans', () => {
    test('keeps only paid generation plans with an exact server grant, in tier then cadence order', () => {
        const { plans, withheld } = resolvePaidPlans(all, catalog);
        expect(plans.map(p => [p.id, p.grant])).toEqual([
            ['lite-m', 1050], ['lite-y', 1050], ['starter-m', 2000], ['starter-y', 2000], ['plus-m', 6200],
        ]);
        expect(withheld).toBe(0);
    });
    test('a plan with no server grant is withheld rather than shown with an invented allowance', () => {
        const { plans, withheld } = resolvePaidPlans(all, catalog.filter(row => row.id !== 'plus-monthly'));
        expect(plans.some(p => p.generationPlan === 'plus')).toBe(false);
        expect(withheld).toBe(1);
    });
    test('an ambiguous grant (two catalog rows disagree) is withheld', () => {
        const { plans } = resolvePaidPlans(all, [...catalog, { id: 'starter-monthly', credits: 9999 }]);
        expect(plans.some(p => p.id === 'starter-m')).toBe(false);
    });
    test('intro offers, Publish, packs, retired and duplicate products never reach the generation cards', () => {
        const { plans, withheld } = resolvePaidPlans([
            pkg('lite-m', 'ai.veyrnox.generation.lite.monthly', { introPrice: { price: 0, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }),
            pkg('publish', 'ai.veyrnox.publish.monthly'), pkg('pack', 'ai.veyrnox.credits.392'),
            pkg('ultra', 'ai.veyrnox.generation.ultra.monthly'),
            pkg('starter-m', 'ai.veyrnox.generation.starter.monthly'), pkg('starter-m2', 'ai.veyrnox.generation.starter.monthly'),
            pkg('plus-m', 'ai.veyrnox.generation.plus.monthly'),
        ], catalog);
        expect(plans.map(p => p.id)).toEqual(['plus-m']);
        expect(withheld).toBe(4);
    });
    test('store price strings are kept verbatim', () => {
        const { plans } = resolvePaidPlans([pkg('lite-m', 'ai.veyrnox.generation.lite.monthly', { priceString: '9,99 €' })], catalog);
        expect(plans[0].priceString).toBe('9,99 €');
    });
});

describe('selection', () => {
    const { plans } = resolvePaidPlans(all, catalog);
    test('opens on monthly Starter', () => {
        expect(initialSelection(plans)).toEqual({ cadence: 'month', chosenId: 'starter-m' });
    });
    test('falls back to yearly, then the first eligible plan', () => {
        expect(initialSelection(plans.filter(p => p.interval === 'year'))).toEqual({ cadence: 'year', chosenId: 'starter-y' });
        expect(initialSelection(plans.filter(p => p.generationPlan === 'plus'))).toEqual({ cadence: 'month', chosenId: 'plus-m' });
        expect(initialSelection([])).toEqual({ cadence: 'month', chosenId: null });
    });
    test('a cadence change keeps the tier when it exists, otherwise clears the choice', () => {
        expect(chooseOnCadence(plans, 'starter-m', 'year')).toBe('starter-y');
        expect(chooseOnCadence(plans, 'plus-m', 'year')).toBeNull();
        expect(chooseOnCadence(plans, null, 'year')).toBeNull();
    });
});

describe('entitlement verification', () => {
    const info = (active: Record<string, unknown>, subs: string[] = []) => ({ entitlements: { active }, activeSubscriptions: subs }) as any;
    test('a plan is confirmed only by its own active entitlement product', () => {
        expect(planEntitled(info({ generation: { productIdentifier: 'ai.veyrnox.generation.starter.monthly', isActive: true } }), 'ai.veyrnox.generation.starter.monthly')).toBe(true);
        expect(planEntitled(info({ generation: { productIdentifier: 'ai.veyrnox.generation.starter.annual:annual', isActive: true } }), 'ai.veyrnox.generation.starter.annual')).toBe(true);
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
});
