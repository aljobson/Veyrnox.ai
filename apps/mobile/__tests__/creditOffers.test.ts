import { cadenceLabel, cadenceSaving, creationExamples, bestPackId, packRates, packSavingPercent, subscriptionSavingPercent, typicalCosts } from '../src/lib/creditOffers';
import { toDisplayPackages } from '../src/lib/billing';
import { setLocaleFromDevice } from '../src/lib/i18n';
import type { CatalogModel } from '../src/lib/media';
const packs = toDisplayPackages([100, 300, 1000].map((credits, i) => ({ identifier: String(credits), product: { identifier: `ai.veyrnox.credits.${credits}`, title: 'Pack', priceString: 'store price', price: [10, 25, 70][i], currencyCode: 'GBP' } })),
    [100, 300, 1000].map(credits => ({ store_product_id: `ai.veyrnox.credits.${credits}`, credits })));
test('best value is strict, requires multiple packs, and savings are floored', () => {
    expect(bestPackId(packs)).toBe('1000'); expect(bestPackId(packs.slice(0, 1))).toBeNull();
    expect(bestPackId([packs[0], { ...packs[1], price: 30 }])).toBeNull();
    expect(packSavingPercent(packs[1], packs)).toBe(16);
    expect(packRates(packs)?.get('100')).toBe(.1);
});
test.each([{ price: null }, { price: undefined }, { price: 0 }, { price: -1 }, { price: NaN }, { currencyCode: 'USD' }, { currencyCode: undefined }])('invalid ratio inputs suppress every comparison: %j', change => {
    const invalid = [packs[0], { ...packs[1], ...change }];
    expect(packRates(invalid)).toBeNull(); expect(bestPackId(invalid)).toBeNull(); expect(packSavingPercent(packs[0], invalid)).toBeNull();
    expect(subscriptionSavingPercent(packs[0], 100, invalid)).toBeNull();
});
test('annual allowance uses twelve monthly grants, and annual saving compares twelve monthly prices', () => {
    const month = { ...packs[0], generationPlan: 'starter' as const, interval: 'month' as const, price: 10 };
    const year = { ...month, interval: 'year' as const, price: 100 };
    expect(subscriptionSavingPercent(year, 200, packs)).toBe(40);
    expect(cadenceSaving(year, [month, year])).toEqual({ pct: 16, against: 'month' });
    expect(cadenceSaving(month, [month, year])).toBeNull();
    expect(cadenceSaving(year, [{ ...month, currencyCode: 'EUR' }])).toBeNull();
    expect(cadenceSaving({ ...year, price: 120 }, [month])).toBeNull();
    expect(cadenceSaving(year, [])).toBeNull();
});
describe('with a weekly plan, monthly and yearly are compared with a year of weekly payments', () => {
    const at = (generationPlan: 'lite' | 'starter' | 'plus', interval: 'week' | 'month' | 'year', price: number) =>
        ({ ...packs[0], id: `${generationPlan}-${interval}`, generationPlan, interval, price, currencyCode: 'USD' });
    const plans = [at('lite', 'week', 3.99), at('lite', 'month', 10), at('lite', 'year', 96.99),
        at('starter', 'week', 6.99), at('starter', 'month', 19), at('starter', 'year', 182.99),
        at('plus', 'week', 19.99), at('plus', 'month', 59), at('plus', 'year', 569)];
    test.each([['lite', 42, 53], ['starter', 37, 49], ['plus', 31, 45]] as const)('%s saves %d%% monthly and %d%% yearly', (tier, month, year) => {
        const saving = (interval: 'week' | 'month' | 'year') => cadenceSaving(plans.find(p => p.generationPlan === tier && p.interval === interval)!, plans);
        expect(saving('week')).toBeNull();
        expect(saving('month')).toEqual({ pct: month, against: 'week' });
        expect(saving('year')).toEqual({ pct: year, against: 'week' });
    });
    test('the period switch shows the saving of the tier in view, and nothing it cannot work out', () => {
        expect(['week', 'month', 'year'].map(i => cadenceLabel(i as 'week', 'starter-year', plans))).toEqual(['Weekly', 'Monthly \u221237%', 'Yearly \u221249%, Recommended']);
        expect(cadenceLabel('month', 'lite-week', plans)).toBe('Monthly \u221242%');
        expect(cadenceLabel('month', null, plans)).toBe('Monthly \u221237%');
        expect(cadenceLabel('month', null, plans.filter(p => p.generationPlan === 'plus'))).toBe('Monthly \u221231%');
        expect(cadenceLabel('month', null, plans.filter(p => p.interval !== 'week'))).toBe('Monthly');
    });
    test('yearly is the recommended period whichever plan is chosen, even when no saving can be worked out', () => {
        for (const id of ['lite-week', 'plus-month', 'starter-year', null]) expect(cadenceLabel('year', id, plans)).toMatch(/, Recommended$/);
        expect(cadenceLabel('year', null, plans.filter(p => p.interval === 'year'))).toBe('Yearly, Recommended');
    });
    test('a tab can put the saving on its own line, and a tab without one stays a single line', () => {
        expect(['week', 'month', 'year'].map(i => cadenceLabel(i as 'week', null, plans, '\n'))).toEqual(['Weekly', 'Monthly\n\u221237%', 'Yearly\n\u221249%\nRecommended']);
    });
    test('right-to-left languages keep the minus sign in front of the number', () => {
        setLocaleFromDevice(['ar']);
        try {
            expect(cadenceLabel('month', null, plans, '\n').split('\n')[1]).toMatch(/^\u2066\u2212\S+%\u2069$/);
        } finally { setLocaleFromDevice(['en']); }
    });
    test('a longer plan that is not cheaper claims no saving', () => {
        expect(cadenceSaving(at('lite', 'month', 17.29), plans)).toBeNull();
        expect(cadenceSaving({ ...plans[1], currencyCode: 'GBP' }, plans)).toBeNull();
    });
});
test('typical costs use the web upper median of positive open non-plan video and image models', () => {
    const model = (modality: string, credits: number, extra = {}): CatalogModel => ({ id: '', name: '', modality, credits, gated: false, durations: [5], capabilities: null, ...extra });
    expect(typicalCosts([model('video', 10), model('video', 30), model('image', 4), model('image', 7), model('image', 12),
        model('video', 999, { gated: true }), model('image', 800, { capabilities: { inputs: { plan_id: {} } } }), model('audio', 40), model('image', 0), model('video', -3)]))
        .toEqual({ video: 30, image: 7 });
    expect(typicalCosts([])).toEqual({ video: null, image: null });
});

test('examples use only open text models and require all three prices', () => {
    const model = (modality: string, credits: number, inputs = {}): CatalogModel =>
        ({ id: modality, name: modality, modality, credits, gated: false, durations: [], capabilities: { inputs } });
    const models = [model('text-to-image', 10), model('text-to-image', 4), model('text-to-video', 12),
        model('text-to-video', 1, { clips: {} }), model('text-to-audio', 1), model('image-to-image', 1)];
    expect(creationExamples(models)).toBeNull();
    expect(creationExamples([...models, model('text-to-audio', 3, { lyrics: {} })])).toEqual({ image: 4, song: 3,
        video: { model: 'text-to-video', seconds: 5, credits: 12 }, finished: { seconds: 30, clips: 6, credits: 72 } });
});

test('the video example names its model, uses the real clip length and charge, and prices a finished 30 seconds', () => {
    const base = { gated: false, capabilities: { inputs: {} } };
    const models: CatalogModel[] = [
        { ...base, id: 'i', name: 'Image', modality: 'text-to-image', credits: 5, durations: [] },
        { ...base, id: 's', name: 'Song', modality: 'text-to-audio', credits: 18, durations: [], capabilities: { inputs: { lyrics: {} } } },
        // Two 5s units: 40 credits a clip, so its lower catalog number must not win.
        { ...base, id: 'long', name: 'Long', modality: 'text-to-video', credits: 20, durations: [10] },
        { ...base, id: 'veo-3.1-lite-kie', name: 'Veo 3.1 Lite (8s)', modality: 'text-to-video', credits: 23, durations: [8],
            capabilities: { inputs: {}, presentation: { fixedDurationLabel: '8s' } } },
    ];
    expect(creationExamples(models)).toMatchObject({
        video: { model: 'Veo 3.1 Lite', seconds: 8, credits: 23 }, finished: { seconds: 30, clips: 4, credits: 92 } });
});
