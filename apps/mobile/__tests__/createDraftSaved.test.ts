import { POLICIES, createCache, createMemoryStorage } from '../src/lib/cache';
import { draftIsOnPhone } from '../src/lib/createDraftStore';

const draft: Parameters<typeof draftIsOnPhone>[0] = { v: 1, modelId: 'flux', prompt: 'A red kite', duration: null, aspect: null, count: 1, seed: '', negative: '' };
const cache = async () => createCache(createMemoryStorage());

test('a draft counts as saved only when the phone gives the same words back', async () => {
    const held = await cache();
    expect(await draftIsOnPhone(draft, 'A', held)).toBe(false);
    await held.write(POLICIES.createDraft, draft, 'A');
    expect(await draftIsOnPhone(draft, 'A', held)).toBe(true);
    expect(await draftIsOnPhone({ ...draft, prompt: 'Changed since' }, 'A', held)).toBe(false);
    expect(await draftIsOnPhone(draft, 'B', held)).toBe(false);
});

test('a write the phone lost does not count as saved', async () => {
    const held = await cache();
    jest.spyOn(held, 'write').mockResolvedValue(undefined as never);
    await held.write(POLICIES.createDraft, draft, 'A');
    expect(await draftIsOnPhone(draft, 'A', held)).toBe(false);
});
