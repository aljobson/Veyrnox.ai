import type { ApiClient } from '../src/lib/api';
import { createMusicCreateFlow } from '../src/lib/music/createFlow';
import { createGenerationTracker } from '../src/lib/music/queue';
import { crunDraft, crunEntitlements, generation, quote, view } from './fixtures/musicCreate';

// Describe and Lyrics each keep their own settings, as on the website: a look at the other side changes nothing.
const pro = { ...crunEntitlements, models: [crunEntitlements.models[1]] };
let request: jest.Mock, flow: ReturnType<typeof createMusicCreateFlow>, saved: typeof crunDraft;
beforeEach(async () => {
    saved = crunDraft;
    request = jest.fn(async (path, init) => {
        if (path.endsWith('/entitlements')) return pro;
        if (path.endsWith('/drafts/custom')) return { draft: init ? { ...saved, ...JSON.parse(init.body), revision: 1 } : saved };
        if (path.endsWith('/generation-quotes')) return { ...quote, mode: JSON.parse(init.body).mode, model_id: pro.models[0].id };
        if (path.endsWith('/generations')) return generation;
        return view;
    });
    const api = { request } as unknown as ApiClient;
    flow = createMusicCreateFlow(api, createGenerationTracker({ api, subscribeAppState: () => () => {}, setTimer: () => () => {} }), jest.fn(() => 'key-12345678'));
    await flow.load();
});
afterEach(() => flow.dispose());
const settings = () => {
    const { instrumental, vocalGender, sunoModel, styleInfluence, weirdness, variety } = flow.snapshot().input;
    return { instrumental, vocalGender, sunoModel, styleInfluence, weirdness, variety };
};
const START = { instrumental: false, vocalGender: 'auto', sunoModel: 'v6', styleInfluence: 50, weirdness: 0.5, variety: 25 };

test('the first visit to Lyrics starts from the website settings', () => {
    flow.edit({ instrumental: true, sunoModel: 'v6_wild' });
    flow.edit({ mode: 'custom' });
    expect(settings()).toEqual(START);
});
test('each side gets its own settings back, both ways', () => {
    flow.edit({ instrumental: true, sunoModel: 'v6_mini' });
    const describeSide = settings();
    flow.edit({ mode: 'custom' });
    flow.edit({ sunoModel: 'v6_wild', vocalGender: 'female', weirdness: 0.2, variety: 75 });
    const lyricsSide = settings();
    flow.edit({ mode: 'simple' }); expect(settings()).toEqual(describeSide);
    flow.edit({ mode: 'custom' }); expect(settings()).toEqual(lyricsSide);
    // Tapping the side that is already open keeps everything too.
    flow.edit({ mode: 'custom' }); expect(settings()).toEqual(lyricsSide);
});
test('the words and the length belong to the song and stay on both sides', () => {
    flow.edit({ prompt: 'Night train', duration: 90 });
    flow.edit({ mode: 'custom' }); flow.edit({ lyrics: 'First line' }); flow.edit({ mode: 'simple' });
    expect(flow.snapshot().input).toMatchObject({ prompt: 'Night train', duration: 90, lyrics: 'First line' });
});
test('saved words that name a voice come back with that voice', async () => {
    saved = { ...crunDraft, revision: 1, lyrics: 'Saved words', styles: 'Piano\n[Smart direction: Voice: Female vocal]' };
    flow.edit({ mode: 'custom' }); await flow.loadDraft();
    expect(flow.snapshot().input).toMatchObject({ lyrics: 'Saved words', instrumental: false, vocalGender: 'female' });
});
test('starting fresh clears the words and the settings of the old song', async () => {
    saved = { ...crunDraft, revision: 1, lyrics: 'Saved words', styles: 'Piano\n[Smart direction: Voice: Instrumental]' };
    flow.edit({ mode: 'custom' }); await flow.loadDraft();
    expect(flow.snapshot()).toMatchObject({ restored: true, input: { instrumental: true } });
    flow.edit({ sunoModel: 'v6_wild' }); flow.startFresh();
    expect(flow.snapshot()).toMatchObject({ restored: false, rights: false, input: { title: '', lyrics: '', styles: '' } });
    expect(settings()).toEqual(START);
});
test('a visit to the other side does not change the price request', async () => {
    const bodies = () => request.mock.calls.filter(([path]) => path.endsWith('/generation-quotes')).map(([, init]) => JSON.parse(init.body));
    flow.edit({ prompt: 'Quiet piano', instrumental: true, duration: 45, sunoModel: 'v6_mini' }); await flow.review();
    flow.edit({ mode: 'custom' }); flow.edit({ mode: 'simple' }); await flow.review();
    expect(bodies()).toHaveLength(2); expect(bodies()[1]).toEqual(bodies()[0]);
    expect(request.mock.calls.some(([path]) => path.endsWith('/generations'))).toBe(false);
});
