import { withLiveCredits } from '../src/lib/exploreTemplates';
import type { CatalogModel } from '../src/lib/media';
import type { Preset } from '../src/lib/presets';

const model = { id: 'k', modality: 'image-to-video', credits: 135, durations: [5, 10] } as unknown as CatalogModel;
const preset = (over: Partial<Preset>) => ({ id: 'p', modelId: 'k', credits: 100, durationSeconds: 10, available: true, ...over }) as Preset;

test('a video template quotes the live catalog price for its length', () => {
    expect(withLiveCredits([preset({})], new Map([['k', model]]))[0]?.credits).toBe(270);
});
test('without a catalog, an unknown model or an unavailable template the server price stays', () => {
    expect(withLiveCredits([preset({})], null)[0]?.credits).toBe(100);
    expect(withLiveCredits([preset({ modelId: 'x' })], new Map([['k', model]]))[0]?.credits).toBe(100);
    expect(withLiveCredits([preset({ available: false })], new Map([['k', model]]))[0]?.credits).toBe(100);
});
