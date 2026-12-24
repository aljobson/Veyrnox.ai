import { annualDifference, creationExamples, bestPackId, packRates, packSavingPercent, subscriptionSavingPercent, typicalCosts, yearlySaving } from '../src/lib/creditOffers';
import { toDisplayPackages } from '../src/lib/billing';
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
    expect(yearlySaving(year, [month, year])).toBe(16);
    expect(yearlySaving(year, [{ ...month, currencyCode: 'EUR' }])).toBeNull();
    expect(yearlySaving(year, [])).toBeNull();
    expect(annualDifference(year, [month], 'en-GB')).toBe('£20.00');
    expect(annualDifference(year, [{ ...month, currencyCode: 'EUR' }])).toBeNull();
    expect(annualDifference({ ...year, price: 120 }, [month])).toBeNull();
    expect(annualDifference(year, [])).toBeNull();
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
